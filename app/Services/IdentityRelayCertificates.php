<?php

namespace App\Services;

use App\Models\Server;
use App\Models\ServerMachine;
use Illuminate\Support\Facades\DB;

final class IdentityRelayCertificates
{
    private const LIFETIME_DAYS = 365;
    private const RENEW_WINDOW = 182 * 86400;

    public static function name(int $id): string
    {
        return "node-{$id}.relay.invalid";
    }

    public static function issue(Server $node, int $machine, string $csr): array
    {
        $id = (int) $node->id;
        $name = self::name($id);
        $subject = @openssl_csr_get_subject($csr, true);
        $key = @openssl_csr_get_public_key($csr);
        $details = $key ? openssl_pkey_get_details($key) : false;
        abort_unless($subject === ['CN' => $name] && $details
            && $details['type'] === OPENSSL_KEYTYPE_EC
            && ($details['ec']['curve_name'] ?? null) === 'prime256v1',
            422, 'Invalid relay certificate request');

        $keyHash = hash('sha256', $details['key']);
        return DB::transaction(function () use ($id, $machine, $csr, $name, $keyHash) {
            // Serialize first registration, revocation/rebind and renewal on
            // the node row. An existing identity cannot be replaced by a CSR.
            $bound = Server::query()->whereKey($id)->where('machine_id', $machine)
                ->where('enabled', true)->lockForUpdate()->first(['id']);
            $active = ServerMachine::query()->whereKey($machine)->where('is_active', true)->exists();
            abort_unless($bound && $active && IdentityRelayLinks::isConfiguredParticipant($id), 403);
            $table = DB::table('identity_relay_certificates')->where('node_id', $id);
            $previous = $table->first();
            abort_if($previous && ((int) $previous->machine_id !== $machine || !hash_equals($previous->key_hash, $keyHash)),
                409, 'Relay identity key has changed; re-enrollment is required');
            $now = now()->timestamp;
            if ($previous && ((int) $previous->expires_at - $now) > self::RENEW_WINDOW) {
                return ['certificate' => $previous->certificate, 'expires_at' => (int) $previous->expires_at];
            }

            $certFile = config('identity_relay.issuer_certificate');
            $keyFile = config('identity_relay.issuer_key');
            abort_unless(is_string($certFile) && is_file($certFile) && is_readable($certFile)
                && is_string($keyFile) && is_file($keyFile) && is_readable($keyFile),
                503, 'Relay signer is unavailable');
            $ca = @openssl_x509_read(file_get_contents($certFile));
            $issuerKey = @openssl_pkey_get_private(file_get_contents($keyFile));
            $caInfo = $ca ? openssl_x509_parse($ca) : false;
            abort_unless($ca && $issuerKey && openssl_x509_check_private_key($ca, $issuerKey)
                && str_contains((string) ($caInfo['extensions']['basicConstraints'] ?? ''), 'CA:TRUE')
                && ($caInfo['validFrom_time_t'] ?? PHP_INT_MAX) <= $now
                && ($caInfo['validTo_time_t'] ?? 0) > $now + (self::LIFETIME_DAYS + 1) * 86400,
                503, 'Relay signer is unavailable');

            $conf = tempnam(sys_get_temp_dir(), 'xb-relay-ca-');
            abort_if($conf === false, 503, 'Relay signer is unavailable');
            try {
                $ext = "[req]\ndistinguished_name=dn\n[dn]\n[relay_leaf]\n"
                    . "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n"
                    . "extendedKeyUsage=serverAuth,clientAuth\nsubjectAltName=DNS:{$name}\n";
                abort_if(file_put_contents($conf, $ext) !== strlen($ext), 503, 'Relay signer is unavailable');
                // OpenSSL verifies the CSR self-signature. Only our explicit
                // extensions are signed; CSR extensions are never copied.
                $cert = @openssl_csr_sign($csr, $ca, $issuerKey, self::LIFETIME_DAYS,
                    ['config' => $conf, 'x509_extensions' => 'relay_leaf', 'digest_alg' => 'sha256'],
                    random_int(1, PHP_INT_MAX));
                abort_unless($cert && openssl_x509_export($cert, $pem), 422, 'Invalid relay certificate request');
            } finally {
                unlink($conf);
            }
            $expires = (int) openssl_x509_parse($cert)['validTo_time_t'];
            DB::table('identity_relay_certificates')->updateOrInsert(['node_id' => $id], [
                'machine_id' => $machine, 'key_hash' => $keyHash, 'certificate' => $pem, 'expires_at' => $expires,
            ]);
            return ['certificate' => $pem, 'expires_at' => $expires];
        });
    }
}

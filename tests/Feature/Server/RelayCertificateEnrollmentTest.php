<?php

namespace Tests\Feature\Server;

use App\Models\Server;
use App\Models\ServerMachine;
use App\Models\ServerRoute;
use App\Services\IdentityRelayCertificates;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class RelayCertificateEnrollmentTest extends TestCase
{
    use RefreshDatabase;

    private function makeNode(): Server
    {
        $machine = ServerMachine::create(['name' => Str::random(8), 'token' => Str::random(50), 'is_active' => true]);

        return Server::create([
            'name' => 'fixture', 'type' => 'vless', 'host' => 'test.example', 'port' => 10016,
            'server_port' => 10016, 'rate' => 1, 'group_ids' => [1], 'enabled' => true,
            'machine_id' => $machine->id, 'protocol_settings' => ['network' => 'tcp', 'tls' => 0],
        ]);
    }

    private function paths(): array
    {
        $config = tempnam(sys_get_temp_dir(), 'relay-issue-test-');
        $crt = tempnam(sys_get_temp_dir(), 'relay-issue-test-');
        $key = tempnam(sys_get_temp_dir(), 'relay-issue-test-');
        file_put_contents($config, "[req]\ndistinguished_name=dn\n[dn]\n[ca]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\n");
        return [$config, $crt, $key];
    }

    private function csr(string $config, string $name, &$key): string
    {
        $csr = openssl_csr_new(['commonName' => $name], $key, [
            'config' => $config, 'private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1',
        ]);
        $this->assertTrue(openssl_csr_export($csr, $pem));
        return $pem;
    }

    public function test_machine_scoped_enrollment_and_expired_recovery_with_signer_outage(): void
    {
        $source = $this->makeNode();
        $target = $this->makeNode();
        $bystander = $this->makeNode();
        $machine = ServerMachine::findOrFail($source->machine_id);
        $p = '/api/v2/server/relay-certificate';
        $target->update(['relay_port' => 18443]);
        $route = ServerRoute::create(['remarks' => 'relay', 'match' => ['example.org'], 'action' => 'proxy_relay', 'exit_node_id' => $target->id]);
        $source->update(['route_ids' => [$route->id]]);
        [$cfg, $caPath, $keyPath] = $this->paths();
        try {
            $caKey = null;
            $ca = openssl_csr_new(['commonName' => 'Test relay CA'], $caKey, [
                'config' => $cfg, 'private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1',
            ]);
            $signedCA = openssl_csr_sign($ca, null, $caKey, 1000, ['config' => $cfg, 'x509_extensions' => 'ca'], 10);
            $this->assertTrue(openssl_x509_export_to_file($signedCA, $caPath));
            $this->assertTrue(openssl_pkey_export_to_file($caKey, $keyPath, null, ['config' => $cfg]));

            $key = null;
            $name = IdentityRelayCertificates::name($source->id);
            $req = ['machine_id' => $machine->id, 'token' => $machine->token, 'node_id' => $source->id,
                'csr' => $this->csr($cfg, $name, $key)];
            $this->postJson($p, array_replace($req, ['token' => 'invalid-token']))->assertUnauthorized();
            $this->postJson($p, array_replace($req, ['node_id' => $target->id]))->assertStatus(400);
            $otherMachine = ServerMachine::findOrFail($bystander->machine_id);
            $this->postJson($p, array_replace($req, [
                'machine_id' => $otherMachine->id, 'token' => $otherMachine->token, 'node_id' => $bystander->id,
            ]))->assertForbidden();
            $this->postJson($p, $req)->assertServiceUnavailable();
            config(['identity_relay.issuer_certificate' => $caPath, 'identity_relay.issuer_key' => $keyPath]);
            $first = $this->postJson($p, $req)->assertOk()->json();
            $parsed = openssl_x509_parse($first['certificate']);
            $this->assertSame('DNS:' . $name, $parsed['extensions']['subjectAltName']);
            $this->assertSame('CA:FALSE', $parsed['extensions']['basicConstraints']);
            $this->assertStringContainsString('TLS Web Client Authentication', $parsed['extensions']['extendedKeyUsage']);
            $this->assertStringContainsString('TLS Web Server Authentication', $parsed['extensions']['extendedKeyUsage']);
            $this->assertSame(1, openssl_x509_verify($first['certificate'], $signedCA));
            $this->assertSame($first, $this->postJson($p, $req)->assertOk()->json());
            $profile = '/api/v2/server/relay-profile';
            $dest = ServerMachine::findOrFail($target->machine_id);
            $targetAuth = ['machine_id' => $dest->id, 'node_id' => $target->id, 'token' => $dest->token];
            $keyPem = openssl_pkey_get_details(openssl_pkey_get_public($first['certificate']))['key'];
            $pin = hash('sha256', base64_decode(preg_replace('/-----[^-]+-----|\s+/', '', $keyPem)));
            $this->postJson($profile, $req)->assertOk()->assertJsonPath("profile.targets.{$target->id}.address", 'test.example:18443')
                ->assertJsonPath('profile.listen_port', 0);
            $this->postJson($profile, $targetAuth)->assertOk()->assertJsonPath("profile.peers.$pin", $source->id);


            $otherKey = null;
            $this->postJson($p, array_replace($req, ['csr' => $this->csr($cfg, $name, $otherKey)]))->assertConflict();
            DB::table('identity_relay_certificates')->where('node_id', $source->id)
                ->update(['expires_at' => now()->timestamp - 1]);
            config(['identity_relay.issuer_key' => '/unavailable-signer.key']);
            $this->postJson($p, $req)->assertServiceUnavailable();
            $this->assertSame($first['certificate'], DB::table('identity_relay_certificates')->where('node_id', $source->id)->value('certificate'));
            config(['identity_relay.issuer_key' => $keyPath]);
            $renewed = $this->postJson($p, $req)->assertOk()->json();
            $this->assertNotSame($first['certificate'], $renewed['certificate']);
            $this->assertGreaterThan(now()->timestamp, $renewed['expires_at']);
            $this->assertSame(openssl_pkey_get_details(openssl_pkey_get_public($first['certificate']))['key'],
                openssl_pkey_get_details(openssl_pkey_get_public($renewed['certificate']))['key']);
        } finally {
            foreach ([$cfg, $caPath, $keyPath] as $path) {
                unlink($path);
            }
        }
    }
}

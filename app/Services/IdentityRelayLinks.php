<?php

namespace App\Services;

use App\Models\Server;
use App\Models\ServerMachine;
use App\Models\ServerRoute;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

final class IdentityRelayLinks
{
    public const ACTION = 'proxy_relay';
    public const PROTOCOL = 'identity-relay';

    /** @return list<int> */
    public static function targets(Server $source): array
    {
        if (!self::isEnabledManagedNode($source)) {
            return [];
        }
        return ServerRoute::whereIn('id', $source->route_ids ?? [])
            ->where('action', self::ACTION)->where('exit_node_id', '!=', $source->id)
            ->pluck('exit_node_id')->map(fn ($id) => (int) $id)->unique()->values()->all();
    }

    public static function isConfiguredParticipant(int $id): bool
    {
        $node = Server::find($id);
        return self::isConfiguredExit($node) || ($node && self::targets($node) !== []);
    }

    public static function isConfiguredExit(?Server $node): bool
    {
        return self::isEnabledManagedNode($node) && (int) $node->relay_port > 0
            && (int) $node->relay_port <= 65535;
    }

    /** @return list<int> */
    public static function configuredSources(int $target): array
    {
        $routes = ServerRoute::where('action', self::ACTION)->where('exit_node_id', $target)
            ->pluck('id')->map(fn ($id) => (int) $id)->flip();
        if ($routes->isEmpty()) {
            return [];
        }
        $sources = [];
        foreach (Server::where('enabled', true)->whereNotNull('machine_id')
            ->where('id', '!=', $target)->whereNotNull('route_ids')->cursor() as $node) {
            foreach ($node->route_ids as $id) {
                if ($routes->has((int) $id)) {
                    $sources[] = (int) $node->id;
                    break;
                }
            }
        }
        return $sources;
    }

    /** Configuration for one authenticated machine-bound node; never includes keys. */
    public static function profile(Server $node): ?array
    {
        $targets = [];
        foreach (Server::whereIn('id', self::targets($node))->get() as $target) {
            if (self::isConfiguredExit($target)) {
                $host = trim((string) $target->host, '[]');
                if (filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
                    $host = '[' . $host . ']';
                } elseif (!filter_var($host, FILTER_VALIDATE_IP)
                    && !filter_var($host, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME)) {
                    continue;
                }
                $targets[(int) $target->id] = ['address' => $host . ':' . $target->relay_port,
                    'server_name' => IdentityRelayCertificates::name((int) $target->id)];
            }
        }
        $listen = self::isConfiguredExit($node) ? (int) $node->relay_port : 0;
        if (!$listen && !$targets) {
            return null;
        }
        $peers = [];
        if ($listen) {
            $sources = Server::whereIn('id', self::configuredSources((int) $node->id))->get()->keyBy('id');
            foreach (DB::table('identity_relay_certificates')->whereIn('node_id', $sources->keys())
                ->where('expires_at', '>', now()->timestamp)->get() as $cert) {
                $source = $sources->get($cert->node_id);
                if (!self::isEnabledManagedNode($source) || (int) $cert->machine_id !== (int) $source->machine_id) {
                    continue;
                }
                $key = @openssl_pkey_get_public($cert->certificate);
                $details = $key ? openssl_pkey_get_details($key) : false;
                if ($details && hash_equals((string) $cert->key_hash, hash('sha256', $details['key']))) {
                    $der = base64_decode(preg_replace('/-----[^-]+-----|\s+/', '', $details['key']), true);
                    if ($der !== false && $der !== '') {
                        $peers[hash('sha256', $der)] = (int) $cert->node_id;
                    }
                }
            }
        }
        $path = config('identity_relay.issuer_certificate');
        $ca = is_string($path) && is_readable($path) ? file_get_contents($path) : false;
        abort_unless(is_string($ca) && str_starts_with($ca, '-----BEGIN CERTIFICATE-----'), 503, 'Relay signer is unavailable');
        return ['ca' => $ca, 'listen_port' => $listen, 'targets' => (object) $targets, 'peers' => (object) $peers];
    }

    /** @return array<int, list<int>> */
    public static function eligibleRelayUsers(Server $target): array
    {
        $sources = Server::whereIn('id', self::configuredSources((int) $target->id))->where('enabled', true)->get();
        $users = [];
        if ($sources->isEmpty() || !self::readyExit($target)) {
            return $users;
        }
        // Node authentication does not grant subscriber access. The exit
        // must already accept this user under its normal plan and rules.
        $exitUserIds = ServerService::getAvailableUsers($target)->pluck('id')
            ->map(fn ($id) => (int) $id)->flip();
        foreach ($sources as $source) {
            if (!self::mayForward($source, $target)) {
                continue;
            }
            $users[(int) $source->id] = ServerService::getAvailableUsers($source)->pluck('id')
                ->map(fn ($id) => (int) $id)
                ->filter(fn (int $id) => $exitUserIds->has($id))
                ->values()->all();
        }

        return $users;
    }

    public static function isEnabledManagedNode(?Server $node): bool
    {
        return $node !== null && $node->enabled && $node->machine_id
            && ServerMachine::whereKey($node->machine_id)->where('is_active', true)->exists();
    }

    private static function readiness(Server $node): array
    {
        return (array) Cache::get("identity-relay-ready:{$node->id}", []);
    }

    public static function sanitizeLinkChecks(int $source, array $reported): array
    {
        $node = Server::find($source);
        $targets = $node ? self::targets($node) : [];
        $now = now()->timestamp;
        $result = [];
        foreach (array_slice($reported, 0, 128, true) as $id => $check) {
            if (!in_array($id, $targets, true) || !is_array($check)) {
                continue;
            }
            $state = $check['state'] ?? null;
            $time = $check['checked_at'] ?? null;
            if (!in_array($state, ['ok', 'unreachable', 'certificate', 'handshake_failed'], true)
                || !is_int($time) || $time <= 0 || $time > $now + 300) {
                continue;
            }
            $last = $check['last_success_at'] ?? null;
            $result[$id] = [
                'state' => $state,
                'checked_at' => min($time, $now),
                'last_success_at' => $state === 'ok' ? min($time, $now)
                    : (is_int($last) && $last > 0 && $last <= $time ? min($last, $now) : null),
            ];
        }
        return $result;
    }

    public static function routeLinkCheck(int $source, int $target): ?array
    {
        if (!($node = Server::find($source)) || !in_array($target, self::targets($node), true)) {
            return null;
        }
        return Cache::get("identity-relay-ready:{$source}", [])['link_checks'][$target] ?? null;
    }

    public static function updateReadiness(int $id, array $state, int $ttl): void
    {
        $key = "identity-relay-ready:{$id}";
        $previous = Cache::get($key, ['listener' => false, 'targets' => []]);
        if (!$state['listener'] && $state['targets'] === [] && empty($state['link_checks'])) {
            Cache::forget($key);
        } else {
            Cache::put($key, $state, $ttl);
        }

        if (($previous['targets'] ?? []) !== $state['targets']) {
            NodeSyncService::notifyConfigUpdated($id);
        }
        if (($previous['listener'] ?? false) !== $state['listener']) {
            foreach (self::configuredSources($id) as $source) {
                NodeSyncService::notifyConfigUpdated($source);
            }
        }
    }

    public static function readyExit(?Server $node): bool
    {
        return self::isConfiguredExit($node)
            && (self::readiness($node)['listener'] ?? false) === true;
    }

    public static function mayForward(Server $source, ?Server $target): bool
    {
        return $target !== null
            && in_array((int) $target->id, self::targets($source), true)
            && self::readyExit($target)
            && in_array((int) $target->id, self::readiness($source)['targets'] ?? [], true);
    }

    public static function validateConnectPort(Server $node): void
    {
        if ($node->relay_port === null) {
            return;
        }
        $relayPort = (int) $node->relay_port;
        foreach (preg_split('/[;,]/', (string) $node->port) as $value) {
            if (preg_match('/^\s*(\d+)(?:\s*[-:]\s*(\d+))?\s*$/', $value, $m)) {
                $first = (int) $m[1];
                $last = isset($m[2]) ? (int) $m[2] : $first;
                if ($relayPort >= $first && $relayPort <= $last) {
                    RouteExit::reject('relay_port', '转发端口不能与节点连接端口重叠');
                }
            }
        }
        if (!$node->machine_id) {
            RouteExit::reject('relay_port', '请先关联主机，再设置转发端口');
        }
    }

    public static function validateAssignment(Server $source, array $routeIds): void
    {
        if ($source->exists && ServerRoute::whereIn('id', $routeIds)->where('action', self::ACTION)
            ->where('exit_node_id', $source->id)->exists()) {
            RouteExit::reject('route_ids', '入口不能将流量转发到自身');
        }
    }
}

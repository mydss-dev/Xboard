<?php

namespace App\Services;

use App\Models\Server;
use App\Models\ServerMachine;
use Illuminate\Support\Facades\Cache;

final class IdentityRelayLinks
{
    public const ACTION = 'proxy_relay';
    public const PROTOCOL = 'identity-relay';

    /** @return array<int, list<int>> */
    private static function links(): array
    {
        $configured = config('identity_relay.links');
        $decoded = is_string($configured) ? json_decode($configured, true) : null;
        if (!is_array($decoded)) {
            return [];
        }

        $links = [];
        foreach ($decoded as $source => $targets) {
            if (!is_int($source) || $source < 1 || !is_array($targets) || !array_is_list($targets)) {
                continue;
            }
            foreach ($targets as $target) {
                if (is_int($target) && $target > 0 && $source !== $target) {
                    $links[$source][] = $target;
                }
            }
        }
        return $links;
    }

    public static function isConfiguredParticipant(int $node): bool
    {
        return !empty(self::links()[$node]) || in_array($node, self::configuredExits(), true);
    }

    /** @return list<int> */
    public static function configuredExits(): array
    {
        return array_values(array_unique(array_merge([], ...array_values(self::links()))));
    }

    /** @return list<int> */
    public static function configuredSources(int $target): array
    {
        return array_keys(array_filter(self::links(), fn (array $targets) => in_array($target, $targets, true)));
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
            if (!self::mayForward($source, $target) || !\App\Models\ServerRoute::query()
                ->whereIn('id', $source->route_ids ?? [])->where('action', self::ACTION)
                ->where('exit_node_id', $target->id)->exists()) {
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
        $targets = self::links()[$source] ?? [];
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
        if (!in_array($target, self::links()[$source] ?? [], true)) {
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
        return self::isEnabledManagedNode($node)
            && (int) $node->relay_port > 0 && (int) $node->relay_port <= 65535
            && (self::readiness($node)['listener'] ?? false) === true;
    }

    public static function mayForward(Server $source, ?Server $target): bool
    {
        return $target !== null
            && in_array((int) $target->id, self::links()[(int) $source->id] ?? [], true)
            && self::isEnabledManagedNode($source)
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
        $targets = \App\Models\ServerRoute::whereIn('id', $routeIds)
            ->where('action', self::ACTION)->pluck('exit_node_id')->unique();
        foreach ($targets as $id) {
            if (!self::mayForward($source, Server::find($id))) {
                RouteExit::reject('route_ids', '该节点和目标出口没有已配置的受信转发链路');
            }
        }
    }
}

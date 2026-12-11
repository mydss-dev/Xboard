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
        foreach ($sources as $source) {
            if (!self::mayForward($source, $target) || !\App\Models\ServerRoute::query()
                ->whereIn('id', $source->route_ids ?? [])->where('action', self::ACTION)
                ->where('exit_node_id', $target->id)->exists()) {
                continue;
            }
            // Reuse the source's eligibility rules; don't alter the exit's
            // direct user list or give another source access to these IDs.
            $users[(int) $source->id] = ServerService::getAvailableUsers($source)->pluck('id')
                ->map(fn ($id) => (int) $id)->values()->all();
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

    public static function updateReadiness(int $id, array $state, int $ttl): void
    {
        $key = "identity-relay-ready:{$id}";
        $previous = Cache::get($key, ['listener' => false, 'targets' => []]);
        if ($state === ['listener' => false, 'targets' => []]) {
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
        return self::isEnabledManagedNode($node) && (self::readiness($node)['listener'] ?? false) === true;
    }

    public static function mayForward(Server $source, ?Server $target): bool
    {
        return $target !== null
            && in_array((int) $target->id, self::links()[(int) $source->id] ?? [], true)
            && self::isEnabledManagedNode($source)
            && self::readyExit($target)
            && in_array((int) $target->id, self::readiness($source)['targets'] ?? [], true);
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

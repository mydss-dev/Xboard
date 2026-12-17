<?php

namespace App\Services;

use App\Models\Server;
use App\Models\ServerMachine;

final class NodeListenerPorts
{
    /** Validate proposed node state inside the same transaction that writes it. */
    public static function validate(array $proposed): void
    {
        $changed = array_filter($proposed, static function (Server $node) {
            if (!$node->exists || $node->isDirty(['enabled', 'machine_id', 'port', 'server_port', 'relay_port', 'type'])) {
                return true;
            }
            return self::transport($node) !== self::transport($node, $node->getOriginal('protocol_settings') ?? []);
        });

        foreach ($changed as $node) {
            if (!$node->exists || $node->enabled || $node->isDirty(['port', 'server_port', 'relay_port', 'machine_id'])) {
                IdentityRelayLinks::validateConnectPort($node);
                if ($node->relay_port !== null && (int) $node->relay_port === (int) $node->server_port
                    && in_array('TCP', self::transport($node), true)) {
                    RouteExit::reject('relay_port', '转发端口不能与节点服务端口重叠');
                }
                if (filter_var($node->server_port, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 65535]]) === false) {
                    RouteExit::reject('server_port', '服务端口必须是 1 到 65535 的整数');
                }
            }
        }
        $active = array_filter($changed, fn (Server $node) => $node->enabled && $node->machine_id);
        $machines = array_values(array_unique(array_map(fn (Server $node) => (int) $node->machine_id, $active)));
        if (!$machines) {
            return;
        }

        // Serialize changes to an individual machine, including its first active listener.
        ServerMachine::query()->whereKey($machines)->orderBy('id')->lockForUpdate()->get();
        $ids = array_values(array_filter(array_map(fn (Server $node) => $node->id, $proposed)));
        $peers = Server::query()->whereIn('machine_id', $machines)->where('enabled', true)
            ->whereNotIn('id', $ids)->orderBy('id')->lockForUpdate()->get()->all();
        $peers = array_merge($peers, $proposed);
        foreach ($active as $node) {
            foreach ($peers as $peer) {
                if ($node === $peer || ($node->exists && $node->id === $peer->id)
                    || !$peer->enabled || (int) $peer->machine_id !== (int) $node->machine_id) {
                    continue;
                }
                foreach (self::listeners($node) as [$transport, $port, $field]) {
                    foreach (self::listeners($peer) as [$otherTransport, $otherPort]) {
                        if ($transport === $otherTransport && $port === $otherPort) {
                            RouteExit::reject($field, "此主机的 {$transport} 端口 {$port} 已由节点「{$peer->name}」使用");
                        }
                    }
                }
            }
        }
    }

    private static function transport(Server $node, ?array $settings = null): array
    {
        $settings ??= $node->protocol_settings ?? [];
        return match ($node->type) {
            Server::TYPE_HYSTERIA, Server::TYPE_TUIC => ['UDP'],
            Server::TYPE_MIERU => [strtoupper((string) data_get($settings, 'transport', 'TCP'))],
            Server::TYPE_SHADOWSOCKS, Server::TYPE_SOCKS => ['TCP', 'UDP'],
            Server::TYPE_VLESS, Server::TYPE_VMESS, Server::TYPE_TROJAN => in_array(
                strtolower((string) data_get($settings, 'network', 'tcp')),
                ['kcp', 'mkcp'],
                true
            ) ? ['UDP'] : ['TCP'],
            default => ['TCP'],
        };
    }

    private static function listeners(Server $node): array
    {
        $listeners = array_map(
            fn (string $transport) => [$transport, (int) $node->server_port, 'server_port'],
            self::transport($node),
        );
        if ($node->relay_port !== null) {
            $listeners[] = ['TCP', (int) $node->relay_port, 'relay_port'];
        }
        return $listeners;
    }
}

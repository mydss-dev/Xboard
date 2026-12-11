<?php

namespace App\Services;

use App\Models\Server;
use App\Models\ServerRoute;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

final class RouteExit
{
    public const ACTION = 'proxy_node';

    public static function build(?Server $exit, int $userId): array
    {
        if (!$exit || !$exit->enabled || $exit->type !== Server::TYPE_VLESS) {
            self::reject('exit_node_id', '请选择已启用的 VLESS 出口节点');
        }
        if (ServerRoute::whereIn('id', $exit->route_ids ?? [])->where('action', self::ACTION)->exists()) {
            self::reject('exit_node_id', '出口节点不能再引用转发到节点的规则，以免形成循环');
        }
        $config = $exit->protocol_settings;
        $network = data_get($config, 'network');
        $tlsMode = (int) data_get($config, 'tls');
        if (!in_array($network, [null, '', 'tcp'], true)
            || !in_array($tlsMode, [0, 1, 2], true)
            || data_get($config, 'encryption.enabled')
            || data_get($config, 'tls_settings.ech.enabled')) {
            self::reject('exit_node_id', '快捷出口仅支持普通 TCP / TLS / Reality 的 VLESS；不能忽略出口的传输或加密配置');
        }
        $host = trim((string) $exit->host, "[] \t\n\r");
        $port = filter_var($exit->port, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 65535]]);
        if (!$port || (!filter_var($host, FILTER_VALIDATE_IP) && !filter_var($host, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME))) {
            self::reject('exit_node_id', '出口节点需要有效的连接地址和固定端口');
        }

        $account = ServerService::getAvailableUsers($exit, $userId)->firstWhere('id', $userId);
        if (!$account || !Str::isUuid((string) data_get($account, 'uuid'))) {
            self::reject('exit_user_id', '专用出口账号没有该节点的有效使用权限');
        }

        $settings = ['server' => $host, 'server_port' => $port, 'uuid' => data_get($account, 'uuid')];
        if ($flow = data_get($config, 'flow')) {
            $settings['flow'] = $flow;
        }
        if ($tlsMode === 1) {
            $settings['tls'] = [
                'enabled' => true,
                'server_name' => data_get($config, 'tls_settings.server_name') ?: $host,
            ];
        }
        if ($tlsMode === 2) {
            $sni = data_get($config, 'reality_settings.server_name');
            $key = data_get($config, 'reality_settings.public_key');
            if (!$sni || !$key) {
                self::reject('exit_node_id', 'Reality 出口缺少服务名或客户端公钥');
            }
            $settings['tls'] = [
                'enabled' => true,
                'server_name' => $sni,
                'utls' => ['enabled' => true, 'fingerprint' => data_get($config, 'utls.fingerprint') ?: 'chrome'],
                'reality' => [
                    'enabled' => true,
                    'public_key' => $key,
                    'short_id' => data_get($config, 'reality_settings.short_id') ?? '',
                ],
            ];
        }

        return [
            'tag' => 'xboard-exit-' . $exit->id . '-' . $userId,
            'protocol' => 'vless',
            'settings' => $settings,
        ];
    }

    public static function validateNodeAssignment(Server $node, array $routeIds): void
    {
        $managedRoutes = ServerRoute::query()
            ->whereIn('id', $routeIds)
            ->where('action', self::ACTION)
            ->get(['id', 'exit_node_id']);
        if ($managedRoutes->isEmpty() || !$node->exists) {
            return;
        }
        if ($managedRoutes->contains('exit_node_id', $node->id)
            || ServerRoute::where('action', self::ACTION)->where('exit_node_id', $node->id)->exists()) {
            self::reject('route_ids', '出口节点不能引用转发到节点的规则');
        }
    }

    public static function reject(string $field, string $message): never
    {
        throw ValidationException::withMessages([$field => $message]);
    }
}

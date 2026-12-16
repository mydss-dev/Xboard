<?php

namespace App\Http\Controllers\V2\Admin\Server;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\Admin\ServerSave;
use App\Models\Server;
use App\Models\ServerGroup;
use App\Services\ServerService;
use App\Services\RouteExit;
use App\Services\IdentityRelayLinks;
use App\Services\NodeSyncService;
use App\Services\NodeListenerPorts;
use App\Models\ServerRoute;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;

class ManageController extends Controller
{
    public function getNodes(Request $request)
    {
        $servers = ServerService::getAllServers()->map(function ($item) {
            $item['groups'] = ServerGroup::whereIn('id', $item['group_ids'] ?? [])->get(['name', 'id']);
            $item['parent'] = $item->parent;
            return $item;
        });
        return $this->success($servers);
    }

    public function sort(Request $request)
    {
        ini_set('post_max_size', '1m');
        $params = $request->validate([
            '*.id' => 'numeric',
            '*.order' => 'numeric'
        ]);

        try {
            DB::beginTransaction();
            collect($params)->each(function ($item) {
                if (isset($item['id']) && isset($item['order'])) {
                    Server::where('id', $item['id'])->update(['sort' => $item['order']]);
                }
            });
            DB::commit();
        } catch (\Exception $e) {
            DB::rollBack();
            Log::error($e);
            return $this->fail([500, '保存失败']);

        }
        return $this->success(true);
    }

    public function save(ServerSave $request)
    {
        $params = $request->validated();
        $id = $request->input('id');
        try {
            return DB::transaction(function () use ($params, $id) {
                $server = $id ? Server::query()->lockForUpdate()->find($id) : new Server();
                if (!$server) {
                    return $this->fail([400202, '服务器不存在']);
                }

                if ($id) {
                    RouteExit::validateNodeAssignment($server, $params['route_ids'] ?? $server->route_ids ?? []);
                }
                $server->fill($params);
                if (!$id && $server->enabled === null) {
                    $server->enabled = true; // Match the database default before checking listeners.
                }
                if (!$id || $server->isDirty(['route_ids', 'machine_id', 'enabled'])) {
                    IdentityRelayLinks::validateAssignment($server, $server->route_ids ?? []);
                }
                $this->validateVlessOptions($server);
                NodeListenerPorts::validate([$server]);
                $relayChanged = $id && $server->isDirty('relay_port');
                $server->save();
                if ($relayChanged) {
                    DB::afterCommit(function () use ($server) {
                        foreach (IdentityRelayLinks::configuredSources((int) $server->id) as $source) {
                            NodeSyncService::notifyConfigUpdated($source);
                        }
                    });
                }
                return $this->success(true);
            }, 3);
        } catch (ValidationException $e) {
            throw $e;
        } catch (\Exception $e) {
            Log::error($e);
            return $this->fail([500, $id ? '保存失败' : '创建失败']);
        }
    }

    public function update(Request $request)
    {
        if (in_array($request->input('machine_id'), [0, '0'], true)) {
            $request->merge(['machine_id' => null]);
        }
        $params = $request->validate([
            'id' => 'required|integer',
            'show' => 'nullable|integer',
            'machine_id' => 'nullable|integer|exists:v2_server_machine,id',
            'enabled' => 'nullable|boolean',
        ]);

        return DB::transaction(function () use ($params) {
            $server = Server::query()->lockForUpdate()->find($params['id']);
            if (!$server) {
                return $this->fail([400202, '服务器不存在']);
            }
            if (array_key_exists('show', $params)) {
                $server->show = (int) $params['show'];
            }
            if (array_key_exists('machine_id', $params)) {
                $server->machine_id = $params['machine_id'] ?: null;
            }
            if (array_key_exists('enabled', $params)) {
                $server->enabled = (bool) $params['enabled'];
            }
            $this->validateNodeStateChanges([$server]);
            return $server->save() ? $this->success(true) : $this->fail([500, '保存失败']);
        }, 3);
    }

    private function validateNodeStateChanges(array $servers): void
    {
        foreach ($servers as $server) {
            if ($server->isDirty(['machine_id', 'enabled'])) {
                IdentityRelayLinks::validateAssignment($server, $server->route_ids ?? []);
            }
            $this->validateVlessOptions($server);
        }
        NodeListenerPorts::validate($servers);
    }

    private function validateVlessOptions(Server $node): void
    {
        if ($node->type !== Server::TYPE_VLESS) {
            return;
        }
        $settings = $node->protocol_settings ?? [];
        $prior = $node->getOriginal('protocol_settings') ?? [];
        $changing = !$node->exists || $node->isDirty('type') || ($node->enabled && $node->isDirty('enabled'));
        foreach (['flow', 'network', 'tls', 'encryption'] as $field) {
            $changing = $changing || data_get($settings, $field) !== data_get($prior, $field);
        }
        if (!$changing) {
            return;
        }
        $encrypted = (bool) data_get($settings, 'encryption.enabled');
        if ($encrypted && (blank(data_get($settings, 'encryption.encryption')) || blank(data_get($settings, 'encryption.decryption')))) {
            RouteExit::reject('protocol_settings.encryption', '开启 VLESS 加密需要同时填写客户端加密参数和服务端解密参数');
        }
        if (!$encrypted && data_get($settings, 'flow') === 'xtls-rprx-vision' &&
            data_get($settings, 'network') === 'tcp' && (int) data_get($settings, 'tls') === 0) {
            RouteExit::reject('protocol_settings.flow', 'TCP 上使用 xtls-rprx-vision 需要 TLS、Reality 或 VLESS 加密');
        }
    }

    /**
     * 删除
     * @param \Illuminate\Http\Request $request
     * @return \Illuminate\Http\JsonResponse
     */
    public function drop(Request $request)
    {
        $request->validate([
            'id' => 'required|integer',
        ]);
        $server = Server::find($request->id);
        if (!$server) {
            return $this->fail([400202, '服务器不存在']);
        }
        if (ServerRoute::where('exit_node_id', $server->id)->exists()) {
            RouteExit::reject('id', '节点仍被用作路由出口，请先修改相关路由');
        }
        if ($server->delete() === false) {
            return $this->fail([500, '删除失败']);
        }

        return $this->success(true);
    }

    /**
     * 批量删除节点
     * @param \Illuminate\Http\Request $request
     * @return \Illuminate\Http\JsonResponse
     */
    public function batchDelete(Request $request)
    {
        $request->validate([
            'ids' => 'required|array',
            'ids.*' => 'integer',
        ]);

        $ids = $request->input('ids');
        if (empty($ids)) {
            return $this->fail([400, '请选择要删除的节点']);
        }

        try {
            DB::transaction(function () use ($ids) {
                $servers = Server::query()->whereIn('id', $ids)->orderBy('id')->lockForUpdate()->get();
                if ($servers->count() !== count(array_unique($ids))) {
                    RouteExit::reject('ids', '有节点已不存在，请刷新后重试');
                }
                if (ServerRoute::whereIn('exit_node_id', $ids)->exists()) {
                    RouteExit::reject('ids', '所选节点仍被用作路由出口，请先修改相关路由');
                }
                foreach ($servers as $server) {
                    // Use model deletion so machine discovery is notified after commit.
                    if (!$server->delete()) {
                        throw new ApiException('批量删除失败');
                    }
                }
            }, 3);
            return $this->success(true);
        } catch (ValidationException $e) {
            throw $e;
        } catch (\Exception $e) {
            Log::error($e);
            return $this->fail([500, '批量删除失败']);
        }
    }

    /**
     * 重置节点流量
     * @param \Illuminate\Http\Request $request
     * @return \Illuminate\Http\JsonResponse
     */
    public function resetTraffic(Request $request)
    {
        $request->validate([
            'id' => 'required|integer',
        ]);

        $server = Server::find($request->id);
        if (!$server) {
            return $this->fail([400202, '服务器不存在']);
        }

        try {
            $server->u = 0;
            $server->d = 0;
            $server->save();
            
            Log::info("Server {$server->id} ({$server->name}) traffic reset by admin");
            return $this->success(true);
        } catch (\Exception $e) {
            Log::error($e);
            return $this->fail([500, '重置失败']);
        }
    }

    /**
     * 批量重置节点流量
     * @param \Illuminate\Http\Request $request
     * @return \Illuminate\Http\JsonResponse
     */
    public function batchResetTraffic(Request $request)
    {
        $request->validate([
            'ids' => 'required|array',
            'ids.*' => 'integer',
        ]);

        $ids = $request->input('ids');
        if (empty($ids)) {
            return $this->fail([400, '请选择要重置的节点']);
        }

        try {
            Server::whereIn('id', $ids)->update([
                'u' => 0,
                'd' => 0,
            ]);
            
            Log::info("Servers " . implode(',', $ids) . " traffic reset by admin");
            return $this->success(true);
        } catch (\Exception $e) {
            Log::error($e);
            return $this->fail([500, '批量重置失败']);
        }
    }

    /**
     * 批量更新节点属性（show等）
     */
    public function batchUpdate(Request $request)
    {
        if (in_array($request->input('machine_id'), [0, '0'], true)) {
            $request->merge(['machine_id' => null]);
        }
        $params = $request->validate([
            'ids' => 'required|array',
            'ids.*' => 'integer',
            'show' => 'nullable|integer|in:0,1',
            'enabled' => 'nullable|boolean',
            'machine_id' => 'nullable|integer|exists:v2_server_machine,id',
        ]);

        $ids = $params['ids'];
        if (empty($ids)) {
            return $this->fail([400, '请选择要更新的节点']);
        }

        $update = [];
        if (array_key_exists('show', $params) && $params['show'] !== null) {
            $update['show'] = (int) $params['show'];
        }
        if (array_key_exists('enabled', $params) && $params['enabled'] !== null) {
            $update['enabled'] = (bool) $params['enabled'];
        }
        if (array_key_exists('machine_id', $params)) {
            $update['machine_id'] = $params['machine_id'] ?: null;
        }

        if (empty($update)) {
            return $this->fail([400, '没有可更新的字段']);
        }

        try {
            DB::transaction(function () use ($ids, $update) {
                $servers = Server::query()->whereIn('id', $ids)->orderBy('id')->lockForUpdate()->get();
                if ($servers->count() !== count(array_unique($ids))) {
                    RouteExit::reject('ids', '有节点已不存在，请刷新后重试');
                }
                foreach ($servers as $server) {
                    $server->fill($update);
                }
                $this->validateNodeStateChanges($servers->all());
                foreach ($servers as $server) {
                    $server->save();
                }
            }, 3);
            return $this->success(true);
        } catch (ValidationException $e) {
            throw $e;
        } catch (\Exception $e) {
            Log::error($e);
            return $this->fail([500, '批量更新失败']);
        }
    }

    /**
     * 复制节点
     * @param \Illuminate\Http\Request $request
     * @return \Illuminate\Http\JsonResponse
     */
    public function copy(Request $request)
    {
        $server = Server::find($request->input('id'));
        if (!$server) {
            return $this->fail([400202, '服务器不存在']);
        }

        $copiedServer = $server->replicate();
        $copiedServer->show = 0;
        $copiedServer->enabled = false;
        $copiedServer->code = null;
        $copiedServer->u = 0;
        $copiedServer->d = 0;
        $copiedServer->save();

        return $this->success(true);
    }

    /**
     * Generate ECH (Encrypted Client Hello) key pair.
     * Returns PEM-encoded ECH key (server-side) and ECH config (client-side).
     */
    public function generateEchKey(Request $request)
    {
        $publicName = $request->input('public_name', 'ech.example.com');
        if (strlen($publicName) < 1 || strlen($publicName) > 253) {
            throw new ApiException('public_name must be a valid domain (1-253 bytes)');
        }

        // Generate X25519 key pair
        $privateKey = random_bytes(32);
        $publicKey = sodium_crypto_scalarmult_base($privateKey);

        $configId = random_int(0, 255);

        // Build ECHConfigContents (draft-ietf-tls-esni-18)
        $contents = '';
        $contents .= pack('C', $configId);                // config_id
        $contents .= pack('n', 0x0020);                   // kem_id: DHKEM(X25519)
        $contents .= pack('n', 32) . $publicKey;          // public_key (length-prefixed)
        // cipher_suites: 2 suites × 4 bytes = 8 bytes
        $contents .= pack('n', 8);                        // cipher_suites byte length
        $contents .= pack('nn', 0x0001, 0x0001);          // HKDF-SHA256 + AES-128-GCM
        $contents .= pack('nn', 0x0001, 0x0003);          // HKDF-SHA256 + ChaCha20Poly1305
        $contents .= pack('C', 0);                        // max_name_length
        $contents .= pack('C', strlen($publicName)) . $publicName;
        $contents .= pack('n', 0);                        // extensions: empty

        // ECHConfig = version(2) + length(2) + contents
        $echConfig = pack('n', 0xfe0d) . pack('n', strlen($contents)) . $contents;

        // ECHConfigList = total_length(2) + configs
        $echConfigList = pack('n', strlen($echConfig)) . $echConfig;

        // ECH Keys = private_key_len(2) + key(32) + config_len(2) + config
        $echKeysPayload = pack('n', 32) . $privateKey . pack('n', strlen($echConfig)) . $echConfig;

        $keyPem = "-----BEGIN ECH KEYS-----\n"
            . chunk_split(base64_encode($echKeysPayload), 64, "\n")
            . "-----END ECH KEYS-----";

        $configPem = "-----BEGIN ECH CONFIGS-----\n"
            . chunk_split(base64_encode($echConfigList), 64, "\n")
            . "-----END ECH CONFIGS-----";

        return $this->success([
            'key' => $keyPem,
            'config' => $configPem,
        ]);
    }
}

<?php

namespace App\Http\Controllers\V2\Admin\Server;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Server;
use App\Models\ServerMachine;
use App\Models\ServerMachineLoadHistory;
use App\Services\MachineUpgrade;
use App\Services\NodeSyncService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class MachineController extends Controller
{
    /**
     * 获取机器列表（附带关联节点摘要）
     */
    public function fetch(Request $request)
    {
        $machines = ServerMachine::with(['servers' => fn ($query) => $query
            ->select('id', 'machine_id', 'name')->orderBy('sort')->orderBy('id')])
            ->orderBy('id')
            ->get()
            ->map(function (ServerMachine $machine) {
                return [
                    'id' => $machine->id,
                    'name' => $machine->name,
                    'notes' => $machine->notes,
                    'is_active' => $machine->is_active,
                    'last_seen_at' => $machine->last_seen_at,
                    'load_status' => $machine->load_status,
                    'servers_count' => $machine->servers->count(),
                    'linked_nodes' => $machine->servers->map(fn (Server $server) => [
                        'id' => $server->id,
                        'name' => $server->name,
                    ])->values()->all(),
                    'version' => $machine->agent_version,
                    'upgrade_capable' => (bool) $machine->upgrade_capable,
                    'upgrade' => MachineUpgrade::forList($machine),
                    'created_at' => $machine->created_at,
                    'updated_at' => $machine->updated_at,
                ];
            });

        return $this->success($machines);
    }

    public function latestRelease()
    {
        return $this->success(['version' => MachineUpgrade::latest()]);
    }

    public function upgrade(Request $request)
    {
        $params = $request->validate([
            'id' => 'required|integer|exists:v2_server_machine,id',
            'version' => 'required|string|max:32',
        ]);

        return $this->success(MachineUpgrade::queue((int) $params['id'], $params['version']));
    }

    /**
     * 创建 / 更新机器
     */
    public function save(Request $request)
    {
        $params = $request->validate([
            'id' => 'nullable|integer|exists:v2_server_machine,id',
            'name' => 'required|string|max:255',
            'notes' => 'nullable|string',
            'is_active' => 'nullable|boolean',
        ]);

        if (!empty($params['id'])) {
            $machine = ServerMachine::find($params['id']);
            $update = ['name' => $params['name']];
            if (array_key_exists('notes', $params)) {
                $update['notes'] = $params['notes'];
            }
            if (array_key_exists('is_active', $params)) {
                $update['is_active'] = $params['is_active'];
            }
            $machine->update($update);
            return $this->success(true);
        }

        $machine = ServerMachine::create([
            'name' => $params['name'],
            'notes' => $params['notes'] ?? null,
            'is_active' => $params['is_active'] ?? true,
            'token' => ServerMachine::generateToken(),
        ]);

        return $this->success([
            'id' => $machine->id,
            'token' => $machine->token,
            'install_command' => $this->buildInstallCommand($request, $machine),
        ]);
    }

    /**
     * 重置机器 Token
     */
    public function resetToken(Request $request)
    {
        $params = $request->validate([
            'id' => 'required|integer|exists:v2_server_machine,id',
        ]);

        $machine = ServerMachine::find($params['id']);
        $token = ServerMachine::generateToken();
        $machine->update(['token' => $token]);

        return $this->success(['token' => $token]);
    }

    /**
     * 获取机器 Token（仅展示一次，用于首次配置）
     */
    public function getToken(Request $request)
    {
        $params = $request->validate([
            'id' => 'required|integer|exists:v2_server_machine,id',
        ]);

        $machine = ServerMachine::find($params['id']);

        return $this->success(['token' => $machine->token]);
    }

    /**
     * 获取机器模式一键安装命令
     */
    public function installCommand(Request $request)
    {
        $params = $request->validate([
            'id' => 'required|integer|exists:v2_server_machine,id',
        ]);

        $machine = ServerMachine::find($params['id']);

        return $this->success([
            'command' => $this->buildInstallCommand($request, $machine),
        ]);
    }

    /**
     * 删除机器（自动解除关联节点）
     */
    public function drop(Request $request)
    {
        $params = $request->validate([
            'id' => 'required|integer|exists:v2_server_machine,id',
        ]);

        DB::transaction(function () use ($params) {
            $machine = ServerMachine::query()->lockForUpdate()->find($params['id']);
            if (!$machine) {
                throw new ApiException('主机不存在');
            }

            Server::where('machine_id', $machine->id)->update(['machine_id' => null]);
            if (!$machine->delete()) {
                throw new ApiException('删除主机失败，未解除节点关联');
            }

            $machineId = $machine->id;
            DB::afterCommit(fn () => NodeSyncService::notifyMachineNodesChanged($machineId));
        });

        return $this->success(true);
    }

    /**
     * 获取机器下的节点列表
     */
    public function nodes(Request $request)
    {
        $params = $request->validate([
            'machine_id' => 'required|integer|exists:v2_server_machine,id',
        ]);

        $nodes = Server::where('machine_id', $params['machine_id'])
            ->orderBy('sort')
            ->get(['id', 'name', 'type', 'host', 'port', 'show', 'enabled', 'sort']);

        return $this->success($nodes);
    }

    /**
     * 获取机器负载历史
     */
    public function history(Request $request)
    {
        $params = $request->validate([
            'machine_id' => 'required|integer|exists:v2_server_machine,id',
            'limit' => 'nullable|integer|min:10|max:1440',
            'range_hours' => 'nullable|integer|min:1|max:24',
        ]);

        $query = ServerMachineLoadHistory::query()
            ->where('machine_id', $params['machine_id']);

        if (!empty($params['range_hours'])) {
            $query->where('recorded_at', '>=', now()->subHours((int) $params['range_hours'])->timestamp);
        }

        $limit = (int) ($params['limit'] ?? 60);

        $history = $query
            ->orderByDesc('recorded_at')
            ->limit($limit)
            ->get([
                'cpu',
                'mem_total',
                'mem_used',
                'disk_total',
                'disk_used',
                'net_in_speed',
                'net_out_speed',
                'recorded_at',
            ])
            ->reverse()
            ->values();

        return $this->success($history);
    }

    private function buildInstallCommand(Request $request, ServerMachine $machine): string
    {
        $panelUrl = rtrim((string) (admin_setting('app_url') ?: $request->getSchemeAndHttpHost()), '/');
        // Resolve once at execution time so the script and both binaries use the same release.
        return sprintf(
            <<<'COMMAND'
(
    set -e
    release_base='https://github.com/mydss-dev/Xboard-Node/releases'
    if ! release_url=$(curl -fsSL --proto '=https' --proto-redir '=https' --connect-timeout 10 --max-time 30 -o /dev/null -w '%%{url_effective}' "$release_base/latest"); then
        echo 'Could not resolve the latest XBoard-Node release.' >&2
        exit 1
    fi
    case "$release_url" in
        "$release_base/tag/"*) version=${release_url#"$release_base/tag/"} ;;
        *) echo 'Unexpected XBoard-Node release URL.' >&2; exit 1 ;;
    esac
    if ! printf '%%s\n' "$version" | LC_ALL=C grep -Eq '^v[0-9]+\.[0-9]+(\.[0-9]+([+-][0-9A-Za-z][0-9A-Za-z.+-]*)?|-mydss\.[0-9]+)$'; then
        echo 'Invalid XBoard-Node release version.' >&2
        exit 1
    fi
    installer=$(mktemp)
    trap 'rm -f "$installer"' EXIT
    curl -fsSL --proto '=https' --proto-redir '=https' --connect-timeout 10 --max-time 60 "$release_base/download/$version/install.sh" -o "$installer"
    if [ "$(id -u)" = 0 ]; then set -- bash; else set -- sudo bash; fi
    "$@" "$installer" --version "$version" --mode machine --panel %s --token %s --machine-id %d
)
COMMAND,
            escapeshellarg($panelUrl),
            escapeshellarg($machine->token),
            $machine->id,
        );
    }
}

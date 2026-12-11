<?php

namespace App\Http\Controllers\V2\Admin\Server;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Server;
use App\Models\ServerRoute;
use App\Services\RouteExit;
use App\Services\IdentityRelayLinks;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

class RouteController extends Controller
{
    public function fetch(Request $request)
    {
        $routes = ServerRoute::get();
        // Keep the node binding as the only writable source of truth.
        $checks = [];
        foreach (Server::get(['id', 'route_ids']) as $node) {
            foreach (array_unique($node->route_ids ?? []) as $routeId) {
                $checks[(int) $routeId][] = (int) $node->id;
            }
        }

        foreach ($routes as $route) {
            if ($route->action !== IdentityRelayLinks::ACTION) {
                continue;
            }
            $sources = $checks[(int) $route->id] ?? [];
            $status = [];
            foreach ($sources as $source) {
                $observation = IdentityRelayLinks::routeLinkCheck($source, (int) $route->exit_node_id);
                if ($observation !== null) {
                    $status[$source] = $observation;
                }
            }
            $route->setAttribute('relay_link_checks', (object) $status);
        }
        return ['data' => $routes];
    }

    public function relayExits()
    {
        return ['data' => Server::whereIn('id', IdentityRelayLinks::configuredExits())
            ->where('enabled', true)->get(['id', 'name', 'machine_id', 'enabled', 'type', 'relay_port'])
            ->filter(fn (Server $node) => IdentityRelayLinks::readyExit($node))->map->only(['id', 'name'])->values()];
    }

    public function save(Request $request)
    {
        $params = $request->validate([
            'remarks' => 'required',
            'match' => 'required|array',
            'match.*' => 'string',
            'action' => 'required|in:block,direct,dns,proxy,proxy_node,proxy_relay',
            'action_value' => 'nullable|string|required_if:action,dns,proxy',
            'exit_node_id' => 'nullable|integer|min:1|required_if:action,proxy_node,proxy_relay',
            'exit_user_id' => 'nullable|integer|min:1|required_if:action,proxy_node',
        ], [
            'remarks.required' => '备注不能为空',
            'match.required' => '匹配值不能为空',
            'action.required' => '动作类型不能为空',
            'action.in' => '动作类型参数有误'
        ]);
        $params['match'] = array_values(array_filter($params['match'], fn ($value) => trim($value) !== ''));
        if (!$params['match']) {
            RouteExit::reject('match', '至少需要一条非空匹配规则');
        }
        if ($params['action'] === RouteExit::ACTION) {
            $exit = Server::find($params['exit_node_id']);
            RouteExit::build($exit, (int) $params['exit_user_id']);
            if ($request->input('id')) {
                $currentId = (int) $request->input('id');
                $sourceIds = Server::get(['id', 'route_ids'])
                    ->filter(fn ($node) => in_array($currentId, $node->route_ids ?? []))
                    ->pluck('id');
                if ($sourceIds->contains($exit->id)
                    || ServerRoute::where('action', RouteExit::ACTION)->whereIn('exit_node_id', $sourceIds)->exists()) {
                    RouteExit::reject('exit_node_id', '这条规则已被出口节点引用，请先解除冲突');
                }
            }
            $params['action_value'] = null;
        } elseif ($params['action'] === IdentityRelayLinks::ACTION) {
            $exit = Server::find($params['exit_node_id']);
            if (!IdentityRelayLinks::readyExit($exit)
                || !in_array((int) $exit->id, IdentityRelayLinks::configuredExits(), true)) {
                RouteExit::reject('exit_node_id', '请选择已配置受信链路的出口节点');
            }
            if ($request->input('id')) {
                $routeId = (int) $request->input('id');
                foreach (Server::whereNotNull('route_ids')->cursor() as $source) {
                    if (in_array($routeId, $source->route_ids ?? []) && !IdentityRelayLinks::mayForward($source, $exit)) {
                        RouteExit::reject('exit_node_id', '已有入口节点未获此出口的信任');
                    }
                }
            }
            $params['exit_user_id'] = null;
            $params['action_value'] = null;
        } else {
            $params['exit_node_id'] = null;
            $params['exit_user_id'] = null;
        }
        if ($request->input('id')) {
            try {
                $route = ServerRoute::find($request->input('id'));
                $route->update($params);
                return $this->success(true);
            } catch (\Exception $e) {
                Log::error($e);
                return $this->fail([500,'保存失败']);
            }
        }
        try{
            ServerRoute::create($params);
            return $this->success(true);
        }catch(\Exception $e){
            Log::error($e);
            return $this->fail([500,'创建失败']);
        }
    }

    public function drop(Request $request)
    {
        $route = ServerRoute::find($request->input('id'));
        if (!$route) throw new ApiException('路由不存在');
        $linked = Server::query()->select(['id', 'name', 'route_ids'])
            ->whereNotNull('route_ids')->cursor()
            ->first(fn ($node) => in_array((int) $route->id, $node->route_ids ?? []));
        if ($linked) {
            throw new ApiException('规则仍被节点「' . $linked->name . '」引用，请先解除关联');
        }
        if (!$route->delete()) throw new ApiException('删除失败');
        return [
            'data' => true
        ];
    }
}

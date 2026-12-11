<?php

namespace App\Http\Controllers\V2\Server;

use App\Http\Controllers\Controller;
use App\Services\ServerService;
use App\Services\IdentityRelayLinks;
use App\Services\IdentityRelayUsage;
use App\WebSocket\NodeWorker;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Cache;

class ServerController extends Controller
{
    /**
     * server handshake api
     */
    public function handshake(Request $request): JsonResponse
    {
        $websocket = ['enabled' => false];

        if ((bool) admin_setting('server_ws_enable', 1) && Cache::has(NodeWorker::HEARTBEAT_CACHE_KEY)) {
            $customUrl = trim((string) admin_setting('server_ws_url', ''));

            if ($customUrl !== '') {
                $wsUrl = rtrim($customUrl, '/');
            } else {
                $wsScheme = $request->isSecure() ? 'wss' : 'ws';
                $wsUrl = "{$wsScheme}://{$request->getHttpHost()}/ws";
            }

            $websocket = [
                'enabled' => true,
                'ws_url' => $wsUrl,
            ];
        }

        return response()->json([
            'websocket' => $websocket
        ]);
    }

    /**
     * node report api - merge traffic + alive + status + metrics
     */
    public function report(Request $request): JsonResponse
    {
        $node = $request->attributes->get('node_info');

        ServerService::touchNode($node);

        $traffic = $request->input('traffic');
        if (is_array($traffic) && !empty($traffic)) {
            ServerService::processTraffic($node, $traffic);
        }

        $alive = $request->input('alive');
        if (is_array($alive) && !empty($alive)) {
            ServerService::processAlive($node->id, $alive);
        }

        $online = $request->input('online');
        if (is_array($online) && !empty($online)) {
            ServerService::processOnline($node, $online);
        }

        $status = $request->input('status');
        if (is_array($status) && !empty($status)) {
            ServerService::processStatus($node, $status);
        }

        $metrics = $request->input('metrics');
        if (is_array($metrics) && !empty($metrics)) {
            ServerService::updateMetrics(
                $node,
                $metrics,
                preserveRelayReadiness: !$request->attributes->get('machine_info')
            );
        }

        return response()->json(['data' => true]);
    }

    public function relayUsers(Request $request): JsonResponse
    {
        $node = $this->relayExit($request);
        return response()->json(['sources' => (object) IdentityRelayLinks::eligibleRelayUsers($node)]);
    }

    private function relayExit(Request $request): \App\Models\Server
    {
        $node = $request->attributes->get('node_info');
        abort_unless(
            $request->attributes->get('machine_info')
            && $node
            && in_array((int) $node->id, IdentityRelayLinks::configuredExits(), true),
            403,
            'This machine is not a configured identity relay exit'
        );
        return $node;
    }

    public function relayUsage(Request $request): JsonResponse
    {
        $node = $this->relayExit($request);

        $input = $request->validate([
            'session_id' => 'required|uuid',
            'up' => 'required|integer|min:0|max:9007199254740991',
            'down' => 'required|integer|min:0|max:9007199254740991',
        ]);

        IdentityRelayUsage::record($node, $input['session_id'], (int) $input['up'], (int) $input['down']);

        return response()->json(['data' => true]);
    }
}

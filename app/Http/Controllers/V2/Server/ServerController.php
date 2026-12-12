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

    public function relayProfile(Request $request): JsonResponse
    {
        $node = $request->attributes->get('node_info');
        abort_unless($request->attributes->get('machine_info') && $node, 403);
        return response()->json(['profile' => IdentityRelayLinks::profile($node)]);
    }

    public function relayCertificate(Request $request): JsonResponse
    {
        $node = $request->attributes->get('node_info');
        $machine = $request->attributes->get('machine_info');
        abort_unless($machine && $node && IdentityRelayLinks::isConfiguredParticipant((int) $node->id),
            403, 'This machine is not a configured relay participant');
        $input = $request->validate(['csr' => 'required|string|max:4096']);

        return response()->json(\App\Services\IdentityRelayCertificates::issue($node, (int) $machine->id, $input['csr']));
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
            && IdentityRelayLinks::isConfiguredExit($node),
            403,
            'This machine is not a configured identity relay exit'
        );
        return $node;
    }

    public function relayUserUsage(Request $request): JsonResponse
    {
        $node = $this->relayExit($request);
        $input = $request->validate([
            'session_id' => 'required|uuid',
            'users' => 'required|array|min:1|max:200',
            'users.*' => 'required|array|size:2',
            'users.*.0' => 'required|integer|min:0|max:9007199254740991',
            'users.*.1' => 'required|integer|min:0|max:9007199254740991',
        ]);

        $samples = [];
        foreach ($input['users'] as $uid => $pair) {
            $id = filter_var($uid, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
            abort_if($id === false || (string) $id !== (string) $uid || !array_is_list($pair), 422, 'Invalid relay traffic subscriber or sample');
            $samples[$id] = [(int) $pair[0], (int) $pair[1]];
        }
        IdentityRelayUsage::recordUsers($node, $input['session_id'], $samples);

        return response()->json(['data' => true]);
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

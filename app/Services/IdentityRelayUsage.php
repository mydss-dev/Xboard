<?php

namespace App\Services;

use App\Jobs\StatServerJob;
use App\Jobs\StatUserJob;
use App\Jobs\TrafficFetchJob;
use App\Models\User;
use App\Models\Server;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class IdentityRelayUsage
{
    /** @param array<int, array{0:int,1:int}> $samples */
    public static function recordUsers(Server $node, string $sessionId, array $samples): void
    {
        // Keep a stable lock order across retries and concurrent reports.
        ksort($samples, SORT_NUMERIC);
        $sessionId = Str::lower($sessionId);
        DB::transaction(function () use ($node, $sessionId, $samples) {
            $delta = [];
            foreach ($samples as $uid => [$up, $down]) {
                $key = ['node_id' => $node->id, 'session_id' => $sessionId, 'user_id' => $uid];
                $table = DB::table('identity_relay_user_usage');
                $table->insertOrIgnore($key);
                $row = $table->where($key)->lockForUpdate()->first();
                $u = max((int) $row->u, $up);
                $d = max((int) $row->d, $down);
                if ($u === (int) $row->u && $d === (int) $row->d) {
                    continue;
                }
                $delta[$uid] = [$u - (int) $row->u, $d - (int) $row->d];
                DB::table('identity_relay_user_usage')->where($key)->update(['u' => $u, 'd' => $d]);
            }
            if ($delta === []) {
                return;
            }

            $server = $node->toArray();
            $server['rate'] = $node->getCurrentRate();
            $live = User::whereIn('id', array_keys($delta))->pluck('id')->flip();
            $charge = array_intersect_key($delta, $live->all());
            if ($charge !== []) {
                (new TrafficFetchJob($server, $charge, $node->type, time()))->handle();
                (new StatUserJob($server, $charge, $node->type))->handle();
            }
            // Physical bytes are still attributed to the actual exit.
            (new StatServerJob($server, $delta, $node->type))->handle();
        }, 3);
    }

    /**
     * Account only node bytes. A retry or reordered cumulative sample may not
     * add the same bytes again. Never call the subscription traffic pipeline here.
     */
    public static function record(Server $node, string $sessionId, int $up, int $down): void
    {
        DB::transaction(function () use ($node, $sessionId, $up, $down) {
            $key = ['node_id' => $node->id, 'session_id' => Str::lower($sessionId)];
            DB::table('identity_relay_usage_sessions')->insertOrIgnore($key);
            $row = DB::table('identity_relay_usage_sessions')->where($key)->lockForUpdate()->first();
            $u = max((int) $row->u, $up);
            $d = max((int) $row->d, $down);
            $delta = [$u - (int) $row->u, $d - (int) $row->d];
            if ($delta === [0, 0]) {
                return;
            }

            (new StatServerJob($node->toArray(), [$delta], $node->type))->handle();
            DB::table('identity_relay_usage_sessions')->where($key)->update(['u' => $u, 'd' => $d]);
        }, 3);
    }
}

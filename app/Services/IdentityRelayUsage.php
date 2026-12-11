<?php

namespace App\Services;

use App\Jobs\StatServerJob;
use App\Models\Server;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class IdentityRelayUsage
{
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

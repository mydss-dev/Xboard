<?php

namespace Tests\Feature\Server;

use App\Jobs\TrafficFetchJob;
use App\Models\Server;
use App\Models\ServerMachine;
use App\Models\ServerRoute;
use App\Models\User;
use App\Services\ServerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Str;
use Tests\TestCase;

class IdentityRelayTest extends TestCase
{
    use RefreshDatabase;

    private function node(string $name): Server
    {
        $machine = ServerMachine::create(['name' => $name, 'token' => Str::random(32), 'is_active' => true]);

        return Server::create([
            'name' => $name, 'type' => 'vless', 'host' => 'test.example',
            'port' => 443, 'server_port' => 443, 'rate' => 1.5, 'group_ids' => [1], 'enabled' => true,
            'machine_id' => $machine->id, 'protocol_settings' => ['network' => 'tcp', 'tls' => 0],
        ]);
    }

    private function endpoint(Server $node, string $path): string
    {
        return '/api/v2/server/' . $path . '?' . http_build_query([
            'machine_id' => $node->machine_id,
            'node_id' => $node->id,
            'token' => ServerMachine::findOrFail($node->machine_id)->token,
        ]);
    }

    public function test_route_uses_no_subscriber_credentials_and_fails_closed_without_ready_link(): void
    {
        Bus::fake();
        $entry = $this->node('entry');
        $exit = $this->node('exit');
        config(['identity_relay.links' => json_encode([$entry->id => [$exit->id]])]);
        ServerService::updateMetrics($entry, ['identity_relay' => ['targets' => [$exit->id]]]);
        ServerService::updateMetrics($exit, ['identity_relay' => ['listener' => true]]);

        $base = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key'))));
        $this->withoutMiddleware();
        $this->getJson($base . '/server/route/relayExits')->assertOk()->assertJsonPath('data.0.id', $exit->id);
        $this->postJson($base . '/server/route/save', [
            'remarks' => 'Identity route',
            'match' => ['service.example'],
            'action' => 'proxy_relay',
            'exit_node_id' => $exit->id,
        ])->assertSuccessful();

        $route = ServerRoute::where('action', 'proxy_relay')->firstOrFail();
        $this->assertNull($route->exit_user_id);
        $entry->update(['route_ids' => [$route->id]]);
        $this->withMiddleware();
        $expectedTag = 'xboard-relay-' . $exit->id;
        $response = $this->getJson($this->endpoint($entry, 'config'))->assertOk()
            ->assertJsonPath('routes.0.action', 'proxy')->assertJsonPath('routes.0.action_value', $expectedTag)
            ->assertJsonPath('custom_outbounds.0.settings', ['exit_node_id' => $exit->id]);
        $this->assertNotContains('uuid', array_keys($response->json('custom_outbounds.0.settings')));
        Cache::flush();
        $this->getJson($this->endpoint($entry, 'config'))->assertOk()->assertJsonPath('routes.0.action', 'block');
    }

    public function test_relay_permissions_are_scoped_to_source_without_enabling_exit_direct_access(): void
    {
        Bus::fake();
        $entry = $this->node('relay source');
        $exit = $this->node('relay exit');
        $exit->update(['group_ids' => [2]]);
        $user = User::create([
            'email' => 'entry-only@example.test', 'password' => 'test-only',
            'uuid' => (string) Str::uuid(), 'token' => Str::random(32),
            'group_id' => 1, 'transfer_enable' => 100000, 'expired_at' => null,
        ]);
        config(['identity_relay.links' => json_encode([$entry->id => [$exit->id]])]);
        ServerService::updateMetrics($entry, ['identity_relay' => ['targets' => [$exit->id]]]);
        ServerService::updateMetrics($exit, ['identity_relay' => ['listener' => true]]);
        $route = ServerRoute::create([
            'remarks' => 'typed relay', 'match' => ['service.example'],
            'action' => 'proxy_relay', 'exit_node_id' => $exit->id,
        ]);
        $entry->update(['route_ids' => [$route->id]]);

        $this->assertTrue(ServerService::getAvailableUsers($entry)->contains('id', $user->id));
        $this->assertFalse(ServerService::getAvailableUsers($exit)->contains('id', $user->id));
        $endpoint = $this->endpoint($exit, 'relay-users');
        $this->postJson($endpoint)->assertOk()->assertJsonPath("sources.{$entry->id}.0", $user->id);
        $this->postJson($this->endpoint($entry, 'relay-users'))->assertForbidden();
        $user->update(['banned' => 1]);
        $this->postJson($endpoint)->assertOk()->assertJsonPath("sources.{$entry->id}", []);
    }

    public function test_machine_relay_report_is_idempotent_and_never_deducts_plan_bytes(): void
    {
        $entry = $this->node('entry');
        $exit = $this->node('exit');
        config(['identity_relay.links' => json_encode([$entry->id => [$exit->id]])]);

        $u = User::create([
            'email' => 'relay-ledger@example.test', 'password' => 'test-only',
            'uuid' => (string) Str::uuid(), 'token' => Str::random(32),
            'group_id' => 1, 'transfer_enable' => 100000, 'expired_at' => null,
        ]);
        // The existing pipeline still deducts direct/entry bytes at its multiplier.
        Redis::shouldReceive('sadd')->once()->with('traffic:pending_check', $u->id);
        (new TrafficFetchJob($entry->toArray(), [$u->id => [100, 20]], $entry->type, time()))->handle();
        $this->assertSame(150, (int) $u->fresh()->u);
        $this->assertSame(30, (int) $u->fresh()->d);

        $id = (string) Str::uuid();
        $sample = ['session_id' => $id, 'up' => 100, 'down' => 20];
        $this->postJson($this->endpoint($entry, 'relay-usage'), $sample)->assertForbidden();
        $endpoint = $this->endpoint($exit, 'relay-usage');
        $this->postJson($endpoint, $sample)->assertOk();
        $this->postJson($endpoint, $sample)->assertOk();
        $this->postJson($endpoint, ['session_id' => $id, 'up' => 90, 'down' => 10])->assertOk();
        $this->postJson($endpoint, ['session_id' => $id, 'up' => 130, 'down' => 27])->assertOk();

        $this->assertSame(150, (int) $u->fresh()->u);
        $this->assertSame(30, (int) $u->fresh()->d);
        $this->assertSame(130, (int) $exit->fresh()->u);
        $this->assertSame(27, (int) $exit->fresh()->d);
        $this->assertDatabaseHas('v2_stat_server', ['server_id' => $exit->id, 'u' => 130, 'd' => 27]);
    }
}

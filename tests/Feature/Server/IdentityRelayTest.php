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

    private function node(string $name, bool $exit = false): Server
    {
        $machine = ServerMachine::create(['name' => $name, 'token' => Str::random(32), 'is_active' => true]);

        return Server::create([
            'name' => $name, 'type' => 'vless', 'host' => 'test.example',
            'port' => 443, 'server_port' => 443, 'relay_port' => $exit ? 28043 : null, 'rate' => 1.5, 'group_ids' => [1], 'enabled' => true,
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

    public function test_admin_route_reports_only_bound_authenticated_link_checks(): void
    {
        Bus::fake();
        $entry = $this->node('entry');
        $otherEntry = $this->node('other entry');
        $exit = $this->node('exit', true);
        $route = ServerRoute::create(['remarks' => 'relay state', 'match' => ['service.example'],
            'action' => 'proxy_relay', 'exit_node_id' => $exit->id]);
        $entry->update(['route_ids' => [$route->id]]);
        $otherEntry->update(['route_ids' => [$route->id]]);
        $time = now()->timestamp;
        ServerService::updateMetrics($entry, ['identity_relay' => ['targets' => [$exit->id], 'link_checks' => [
            $exit->id => ['state' => 'certificate', 'checked_at' => $time, 'last_success_at' => $time - 10, 'error' => 'not public'],
            $otherEntry->id => ['state' => 'ok', 'checked_at' => $time],
        ]]]);
        $this->withoutMiddleware();
        $base = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key'))));
        $data = $this->getJson($base . '/server/route/fetch')->assertOk()->json('data.0.relay_link_checks');
        $this->assertSame([$entry->id => ['state' => 'certificate', 'checked_at' => $time, 'last_success_at' => $time - 10]], $data);
        $entry->update(['route_ids' => []]);
        $this->getJson($base . '/server/route/fetch')->assertOk()->assertJsonPath('data.0.relay_link_checks', []);
    }

    public function test_route_uses_no_subscriber_credentials_and_fails_closed_without_ready_link(): void
    {
        Bus::fake();
        $entry = $this->node('entry');
        $exit = $this->node('exit', true);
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
            ->assertJsonPath('custom_outbounds.0.settings', ['exit_node_id' => $exit->id, 'connect_port' => 28043]);
        $this->assertNotContains('uuid', array_keys($response->json('custom_outbounds.0.settings')));
        $this->withoutMiddleware();
        $payload = ['id' => $exit->id, 'name' => $exit->name, 'host' => $exit->host,
            'port' => 443, 'server_port' => 443, 'type' => 'vless', 'rate' => 1.5,
            'machine_id' => $exit->machine_id, 'protocol_settings' => ['tls' => 0, 'network' => 'tcp']];
        $save = $base . '/server/manage/save';
        $this->postJson($save, $payload + ['relay_port' => 443])->assertUnprocessable();
        $this->postJson($save, $payload + ['relay_port' => 28443])->assertSuccessful();
        $this->assertSame(28443, (int) $exit->fresh()->relay_port);
        $this->withMiddleware();
        $this->getJson($this->endpoint($entry, 'config'))->assertOk()
            ->assertJsonPath('custom_outbounds.0.settings.connect_port', 28443);
        $this->withoutMiddleware();
        $this->postJson($save, $payload + ['relay_port' => null])->assertSuccessful();
        $this->withMiddleware();
        $this->getJson($this->endpoint($entry, 'config'))->assertOk()->assertJsonPath('routes.0.action', 'block');
    }

    public function test_relay_requires_permissions_on_both_nodes_without_granting_exit_access(): void
    {
        Bus::fake();
        $entry = $this->node('relay source');
        $exit = $this->node('relay exit', true);
        $exit->update(['group_ids' => [2]]);
        $user = User::create([
            'email' => 'entry-only@example.test', 'password' => 'test-only',
            'uuid' => (string) Str::uuid(), 'token' => Str::random(32),
            'group_id' => 1, 'transfer_enable' => 100000, 'expired_at' => null,
        ]);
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
        $this->postJson($endpoint)->assertOk()->assertJsonPath("sources.{$entry->id}", []);
        $this->postJson($this->endpoint($entry, 'relay-users'))->assertForbidden();

        $exit->update(['group_ids' => [1, 2]]);
        $this->postJson($endpoint)->assertOk()->assertJsonPath("sources.{$entry->id}.0", $user->id);
        // The exit alone cannot authorize a user through an ineligible entry.
        $entry->update(['group_ids' => [2]]);
        $this->postJson($endpoint)->assertOk()->assertJsonPath("sources.{$entry->id}", []);
        $entry->update(['group_ids' => [1]]);
        $user->update(['banned' => 1]);
        $this->postJson($endpoint)->assertOk()->assertJsonPath("sources.{$entry->id}", []);
    }

    public function test_machine_relay_report_is_idempotent_and_never_deducts_plan_bytes(): void
    {
        $entry = $this->node('entry');
        $exit = $this->node('exit', true);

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
    public function test_exit_meter_charges_the_same_user_once_per_cumulative_delta(): void
    {
        $entry = $this->node('entry');
        $exit = $this->node('exit', true);
        $exit->update(['rate' => 2]);
        $u = User::create([
            'email' => 'billed-relay@example.test', 'password' => 'test-only',
            'uuid' => (string) Str::uuid(), 'token' => Str::random(32),
            'group_id' => 1, 'transfer_enable' => 100000, 'expired_at' => null,
        ]);
        Redis::shouldReceive('sadd')->times(3)->with('traffic:pending_check', $u->id);
        (new TrafficFetchJob($entry->toArray(), [$u->id => [100, 20]], $entry->type, time()))->handle();
        $session = (string) Str::uuid();
        $sample = ['session_id' => $session, 'users' => [$u->id => [100, 20]]];
        $this->postJson($this->endpoint($entry, 'relay-user-usage'), $sample)->assertForbidden();
        $endpoint = $this->endpoint($exit, 'relay-user-usage');
        $this->postJson($endpoint, ['session_id' => $session, 'users' => ['bad' => [100, 20]]])->assertUnprocessable();
        $this->postJson($endpoint, $sample)->assertOk();
        $this->postJson($endpoint, $sample)->assertOk();
        $this->postJson($endpoint, ['session_id' => $session, 'users' => [$u->id => [90, 10]]])->assertOk();
        // A late report does not lose already-sent bytes on user revocation.
        $u->update(['banned' => 1]);
        $this->postJson($endpoint, ['session_id' => $session, 'users' => [$u->id => [130, 27]]])->assertOk();

        $this->assertSame(410, (int) $u->fresh()->u);
        $this->assertSame(84, (int) $u->fresh()->d);
        $this->assertSame(130, (int) $exit->fresh()->u);
        $this->assertSame(27, (int) $exit->fresh()->d);
        $this->assertDatabaseHas('identity_relay_user_usage', ['user_id' => $u->id, 'node_id' => $exit->id, 'u' => 130, 'd' => 27]);
    }

    public function test_new_node_authorizes_saved_refs_and_retarget_or_last_uncheck_revokes(): void
    {
        Bus::fake();
        $first = $this->node('first exit', true);
        $next = $this->node('next exit', true);
        $unconfigured = $this->node('without port');
        $machine = ServerMachine::create(['name' => 'new source', 'token' => Str::random(32), 'is_active' => true]);
        $base = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key'))));
        $route = ['remarks' => 'example', 'action' => 'proxy_relay', 'match' => ['example.org']];
        $this->withoutMiddleware();
        $routeApi = $base . '/server/route/save';
        $this->postJson($routeApi, $route + ['exit_node_id' => $unconfigured->id])->assertUnprocessable();
        $this->postJson($routeApi, $route + ['exit_node_id' => $first->id])->assertSuccessful();
        $this->postJson($routeApi, array_replace($route, ['remarks' => 'second', 'exit_node_id' => $first->id]))->assertSuccessful();
        [$r1, $r2] = ServerRoute::orderBy('id')->pluck('id')->all();
        $payload = ['name' => 'new entry', 'host' => 'source.example', 'port' => 443, 'server_port' => 443,
            'type' => 'vless', 'rate' => 1, 'enabled' => true, 'machine_id' => $machine->id,
            'protocol_settings' => ['tls' => 0, 'network' => 'tcp']];
        $nodeApi = $base . '/server/manage/save';
        $this->postJson($nodeApi, $payload + ['route_ids' => [$r1, $r2]])->assertSuccessful();
        $entry = Server::where('name', 'new entry')->firstOrFail();
        $this->assertSame([$entry->id], \App\Services\IdentityRelayLinks::configuredSources($first->id));
        $this->assertSame([$first->id], \App\Services\IdentityRelayLinks::targets($entry));
        $this->postJson($nodeApi, $payload + ['id' => $entry->id, 'route_ids' => [$r2]])->assertSuccessful();
        $this->assertSame([$entry->id], \App\Services\IdentityRelayLinks::configuredSources($first->id));
        $this->postJson($routeApi, $route + ['id' => $r2, 'exit_node_id' => $unconfigured->id])->assertUnprocessable();
        $this->assertSame([$first->id], \App\Services\IdentityRelayLinks::targets($entry->fresh()));
        $this->postJson($routeApi, $route + ['id' => $r2, 'exit_node_id' => $next->id])->assertSuccessful();
        $this->assertSame([], \App\Services\IdentityRelayLinks::configuredSources($first->id));
        $this->assertSame([$next->id], \App\Services\IdentityRelayLinks::targets($entry->fresh()));
        $this->postJson($nodeApi, $payload + ['id' => $entry->id, 'route_ids' => []])->assertSuccessful();
        $this->assertSame([], \App\Services\IdentityRelayLinks::configuredSources($next->id));
        $this->withMiddleware();
        $this->postJson($this->endpoint($entry, 'relay-profile'))->assertOk()->assertJsonPath('profile', null);
    }
}

<?php

namespace Tests\Feature\Server;

use App\Models\Server;
use App\Models\ServerMachine;
use App\Models\ServerRoute;
use App\Services\ServerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Redis;
use Tests\TestCase;

class NodeAdminWorkflowTest extends TestCase
{
    use RefreshDatabase;

    private function endpoint(string $action): string
    {
        return '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key'))))
            . '/server/manage/' . $action;
    }

    private function attributes(array $overrides = []): array
    {
        return array_replace([
            'name' => 'fixture', 'type' => Server::TYPE_VLESS, 'host' => 'fixture.example.test',
            'port' => 443, 'server_port' => 10443, 'rate' => 1, 'enabled' => false,
            'protocol_settings' => ['tls' => 1, 'network' => 'tcp'],
        ], $overrides);
    }

    public function test_vless_write_rejects_plain_vision_and_incomplete_encryption(): void
    {
        $this->withoutMiddleware();
        $path = $this->endpoint('save');
        $this->postJson($path, $this->attributes([
            'protocol_settings' => ['tls' => 0, 'network' => 'tcp', 'flow' => 'xtls-rprx-vision'],
        ]))->assertUnprocessable()->assertJsonValidationErrors('protocol_settings.flow');
        $this->postJson($path, $this->attributes([
            'protocol_settings' => ['tls' => 1, 'network' => 'tcp', 'encryption' => ['enabled' => true, 'encryption' => 'fixture']],
        ]))->assertUnprocessable()->assertJsonValidationErrors('protocol_settings.encryption');
        $this->postJson($path, $this->attributes([
            'protocol_settings' => ['tls' => 1, 'network' => 'tcp', 'flow' => 'xtls-rprx-vision'],
        ]))->assertOk()->assertJsonPath('data', true);
        $this->assertSame(1, Server::count());
    }

    public function test_invalid_legacy_flow_does_not_reactivate_through_batch_switch(): void
    {
        $this->withoutMiddleware();
        $node = Server::create($this->attributes([
            'protocol_settings' => ['tls' => 0, 'network' => 'tcp', 'flow' => 'xtls-rprx-vision'],
        ]));
        $this->postJson($this->endpoint('batchUpdate'), ['ids' => [$node->id], 'enabled' => true])
            ->assertUnprocessable()->assertJsonValidationErrors('protocol_settings.flow');
        $this->assertFalse($node->fresh()->enabled);
    }

    public function test_batch_delete_preserves_referenced_nodes_then_notifies_model_observers_on_delete(): void
    {
        $this->withoutMiddleware();
        Redis::shouldReceive('publish')->andReturn(1)->byDefault();
        $machine = ServerMachine::create(['name' => 'fixture host', 'token' => 'test-only-token', 'is_active' => true]);
        $one = Server::create($this->attributes(['machine_id' => $machine->id, 'enabled' => true]));
        $two = Server::create($this->attributes(['machine_id' => $machine->id, 'server_port' => 10444, 'enabled' => true]));
        $route = ServerRoute::create(['remarks' => 'fixture', 'match' => ['example.test'], 'action' => 'proxy_relay', 'exit_node_id' => $one->id]);
        $events = [];
        Server::deleted(function (Server $server) use (&$events) { $events[] = $server->id; });

        $request = ['ids' => [$one->id, $two->id]];
        $this->postJson($this->endpoint('batchDelete'), $request)->assertUnprocessable()->assertJsonValidationErrors('ids');
        $this->assertSame(2, Server::count());
        $this->assertSame([], $events);
        $route->delete();
        $this->postJson($this->endpoint('batchDelete'), $request)->assertOk()->assertJsonPath('data', true);
        $this->assertEqualsCanonicalizing([$one->id, $two->id], $events);
        $this->assertSame([], ServerService::getMachineNodes($machine)->modelKeys());
    }

    public function test_sort_and_traffic_reset_only_change_what_the_admin_selected(): void
    {
        $this->withoutMiddleware();
        $one = Server::create($this->attributes(['u' => 21, 'd' => 22, 'sort' => 1]));
        $two = Server::create($this->attributes(['u' => 31, 'd' => 32, 'sort' => 2]));
        $this->postJson($this->endpoint('sort'), [
            ['id' => $two->id, 'order' => 1], ['id' => $one->id, 'order' => 2],
        ])->assertOk();
        $this->getJson($this->endpoint('getNodes'))->assertOk()->assertJsonPath('data.0.id', $two->id);
        $this->postJson($this->endpoint('batchResetTraffic'), ['ids' => [$one->id]])->assertOk();
        $this->assertSame(0, $one->fresh()->u);
        $this->assertSame(0, $one->fresh()->d);
        $this->assertSame(31, $two->fresh()->u);
        $this->assertSame(32, $two->fresh()->d);
    }
}

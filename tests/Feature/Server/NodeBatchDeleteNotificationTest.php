<?php

namespace Tests\Feature\Server;

use App\Models\Server;
use App\Models\ServerMachine;
use App\Models\ServerRoute;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Redis;
use Tests\TestCase;

class NodeBatchDeleteNotificationTest extends TestCase
{
    use RefreshDatabase;

    public function test_batch_delete_preserves_existing_route_guard_and_notifies_each_affected_host_once(): void
    {
        $this->withoutMiddleware();
        $messages = [];
        Redis::shouldReceive('publish')->andReturnUsing(function ($channel, $payload) use (&$messages) {
            $message = json_decode($payload, true);
            if ($channel === 'node:push' && ($message['event'] ?? null) === 'sync.nodes') {
                $messages[] = $message;
            }
            return 1;
        });
        $machine = ServerMachine::create(['name' => 'fixture host', 'token' => 'fixture-only', 'is_active' => true]);
        $make = fn (int $port) => Server::create([
            'name' => "fixture {$port}", 'type' => Server::TYPE_VLESS, 'host' => 'fixture.example.test',
            'port' => $port, 'server_port' => $port, 'rate' => 1, 'enabled' => true, 'machine_id' => $machine->id,
            'protocol_settings' => ['tls' => 1, 'network' => 'tcp'],
        ]);
        $one = $make(10443);
        $two = $make(10444);
        $keep = $make(10445);
        $route = ServerRoute::create(['remarks' => 'fixture', 'match' => ['example.test'], 'action' => 'proxy_relay', 'exit_node_id' => $one->id]);
        $messages = [];
        $endpoint = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key'))))
            . '/server/manage/batchDelete';
        $request = ['ids' => [$one->id, $two->id]];

        $this->postJson($endpoint, $request)->assertStatus(500);
        $this->assertSame(3, Server::count());
        $this->assertSame([], $messages);

        $route->delete();
        $this->postJson($endpoint, $request)->assertOk()->assertJsonPath('data', true);
        $this->assertSame([$keep->id], Server::query()->pluck('id')->all());
        $this->assertCount(1, $messages);
        $this->assertSame($machine->id, $messages[0]['machine_id']);
        $this->assertSame([$keep->id], array_column($messages[0]['data']['nodes'], 'id'));
    }
}

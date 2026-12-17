<?php

namespace Tests\Feature\Server;

use App\Models\Server;
use App\Models\ServerMachine;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Redis;
use Tests\TestCase;

class NodeCopyTest extends TestCase
{
    use RefreshDatabase;

    public function test_copy_is_inserted_disabled_without_changing_the_original_machine_node(): void
    {
        $this->withoutMiddleware();
        Redis::shouldReceive('publish')->andReturn(1)->byDefault();
        $machine = ServerMachine::create(['name' => 'Copy fixture', 'token' => 'test-only-token', 'is_active' => true]);
        $original = Server::create([
            'name' => 'Running source',
            'type' => Server::TYPE_VLESS,
            'host' => 'source.example.test',
            'port' => 443,
            'server_port' => 10443,
            'machine_id' => $machine->id,
            'enabled' => true,
            'show' => true,
            'code' => 'running-source',
            'rate' => 1,
            'u' => 10,
            'd' => 20,
            'protocol_settings' => ['network' => 'tcp', 'tls' => 1],
        ]);

        $insertStates = [];
        Server::creating(function (Server $node) use (&$insertStates) {
            $insertStates[] = [$node->enabled, $node->show];
        });

        $path = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key'))));
        $this->postJson($path . '/server/manage/copy', ['id' => $original->id])
            ->assertOk()->assertJsonPath('data', true);

        $copy = Server::query()->where('id', '<>', $original->id)->sole();
        $this->assertSame([[false, false]], $insertStates);
        $this->assertFalse($copy->enabled);
        $this->assertFalse($copy->show);
        $this->assertSame($original->machine_id, $copy->machine_id);
        $this->assertSame((int) $original->server_port, (int) $copy->server_port);
        $this->assertSame($original->protocol_settings, $copy->protocol_settings);
        $this->assertNull($copy->code);
        $this->assertSame(0, $copy->u);
        $this->assertSame(0, $copy->d);
        $this->withMiddleware();
        $nodes = $this->postJson('/api/v2/server/machine/nodes', [
            'machine_id' => $machine->id,
            'token' => $machine->token,
        ])->assertOk()->json('nodes');
        $this->assertSame([$original->id], array_column($nodes, 'id'));

        $original->refresh();
        $this->assertTrue($original->enabled);
        $this->assertTrue($original->show);
        $this->assertSame('running-source', $original->code);
        $this->assertSame(10, $original->u);
        $this->assertSame(20, $original->d);
    }
}

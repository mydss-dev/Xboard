<?php
namespace Tests\Feature\Server;

use App\Models\Server;
use App\Models\ServerMachine;
use App\Services\ServerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Redis;
use Tests\TestCase;

class NodeListenerPortsTest extends TestCase
{
    use RefreshDatabase;

    private function path(): string {
        return '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key')))) . '/server/manage/';
    }

    private function setupNode(string $name, ?int $machineId, array $extra = []): array {
        return $extra + [
            'name' => $name, 'type' => Server::TYPE_VLESS,
            'host' => 'fixture.example.test', 'port' => 443,
            'server_port' => 10443, 'machine_id' => $machineId,
            'enabled' => true, 'rate' => 1,
            'protocol_settings' => ['tls' => 1, 'network' => 'tcp'],
        ];
    }

    private function setupMachine(): ServerMachine {
        $this->withoutMiddleware();
        Redis::shouldReceive('publish')->andReturn(1)->byDefault();
        return ServerMachine::create(['name' => 'test-only host', 'token' => 'test-only-token', 'is_active' => true]);
    }

    public function test_copy_cannot_be_activated_until_its_listen_port_is_changed(): void {
        $machine = $this->setupMachine();
        $source = Server::create($this->setupNode('original', $machine->id));
        $this->postJson($this->path().'copy', ['id'=>$source->id])->assertOk();
        $copy = Server::query()->where('id', '<>', $source->id)->sole();
        $this->assertFalse($copy->enabled);
        $this->postJson($this->path().'batchUpdate',['ids'=>[$copy->id],'enabled'=>true])->assertUnprocessable()->assertJsonValidationErrors('server_port');
        $this->assertFalse($copy->fresh()->enabled);
        $this->postJson($this->path().'save', $this->setupNode('copy', $machine->id, [
            'id' => $copy->id, 'server_port' => 10444, 'enabled' => false,
        ]))->assertOk()->assertJsonPath('data', true);
        $this->postJson($this->path().'batchUpdate', ['ids' => [$copy->id], 'enabled' => true])
            ->assertOk()->assertJsonPath('data', true);
        $this->withMiddleware();
        $ids = $this->postJson('/api/v2/server/machine/nodes',['machine_id'=>$machine->id,'token'=>$machine->token])
            ->assertOk()->json('nodes');
        $this->assertEqualsCanonicalizing([$source->id,$copy->id], array_column($ids,'id'));
        $this->assertSame(10444, ServerService::buildNodeConfig($copy->fresh())['server_port']);
    }

    public function test_single_update_and_edit_save_both_reject_same_machine_tcp_conflict(): void {
        $machine = $this->setupMachine();
        Server::create($this->setupNode('original', $machine->id));
        $draft = Server::create($this->setupNode('draft', $machine->id, ['enabled'=>false]));
        $this->postJson($this->path().'save', $this->setupNode('draft', $machine->id, ['id'=>$draft->id]))
            ->assertUnprocessable()->assertJsonValidationErrors('server_port');
        $this->postJson($this->path().'update', ['id' => $draft->id, 'enabled' => true])
            ->assertUnprocessable()->assertJsonValidationErrors('server_port');
        $this->assertFalse($draft->fresh()->enabled);
    }

    public function test_moving_an_enabled_node_onto_an_occupied_machine_is_rejected(): void {
        $first = $this->setupMachine();
        $second = ServerMachine::create(['name' => 'second test host', 'token' => 'test-only-second', 'is_active' => true]);
        $occupant = Server::create($this->setupNode('occupant', $first->id));
        $movable = Server::create($this->setupNode('movable', $second->id));
        $this->assertSame([$occupant->id], ServerService::getMachineNodes($first)->modelKeys());
        $this->assertSame([$movable->id], ServerService::getMachineNodes($second)->modelKeys());
        $this->postJson($this->path().'batchUpdate',['ids'=>[$movable->id],'machine_id'=>$first->id])
            ->assertUnprocessable()->assertJsonValidationErrors('server_port');
        $this->assertSame([$occupant->id], ServerService::getMachineNodes($first)->modelKeys());
        $this->assertSame([$movable->id], ServerService::getMachineNodes($second)->modelKeys());
    }

    public function test_own_tcp_listener_cannot_share_the_mtls_relay_port(): void {
        $machine = $this->setupMachine();
        $this->postJson($this->path().'save', $this->setupNode('same listener', $machine->id, ['relay_port'=>10443]))
            ->assertUnprocessable()->assertJsonValidationErrors('relay_port');
        $this->assertDatabaseMissing('v2_server', ['name' => 'same listener']);
    }

    public function test_out_of_range_listener_is_rejected(): void {
        $machine = $this->setupMachine();
        $this->postJson($this->path().'save', $this->setupNode('bad listener', $machine->id, ['server_port'=>70000]))
            ->assertUnprocessable()->assertJsonValidationErrors('server_port');
        $this->assertDatabaseMissing('v2_server', ['name' => 'bad listener']);
    }

    public function test_udp_can_share_the_tcp_number_but_the_tcp_relay_cannot(): void {
        $machine = $this->setupMachine();
        $this->postJson($this->path() . 'save', $this->setupNode('tcp', $machine->id))
            ->assertOk()->assertJsonPath('data', true);
        $this->postJson($this->path() . 'save', $this->setupNode('udp', $machine->id, [
            'type' => Server::TYPE_HYSTERIA, 'protocol_settings' => ['version' => 2],
        ]))->assertOk()->assertJsonPath('data', true);
        $this->postJson($this->path() . 'save', $this->setupNode('relay', $machine->id, [
            'server_port' => 10444, 'relay_port' => 10443,
        ]))->assertUnprocessable()->assertJsonValidationErrors('relay_port');
    }

    public function test_mkcp_checks_udp_instead_of_tcp_when_creating_and_switching_transport(): void {
        $machine = $this->setupMachine();
        $tcp = Server::create($this->setupNode('tcp', $machine->id));
        $kcpSettings = ['tls' => 0, 'network' => 'kcp'];
        $this->postJson($this->path() . 'save', $this->setupNode('kcp', $machine->id, [
            'protocol_settings' => $kcpSettings,
        ]))->assertOk()->assertJsonPath('data', true);
        $this->postJson($this->path() . 'save', $this->setupNode('tcp', $machine->id, [
            'id' => $tcp->id, 'protocol_settings' => $kcpSettings,
        ]))->assertUnprocessable()->assertJsonValidationErrors('server_port');
        $this->assertSame('tcp', $tcp->fresh()->protocol_settings['network']);
    }

    public function test_conflicting_drafts_fail_as_one_batch_without_enabling_either(): void {
        $machine = $this->setupMachine();
        $one = Server::create($this->setupNode('one', $machine->id, ['enabled' => false]));
        $two = Server::create($this->setupNode('two', $machine->id, ['enabled' => false]));
        $this->postJson($this->path() . 'batchUpdate', ['ids' => [$one->id, $two->id], 'enabled' => true])
            ->assertUnprocessable()->assertJsonValidationErrors('server_port');
        $this->assertFalse($one->fresh()->enabled);
        $this->assertFalse($two->fresh()->enabled);
    }

    public function test_create_without_enabled_still_checks_the_default_active_listener(): void
    {
        $machine = $this->setupMachine();
        Server::create($this->setupNode('existing', $machine->id));
        $payload = $this->setupNode('new', $machine->id);
        unset($payload['enabled']);
        $this->postJson($this->path() . 'save', $payload)
            ->assertUnprocessable()->assertJsonValidationErrors('server_port');
        $this->assertDatabaseMissing('v2_server', ['name' => 'new']);
    }
}

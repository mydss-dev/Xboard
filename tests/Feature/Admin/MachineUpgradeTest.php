<?php

namespace Tests\Feature\Admin;

use App\Models\ServerMachine;
use App\Models\User;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class MachineUpgradeTest extends TestCase
{
    private const STATUS = '/api/v2/server/machine/status';
    private const CLAIM = '/api/v2/server/machine/upgrade/claim';
    private const FAILED = '/api/v2/server/machine/upgrade/failed';
    private const RELEASE = 'https://api.github.com/repos/mydss-dev/Xboard-Node/releases/latest';
    private string $admin;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set([
            'database.default' => 'sqlite',
            'database.connections.sqlite.database' => ':memory:',
            'session.driver' => 'array',
            'cache.default' => 'array',
        ]);
        DB::purge('sqlite');
        foreach ([
            '2023_03_19_000000_create_v2_tables.php',
            '2025_01_05_131425_create_v2_server_table.php',
            '2025_01_18_140511_create_plugins_table.php',
            '2026_03_11_000001_replace_v2_log_with_admin_audit_log.php',
            '2026_04_11_000001_add_machine_support.php',
            '2026_12_17_000001_add_machine_upgrade_status.php',
        ] as $migration) {
            (require database_path('migrations/' . $migration))->up();
        }
        $this->admin = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key')))) . '/server/machine';
        Schema::create('v2_settings', function (Blueprint $table) {
            $table->id();
            $table->string('name')->unique();
            $table->text('value')->nullable();
        });
        DB::table('v2_user')->insert([
            'id' => 1, 'email' => 'admin@fixture.test', 'password' => 'fixture-password',
            'uuid' => '00000000-0000-4000-8000-000000000001', 'token' => 'fixture-token',
            'is_admin' => true, 'created_at' => 100, 'updated_at' => 100,
        ]);
        Http::preventStrayRequests();
    }

    public function test_admin_checks_then_queues_and_only_claimed_agents_can_complete(): void
    {
        $machine = $this->machine();
        $other = $this->machine();
        $this->latest();
        Sanctum::actingAs(User::findOrFail(1));

        $this->postJson(self::STATUS, $this->statusPayload($machine))->assertExactJson(['data' => true]);
        $this->getJson($this->admin . '/fetch')->assertOk()->assertJsonPath('data.0.version', 'v1.13.2');
        $this->getJson($this->admin . '/latest-release')->assertOk()->assertJsonPath('data.version', 'v1.13.3');
        $this->assertNull($machine->refresh()->upgrade_status);

        $this->postJson($this->admin . '/upgrade', ['id' => $machine->id, 'version' => 'v1.13.2'])->assertConflict();
        $job = $this->postJson($this->admin . '/upgrade', ['id' => $machine->id, 'version' => 'v1.13.3'])
            ->assertOk()->assertJsonPath('data.state', 'pending')->json('data.id');
        $this->postJson($this->admin . '/upgrade', ['id' => $machine->id, 'version' => 'v1.13.3'])->assertConflict();
        $this->postJson(self::STATUS, $this->statusPayload($machine))->assertOk()
            ->assertJsonPath('upgrade.id', $job)->assertJsonPath('upgrade.version', 'v1.13.3');

        $claim = $this->auth($machine) + ['upgrade_id' => $job];
        $this->postJson(self::CLAIM, array_replace($claim, ['token' => 'wrong-token']))->assertForbidden();
        $this->postJson(self::CLAIM, $this->auth($other) + ['upgrade_id' => $job])
            ->assertOk()->assertJsonPath('data.claimed', false);
        $this->postJson(self::CLAIM, $claim)->assertOk()->assertJsonPath('data.claimed', true);
        $this->postJson(self::CLAIM, $claim)->assertOk()->assertJsonPath('data.claimed', false);
        $this->postJson(self::STATUS, $this->statusPayload($machine))->assertExactJson(['data' => true]);
        $this->getJson($this->admin . '/fetch')->assertOk()->assertJsonPath('data.0.upgrade.state', 'running');
        $this->postJson(self::STATUS, $this->statusPayload($machine, 'v1.13.3'))->assertExactJson(['data' => true]);
        $this->getJson($this->admin . '/fetch')->assertOk()
            ->assertJsonPath('data.0.version', 'v1.13.3')->assertJsonPath('data.0.upgrade.state', 'succeeded');
        $this->postJson($this->admin . '/upgrade', ['id' => $machine->id, 'version' => 'v1.13.3'])->assertConflict();
    }

    public function test_incomplete_release_is_not_advertised_or_queued(): void
    {
        Sanctum::actingAs(User::findOrFail(1));
        $this->latest(false);
        $this->getJson($this->admin . '/latest-release')->assertStatus(502);
        $this->postJson($this->admin . '/upgrade', ['id' => $this->machine()->id, 'version' => 'v1.13.3'])
            ->assertStatus(502);
    }

    public function test_fails_closed_for_old_agents_and_expired_or_failed_jobs(): void
    {
        $machine = $this->machine();
        Sanctum::actingAs(User::findOrFail(1));
        $this->latest();
        $this->postJson(self::STATUS, $this->auth($machine) + ['cpu' => 1, 'mem' => ['total' => 1024, 'used' => 128]])
            ->assertExactJson(['data' => true]);
        $this->getJson($this->admin . '/fetch')->assertJsonPath('data.0.version', null);
        $this->postJson($this->admin . '/upgrade', ['id' => $machine->id, 'version' => 'v1.13.3'])->assertConflict();
        $this->postJson(self::STATUS, $this->statusPayload($machine))->assertOk();
        $request = ['id' => $machine->id, 'version' => 'v1.13.3'];
        $job = $this->postJson($this->admin . '/upgrade', $request)->assertOk()->json('data.id');
        $claim = $this->auth($machine) + ['upgrade_id' => $job];
        $this->postJson(self::CLAIM, $claim)->assertJsonPath('data.claimed', true);
        $this->postJson(self::FAILED, $claim)->assertJsonPath('data.updated', true);
        $this->getJson($this->admin . '/fetch')->assertJsonPath('data.0.upgrade.state', 'failed');

        $job = $this->postJson($this->admin . '/upgrade', $request)->assertOk()->json('data.id');
        $this->travel(6)->minutes();
        $this->postJson(self::STATUS, $this->statusPayload($machine))->assertExactJson(['data' => true]);
        $this->postJson(self::CLAIM, $this->auth($machine) + ['upgrade_id' => $job])->assertJsonPath('data.claimed', false);
        $this->getJson($this->admin . '/fetch')->assertJsonPath('data.0.upgrade.state', 'failed');
    }

    public function test_machine_list_returns_only_linked_node_names_and_ids_in_display_order(): void
    {
        $machine = $this->machine();
        $empty = $this->machine();
        $single = $this->machine();
        $node = [
            'type' => 'vless', 'rate' => 1, 'host' => 'fixture.test',
            'port' => '443', 'server_port' => 443,
        ];
        DB::table('v2_server')->insert([
            $node + ['id' => 11, 'machine_id' => $machine->id, 'name' => 'Backup', 'sort' => 20],
            $node + ['id' => 12, 'machine_id' => $machine->id, 'name' => 'Primary', 'sort' => 10],
            $node + ['id' => 13, 'machine_id' => $single->id, 'name' => 'Single', 'sort' => 10],
            $node + ['id' => 14, 'machine_id' => null, 'name' => 'Unassigned', 'sort' => 0],
        ]);
        Sanctum::actingAs(User::findOrFail(1));
        $this->getJson($this->admin . '/fetch')->assertOk()
            ->assertJsonPath('data.0.id', $machine->id)
            ->assertJsonPath('data.0.servers_count', 2)
            ->assertJsonPath('data.0.linked_nodes', [['id' => 12, 'name' => 'Primary'], ['id' => 11, 'name' => 'Backup']])
            ->assertJsonPath('data.1.id', $empty->id)
            ->assertJsonPath('data.1.servers_count', 0)
            ->assertJsonPath('data.1.linked_nodes', [])
            ->assertJsonPath('data.2.id', $single->id)
            ->assertJsonPath('data.2.servers_count', 1)
            ->assertJsonPath('data.2.linked_nodes', [['id' => 13, 'name' => 'Single']]);
    }

    private function latest(bool $complete = true): void
    {
        $assets = [];
        foreach (['amd64', 'arm64'] as $arch) {
            foreach (['xboard-node', 'xbctl'] as $binary) {
                foreach (['', '.sha256'] as $suffix) {
                    $name = "$binary-linux-$arch$suffix";
                    $assets[] = ['name' => $name, 'state' => 'uploaded', 'size' => 42,
                        'browser_download_url' => "https://github.com/mydss-dev/Xboard-Node/releases/download/v1.13.3/$name"];
                }
            }
        }
        if (!$complete) {
            array_pop($assets);
        }
        Http::fake([self::RELEASE => Http::response([
            'tag_name' => 'v1.13.3', 'draft' => false, 'prerelease' => false, 'assets' => $assets,
        ])]);
    }

    private function machine(): ServerMachine
    {
        return ServerMachine::create(['name' => 'fixture', 'token' => ServerMachine::generateToken(), 'is_active' => true]);
    }

    private function auth(ServerMachine $machine): array
    {
        return ['machine_id' => $machine->id, 'token' => $machine->token];
    }

    private function statusPayload(ServerMachine $machine, string $version = 'v1.13.2'): array
    {
        return $this->auth($machine) + ['cpu' => 1, 'mem' => ['total' => 1024, 'used' => 128],
            'version' => $version, 'upgrade_capable' => true];
    }
}
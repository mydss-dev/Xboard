<?php

namespace Tests\Feature\Admin;

use App\Jobs\NodeUserSyncJob;
use App\Models\User;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class UserPlanEntitlementTest extends TestCase
{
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
            '2025_01_10_152139_add_device_limit_column.php',
            '2025_01_18_140511_create_plugins_table.php',
            '2026_03_11_000001_replace_v2_log_with_admin_audit_log.php',
        ] as $migration) {
            (require database_path('migrations/' . $migration))->up();
        }
        Schema::table('v2_user', function (Blueprint $table) {
            $table->integer('next_reset_at')->nullable();
            $table->integer('last_reset_at')->nullable();
        });
        Schema::create('v2_settings', function (Blueprint $table) {
            $table->id();
            $table->string('name')->unique();
            $table->text('value')->nullable();
            $table->timestamps();
        });
        $this->admin = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key'))));
        $this->insertUser(1, ['is_admin' => true]);
        Sanctum::actingAs(User::findOrFail(1));
        Queue::fake([NodeUserSyncJob::class]);

        DB::table('v2_plan')->insert([
            'id' => 1, 'name' => 'fixture plan', 'group_id' => 7, 'transfer_enable' => 5,
            'speed_limit' => 200, 'device_limit' => 3, 'reset_traffic_method' => 2,
            'created_at' => 100, 'updated_at' => 100,
        ]);
    }

    private function insertUser(int $id, array $attributes = []): void
    {
        DB::table('v2_user')->insert($attributes + [
            'id' => $id, 'email' => "user$id@fixture.test", 'password' => 'fixture-password',
            'uuid' => sprintf('00000000-0000-4000-8000-%012d', $id),
            'token' => "fixture-token-$id", 'created_at' => 100, 'updated_at' => 100,
        ]);
    }

    public function test_only_an_explicit_plan_detach_revokes_subscription_access(): void
    {
        $access = [
            'group_id' => 7, 'transfer_enable' => 5 * 1073741824,
            'speed_limit' => 200, 'device_limit' => 3,
        ];
        $unchanged = ['u' => 10, 'd' => 30, 'balance' => 125, 'expired_at' => 2_000_000_000];
        $this->insertUser(2, ['plan_id' => 1] + $access + $unchanged);
        $this->insertUser(3, ['plan_id' => null] + $access);
        $this->postJson($this->admin . '/user/update', ['id' => 2, 'remarks' => 'unrelated'])
            ->assertOk()->assertJsonPath('data', true);
        $this->assertDatabaseHas('v2_user', ['id' => 2, 'plan_id' => 1] + $access);

        $this->postJson($this->admin . '/user/update', ['id' => 2, 'plan_id' => null])
            ->assertOk()->assertJsonPath('data', true);
        $this->getJson($this->admin . '/user/getUserInfoById?id=2')->assertOk()
            ->assertJsonPath('data.plan_id', null)->assertJsonPath('data.group_id', null)
            ->assertJsonPath('data.transfer_enable', 0)->assertJsonPath('data.speed_limit', null)
            ->assertJsonPath('data.device_limit', null);
        $this->assertDatabaseHas('v2_user', ['id' => 2] + $unchanged);
        $this->assertFalse(User::findOrFail(2)->isAvailable());
        Queue::assertPushed(NodeUserSyncJob::class, static function (NodeUserSyncJob $job): bool {
            return (new \ReflectionProperty($job, 'oldGroupId'))->getValue($job) === 7;
        });

        $this->postJson($this->admin . '/user/update', ['id' => 3, 'plan_id' => null])
            ->assertOk()->assertJsonPath('data', true);
        $this->assertDatabaseHas('v2_user', ['id' => 3, 'plan_id' => null] + $access);
    }

    public function test_generation_keeps_explicit_expiration_and_applies_plan_device_limit(): void
    {
        config()->set(['v2board.try_out_plan_id' => 1, 'v2board.try_out_hour' => 3]);
        $now = time();

        foreach ([
            ['email_prefix' => 'explicit-trial', 'expired_at' => 2_000_000_000],
            ['email_prefix' => 'default-trial'],
            ['email_prefix' => 'selected-plan', 'plan_id' => 1],
        ] as $input) {
            $this->postJson($this->admin . '/user/generate', $input + ['email_suffix' => 'fixture.test'])
                ->assertOk()->assertJsonPath('data', true);
        }

        foreach (['explicit-trial', 'default-trial', 'selected-plan'] as $prefix) {
            $user = User::byEmail("$prefix@fixture.test")->firstOrFail();
            $this->assertSame(1, $user->plan_id);
            $this->assertSame(3, $user->device_limit);
            $this->assertSame(7, $user->group_id);
            match ($prefix) {
                'explicit-trial' => $this->assertSame(2_000_000_000, $user->expired_at),
                'default-trial' => $this->assertTrue($user->expired_at >= $now + 10800 && $user->expired_at <= time() + 10800),
                'selected-plan' => $this->assertNull($user->expired_at),
            };
        }
    }
}

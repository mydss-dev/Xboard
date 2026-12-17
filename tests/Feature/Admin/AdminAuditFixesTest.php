<?php

namespace Tests\Feature\Admin;

use App\Exceptions\ApiException;
use App\Jobs\NodeUserSyncJob;
use App\Services\Plugin\AbstractPlugin;
use App\Services\Plugin\PluginManager;
use App\Models\Order;
use App\Models\Plan;
use App\Models\User;
use App\Services\GiftCardService;
use App\Services\OrderService;
use App\Services\PlanService;
use App\Services\StatisticalService;
use Illuminate\Support\Carbon;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class AdminAuditFixesTest extends TestCase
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
            'app.timezone' => 'Asia/Shanghai',
        ]);
        DB::purge('sqlite');
        foreach ([
            '2023_03_19_000000_create_v2_tables.php',
            '2025_01_18_140511_create_plugins_table.php',
            '2026_03_11_000001_replace_v2_log_with_admin_audit_log.php',
        ] as $migration) {
            (require database_path('migrations/' . $migration))->up();
        }
        $this->admin = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key'))));
        Schema::create('v2_settings', function (Blueprint $table) {
            $table->id();
            $table->string('name')->unique();
            $table->text('value')->nullable();
        });
        DB::table('v2_user')->insert([
            'id' => 1, 'email' => 'admin@fixture.test', 'password' => 'fixture-password',
            'uuid' => '00000000-0000-4000-8000-000000000001',
            'token' => 'fixture-token', 'is_admin' => true, 'created_at' => 100, 'updated_at' => 100,
        ]);
        Sanctum::actingAs(User::findOrFail(1));
    }

    public function test_audit_redacts_new_writes_and_legacy_responses_and_search_uses_safe_metadata(): void
    {
        $this->postJson($this->admin . '/config/save?probe=FIXTURE_QUERY', [
            'app_name' => 'fixture application',
            'email_password' => 'FIXTURE_MAIL',
            'payment_config' => ['api_key' => 'FIXTURE_NESTED'],
        ]);
        $row = DB::table('v2_admin_audit_log')->where('action', 'config.save')->first();
        $this->assertNotNull($row);
        $this->assertStringNotContainsString('FIXTURE_', $row->request_data . $row->uri);
        $this->assertStringContainsString('fixture application', $row->request_data);

        DB::table('v2_admin_audit_log')->insert([
            'admin_id' => 1, 'action' => 'payment.save', 'method' => 'POST',
            'uri' => '/api/v2/fixture/payment/save?example=FIXTURE_LEGACY_QUERY',
            'request_data' => json_encode(['name' => 'safe name', 'config' => ['opaque' => 'FIXTURE_LEGACY_CONFIG']]),
            'created_at' => 100, 'updated_at' => 100,
        ]);
        DB::table('v2_admin_audit_log')->insert([
            'admin_id' => 1, 'action' => 'node.0', 'method' => 'POST',
            'uri' => '/fixture/node/0', 'request_data' => '{}', 'created_at' => 100, 'updated_at' => 100,
        ]);

        $url = $this->admin . '/system/getAuditLog';
        $all = $this->getJson($url)->assertOk()->assertJsonPath('total', 3);
        $this->assertStringNotContainsString('FIXTURE_', $all->getContent());
        $this->assertStringContainsString('safe name', $all->getContent());
        $this->getJson($url . '?keyword=0')->assertOk()->assertJsonPath('total', 1);
        $this->getJson($url . '?keyword=FIXTURE_LEGACY_CONFIG')->assertOk()->assertJsonPath('total', 0);
        $this->getJson($url . '?keyword=FIXTURE_LEGACY_QUERY')->assertOk()->assertJsonPath('total', 0);
    }

    private function setupNetwork(): void
    {
        foreach ([
            '2025_01_05_131425_create_v2_server_table.php',
            '2026_04_11_000001_add_machine_support.php',
        ] as $migration) {
            (require database_path('migrations/' . $migration))->up();
        }
        DB::table('v2_server_machine')->insert(['id' => 1, 'name' => 'fixture host', 'token' => 'fixture']);
        DB::table('v2_server_route')->insert([
            'id' => 1, 'remarks' => 'fixture route', 'match' => '[]', 'action' => 'block',
            'created_at' => 100, 'updated_at' => 100,
        ]);
        DB::table('v2_server')->insert([
            'id' => 1, 'type' => 'shadowsocks', 'name' => 'fixture node', 'rate' => 1,
            'host' => 'node.fixture.test', 'port' => '1234', 'server_port' => 1234,
            'machine_id' => 1, 'route_ids' => '["1"]',
        ]);
    }

    public function test_machine_deletion_rolls_back_detach_on_failure_and_notifies_after_success(): void
    {
        $this->setupNetwork();
        Redis::shouldReceive('publish')->once()->withArgs(fn ($channel, $message) =>
            $channel === 'node:push'
            && json_decode($message, true)['data']['nodes'] === []
            && DB::table('v2_server_machine')->count() === 0);
        DB::statement("CREATE TRIGGER stop_drop BEFORE DELETE ON v2_server_machine BEGIN SELECT RAISE(ABORT, 'fixture rollback'); END");
        $url = $this->admin . '/server/machine/drop';
        $this->postJson($url, ['id' => 1])->assertServerError();
        $this->assertDatabaseHas('v2_server_machine', ['id' => 1]);
        $this->assertDatabaseHas('v2_server', ['id' => 1, 'machine_id' => 1]);
        DB::statement('DROP TRIGGER stop_drop');
        $this->postJson($url, ['id' => 1])->assertOk()->assertJsonPath('data', true);
        $this->assertDatabaseMissing('v2_server_machine', ['id' => 1]);
        $this->assertDatabaseHas('v2_server', ['id' => 1, 'machine_id' => null]);
    }

    public function test_route_cannot_be_deleted_until_its_node_unlinks_and_stale_knowledge_returns_not_found(): void
    {
        $this->setupNetwork();
        $url = $this->admin . '/server/route/drop';
        $this->postJson($url, ['id' => 1])->assertJsonFragment(['message' => '规则仍被节点「fixture node」引用，请先解除关联']);
        $this->assertDatabaseHas('v2_server_route', ['id' => 1]);
        DB::table('v2_server')->update(['route_ids' => '[]']);
        $this->postJson($url, ['id' => 1])->assertOk()->assertJsonPath('data', true);
        $this->assertDatabaseMissing('v2_server_route', ['id' => 1]);
        $this->getJson($this->admin . '/knowledge/fetch?id=123')->assertJsonFragment(['message' => '文档不存在']);
    }

    public function test_calendar_day_rank_keeps_the_full_day_and_compares_the_previous_day(): void
    {
        $this->setupNetwork();
        Redis::shouldReceive('connection')->once()->andReturn(new \stdClass());
        foreach (['2026-12-09' => 90, '2026-12-10' => 120, '2026-12-11' => 150] as $day => $value) {
            DB::table('v2_stat_server')->insert([
                'server_id' => 1, 'server_type' => 'shadowsocks', 'u' => $value, 'd' => 0,
                'record_type' => 'd', 'record_at' => (new \DateTimeImmutable($day, new \DateTimeZone('Asia/Shanghai')))->getTimestamp(),
                'created_at' => 100, 'updated_at' => 100,
            ]);
        }
        $this->getJson($this->admin . '/stat/getTrafficRank?type=node&start_date=2026-12-10&end_date=2026-12-10')
            ->assertOk()->assertJsonPath('data.0.value', 120)->assertJsonPath('data.0.previousValue', 90);
        $this->getJson($this->admin . '/stat/getTrafficRank?type=node&start_date=2026-12-10')
            ->assertUnprocessable();
    }

    public function test_dashboard_and_daily_income_agree_across_midnight_and_month_boundary(): void
    {
        $this->setupNetwork();
        DB::table('v2_server')->delete();
        Redis::shouldReceive('connection')->andReturn(new \stdClass());
        $zone = 'Asia/Shanghai';
        $at = fn (string $when) => Carbon::parse($when, $zone)->timestamp;
        $previousZone = date_default_timezone_get();
        date_default_timezone_set($zone);
        Carbon::setTestNow(Carbon::parse('2026-12-01 12:00:00', $zone));
        try {
            foreach ([
                ['2026-11-30 23:58:00', '2026-12-01 00:00:00', 100, Order::STATUS_COMPLETED],
                ['2026-11-30 23:50:00', '2026-11-30 23:59:59', 300, Order::STATUS_PROCESSING],
                ['2026-12-01 01:00:00', null, 900, Order::STATUS_PENDING],
                ['2026-12-01 02:00:00', '2026-12-01 02:01:00', 500, Order::STATUS_CANCELLED],
                ['2026-11-01 00:00:00', null, 700, Order::STATUS_COMPLETED],
            ] as $i => [$created, $paid, $amount, $status]) {
                DB::table('v2_order')->insert([
                    'user_id' => 1, 'plan_id' => 1, 'trade_no' => 'REVENUE-' . $i,
                    'type' => Order::TYPE_NEW_PURCHASE, 'period' => 'monthly', 'total_amount' => $amount,
                    'status' => $status, 'created_at' => $at($created), 'updated_at' => $at($created),
                    'paid_at' => $paid === null ? null : $at($paid),
                ]);
            }
            $stat = app(StatisticalService::class);
            foreach ([
                ['2026-11-30', '2026-12-01', 2, 300],
                ['2026-12-01', '2026-12-02', 2, 100],
            ] as [$from, $to, $createdCount, $paidAmount]) {
                $stat->setStartAt($at($from));
                $stat->setEndAt($at($to));
                $data = $stat->generateStatData();
                $this->assertSame($createdCount, $data['order_count']);
                $this->assertSame(1, $data['paid_count']);
                $this->assertSame($paidAmount, (int) $data['paid_total']);
                DB::table('v2_stat')->insert($data + [
                    'record_at' => $at($from), 'record_type' => 'd',
                    'created_at' => $at($from), 'updated_at' => $at($from),
                ]);
            }
            $this->getJson($this->admin . '/stat/getStats')->assertOk()
                ->assertJsonPath('data.todayIncome', 100)
                ->assertJsonPath('data.currentMonthIncome', 100)
                ->assertJsonPath('data.lastMonthIncome', 300);
            $this->getJson($this->admin . '/stat/getOverride')->assertOk()
                ->assertJsonPath('data.day_income', 100)
                ->assertJsonPath('data.month_income', 100)
                ->assertJsonPath('data.last_month_income', 300);
            $this->getJson($this->admin . '/stat/getOrder?start_date=2026-12-01&end_date=2026-12-01')
                ->assertOk()->assertJsonPath('data.summary.paid_total', 100);
        } finally {
            Carbon::setTestNow();
            date_default_timezone_set($previousZone);
        }
    }

    public function test_closed_new_purchase_still_allows_an_eligible_renewal(): void
    {
        $plan = new Plan();
        $plan->forceFill(['id' => 1, 'prices' => [Plan::PERIOD_MONTHLY => 100], 'show' => true, 'sell' => false, 'renew' => true]);
        $service = new PlanService($plan);
        $user = User::findOrFail(1);
        $user->plan_id = 1;
        $user->expired_at = time() + 86400;
        $service->validatePurchase($user, Plan::PERIOD_MONTHLY);
        foreach ([null, 1] as $planId) {
            $user->plan_id = $planId;
            $user->expired_at = time() - 1;
            try {
                $service->validatePurchase($user, Plan::PERIOD_MONTHLY);
                $this->fail('Closed new purchases must be rejected');
            } catch (ApiException $e) {
                $this->assertSame(__('This subscription has been sold out, please choose another subscription'), $e->getMessage());
            }
        }
        $plan->sell = true;
        $service->validatePurchase($user, Plan::PERIOD_MONTHLY);
    }

    public function test_failed_plugin_lifecycle_does_not_persist_the_target_flag(): void
    {
        DB::table('v2_plugins')->insert([
            'code' => 'fixture', 'name' => 'Fixture', 'version' => '1.0.0',
            'is_enabled' => false, 'created_at' => now(), 'updated_at' => now(),
        ]);
        $plugin = \Mockery::mock(AbstractPlugin::class);
        $plugin->shouldReceive('boot')->once()->andThrow(new \RuntimeException('fixture boot'));
        $plugin->shouldReceive('boot')->once()->andReturnNull();
        $plugin->shouldReceive('cleanup')->once()->andThrow(new \RuntimeException('fixture cleanup'));
        $plugin->shouldReceive('cleanup')->once()->andReturnNull();

        $manager = \Mockery::mock(PluginManager::class)->makePartial()->shouldAllowMockingProtectedMethods();
        $manager->shouldReceive('loadPlugin')->with('fixture')->andReturn($plugin);
        foreach (['registerServiceProvider', 'loadRoutes', 'loadViews'] as $method) {
            $manager->shouldReceive($method)->with('fixture')->andReturnNull();
        }

        foreach (['enable' => ['fixture boot', 0, 1], 'disable' => ['fixture cleanup', 1, 0]] as $action => [$error, $before, $after]) {
            try {
                $manager->$action('fixture');
                $this->fail('A failing lifecycle hook must surface the error');
            } catch (\RuntimeException $e) {
                $this->assertSame($error, $e->getMessage());
            }
            $this->assertDatabaseHas('v2_plugins', ['code' => 'fixture', 'is_enabled' => $before]);
            $this->assertTrue($manager->$action('fixture'));
            $this->assertDatabaseHas('v2_plugins', ['code' => 'fixture', 'is_enabled' => $after]);
        }
    }

    public function test_plan_gift_templates_require_an_existing_reward_plan_before_writing(): void
    {
        (require database_path('migrations/2025_07_01_122908_create_gift_card_tables.php'))->up();
        DB::table('v2_plan')->insert([
            'id' => 1, 'name' => 'fixture plan', 'transfer_enable' => 10, 'group_id' => 1,
            'created_at' => 100, 'updated_at' => 100,
        ]);
        $create = $this->admin . '/gift-card/create-template';
        $update = $this->admin . '/gift-card/update-template';
        $base = ['name' => 'fixture card', 'type' => 2];
        $this->postJson($create, $base + ['rewards' => ['balance' => 100]])
            ->assertUnprocessable()->assertJsonValidationErrors('rewards.plan_id');
        $this->postJson($create, $base + ['rewards' => ['plan_id' => 99]])
            ->assertUnprocessable()->assertJsonValidationErrors('rewards.plan_id');
        $this->assertDatabaseCount('v2_gift_card_template', 0);
        $id = $this->postJson($create, $base + ['rewards' => ['plan_id' => 1]])
            ->assertOk()->assertJsonPath('data.rewards.plan_id', 1)->json('data.id');
        $this->postJson($update, ['id' => $id, 'rewards' => ['balance' => 100]])
            ->assertUnprocessable()->assertJsonValidationErrors('rewards.plan_id');
        $this->postJson($update, ['id' => $id, 'name' => 'renamed'])
            ->assertOk()->assertJsonPath('data.rewards.plan_id', 1);
        $this->postJson($create, ['name' => 'general card', 'type' => 1, 'rewards' => ['balance' => 100]])
            ->assertOk();
    }

    public function test_gift_filters_respect_expiry_and_use_count_before_pagination(): void
    {
        (require database_path('migrations/2025_07_01_122908_create_gift_card_tables.php'))->up();
        DB::table('v2_gift_card_template')->insert([
            'id' => 1, 'name' => 'fixture gift', 'type' => 1, 'status' => 1, 'admin_id' => 1,
            'rewards' => '{"balance":100}', 'created_at' => 100, 'updated_at' => 100,
        ]);
        foreach ([[1, 0, 0, time() - 60], [2, 0, 0, time() + 60], [3, 1, 1, time() - 60], [4, 3, 0, null]] as [$id, $state, $used, $expiry]) {
            DB::table('v2_gift_card_code')->insert([
                'id' => $id, 'template_id' => 1, 'code' => 'FIXTURE-' . $id,
                'status' => $state, 'expires_at' => $expiry, 'usage_count' => $used,
                'max_usage' => 1, 'created_at' => 100, 'updated_at' => 100,
            ]);
        }
        $url = $this->admin . '/gift-card/codes';
        foreach ([0 => 2, 1 => 3, 2 => 1, 3 => 4] as $filter => $expected) {
            $this->getJson("$url?status=$filter&per_page=1")->assertOk()->assertJsonPath('total', 1)
                ->assertJsonPath('data.0.id', $expected);
        }
    }

    public function test_reset_failure_does_not_complete_paid_order_or_consume_gift_card(): void
    {
        Queue::fake([NodeUserSyncJob::class]);
        require_once database_path('migrations/2025_06_21_000002_create_traffic_reset_logs_table.php');
        (new \CreateTrafficResetLogsTable())->up();
        (require database_path('migrations/2025_01_10_152139_add_device_limit_column.php'))->up();
        Schema::table('v2_user', function (Blueprint $table) {
            $table->integer('next_reset_at')->nullable();
            $table->integer('last_reset_at')->nullable();
            $table->integer('reset_count')->default(0);
        });
        (require database_path('migrations/2025_07_01_122908_create_gift_card_tables.php'))->up();
        DB::table('v2_plan')->insert([
            'id' => 1, 'group_id' => 1, 'transfer_enable' => 1, 'name' => 'fixture plan',
            'reset_traffic_method' => 2, 'created_at' => 100, 'updated_at' => 100,
        ]);
        DB::table('v2_user')->where('id', 1)->update(['plan_id' => 1, 'group_id' => 1, 'u' => 640, 'd' => 320]);
        DB::table('v2_order')->insert([
            'id' => 1, 'user_id' => 1, 'plan_id' => 1, 'trade_no' => 'FIXTURE-RESET',
            'total_amount' => 100, 'type' => Order::TYPE_RESET_TRAFFIC,
            'period' => Plan::PERIOD_RESET_TRAFFIC, 'status' => Order::STATUS_PROCESSING,
            'created_at' => 100, 'updated_at' => 100,
        ]);
        DB::table('v2_gift_card_template')->insert([
            'id' => 1, 'name' => 'fixture gift', 'type' => 1, 'status' => 1, 'admin_id' => 1,
            'rewards' => '{"reset_package":true}', 'created_at' => 100, 'updated_at' => 100,
        ]);
        DB::table('v2_gift_card_code')->insert([
            'id' => 1, 'template_id' => 1, 'code' => 'FIXTURE-CODE', 'created_at' => 100, 'updated_at' => 100,
        ]);
        DB::statement("CREATE TRIGGER fail_reset_log BEFORE INSERT ON v2_traffic_reset_logs BEGIN SELECT RAISE(ABORT, 'fixture rollback'); END");

        $order = new OrderService(Order::findOrFail(1));
        $gift = fn () => (new GiftCardService('FIXTURE-CODE'))->setUser(User::findOrFail(1))->redeem();
        foreach ([fn () => $order->open(), $gift] as $action) {
            try {
                $action();
                $this->fail('A failed reset must stop the operation');
            } catch (\RuntimeException|ApiException $e) {
                $this->assertSame(__('traffic_reset.reset_failed'), $e->getMessage());
            }
        }
        $this->assertDatabaseHas('v2_order', ['id' => 1, 'status' => Order::STATUS_PROCESSING]);
        $this->assertDatabaseHas('v2_gift_card_code', ['id' => 1, 'usage_count' => 0]);
        $this->assertDatabaseHas('v2_user', ['id' => 1, 'u' => 640, 'd' => 320]);
        $this->assertDatabaseCount('v2_gift_card_usage', 0);

        DB::statement('DROP TRIGGER fail_reset_log');
        $order->open();
        $this->assertDatabaseHas('v2_order', ['id' => 1, 'status' => Order::STATUS_COMPLETED]);
        DB::table('v2_user')->where('id', 1)->update(['u' => 100]);
        $gift();
        $this->assertDatabaseHas('v2_gift_card_code', ['id' => 1, 'usage_count' => 1]);
        $this->assertDatabaseHas('v2_user', ['id' => 1, 'u' => 0, 'd' => 0]);
        $this->assertDatabaseCount('v2_traffic_reset_logs', 2);
    }
}

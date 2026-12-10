<?php

namespace Tests\Feature\Admin;

use App\Jobs\OrderHandleJob;
use App\Models\Order;
use App\Models\User;
use App\Services\Plugin\AbstractPlugin;
use App\Services\Plugin\HookManager;
use App\Services\Plugin\PluginManager;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class DisabledPaymentChannelTest extends TestCase
{
    public function test_disabled_channel_keeps_verifying_bound_payments_without_accepting_new_checkouts(): void
    {
        config()->set([
            'database.default' => 'sqlite',
            'database.connections.sqlite.database' => ':memory:',
            'session.driver' => 'array',
            'cache.default' => 'array',
        ]);
        foreach ([
            '2023_03_19_000000_create_v2_tables.php',
            '2025_01_18_140511_create_plugins_table.php',
            '2026_03_11_000001_replace_v2_log_with_admin_audit_log.php',
        ] as $file) {
            (require database_path('migrations/' . $file))->up();
        }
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
        $admin = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key'))));
        foreach ([1 => 'fixture-primary', 2 => 'fixture-other'] as $id => $uuid) {
            DB::table('v2_payment')->insert([
                'id' => $id, 'uuid' => $uuid, 'payment' => 'Fixture', 'name' => 'Fixture channel',
                'config' => '{}', 'enable' => true, 'created_at' => 100, 'updated_at' => 100,
            ]);
        }
        foreach ([
            [1, 'EXISTING', null, Order::STATUS_PENDING],
            [2, 'NEW', null, Order::STATUS_PENDING],
            [3, 'OTHER', 2, Order::STATUS_PENDING],
            [4, 'CANCELLED', 1, Order::STATUS_CANCELLED],
        ] as [$id, $trade, $paymentId, $status]) {
            DB::table('v2_order')->insert([
                'id' => $id, 'trade_no' => $trade, 'user_id' => 1, 'plan_id' => 1, 'payment_id' => $paymentId,
                'type' => Order::TYPE_NEW_PURCHASE, 'period' => 'monthly', 'total_amount' => 100,
                'status' => $status, 'created_at' => 100, 'updated_at' => 100,
            ]);
        }

        $plugin = new class('fixture') extends AbstractPlugin {
            public function pay(array $order): array
            {
                return ['type' => 1, 'data' => 'isolated fixture checkout'];
            }

            public function notify(array $event): array|bool
            {
                if (($event['verified_by_fixture'] ?? null) !== true) {
                    return false;
                }
                return ['trade_no' => $event['order'], 'callback_no' => 'FIXTURE-RECEIPT'];
            }
        };
        $manager = $this->mock(PluginManager::class);
        $manager->shouldReceive('initializeEnabledPlugins')->andReturnNull();
        $manager->shouldReceive('getEnabledPaymentPlugins')->andReturn([$plugin]);
        HookManager::registerFilter('available_payment_methods', fn ($methods) =>
            $methods + ['Fixture' => ['plugin_code' => 'fixture']]);
        Bus::fake([OrderHandleJob::class]);

        $checkout = '/api/v1/user/order/checkout';
        $notify = '/api/v1/guest/payment/notify/Fixture/fixture-primary';
        $this->postJson($checkout, ['trade_no' => 'EXISTING', 'method' => 1])->assertOk();
        $this->assertDatabaseHas('v2_order', ['id' => 1, 'payment_id' => 1]);
        $this->postJson($admin . '/payment/show', ['id' => 1])->assertOk();
        $this->assertDatabaseHas('v2_payment', ['id' => 1, 'enable' => 0]);
        $this->postJson($checkout, ['trade_no' => 'NEW', 'method' => 1])->assertStatus(400);

        $this->postJson($notify, ['order' => 'EXISTING', 'verified_by_fixture' => false])->assertStatus(422);
        $this->assertDatabaseHas('v2_order', ['id' => 1, 'status' => Order::STATUS_PENDING]);
        foreach (['NEW', 'OTHER', 'CANCELLED', 'MISSING'] as $name) {
            $this->postJson($notify, ['order' => $name, 'verified_by_fixture' => true])->assertStatus(400);
        }

        $this->postJson($notify, ['order' => 'EXISTING', 'verified_by_fixture' => true])->assertOk()->assertContent('success');
        $this->postJson($notify, ['order' => 'EXISTING', 'verified_by_fixture' => true])->assertOk()->assertContent('success');
        $this->assertDatabaseHas('v2_order', ['id' => 1, 'status' => Order::STATUS_PROCESSING, 'callback_no' => 'FIXTURE-RECEIPT']);
        $this->assertDatabaseHas('v2_order', ['id' => 2, 'status' => Order::STATUS_PENDING, 'payment_id' => null]);
        $this->assertDatabaseHas('v2_order', ['id' => 3, 'status' => Order::STATUS_PENDING, 'payment_id' => 2]);
        $this->assertDatabaseHas('v2_order', ['id' => 4, 'status' => Order::STATUS_CANCELLED]);
        Bus::assertDispatchedSyncTimes(OrderHandleJob::class, 1);
    }
}

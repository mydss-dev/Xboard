<?php

namespace Tests\Feature\Admin;

use App\Jobs\OrderHandleJob;
use App\Models\Coupon;
use App\Models\Order;
use App\Models\User;
use App\Services\OrderService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class CouponReservationTest extends TestCase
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
            '2025_01_18_140511_create_plugins_table.php',
            '2026_03_11_000001_replace_v2_log_with_admin_audit_log.php',
            '2026_12_10_000003_record_order_coupon_use_reservation.php',
        ] as $file) {
            (require database_path('migrations/' . $file))->up();
        }
        Schema::table('v2_plan', function (Blueprint $table) {
            $table->json('prices')->nullable();
            $table->boolean('sell')->default(false);
        });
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
        DB::table('v2_plan')->insert([
            'id' => 1, 'name' => 'fixture plan', 'prices' => '{"monthly":10}', 'show' => true, 'sell' => true,
            'group_id' => 1, 'transfer_enable' => 1, 'created_at' => 100, 'updated_at' => 100,
        ]);
        Sanctum::actingAs(User::findOrFail(1));
        $this->admin = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key'))));
    }

    public function test_checkout_rounds_catalog_prices_to_the_correct_cent(): void
    {
        DB::table('v2_plan')->where('id', 1)->update(['prices' => '{"monthly":19.99}']);
        $response = $this->postJson('/api/v1/user/order/save', [
            'plan_id' => 1, 'period' => 'month_price',
        ])->assertOk();

        $this->assertDatabaseHas('v2_order', [
            'trade_no' => $response->json('data'), 'total_amount' => 1999,
        ]);
    }

    private function makeCoupon(?int $remaining): Coupon
    {
        return Coupon::create([
            'code' => 'RESERVATION-FIXTURE', 'name' => 'Fixture coupon', 'type' => 1, 'value' => 100,
            'show' => true, 'limit_use' => $remaining, 'started_at' => time() - 60, 'ended_at' => time() + 3600,
        ]);
    }

    private function order(Coupon $coupon): Order
    {
        $response = $this->postJson('/api/v1/user/order/save', [
            'plan_id' => 1, 'period' => 'month_price', 'coupon_code' => $coupon->code,
        ])->assertOk();

        return Order::where('trade_no', $response->json('data'))->firstOrFail();
    }

    public function test_manual_and_timer_cancellation_return_one_reserved_use_each(): void
    {
        $coupon = $this->makeCoupon(1);
        $order = $this->order($coupon);
        $this->assertTrue($order->coupon_use_reserved);
        $this->assertSame(0, $coupon->refresh()->limit_use);
        $staleRetry = new OrderService($order);

        $this->postJson($this->admin . '/order/cancel', ['trade_no' => $order->trade_no])->assertOk()->assertJsonPath('data', true);
        $this->assertFalse($staleRetry->cancel());
        $this->assertSame(Order::STATUS_CANCELLED, Order::findOrFail($order->id)->status);
        $this->assertSame(1, $coupon->refresh()->limit_use);

        $order = $this->order($coupon);
        $job = new OrderHandleJob($order->trade_no);
        $job->handle();
        $this->assertSame(Order::STATUS_PENDING, $order->refresh()->status);
        $this->assertSame(0, $coupon->refresh()->limit_use);

        DB::table('v2_order')->where('id', $order->id)->update(['created_at' => time() - 7201]);
        $job->handle();
        $job->handle();
        $this->assertSame(Order::STATUS_CANCELLED, $order->refresh()->status);
        $this->assertSame(1, $coupon->refresh()->limit_use);
    }

    public function test_paid_orders_do_not_return_reserved_uses(): void
    {
        Bus::fake([OrderHandleJob::class]);
        $coupon = $this->makeCoupon(1);
        $order = $this->order($coupon);
        $this->assertTrue((new OrderService($order))->paid('fixture-payment'));
        $this->assertFalse((new OrderService($order))->cancel());
        $this->assertSame(Order::STATUS_PROCESSING, $order->refresh()->status);
        $this->assertSame(0, $coupon->refresh()->limit_use);
    }

    public function test_unknown_historical_and_unlimited_orders_do_not_inflate_an_edited_coupon(): void
    {
        $coupon = $this->makeCoupon(null);
        $order = $this->order($coupon);
        $this->assertFalse($order->coupon_use_reserved);
        $coupon->update(['limit_use' => 6]);
        $this->assertTrue((new OrderService($order))->cancel());
        $this->assertSame(6, $coupon->refresh()->limit_use);

        $old = $this->order($coupon);
        DB::table('v2_order')->where('id', $old->id)->update(['coupon_use_reserved' => null]);
        $this->assertTrue((new OrderService($old))->cancel());
        $this->assertSame(5, $coupon->refresh()->limit_use);

        $new = $this->order($coupon);
        $coupon->update(['limit_use' => null]);
        $this->assertTrue((new OrderService($new))->cancel());
        $this->assertNull($coupon->refresh()->limit_use);
    }

    public function test_failed_order_creation_rolls_back_the_coupon_reservation(): void
    {
        $coupon = $this->makeCoupon(1);
        DB::statement("CREATE TRIGGER fail_fixture_order_creation BEFORE INSERT ON v2_order BEGIN SELECT RAISE(ABORT, 'fixture rollback'); END");

        $this->postJson('/api/v1/user/order/save', [
            'plan_id' => 1, 'period' => 'month_price', 'coupon_code' => $coupon->code,
        ])->assertServerError();
        $this->assertSame(1, $coupon->refresh()->limit_use);
        $this->assertDatabaseCount('v2_order', 0);

        DB::statement('DROP TRIGGER fail_fixture_order_creation');
        $order = $this->order($coupon);
        $this->assertTrue($order->coupon_use_reserved);
        $this->assertSame(0, $coupon->refresh()->limit_use);
    }

    public function test_cancellation_rollback_does_not_consume_retry_or_restore_balance_early(): void
    {
        $coupon = $this->makeCoupon(1);
        DB::table('v2_user')->where('id', 1)->update(['balance' => 50]);
        $order = $this->order($coupon);
        $this->assertSame(50, $order->balance_amount);
        $this->assertSame(0, User::findOrFail(1)->balance);
        DB::statement("CREATE TRIGGER fail_fixture_coupon_release BEFORE UPDATE ON v2_coupon BEGIN SELECT RAISE(ABORT, 'fixture rollback'); END");

        $this->assertFalse((new OrderService($order))->cancel());
        $this->assertSame(Order::STATUS_PENDING, $order->refresh()->status);
        $this->assertSame(0, $coupon->refresh()->limit_use);
        $this->assertSame(0, User::findOrFail(1)->balance);

        DB::statement('DROP TRIGGER fail_fixture_coupon_release');
        $this->assertTrue((new OrderService($order))->cancel());
        $this->assertSame(1, $coupon->refresh()->limit_use);
        $this->assertSame(50, User::findOrFail(1)->balance);
    }
}

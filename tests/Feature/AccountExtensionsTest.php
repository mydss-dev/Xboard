<?php

namespace Tests\Feature;

use App\Exceptions\ApiException;
use App\Models\BalanceRecharge;
use App\Models\Payment;
use App\Models\User;
use App\Services\BalanceRechargeService;
use App\Services\TelegramBindingService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class AccountExtensionsTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:', 'cache.default' => 'array', 'cache.stores.redis.driver' => 'array']);
        DB::purge('sqlite');
        Schema::create('v2_user', function (Blueprint $t) {
            $t->id(); $t->string('email')->unique(); $t->string('password');
            $t->string('password_algo')->nullable(); $t->string('password_salt')->nullable();
            $t->bigInteger('telegram_id')->nullable(); $t->integer('balance')->default(0);
            $t->integer('next_reset_at')->nullable(); $t->integer('plan_id')->nullable();
            $t->integer('created_at')->nullable(); $t->integer('updated_at')->nullable();
        });
        Schema::create('v2_settings', function (Blueprint $t) { $t->id(); $t->string('name'); $t->text('value')->nullable(); $t->timestamps(); });
        Schema::create('v2_payment', function (Blueprint $t) {
            $t->id(); $t->string('payment'); $t->string('name')->default('Test'); $t->string('uuid')->default('test');
            $t->boolean('enable')->default(true); $t->integer('sort')->default(0);
            $t->integer('handling_fee_fixed')->default(0); $t->decimal('handling_fee_percent')->default(0);
            $t->text('config')->nullable(); $t->integer('created_at')->nullable(); $t->integer('updated_at')->nullable();
        });
        (require database_path('migrations/2026_11_30_000001_create_account_extensions.php'))->up();
        config(['account_extensions.recharge_enabled' => true, 'account_extensions.frontend_url' => 'https://frontend.example', 'account_extensions.recharge_min_cents' => 100, 'account_extensions.recharge_max_cents' => 1000000]);
    }

    private function user(): User
    {
        return User::create(['email' => bin2hex(random_bytes(6)) . '@example.test', 'password' => password_hash('Test-password', PASSWORD_DEFAULT)]);
    }

    public function test_binding_token_is_hashed_one_time_and_replaced_by_new_challenge(): void
    {
        $user = $this->user(); $service = new TelegramBindingService();
        $first = $service->issue($user->id); $second = $service->issue($user->id);
        $this->assertLessThanOrEqual(64, strlen('bind_' . $second['token']));
        $this->assertNotSame($second['token'], DB::table('v2_telegram_binding_challenge')->value('token_hash'));
        try { $service->consume($first['token'], 1001); $this->fail('Replaced token accepted'); } catch (ApiException $e) { $this->assertSame(422, $e->getCode()); }
        $service->consume($second['token'], 1001);
        $this->assertSame(1001, (int) $user->fresh()->telegram_id);
        $this->assertSame(0, DB::table('v2_telegram_binding_challenge')->count());
        $this->expectException(ApiException::class); $service->consume($second['token'], 1002);
    }

    public function test_expired_token_does_not_bind_and_same_telegram_cannot_bind_two_users(): void
    {
        $a = $this->user(); $b = $this->user(); $service = new TelegramBindingService();
        $expired = $service->issue($a->id);
        DB::table('v2_telegram_binding_challenge')->where('user_id', $a->id)->update(['expires_at' => time()-1]);
        try { $service->consume($expired['token'], 2001); $this->fail('Expired token accepted'); } catch (ApiException $e) { $this->assertNull($a->fresh()->telegram_id); }
        $valid = $service->issue($a->id); $service->consume($valid['token'], 2001);
        $other = $service->issue($b->id);
        try { $service->consume($other['token'], 2001); $this->fail('Duplicate Telegram accepted'); } catch (ApiException $e) { $this->assertSame(409, $e->getCode()); }
        $service->unbind($a->id); $service->consume($other['token'], 2001);
        $this->assertSame(2001, (int) $b->fresh()->telegram_id);
    }

    public function test_create_is_idempotent_and_payment_only_credits_once_without_changing_subscription(): void
    {
        $user = $this->user(); $method = Payment::create(['payment' => 'EPay', 'handling_fee_fixed' => 25]);
        $service = new BalanceRechargeService();
        $a = $service->create($user->id, 1000, $method->id, 'request-a');
        $b = $service->create($user->id, 1000, $method->id, 'request-a');
        $this->assertSame($a->id, $b->id); $this->assertSame(1025, $a->pay_amount);
        $service->credit($a->trade_no, $method->id, 1025, 'gateway-one');
        $service->credit($b->trade_no, $method->id, 1025, 'gateway-one');
        $this->assertSame(1000, $user->fresh()->balance); $this->assertSame('paid', $a->fresh()->status);
        $this->assertSame(1, BalanceRecharge::count());
    }

    public function test_amount_or_method_mismatch_cannot_credit_balance(): void
    {
        $user = $this->user(); $method = Payment::create(['payment' => 'EPay']); $service = new BalanceRechargeService();
        $order = $service->create($user->id, 1000, $method->id, 'request-b');
        foreach ([[$method->id, 1], [$method->id+1, 1000]] as [$paymentId, $amount]) {
            try { $service->credit($order->trade_no, $paymentId, $amount, 'gateway-two'); $this->fail('Mismatched payment accepted'); } catch (ApiException $e) { $this->assertSame(422, $e->getCode()); }
        }
        $this->assertSame(0, $user->fresh()->balance); $this->assertSame('pending', $order->fresh()->status);
    }

    public function test_same_callback_cannot_credit_different_orders_and_transaction_rolls_back(): void
    {
        $user = $this->user(); $method = Payment::create(['payment' => 'EPay']); $service = new BalanceRechargeService();
        $a = $service->create($user->id, 1000, $method->id, 'request-one'); $b = $service->create($user->id, 1000, $method->id, 'request-two');
        $service->credit($a->trade_no, $method->id, 1000, 'same-callback');
        try { $service->credit($b->trade_no, $method->id, 1000, 'same-callback'); $this->fail('Reused gateway id accepted'); } catch (\Illuminate\Database\QueryException $e) { $this->assertSame(1000, $user->fresh()->balance); }
        $this->assertSame('pending', $b->fresh()->status);
    }

    public function test_disabled_recharge_rejects_new_orders_and_unknown_adapters_are_excluded(): void
    {
        $user = $this->user(); $method = Payment::create(['payment' => 'EPay']); Payment::create(['payment' => 'Other']);
        $this->assertSame(1, BalanceRechargeService::methods()->count());
        config(['account_extensions.recharge_enabled' => false]);
        $this->expectException(ApiException::class); (new BalanceRechargeService())->create($user->id, 1000, $method->id, 'disabled');
    }

    public function test_signed_money_requires_exact_decimal_format(): void
    {
        $this->assertSame(1234, BalanceRechargeService::cents('12.34')); $this->assertSame(1200, BalanceRechargeService::cents('12')); $this->assertSame(10, BalanceRechargeService::cents('0.1'));
        foreach (['1e3', '-1', '0.001', [], 1.2, ' 10', '01.00'] as $input) {
            try { BalanceRechargeService::cents($input); $this->fail('Invalid amount accepted'); } catch (ApiException $e) { $this->assertSame(422, $e->getCode()); }
        }
    }

    public function test_recharge_routes_require_authentication_and_order_ownership(): void
    {
        $this->withoutMiddleware([\App\Http\Middleware\InitializePlugins::class]);
        $this->getJson('/api/v1/user/recharge/fetch')->assertStatus(403);
        $user = $this->user(); $other = $this->user(); $method = Payment::create(['payment' => 'EPay']);
        $order = (new BalanceRechargeService())->create($other->id, 1000, $method->id, 'other-order');
        \Laravel\Sanctum\Sanctum::actingAs($user);
        $this->getJson('/api/v1/user/recharge/detail?trade_no=' . $order->trade_no)->assertStatus(404);
        $this->postJson('/api/v1/user/recharge/create', ['amount' => 1000, 'payment_id' => $method->id, 'request_key' => '63e07090-3ab0-4c5e-8fbf-b79a276bf6ad'])->assertOk()->assertJsonPath('data.amount', 1000);
        $this->postJson('/api/v1/user/recharge/create', ['amount' => '1e3', 'payment_id' => $method->id, 'request_key' => 'another'])->assertStatus(422);
        $this->getJson('/api/v1/user/recharge/fetch')->assertOk()->assertJsonCount(1, 'data.data');
    }

    public function test_unbind_requires_password_and_only_changes_authenticated_user(): void
    {
        $this->withoutMiddleware([\App\Http\Middleware\InitializePlugins::class]);
        $a = $this->user(); $a->telegram_id = 9001; $a->save();
        $b = $this->user(); $b->telegram_id = 9002; $b->save();
        \Laravel\Sanctum\Sanctum::actingAs($a);
        $this->postJson('/api/v1/user/telegram/unbind', ['password' => 'wrong'])->assertStatus(422);
        $this->assertSame(9001, (int) $a->fresh()->telegram_id);
        $this->postJson('/api/v1/user/telegram/unbind', ['password' => 'Test-password', 'user_id' => $b->id])->assertOk();
        $this->assertNull($a->fresh()->telegram_id); $this->assertSame(9002, (int) $b->fresh()->telegram_id);
    }

    public function test_epay_verifier_rejects_tampered_money_before_any_credit(): void
    {
        require_once base_path('plugins-core/Epay/Plugin.php');
        $plugin = new \Plugin\Epay\Plugin('epay'); $plugin->setConfig(['pid' => 'merchant-test', 'key' => 'test-only-secret']);
        $payload = ['pid' => 'merchant-test', 'trade_status' => 'TRADE_SUCCESS', 'out_trade_no' => 'RC-test', 'trade_no' => 'gateway-test', 'money' => '10.00'];
        ksort($payload); $payload['sign'] = md5(stripslashes(urldecode(http_build_query($payload))) . 'test-only-secret'); $payload['sign_type'] = 'MD5';
        $this->assertSame('RC-test', $plugin->notify($payload)['trade_no']);
        $payload['money'] = '0.01'; $this->assertFalse($plugin->notify($payload));
        $payload['money'] = '10.00'; $payload['pid'] = 'other-merchant'; $this->assertFalse($plugin->notify($payload));
    }

    public function test_verified_callback_route_credits_once_and_rejects_bad_signature(): void
    {
        $this->withoutMiddleware([\App\Http\Middleware\InitializePlugins::class]);
        require_once base_path('plugins-core/Epay/Plugin.php');
        $plugin = new \Plugin\Epay\Plugin('epay'); $plugin->boot();
        $manager = \Mockery::mock(\App\Services\Plugin\PluginManager::class);
        $manager->shouldReceive('getEnabledPaymentPlugins')->andReturn([$plugin]);
        $this->app->instance(\App\Services\Plugin\PluginManager::class, $manager);
        $user = $this->user();
        $payment = Payment::create(['payment' => 'EPay', 'uuid' => 'callback-test', 'config' => ['pid' => 'merchant-test', 'key' => 'test-only-secret']]);
        $order = (new BalanceRechargeService())->create($user->id, 1000, $payment->id, 'callback-order');
        $payload = ['pid' => 'merchant-test', 'trade_status' => 'TRADE_SUCCESS', 'out_trade_no' => $order->trade_no, 'trade_no' => 'signed-gateway-id', 'money' => '10.00'];
        ksort($payload); $payload['sign'] = md5(stripslashes(urldecode(http_build_query($payload))) . 'test-only-secret'); $payload['sign_type'] = 'MD5';
        $bad = $payload; $bad['money'] = '0.01';
        $this->post('/api/v1/guest/recharge/notify/EPay/callback-test', $bad)->assertStatus(422);
        $this->assertSame(0, $user->fresh()->balance);
        $this->post('/api/v1/guest/recharge/notify/EPay/callback-test', $payload)->assertOk()->assertSee('success');
        $this->post('/api/v1/guest/recharge/notify/EPay/callback-test', $payload)->assertOk();
        $this->assertSame(1000, $user->fresh()->balance);
    }
}

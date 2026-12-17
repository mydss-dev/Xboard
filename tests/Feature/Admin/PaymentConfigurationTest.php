<?php

namespace Tests\Feature\Admin;

use App\Models\Payment;
use App\Models\User;
use App\Services\Plugin\HookManager;
use App\Services\Plugin\PluginManager;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Plugin\Epay\Plugin as EpayPlugin;
use Tests\TestCase;

class PaymentConfigurationTest extends TestCase
{
    private string $admin;
    private string $sqliteFile;

    protected function setUp(): void
    {
        parent::setUp();
        $this->sqliteFile = tempnam(sys_get_temp_dir(), 'xboard-payment-');
        config()->set([
            'database.default' => 'sqlite',
            'database.connections.sqlite.database' => $this->sqliteFile,
            'session.driver' => 'array',
            'cache.default' => 'array',
            'v2board.app_url' => 'https://xboard.fixture.test',
        ]);
        DB::purge('sqlite');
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
            'id' => 1, 'email' => 'admin@fixture.test', 'password' => 'fixture',
            'uuid' => '00000000-0000-4000-8000-000000000001',
            'token' => 'fixture-token', 'is_admin' => true, 'created_at' => 100, 'updated_at' => 100,
        ]);
        Sanctum::actingAs(User::findOrFail(1));
        $this->admin = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key'))));
        require_once base_path('plugins-core/Epay/Plugin.php');
        $manager = $this->mock(PluginManager::class);
        $manager->shouldReceive('initializeEnabledPlugins')->andReturnNull();
        $manager->shouldReceive('getEnabledPaymentPlugins')->andReturn([new EpayPlugin('epay')]);
        HookManager::registerFilter('available_payment_methods', fn ($methods) =>
            $methods + ['EPay' => ['plugin_code' => 'epay']]);
    }

    protected function tearDown(): void
    {
        DB::purge('sqlite');
        parent::tearDown();
        if (isset($this->sqliteFile)) {
            unlink($this->sqliteFile);
        }
    }

    public function test_epay_schema_and_save_require_gateway_address_merchant_and_secret(): void
    {
        $this->postJson($this->admin . '/payment/getPaymentForm', ['payment' => 'EPay'])
            ->assertOk()
            ->assertJsonPath('data.url.required', true)
            ->assertJsonPath('data.pid.required', true)
            ->assertJsonPath('data.key.required', true)
            ->assertJsonPath('data.type.required', false);
        $this->postJson($this->admin . '/payment/save', [
            'name' => 'EPay fixture', 'payment' => 'EPay', 'config' => ['url' => ' ', 'pid' => '', 'key' => ' '],
        ])->assertUnprocessable()->assertJsonValidationErrors(['config.url', 'config.pid', 'config.key']);
        $this->assertDatabaseCount('v2_payment', 0);

        $this->postJson($this->admin . '/payment/save', [
            'name' => 'EPay fixture', 'payment' => 'EPay',
            'config' => ['url' => ' https://gateway.fixture.test ', 'pid' => '10001', 'key' => ' fixture ', 'type' => '  '],
        ])->assertOk();
        $this->getJson($this->admin . '/payment/fetch')
            ->assertOk()
            ->assertJsonPath('data.0.config.url', 'https://gateway.fixture.test')
            ->assertJsonPath('data.0.config.key', 'fixture')
            ->assertJsonPath('data.0.config.type', null);
    }

    public function test_btcpay_rejects_malformed_base_urls_before_updates(): void
    {
        $valid = [
            'btcpay_url' => 'https://btcpay.fixture.test/pay/',
            'btcpay_storeId' => 'store',
            'btcpay_api_key' => 'fixture-api',
            'btcpay_webhook_key' => 'fixture-webhook',
        ];
        $this->postJson($this->admin . '/payment/save', [
            'name' => 'BTCPay fixture', 'payment' => 'BTCPay', 'config' => $valid,
        ])->assertOk();
        $stored = Payment::query()->sole();
        foreach (['https://btcpay.fixture.test/pay', 'https://btcpay.fixture.test/pay?query=/'] as $invalid) {
            $this->postJson($this->admin . '/payment/save', [
                'id' => $stored->id,
                'name' => 'Invalid edit', 'payment' => 'BTCPay',
                'config' => array_replace($valid, ['btcpay_url' => $invalid]),
            ])->assertUnprocessable()->assertJsonValidationErrors(['config.btcpay_url']);
        }
        $this->assertSame('BTCPay fixture', $stored->fresh()->name);
        $this->assertSame($valid, $stored->fresh()->config);
    }
}

<?php

namespace Tests\Feature\Admin;

use App\Models\User;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class GiftRedemptionLookupTest extends TestCase
{
    public function test_code_and_user_lookups_return_only_matching_redemptions(): void
    {
        config()->set('database.default', 'sqlite');
        config()->set('database.connections.sqlite.database', ':memory:');
        config()->set('session.driver', 'array');
        (require database_path('migrations/2025_01_18_140511_create_plugins_table.php'))->up();
        (require database_path('migrations/2026_03_11_000001_replace_v2_log_with_admin_audit_log.php'))->up();
        $url = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key')))) . '/gift-card/usages';

        Schema::create('v2_settings', function (Blueprint $table) {
            $table->id();
            $table->string('name')->unique();
            $table->text('value')->nullable();
        });
        Schema::create('v2_user', function (Blueprint $table) {
            $table->id();
            $table->string('email')->unique();
            $table->boolean('is_admin')->default(false);
        });
        (require database_path('migrations/2025_07_01_122908_create_gift_card_tables.php'))->up();
        DB::table('v2_user')->insert([
            ['id' => 1, 'email' => 'admin@fixture.test', 'is_admin' => true],
            ['id' => 2, 'email' => 'alice@fixture.test', 'is_admin' => false],
            ['id' => 3, 'email' => 'bob@fixture.test', 'is_admin' => false],
        ]);
        DB::table('v2_gift_card_template')->insert([
            'id' => 1, 'name' => 'Test template', 'type' => 1, 'admin_id' => 1,
            'rewards' => '{"balance":100}', 'created_at' => 100, 'updated_at' => 100,
        ]);
        foreach ([1 => 'GCEXAMPLE001', 2 => 'GCEXAMPLE002'] as $id => $code) {
            DB::table('v2_gift_card_code')->insert([
                'id' => $id, 'template_id' => 1, 'code' => $code, 'created_at' => 100, 'updated_at' => 100,
            ]);
        }
        foreach ([[1, 2, 111], [1, 3, 112], [2, 2, 113]] as [$code, $user, $time]) {
            DB::table('v2_gift_card_usage')->insert([
                'code_id' => $code, 'template_id' => 1, 'user_id' => $user,
                'rewards_given' => '{"balance":100}', 'created_at' => $time,
            ]);
        }
        Sanctum::actingAs(User::findOrFail(1));

        $this->postJson($url, ['code' => 'GCEXAMPLE001'])->assertOk()
            ->assertJsonPath('total', 2)
            ->assertJsonPath('data.0.user_email', 'bob@fixture.test')
            ->assertJsonPath('data.0.created_at', 112)
            ->assertJsonPath('data.1.user_email', 'alice@fixture.test');
        $this->postJson($url, ['user_email' => 'alice@fixture.test'])->assertOk()
            ->assertJsonPath('total', 2)
            ->assertJsonPath('data.0.code', 'GCEXAMPLE002')
            ->assertJsonPath('data.1.code', 'GCEXAMPLE001')
            ->assertJsonPath('data.0.user_id', 2);
        $this->getJson($url . '?user_id=3')->assertOk()->assertJsonPath('total', 1);
        $this->postJson($url, ['code' => 'GCEXAMPLE001', 'user_email' => 'alice@fixture.test'])
            ->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.created_at', 111);
        $this->postJson($url, ['code' => 'GCEXAMPLE00'])->assertOk()->assertJsonPath('total', 0);
        $this->postJson($url, ['user_email' => 'not-an-email'])->assertUnprocessable();

        $this->postJson($url . '?code=GCEXAMPLE001', ['user_email' => 'alice@fixture.test'])
            ->assertOk()->assertJsonPath('total', 1);
        $audit = DB::table('v2_admin_audit_log')->where('action', 'gift_card.usages')->latest('id')->first();
        $this->assertNotNull($audit);
        $this->assertStringNotContainsString('GCEXAMPLE001', $audit->uri . $audit->request_data);
        $this->assertStringNotContainsString('alice@fixture.test', $audit->uri . $audit->request_data);
    }
}

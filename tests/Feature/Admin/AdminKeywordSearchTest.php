<?php

namespace Tests\Feature\Admin;

use App\Models\User;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class AdminKeywordSearchTest extends TestCase
{
    private string $admin;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set([
            'database.default' => 'sqlite',
            'database.connections.sqlite.database' => ':memory:',
            'session.driver' => 'array',
        ]);
        (require database_path('migrations/2025_01_18_140511_create_plugins_table.php'))->up();
        (require database_path('migrations/2026_03_11_000001_replace_v2_log_with_admin_audit_log.php'))->up();
        $this->admin = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key'))));

        (require database_path('migrations/2023_03_19_000000_create_v2_tables.php'))->up();
        Schema::create('v2_settings', function (Blueprint $table) {
            $table->id();
            $table->string('name')->unique();
            $table->text('value')->nullable();
        });
        foreach ([1 => 'admin@fixture.test', 2 => 'exactonly@fixture.test', 3 => 'other@fixture.test'] as $id => $email) {
            DB::table('v2_user')->insert([
                'id' => $id, 'email' => $email, 'password' => 'not-a-real-password',
                'uuid' => '00000000-0000-4000-8000-00000000000' . $id,
                'token' => str_pad((string) $id, 32, '0', STR_PAD_LEFT),
                'is_admin' => $id === 1, 'created_at' => 100, 'updated_at' => 100,
            ]);
        }
        Sanctum::actingAs(User::findOrFail(1));
    }

    public function test_coupon_keyword_matches_name_or_code_before_filter_and_pagination(): void
    {
        foreach ([
            [1, 'Spring sale', 'RABBIT', 1], [2, 'Summer sale', 'SPRING123', 1],
            [3, 'Spring sale', 'EXCLUDED', 2], [4, 'Literal %_ coupon', 'HIDDEN', 1],
            [5, 'Unexpected wildcard', 'XY', 1],
        ] as [$id, $name, $code, $type]) {
            DB::table('v2_coupon')->insert([
                'id' => $id, 'name' => $name, 'code' => $code, 'type' => $type,
                'value' => 1, 'started_at' => 1, 'ended_at' => 9999999999,
                'created_at' => 100 + $id, 'updated_at' => 100 + $id,
            ]);
        }
        $url = $this->admin . '/coupon/fetch';
        $query = ['keyword' => '  Spring  ', 'filter' => [['id' => 'type', 'value' => [1]]], 'pageSize' => 1];
        $this->postJson($url, $query + ['current' => 1])->assertOk()->assertJsonPath('total', 2)
            ->assertJsonPath('data.0.id', 2);
        $this->postJson($url, $query + ['current' => 2])->assertOk()->assertJsonPath('total', 2)
            ->assertJsonPath('data.0.id', 1);
        $this->postJson($url, ['keyword' => '%_'])->assertOk()->assertJsonPath('total', 1)
            ->assertJsonPath('data.0.id', 4);
        $this->postJson($url, ['keyword' => '  '])->assertOk()->assertJsonPath('total', 5);
        $this->getJson($url . '?filter[0][id]=code&filter[0][value]=RABBIT')->assertOk()
            ->assertJsonPath('total', 1)->assertJsonPath('data.0.id', 1);
        $this->postJson($url, ['keyword' => ['Spring']])->assertUnprocessable();
        $this->postJson($url, ['keyword' => str_repeat('X', 255)])->assertUnprocessable();
        $this->postJson($url . '?keyword=URI_CANARY_ONLY', ['keyword' => 'AUDIT_CODE_CANARY'])->assertOk()
            ->assertJsonPath('total', 0);
        $this->assertKeywordRedacted('coupon.fetch', 'AUDIT_CODE_CANARY');
    }

    public function test_ticket_keyword_combines_subject_or_exact_email_under_existing_filters(): void
    {
        foreach ([
            [1, 2, 'Cannot sign in', 0, 0, 2],
            [2, 3, 'Forwarded exactonly@fixture.test', 0, 0, 2],
            [3, 2, 'Closed request', 1, 0, 2],
            [4, 2, 'Previous reply', 0, 1, 2],
            [5, 2, 'Wrong priority', 0, 0, 1],
        ] as [$id, $user, $subject, $status, $reply, $level]) {
            DB::table('v2_ticket')->insert([
                'id' => $id, 'user_id' => $user, 'subject' => $subject, 'status' => $status,
                'reply_status' => $reply, 'level' => $level, 'created_at' => 100, 'updated_at' => 100 + $id,
            ]);
        }
        $url = $this->admin . '/ticket/fetch';
        $query = [
            'keyword' => '  ExactOnly@Fixture.Test ', 'status' => 0, 'reply_status' => [0], 'pageSize' => 1,
            'filter' => [['id' => 'level', 'value' => [2]]],
        ];
        $this->postJson($url, $query + ['current' => 1])->assertOk()->assertJsonPath('total', 2)
            ->assertJsonPath('data.0.id', 2);
        $this->postJson($url, $query + ['current' => 2])->assertOk()->assertJsonPath('total', 2)
            ->assertJsonPath('data.0.id', 1);
        $this->postJson($url, ['keyword' => 'exactonly'])->assertOk()->assertJsonPath('total', 1)
            ->assertJsonPath('data.0.id', 2);
        $this->postJson($url, ['keyword' => 'cannot sign'])->assertOk()->assertJsonPath('total', 1)
            ->assertJsonPath('data.0.id', 1);
        $this->getJson($url . '?id=2')->assertOk()->assertJsonPath('data.id', 2);
        $this->getJson($url . '?email=exactonly%40fixture.test')->assertOk()->assertJsonPath('total', 4);
        $this->postJson($url . '?keyword=URI_CANARY_ONLY', ['keyword' => 'sensitive@fixture.test'])
            ->assertOk()->assertJsonPath('total', 0);
        $this->assertKeywordRedacted('ticket.fetch', 'sensitive@fixture.test');
    }

    private function assertKeywordRedacted(string $action, string $literal): void
    {
        $audit = DB::table('v2_admin_audit_log')->where('action', $action)->latest('id')->first();
        $this->assertNotNull($audit);
        $this->assertStringNotContainsString($literal, $audit->uri . $audit->request_data);
        $this->assertStringNotContainsString('URI_CANARY_ONLY', $audit->uri . $audit->request_data);
        $this->assertStringNotContainsString('keyword', $audit->uri . $audit->request_data);
    }
}

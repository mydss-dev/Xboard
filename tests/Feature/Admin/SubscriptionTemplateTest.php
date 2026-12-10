<?php

namespace Tests\Feature\Admin;

use App\Models\SubscribeTemplate;
use App\Models\User;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Symfony\Component\Yaml\Yaml;
use Tests\TestCase;

class SubscriptionTemplateTest extends TestCase
{
    private string $admin;
    private const TOKEN = '1234567890abcdef1234567890abcdef';

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('database.default', 'sqlite');
        config()->set('database.connections.sqlite.database', ':memory:');
        config()->set('session.driver', 'array');
        (require database_path('migrations/2025_01_18_140511_create_plugins_table.php'))->up();
        (require database_path('migrations/2026_03_11_000001_replace_v2_log_with_admin_audit_log.php'))->up();
        $this->admin = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key')))) . '/subscription/template';

        Schema::create('v2_settings', function (Blueprint $table) {
            $table->id(); $table->string('name')->unique(); $table->text('value')->nullable();
        });
        Schema::create('v2_user', function (Blueprint $table) {
            $table->id();
            $table->string('token');
            $table->string('uuid')->nullable();
            $table->unsignedBigInteger('transfer_enable');
            $table->unsignedBigInteger('u')->default(0);
            $table->unsignedBigInteger('d')->default(0);
            $table->unsignedBigInteger('expired_at')->nullable();
            $table->unsignedBigInteger('group_id')->default(1);
            $table->boolean('is_admin')->default(false);
            $table->boolean('banned')->default(false);
        });
        Schema::create('v2_server', function (Blueprint $table) {
            $table->id(); $table->json('group_ids'); $table->boolean('show');
            $table->unsignedBigInteger('transfer_enable')->nullable();
            $table->unsignedBigInteger('u')->default(0); $table->unsignedBigInteger('d')->default(0);
            $table->integer('sort')->default(0);
        });
        (require database_path('migrations/2025_07_27_000001_create_v2_subscribe_templates_table.php'))->up();
        DB::table('v2_subscribe_templates')->where('name', 'clash')->update([
            'content' => SubscribeTemplate::builtin('clash') . "\nx-version-check: pre-migration\n",
        ]);
        (require database_path('migrations/2026_12_10_000001_add_subscription_template_library.php'))->up();
        $id = DB::table('v2_user')->insertGetId([
            'token' => self::TOKEN, 'transfer_enable' => 1073741824, 'is_admin' => true,
        ]);
        Sanctum::actingAs(User::findOrFail($id));
    }

    public function test_existing_url_follows_only_the_active_template_and_can_switch_back(): void
    {
        $initial = $this->getJson($this->admin . '/list')->assertOk()->json('data');
        $builtin = collect($initial)->first(fn ($row) => $row['client'] === 'clash' && $row['id'] === null);
        $migration = collect($initial)->first(fn ($row) => $row['client'] === 'clash' && $row['active']);
        $this->assertSame('迁移模板', $migration['name']);
        $this->assertSame('pre-migration', $this->readClash()['x-version-check']);

        $beforeSing = $this->get('/s/' . self::TOKEN . '?flag=sing-box')->assertOk()->getContent();
        $created = $this->postJson($this->admin . '/save', [
            'client' => 'clash', 'name' => '测试模板',
            'content' => SubscribeTemplate::builtin('clash') . "\nx-version-check: switched\n",
        ])->assertOk()->assertJsonPath('data.active', false)->json('data');
        $this->assertSame('pre-migration', $this->readClash()['x-version-check']);

        $this->postJson($this->admin . '/activate', [
            'client' => 'clashmeta', 'id' => $created['id'], 'revision' => $created['revision'], 'expected_active_id' => null,
        ])->assertNotFound();
        $this->postJson($this->admin . '/activate', [
            'client' => 'clash', 'id' => $created['id'], 'revision' => $created['revision'], 'expected_active_id' => null,
        ])->assertConflict();
        $this->postJson($this->admin . '/activate', [
            'client' => 'clash', 'id' => $created['id'], 'revision' => $created['revision'], 'expected_active_id' => $migration['id'],
        ])->assertOk()->assertJsonPath('data.active', true);
        $this->assertSame('switched', $this->readClash()['x-version-check']);
        $this->assertSame($beforeSing, $this->get('/s/' . self::TOKEN . '?flag=sing-box')->assertOk()->getContent());

        $this->postJson($this->admin . '/drop', [
            'client' => 'clash', 'id' => $created['id'], 'revision' => $created['revision'],
        ])->assertConflict();
        $this->postJson($this->admin . '/save', [
            'client' => 'clash', 'id' => $created['id'], 'revision' => $created['revision'], 'name' => '测试模板',
            'content' => SubscribeTemplate::builtin('clash') . "\nx-version-check: changed\n",
        ])->assertConflict();
        $this->assertSame('switched', $this->readClash()['x-version-check']);
        $edited = $this->postJson($this->admin . '/save', [
            'client' => 'clash', 'id' => $created['id'], 'revision' => $created['revision'], 'name' => '测试模板',
            'content' => SubscribeTemplate::builtin('clash') . "\nx-version-check: changed\n",
            'confirm_active' => true,
        ])->assertOk()->assertJsonPath('data.active', true)->json('data');
        $this->assertSame('changed', $this->readClash()['x-version-check']);

        $this->postJson($this->admin . '/activate', [
            'client' => 'clash', 'id' => null, 'revision' => $builtin['revision'], 'expected_active_id' => $created['id'],
        ])->assertOk()->assertJsonPath('data.active', true);
        $this->assertArrayNotHasKey('x-version-check', $this->readClash());
        $this->postJson($this->admin . '/drop', [
            'client' => 'clash', 'id' => $created['id'], 'revision' => $edited['revision'],
        ])->assertOk();
    }

    public function test_bad_templates_cannot_be_saved_and_builtins_render_for_all_six_clients(): void
    {
        $this->postJson($this->admin . '/save', [
            'client' => 'singbox', 'name' => '坏模板', 'content' => '{"wrong":[]}',
        ])->assertUnprocessable();

        foreach (array_keys(SubscribeTemplate::CLIENTS) as $client) {
            $this->postJson($this->admin . '/save', [
                'client' => $client, 'name' => '测试副本', 'content' => SubscribeTemplate::builtin($client),
            ])->assertOk()->assertJsonPath('data.active', false);
        }
    }

    private function readClash(): array
    {
        $response = $this->get('/s/' . self::TOKEN . '?flag=clash')->assertOk();
        $this->assertStringContainsString('no-store', $response->headers->get('Cache-Control') ?? '');
        return Yaml::parse($response->getContent());
    }
}

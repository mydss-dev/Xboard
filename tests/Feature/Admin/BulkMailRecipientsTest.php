<?php

namespace Tests\Feature\Admin;

use App\Jobs\SendEmailJob;
use App\Models\User;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class BulkMailRecipientsTest extends TestCase
{
    public function test_full_cohort_changes_are_detected_before_any_send_is_enqueued(): void
    {
        config()->set(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:']);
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
        foreach (range(1, 22) as $id) {
            DB::table('v2_user')->insert([
                'id' => $id, 'email' => "recipient{$id}@fixture.invalid", 'password' => 'fixture',
                'uuid' => "fixture-uuid-$id", 'token' => "fixture-token-$id",
                'is_admin' => $id === 1, 'created_at' => 100, 'updated_at' => 100,
            ]);
        }
        Sanctum::actingAs(User::findOrFail(1));
        Bus::fake([SendEmailJob::class]);
        $endpoint = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key')))) . '/user/sendMail';
        $message = ['scope' => 'all', 'subject' => 'fixture subject', 'content' => 'fixture body'];
        $this->postJson($endpoint, $message)->assertUnprocessable();
        $preview = $this->postJson($endpoint, ['scope' => 'all', 'preview' => true])
            ->assertOk()->assertJsonPath('data.count', 22)->assertJsonCount(20, 'data.rows')->json('data');

        DB::table('v2_user')->where('id', 22)->update(['email' => 'changed@fixture.invalid']);
        $this->postJson($endpoint, $message + ['recipient_signature' => $preview['signature']])->assertConflict();
        Bus::assertNothingDispatched();

        $fresh = $this->postJson($endpoint, ['scope' => 'all', 'preview' => true])->assertOk()->json('data');
        $this->assertSame($preview['rows'], $fresh['rows']);
        $this->assertNotSame($preview['signature'], $fresh['signature']);
        $this->postJson($endpoint, $message + ['recipient_signature' => $fresh['signature']])
            ->assertOk()->assertJsonPath('data', true);
        Bus::assertDispatchedTimes(SendEmailJob::class, 22);
        $emails = Bus::dispatched(SendEmailJob::class)->map(function (SendEmailJob $job) {
            $params = new \ReflectionProperty($job, 'params');
            return $params->getValue($job)['email'];
        })->all();
        $this->assertSame(DB::table('v2_user')->orderBy('id')->pluck('email')->all(), $emails);
    }
}

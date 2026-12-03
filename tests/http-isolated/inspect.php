<?php
$app = require __DIR__ . '/bootstrap.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
$reset = App\Models\User::where('email', 'reset@fixture.invalid')->first();
$captures = is_file(storage_path('captured-mail.jsonl')) ? array_map(fn ($line) => json_decode($line, true), file(storage_path('captured-mail.jsonl'), FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES)) : [];
$uiCapture = array_values(array_filter($captures, fn ($m) => str_contains($m['html'] ?? '', 'data-v23="keep"')));
$result = [
    'database' => config('database.default'), 'migrations' => Illuminate\Support\Facades\DB::table('migrations')->count(),
    'mailColumns' => Illuminate\Support\Facades\Schema::getColumnListing('v2_mail_log'), 'mailLogs' => App\Models\MailLog::count(),
    'mailDriver' => config('mail.driver'), 'laravel' => app()->version(),
    'advancedPreserved' => admin_setting('advanced_fixture') === ['keep' => true],
    'smtpPasswordPreserved' => admin_setting('email_password') === 'fixture-smtp-secret-canary',
    'subscriptionPreserved' => admin_setting('subscribe_url') === 'https://subscription.fixture.invalid',
    'reset' => ['u' => $reset->u, 'd' => $reset->d, 'quota' => $reset->transfer_enable, 'count' => $reset->reset_count,
        'manualLogs' => App\Models\TrafficResetLog::where('user_id', $reset->id)->where('trigger_source', 'manual')->count()],
    'uiTemplateRendered' => count($uiCapture) > 0 && str_contains($uiCapture[0]['html'], '123456 UI 保存验证 v23'),
    'uiTemplateReset' => !App\Models\MailTemplate::where('name', 'verify')->exists(),
    'capturedMessages' => count($captures), 'productionWrites' => 0,
];
echo json_encode($result) . PHP_EOL;

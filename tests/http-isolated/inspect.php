<?php
$app = require __DIR__ . '/bootstrap.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
echo json_encode(['database' => config('database.default'), 'migrations' => Illuminate\Support\Facades\DB::table('migrations')->count(), 'mailColumns' => Illuminate\Support\Facades\Schema::getColumnListing('v2_mail_log'), 'mailLogs' => App\Models\MailLog::count(), 'mailDriver' => config('mail.driver'), 'laravel' => app()->version()]) . PHP_EOL;

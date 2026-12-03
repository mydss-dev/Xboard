<?php
if (getenv('HTTP_ISOLATED_DB') === 'mysql') {
    if (getenv('XBOARD_HTTP_ISOLATED') !== '1' || getenv('GITHUB_ACTIONS') !== 'true') {
        throw new RuntimeException('MySQL HTTP setup is restricted to fresh GitHub service containers');
    }
    $pdo = new PDO('mysql:host=127.0.0.1;port=3306', 'root', 'fixture-only-password');
    $pdo->exec('CREATE DATABASE IF NOT EXISTS xboard_fixture_23 CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
}
$app = require __DIR__ . '/bootstrap.php';
$kernel = $app->make(Illuminate\Contracts\Console\Kernel::class);
$kernel->bootstrap();
if (in_array('--restore-reset-fixture', $argv, true)) {
    App\Models\User::where('email', 'reset@fixture.invalid')->update(['u' => 1024, 'd' => 2048]);
    echo json_encode(['fixtureUsageRestored' => true]) . PHP_EOL;
    exit;
}
$status = Illuminate\Support\Facades\Artisan::call('migrate', ['--force' => true]);
echo Illuminate\Support\Facades\Artisan::output();
if ($status !== 0) exit($status);
$app->forgetInstance(App\Support\Setting::class);
admin_setting([
    'secure_path' => 'http-fixture-v23', 'app_name' => 'Isolated XBoard',
    'app_url' => 'http://127.0.0.1:5194', 'subscribe_url' => 'https://subscription.fixture.invalid',
    'email_password' => 'fixture-smtp-secret-canary', 'advanced_fixture' => ['keep' => true],
    'email_host' => null, 'password_limit_enable' => 1,
]);
$plan = App\Models\Plan::firstOrCreate(['name' => 'HTTP fixture plan'], ['show' => 0, 'sell' => 0, 'transfer_enable' => 10, 'reset_traffic_method' => 0, 'prices' => ['month_price' => 1234]]);
foreach ([['admin', true], ['member', false], ['reset', false]] as [$label, $isAdmin]) {
    App\Models\User::firstOrCreate(['email' => $label . '@fixture.invalid'], [
        'password' => password_hash('fixture-password-v23', PASSWORD_DEFAULT), 'is_admin' => $isAdmin,
        'uuid' => Illuminate\Support\Str::uuid()->toString(), 'token' => 'fixture-' . $label,
        'plan_id' => $plan->id, 'transfer_enable' => 1073741824, 'u' => $label === 'reset' ? 1024 : 0,
        'd' => $label === 'reset' ? 2048 : 0, 'reset_count' => 2, 'expired_at' => time() + 90 * 86400,
    ]);
}
App\Models\Server::firstOrCreate(['type' => 'vless', 'host' => 'fixture.invalid'], [
    'name' => 'HTTP ECH fixture', 'port' => 443, 'server_port' => 443, 'rate' => 1,
    'show' => false, 'group_ids' => [], 'route_ids' => [],
    'protocol_settings' => ['tls' => 1, 'network' => 'tcp', 'tls_settings' => ['server_name' => 'fixture.invalid',
        'ech' => ['enabled' => true, 'key_path' => '/fixture/ech.key', 'config_path' => '/fixture/ech.config']]],
]);
echo json_encode(['migrations' => Illuminate\Support\Facades\DB::table('migrations')->count(), 'database' => config('database.default'), 'environment' => app()->environment(), 'users' => App\Models\User::count(), 'mailLogColumns' => Illuminate\Support\Facades\Schema::getColumnListing('v2_mail_log')]) . PHP_EOL;

<?php
// Full Laravel bootstrap for synthetic HTTP acceptance only. Never load .env.
if (getenv('XBOARD_HTTP_ISOLATED') !== '1') {
    throw new RuntimeException('Explicit isolated HTTP opt-in required');
}
$base = dirname(__DIR__, 2);
$state = $base . '/storage/framework/testing/admin-http-v23';
foreach (['', '/framework/cache/data', '/framework/sessions', '/framework/views', '/logs', '/app'] as $dir) {
    if (!is_dir($state . $dir)) mkdir($state . $dir, 0700, true);
}
$mysql = getenv('HTTP_ISOLATED_DB') === 'mysql';
$environment = [
    'APP_ENV' => 'testing', 'APP_DEBUG' => 'false',
    'APP_KEY' => 'base64:' . base64_encode(hash('sha256', 'isolated-admin-http-v23-only', true)),
    'APP_URL' => 'http://127.0.0.1:5193', 'LOG_CHANNEL' => 'single',
    'DB_CONNECTION' => $mysql ? 'mysql' : 'sqlite',
    'DB_DATABASE' => $mysql ? 'xboard_fixture_23' : 'storage/framework/testing/admin-http-v23/database.sqlite',
    'DB_HOST' => '127.0.0.1', 'DB_PORT' => '3306', 'DB_USERNAME' => 'root', 'DB_PASSWORD' => 'fixture-only-password',
    'DATABASE_URL' => '', 'REDIS_URL' => '', 'REDIS_HOST' => '127.0.0.1', 'REDIS_PORT' => '6379', 'REDIS_PASSWORD' => 'null',
    'CACHE_DRIVER' => $mysql ? 'redis' : 'file', 'CACHE_PREFIX' => 'xboard_http_v23_',
    'QUEUE_CONNECTION' => 'sync', 'SESSION_DRIVER' => 'file',
    'MAIL_DRIVER' => 'array', 'MAIL_FROM_ADDRESS' => 'sender@fixture.invalid', 'MAIL_HOST' => '127.0.0.1',
    'MAIL_PORT' => '1', 'MAIL_USERNAME' => 'fixture-user', 'MAIL_PASSWORD' => 'fixture-smtp-secret-canary',
    'INSTALLED' => 'true', 'ENABLE_AUTO_BACKUP_AND_UPDATE' => 'false',
    'APP_CONFIG_CACHE' => 'storage/framework/testing/admin-http-v23/config.php',
    'APP_ROUTES_CACHE' => 'storage/framework/testing/admin-http-v23/routes.php',
    'APP_SERVICES_CACHE' => 'storage/framework/testing/admin-http-v23/services.php',
    'APP_PACKAGES_CACHE' => 'storage/framework/testing/admin-http-v23/packages.php',
];
foreach ($environment as $key => $value) { putenv($key . '=' . $value); $_ENV[$key] = $_SERVER[$key] = $value; }
if (!$mysql && !is_file($base . '/' . $environment['DB_DATABASE'])) touch($base . '/' . $environment['DB_DATABASE']);
require $base . '/vendor/autoload.php';
$app = require $base . '/bootstrap/app.php';
$app->loadEnvironmentFrom('.env.http-isolated-do-not-create');
$app->useStoragePath($state);
$app->beforeBootstrapping(Illuminate\Foundation\Bootstrap\RegisterProviders::class, function ($app) use ($mysql, $state) {
    if ($mysql) {
        $app['config']->set('database.redis.default.database', 13);
        $app['config']->set('database.redis.cache.database', 14);
    } else {
        // Windows browser run: persistent isolated file cache, including Setting's named store.
        // Linux CI additionally exercises the unchanged Redis driver with fresh services.
        $app['config']->set('cache.stores.redis', ['driver' => 'file', 'path' => $state . '/framework/cache/data']);
    }
    $app['config']->set('mail.driver', 'array');
});
$app->booted(function () use ($app, $state) {
    $app['events']->listen(Illuminate\Mail\Events\MessageSent::class, function ($event) use ($state) {
        // Synthetic recipients/content only; actual framework array transport, no SMTP.
        $message = $event->sent->getOriginalMessage();
        file_put_contents($state . '/captured-mail.jsonl', json_encode([
            'transport' => 'array', 'subject' => $message->getSubject(),
            'to' => array_map(fn ($a) => $a->getAddress(), $message->getTo()),
            'html' => $message->getHtmlBody(),
        ]) . PHP_EOL, FILE_APPEND | LOCK_EX);
    });
});
return $app;

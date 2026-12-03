<?php
if (PHP_SAPI !== 'cli') throw new RuntimeException('CLI only');
$app = require __DIR__ . '/bootstrap.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
App\Models\User::where('email', 'admin@fixture.invalid')->firstOrFail()->tokens()->delete();
echo json_encode(['fixtureAdminSessionsRevoked' => true]) . PHP_EOL;

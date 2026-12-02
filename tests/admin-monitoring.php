<?php

// Run with the app's installed Composer dependencies. No application bootstrap,
// production .env, DB, Redis, network or real accounts are needed.
function admin_setting($key = null, $default = null) { return $key === 'secure_path' ? 'fixture-admin' : $default; }
require getenv('MONITORING_VENDOR') ?: '/www/vendor/autoload.php';

use App\Http\Controllers\V2\Admin\StatController;
use App\Http\Controllers\V2\Admin\SystemController;
use App\Http\Routes\V2\AdminRoute;
use App\Services\StatisticalService;
use Carbon\CarbonImmutable;
use Illuminate\Config\Repository;
use Illuminate\Container\Container;
use Illuminate\Database\Capsule\Manager as Capsule;
use Illuminate\Events\Dispatcher;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Router;
use Illuminate\Support\Facades\Facade;
use Illuminate\Translation\ArrayLoader;
use Illuminate\Translation\Translator;
use Illuminate\Validation\Factory;
use Illuminate\Validation\ValidationException;
use Laravel\Horizon\Contracts\MasterSupervisorRepository;
use Laravel\Horizon\Contracts\SupervisorRepository;

$baseline = in_array('--baseline', $argv, true);
$source = $baseline ? '/www' : dirname(__DIR__);
foreach (['app/Services/StatisticalService.php', 'app/Http/Controllers/V2/Admin/StatController.php', 'app/Http/Controllers/V2/Admin/SystemController.php', 'app/Http/Routes/V2/AdminRoute.php'] as $file) require $source . '/' . $file;
$app = new Container;
Container::setInstance($app);
Facade::setFacadeApplication($app);
$app->instance('config', new Repository(['app' => ['timezone' => 'Asia/Shanghai', 'env' => 'testing', 'key' => 'fixture-only'], 'horizon' => ['environments' => [], 'defaults' => []]]));
$translator = new Translator(new ArrayLoader, 'en');
$validator = new Factory($translator, $app);
Request::macro('validate', function ($rules) use ($validator) { return $validator->make($this->all(), $rules)->validate(); });
$app->instance('validator', $validator);
$app->instance(Illuminate\Contracts\Routing\ResponseFactory::class, new class extends Illuminate\Routing\ResponseFactory { public function __construct() {} });
$db = new Capsule($app);
$db->addConnection(['driver' => 'sqlite', 'database' => ':memory:', 'prefix' => '']);
$db->setAsGlobal();
$db->bootEloquent();
$app->instance('db', $db->getDatabaseManager());
$db->schema()->create('v2_stat', function ($table) {
    $table->increments('id'); $table->integer('record_at'); $table->string('record_type');
    $table->integer('paid_total'); $table->integer('commission_total'); $table->integer('register_count');
});
$checks = 0;
$same = static function ($expected, $actual, $label) use (&$checks) {
    if ($expected !== $actual) throw new RuntimeException($label . ': expected ' . json_encode($expected) . ', got ' . json_encode($actual));
    $checks++;
};
$reject = static function (callable $call, $label) use (&$checks) {
    try { $call(); } catch (ValidationException $e) { $checks++; return; }
    throw new RuntimeException($label . ': expected validation rejection');
};
$service = (new ReflectionClass(StatisticalService::class))->newInstanceWithoutConstructor();
$controller = new StatController($service);
$request = static fn ($query) => Request::create('/stat/getStatRecord', 'GET', $query);
if ($baseline) {
    try { $controller->getStatRecord($request(['type' => 'paid_total', 'start_date' => '2026-11-01', 'end_date' => '2026-11-02'])); }
    catch (InvalidArgumentException $e) { echo json_encode(['baseline' => 'reproduced', 'problem' => 'uninitialized range rejected by query builder']) . PHP_EOL; exit(0); }
    throw new RuntimeException('Expected baseline missing-range failure was not reproduced');
}

$start = CarbonImmutable::parse('2026-11-01 00:00:00', 'Asia/Shanghai');
foreach ([-1, 0, 86400, 172799, 172800] as $i => $offset) $db->table('v2_stat')->insert(['record_at' => $start->getTimestamp() + $offset, 'record_type' => 'd', 'paid_total' => 1234, 'commission_total' => 125, 'register_count' => $i + 1]);
$query = ['type' => 'paid_total', 'start_date' => '2026-11-01', 'end_date' => '2026-11-02'];
$result = $controller->getStatRecord($request($query));
$same(3, $result['data']->count(), 'inclusive calendar end excludes next-day boundary');
$same(['start_date' => '2026-11-01', 'end_date' => '2026-11-02', 'timezone' => 'Asia/Shanghai'], $result['range'], 'applied range');
$same(12.34, (float) $result['data'][0]->paid_total, 'paid unit is yuan once, including cents');
$same(125, $result['data'][0]->commission_total, 'unselected column keeps old cents semantics');
$commission = $controller->getStatRecord($request(array_replace($query, ['type' => 'commission_total'])));
$same(1.25, (float) $commission['data'][0]->commission_total, 'commission unit');
$registered = $controller->getStatRecord($request(array_replace($query, ['type' => 'register_count'])));
$same(2, $registered['data'][0]->register_count, 'registration count is not money');
$single = $controller->getStatRecord($request(array_replace($query, ['start_date' => '2026-11-02'])));
$same(2, $single['data']->count(), 'reused service always receives fresh bounds');
$empty = $controller->getStatRecord($request(array_replace($query, ['start_date' => '2026-10-01', 'end_date' => '2026-10-02'])));
$same(0, $empty['data']->count(), 'empty date range');
foreach ([['type' => 'bad'], ['type' => null], ['start_date' => '2026-02-30'], ['start_date' => '2026-11-03'], ['end_date' => '2028-01-01']] as $invalid) $reject(fn () => $controller->getStatRecord($request(array_replace($query, $invalid))), 'invalid query');
CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-02 12:30:00', 'Asia/Shanghai'));
$defaults = $controller->getStatRecord($request(['type' => 'register_count']));
$same('2026-11-03', $defaults['range']['start_date'], 'default 30 days');
$same('2026-12-02', $defaults['range']['end_date'], 'default today');
$onlyEnd = $controller->getStatRecord($request(['type' => 'paid_total', 'end_date' => '2026-11-01']));
$same('2026-10-03', $onlyEnd['range']['start_date'], 'end-only anchors default start');
$onlyStart = $controller->getStatRecord($request(['type' => 'paid_total', 'start_date' => '2026-11-30']));
$same('2026-12-02', $onlyStart['range']['end_date'], 'start-only ends today');
$leap = $controller->getStatRecord($request(['type' => 'paid_total', 'start_date' => '2024-01-01', 'end_date' => '2024-12-31']));
$same('2024-12-31', $leap['range']['end_date'], '366 inclusive days allowed');
$reject(fn () => $controller->getStatRecord($request(['type' => 'paid_total', 'start_date' => '2024-01-01', 'end_date' => '2025-01-01'])), '367 days rejected');
config(['app.timezone' => 'America/New_York']);
$controller->getStatRecord($request(['type' => 'paid_total', 'start_date' => '2026-03-08', 'end_date' => '2026-03-08']));
$reflection = new ReflectionClass($service);
$a = $reflection->getProperty('startAt')->getValue($service); $b = $reflection->getProperty('endAt')->getValue($service);
$same(23 * 3600, $b - $a, 'DST spring inclusive calendar day');
$controller->getStatRecord($request(['type' => 'paid_total', 'start_date' => '2026-11-01', 'end_date' => '2026-11-01']));
$same(25 * 3600, $reflection->getProperty('endAt')->getValue($service) - $reflection->getProperty('startAt')->getValue($service), 'DST fall calendar day');
CarbonImmutable::setTestNow();

// Real Laravel router and the real XBoard Admin middleware. Only the user
// provider and in-memory repository doubles are synthetic; no auth gate changes.
$masters = new class extends Laravel\Horizon\Repositories\RedisMasterSupervisorRepository {
    public array $fixture = [];
    public function __construct() {}
    public function all() { return $this->fixture; }
};
$supervisors = new class extends Laravel\Horizon\Repositories\RedisSupervisorRepository {
    public array $fixture = [];
    public function __construct() {}
    public function all() { return $this->fixture; }
};
$app->instance(MasterSupervisorRepository::class, $masters); $app->instance(SupervisorRepository::class, $supervisors);
$masters->fixture = [(object) ['name' => 'fixture-worker', 'pid' => '100', 'status' => 'running', 'environment' => 'testing', 'secret' => 'canary-master']];
$supervisors->fixture = [(object) ['name' => 'fixture-worker:default', 'master' => 'fixture-worker', 'pid' => '101', 'status' => 'paused', 'processes' => ['redis:default' => 2], 'options' => ['queue' => ['default', 'mail'], 'password' => 'canary-secret', 'command' => 'canary-command']]];
config(['horizon.environments' => ['testing' => ['default' => ['connection' => 'redis', 'queue' => ['default']], 'preset' => ['connection' => 'redis', 'queue' => ['later']]]]]);
$snapshot = (new SystemController)->getQueueMasters($masters, $supervisors)->toArray();
$same(['fixture-worker'], array_keys($snapshot), 'native master-name map');
$same(2, count($snapshot['fixture-worker']['supervisors']), 'live plus inactive preset, duplicate removed');
$same('paused', $snapshot['fixture-worker']['supervisors'][0]['status'], 'live overrides inactive preset');
$same(['queue' => 'default,mail'], $snapshot['fixture-worker']['supervisors'][0]['options'], 'only queue options retained');
$same('inactive', $snapshot['fixture-worker']['supervisors'][1]['status'], 'configured inactive supervisor');
$same(false, str_contains(json_encode($snapshot), 'canary'), 'raw private options absent');
$same(2, $snapshot['fixture-worker']['supervisors'][0]['processes']['redis:default'], 'actual process count');

$auth = new class { public $user; public function guard($name) { if ($name !== 'sanctum') throw new RuntimeException('wrong auth guard'); return $this; } public function user() { return $this->user; } };
$app->instance('auth', $auth);
$router = new Router(new Dispatcher($app), $app);
$router->aliasMiddleware('admin', App\Http\Middleware\Admin::class);
class FixtureAuditMiddleware { public function handle($request, $next) { return $next($request); } }
$router->aliasMiddleware('log', FixtureAuditMiddleware::class);
$router->group(['prefix' => 'api/v2'], fn () => (new AdminRoute)->map($router));
$route = $router->getRoutes()->match(Request::create('/api/v2/fixture-admin/system/getQueueMasters', 'GET'));
$same(true, in_array('admin', $route->gatherMiddleware()), 'admin middleware retained');
$same(true, in_array('log', $route->gatherMiddleware()), 'audit middleware retained');
$same(SystemController::class . '@getQueueMasters', $route->getActionName(), 'XBoard read-only action');
foreach ([null, (object) ['is_admin' => false, 'is_staff' => true], (object) ['is_admin' => false]] as $user) {
    $auth->user = $user;
    $response = $router->dispatch(Request::create('/api/v2/fixture-admin/system/getQueueMasters', 'GET'));
    $same(403, $response->getStatusCode(), 'anonymous/staff/normal users denied');
}
$auth->user = (object) ['is_admin' => true];
$response = $router->dispatch(Request::create('/api/v2/fixture-admin/system/getQueueMasters', 'GET'));
$same(200, $response->getStatusCode(), 'authorized admin can read');
$same(2, count(json_decode($response->getContent(), true)['fixture-worker']['supervisors']), 'HTTP shape');
$same(false, str_contains($response->getContent(), 'canary'), 'HTTP private options absent');
$masters->fixture = [];
$response = $router->dispatch(Request::create('/api/v2/fixture-admin/system/getQueueMasters', 'GET'));
$same([], json_decode($response->getContent(), true), 'HTTP empty collection');

echo json_encode(['checks' => $checks, 'result' => 'passed', 'database' => 'sqlite-memory-only', 'repositories' => 'synthetic-read-only', 'real_admin_middleware' => true, 'production_data' => 'not-mounted']) . PHP_EOL;

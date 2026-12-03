<?php
// Isolated Laravel components + SQLite/array or fresh CI MySQL/Redis. Never
// bootstrap production .env or start workers. Mail is always a capture double.
require getenv('PRESERVATION_VENDOR') ?: dirname(__DIR__) . '/vendor/autoload.php';

use Illuminate\Container\Container;
use Illuminate\Config\Repository;
use Illuminate\Database\Capsule\Manager as Capsule;
use Illuminate\Events\Dispatcher;
use Illuminate\Support\Facades\Facade;
use Illuminate\Cache\CacheManager;
use Illuminate\Translation\ArrayLoader;
use Illuminate\Translation\Translator;
use Illuminate\Validation\Factory;
use Illuminate\Http\Request;
use App\Http\Requests\Admin\ServerSave;
use App\Http\Requests\Admin\ConfigSave;
use App\Http\Controllers\V2\Admin\ConfigController;
use App\Http\Controllers\V2\Admin\MailTemplateController;
use App\Models\Server;
use App\Models\User;
use App\Models\Plan;
use App\Models\TrafficResetLog;
use App\Services\TrafficResetService;
use App\Services\Plugin\HookManager;
use Illuminate\Support\Facades\Cache;

$baseline = in_array('--baseline', $argv, true);
$mysqlRedis = getenv('PRESERVATION_DB') === 'mysql';
if ($baseline) require getenv('BASELINE_SERVER_SAVE');
$app = new Container;
Container::setInstance($app);
Facade::setFacadeApplication($app);
$app->instance('app', $app);
$app->instance('config', new Repository([
    'app' => ['timezone' => 'UTC', 'api_only' => true],
    'cache' => ['default' => $mysqlRedis ? 'redis' : 'array', 'stores' => ['array' => ['driver' => 'array'], 'redis' => ['driver' => $mysqlRedis ? 'redis' : 'array', 'connection' => 'default']]],
    'mail' => ['host' => 'fixture.invalid', 'password' => 'fixture-only'],
]));
$translator = new Translator(new ArrayLoader, 'en');
$app->instance('translator', $translator);
$factory = new Factory($translator, $app);
$factory->excludeUnvalidatedArrayKeys();
$app->instance('validator', $factory);
Request::macro('validate', function ($rules) use ($factory) { return $factory->make($this->all(), $rules)->validate(); });
$app->instance(Illuminate\Contracts\Routing\ResponseFactory::class, new class extends Illuminate\Routing\ResponseFactory { public function __construct() {} });
$app->instance('cache', new CacheManager($app));
if ($mysqlRedis) $app->instance('redis', new Illuminate\Redis\RedisManager($app, 'phpredis', ['default' => ['host' => '127.0.0.1', 'port' => 6379, 'database' => 14]]));
$app->instance('events', new Dispatcher($app));
$app->instance('log', new Psr\Log\NullLogger);
$app->singleton(App\Support\Setting::class);
$db = new Capsule($app);
$db->addConnection($mysqlRedis ? ['driver' => 'mysql', 'host' => '127.0.0.1', 'port' => 3306, 'database' => 'xboard_fixture_22', 'username' => 'root', 'password' => 'fixture-only-password', 'charset' => 'utf8mb4', 'collation' => 'utf8mb4_unicode_ci', 'prefix' => '', 'strict' => true] : ['driver' => 'sqlite', 'database' => ':memory:', 'prefix' => '']);
$db->setEventDispatcher($app->make('events'));
$db->setAsGlobal(); $db->bootEloquent();
$app->instance('db', $db->getDatabaseManager());
$db->schema()->create('v2_server', function ($t) { $t->increments('id'); $t->string('type'); $t->string('name'); $t->text('protocol_settings')->nullable(); $t->timestamps(); });
$checks = 0;
$same = static function ($expected, $actual, $label) use (&$checks) { if ($expected !== $actual) throw new RuntimeException($label . ': mismatch'); $checks++; };
$payload = static fn ($type, $settings) => ['type' => $type, 'name' => 'Fixture', 'host' => 'fixture.invalid', 'port' => 443, 'server_port' => 443, 'rate' => 1, 'protocol_settings' => $settings];
$validate = static function ($data) use ($factory) { $r = ServerSave::create('/fixture/save', 'POST', $data); return $factory->make($data, $r->rules())->validate(); };
foreach (['vless', 'vmess', 'trojan', 'socks', 'naive', 'http', 'hysteria', 'tuic', 'anytls'] as $type) {
    $objectTls = in_array($type, ['hysteria', 'tuic', 'anytls']);
    $root = $objectTls ? 'tls' : 'tls_settings';
    $ech = ['enabled' => true, 'key' => 'fixture-key', 'config' => 'fixture-config', 'query_server_name' => 'fixture.invalid', 'key_path' => '/fixture/ech.key', 'config_path' => '/fixture/ech.config'];
    $settings = ['tls' => $objectTls ? [] : 1, 'network' => 'tcp', 'version' => 2, 'congestion_control' => 'bbr', $root => ['server_name' => 'fixture.invalid', 'ech' => $ech]];
    $validated = $validate($payload($type, $settings));
    $node = new Server(['type' => $type, 'name' => 'Fixture', 'protocol_settings' => $validated['protocol_settings']]);
    $node->save(); $read = $node->fresh()->protocol_settings[$root]['ech'];
    if ($baseline) { $same(null, $read['key_path'], 'baseline path loss'); $same(null, $read['config_path'], 'baseline config path loss'); continue; }
    foreach ($ech as $key => $value) $same($value, $read[$key], $type . ' persisted ' . $key);
    $node->update(['name' => 'Renamed', 'protocol_settings' => $validate($payload($type, [$root => ['ech' => $read]] + $settings))['protocol_settings']]);
    $same('/fixture/ech.key', $node->fresh()->protocol_settings[$root]['ech']['key_path'], $type . ' second save');
    $bad = $settings; $bad[$root]['ech']['key_path'] = ['invalid'];
    try { $validate($payload($type, $bad)); throw new RuntimeException('path array not rejected'); } catch (Illuminate\Validation\ValidationException) { $checks++; }
}
if ($baseline) { echo json_encode(['baseline' => 'reproduced', 'checks' => $checks, 'problem' => 'ECH paths dropped by validation before model persistence']) . PHP_EOL; exit; }

// Actual settings helper/controller persistence and cache invalidation. The
// named redis store uses memory by default or the fresh loopback CI service.
$db->schema()->create('v2_settings', function ($t) { $t->increments('id'); $t->string('name')->unique(); $t->text('value')->nullable(); $t->timestamps(); });
admin_setting(['app_name' => 'Original', 'subscribe_url' => 'https://subscription.fixture.invalid', 'email_password' => 'fixture-secret', 'advanced_fixture' => ['keep' => true]]);
$same('Original', admin_setting('app_name'), 'initial settings cached');
$data = ['app_name' => 'Updated', 'email_port' => 587, 'stop_register' => 0];
$request = ConfigSave::create('/fixture/config/save', 'POST', $data);
$request->setContainer($app); $request->setValidator($factory->make($data, $request->rules()));
$same(true, (new ConfigController)->save($request)->getData(true)['data'], 'settings controller acknowledgement');
$same('Updated', admin_setting('app_name'), 'same request cache invalidated');
$app->forgetInstance(App\Support\Setting::class);
$same('Updated', admin_setting('app_name'), 'new request reload');
$same('fixture-secret', admin_setting('email_password'), 'unshown sensitive config preserved');
$same(['keep' => true], admin_setting('advanced_fixture'), 'unshown extension preserved');
$same('https://subscription.fixture.invalid', admin_setting('subscribe_url'), 'subscription untouched');
$same(587, admin_setting('email_port'), 'port unit');
$same(0, admin_setting('stop_register'), 'zero config');

// Real template save/get/reset and renderer; the mailer captures, never sends.
$db->schema()->create('v2_mail_templates', function ($t) { $t->increments('id'); $t->string('name')->unique(); $t->string('subject'); $t->text('content'); $t->timestamps(); });
$db->schema()->create('v2_mail_log', function ($t) { $t->increments('id'); foreach (['email','subject','template_name','error'] as $key) $t->text($key)->nullable(); $t->integer('created_at')->nullable(); $t->integer('updated_at')->nullable(); });
$mailer = new class { public array $html = []; public function html($body, $callback) { $this->html[] = $body; } public function send($view, $vars, $callback) {} };
$app->instance('mailer', $mailer);
$app->instance('mail.manager', $mailer);
$templates = new MailTemplateController;
$content = '<!--fixture--><p>{{code}}</p><custom data-x="0">preserve</custom>';
Cache::put('mail_template:verify', 'none', 3600);
$same(true, $templates->save(Request::create('/fixture/template/save', 'POST', ['name' => 'verify', 'subject' => '{{name}} subject', 'content' => $content]))->getData(true)['data'], 'template save');
$same(null, Cache::get('mail_template:verify'), 'negative cache invalidated');
$read = $templates->get(Request::create('/fixture/template/get', 'GET', ['name' => 'verify']))->getData(true)['data'];
$same($content, $read['content'], 'template close/reopen content');
$same(true, $read['customized'], 'template customized');
$log = App\Services\MailService::sendEmail(['email' => 'fixture@fixture.invalid', 'subject' => 'fallback', 'template_name' => 'verify', 'template_value' => ['code' => '<fixture>', 'name' => 'Fixture']]);
$same(null, $log['error'], 'captured renderer acknowledged');
$same(false, array_key_exists('config', $log), 'SMTP configuration excluded from result and log attributes');
$same(true, str_contains($mailer->html[0], '&lt;fixture&gt;'), 'rendered value HTML escaped');
$same(true, str_contains($mailer->html[0], '<custom data-x="0">preserve</custom>'), 'custom HTML retained');
$same(422, $templates->save(Request::create('/fixture/template/save', 'POST', ['name' => 'verify', 'subject' => 'bad', 'content' => '<p>missing variable</p>']))->getStatusCode(), 'required variable rejected');
$same($content, $templates->get(Request::create('/', 'GET', ['name' => 'verify']))->getData(true)['data']['content'], 'rejection did not overwrite');
$same(true, $templates->reset(Request::create('/', 'POST', ['name' => 'verify']))->getData(true)['data'], 'reset acknowledgement');
$same(null, Cache::get('mail_template:verify'), 'positive cache invalidated on reset');
$same(0, App\Models\MailTemplate::count(), 'override removed');

// Actual Eloquent reset transaction and a synthetic registered hook.
$db->schema()->create('v2_plan', function ($t) { $t->increments('id'); $t->string('name'); $t->integer('reset_traffic_method')->nullable(); $t->integer('created_at')->nullable(); $t->integer('updated_at')->nullable(); });
$db->schema()->create('v2_user', function ($t) { $t->increments('id'); $t->string('email'); $t->string('token'); $t->integer('plan_id')->nullable(); $t->boolean('banned')->default(false); $t->integer('expired_at')->nullable(); foreach (['u','d','transfer_enable','reset_count','last_reset_at','next_reset_at','created_at','updated_at'] as $key) $t->bigInteger($key)->nullable(); });
$db->schema()->create('v2_traffic_reset_logs', function ($t) { $t->increments('id'); $t->integer('user_id'); $t->string('reset_type'); $t->dateTime('reset_time'); foreach (['old_upload','old_download','old_total','new_upload','new_download','new_total'] as $key) $t->bigInteger($key); $t->string('trigger_source'); $t->text('metadata')->nullable(); $t->timestamps(); });
$plan = Plan::create(['name' => 'Fixture', 'reset_traffic_method' => 0]);
$user = User::create(['email' => 'reset@fixture.invalid', 'token' => 'fixture-token', 'plan_id' => $plan->id, 'expired_at' => time() + 90*86400, 'u' => 1024, 'd' => 2048, 'transfer_enable' => 1073741824, 'reset_count' => 2]);
$hookCalls = 0;
HookManager::register('traffic.reset.after', function ($u) use (&$hookCalls) { if ($u->u !== 0 || $u->d !== 0) throw new RuntimeException('hook sees old use'); $hookCalls++; });
$service = new TrafficResetService;
Cache::put('user_traffic_' . $user->id, 'old', 3600);
$same(true, $service->manualReset($user, ['reason' => 'not persisted by baseline service']), 'real reset transaction');
$fresh = $user->fresh();
$same(0, (int)$fresh->u, 'reset upload'); $same(0, (int)$fresh->d, 'reset download'); $same(3, (int)$fresh->reset_count, 'reset count');
$same(1073741824, (int)$fresh->transfer_enable, 'quota preserved'); $same(1, $hookCalls, 'registered hook once');
$same(null, Cache::get('user_traffic_' . $user->id), 'traffic cache invalidated');
$same(true, $fresh->next_reset_at > time(), 'next reset calculated');
$row = TrafficResetLog::first();
$same('manual', $row->trigger_source, 'manual source'); $same('first_day_month', $row->reset_type, 'plan reset type');
$same(3072, (int)$row->old_total, 'old use logged'); $same(0, (int)$row->new_total, 'new use logged'); $same(null, $row->metadata, 'reason metadata not persisted');
$fresh->update(['banned' => true]);
$same(false, $service->manualReset($fresh), 'banned user rejected'); $same(1, TrafficResetLog::count(), 'no extra rejected log');
echo json_encode(['status' => 'passed', 'checks' => $checks, 'database' => $mysqlRedis ? 'ephemeral CI mysql xboard_fixture_22' : 'sqlite-memory', 'cache' => $mysqlRedis ? 'ephemeral CI Redis database 14' : 'array (including named redis store)', 'mail' => 'capture double, no delivery', 'hook' => 'synthetic callback through real HookManager', 'productionWrites' => 0]) . PHP_EOL;

<?php
if (getenv('XBOARD_ACCEPTANCE') !== 'isolated-v24') throw new RuntimeException('Explicit acceptance opt-in required');
putenv('XBOARD_HTTP_ISOLATED=1');
$base = realpath(getenv('XBOARD_ACCEPTANCE_BACKEND') ?: '');
if (!$base || !is_file($base . '/tests/http-isolated/bootstrap.php')) throw new RuntimeException('Isolated backend fixture required');
$app = require $base . '/tests/http-isolated/bootstrap.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
Illuminate\Database\Eloquent\Model::unguard();
if (config('database.default') !== 'sqlite' || app()->environment() !== 'testing') throw new RuntimeException('Fixture database required');
$mode = $argv[1] ?? '';
if ($mode === 'usage') {
  $code = App\Models\GiftCardCode::findOrFail((int)$argv[2]);
  if (!str_starts_with($code->template->name, 'V24 ')) throw new RuntimeException('Synthetic code required');
  $user = App\Models\User::where('email','v24order@fixture.invalid')->firstOrFail();
  App\Models\GiftCardUsage::createRecord($code, $user, ['balance'=>123,'transfer_enable'=>1024,'advanced_keep'=>['zero'=>0]]);
  $code->update(['status'=>1,'usage_count'=>1,'user_id'=>$user->id,'used_at'=>time(),'actual_rewards'=>['balance'=>123,'transfer_enable'=>1024]]);
  echo json_encode(['fixtureUsage'=>true]); exit;
}
if ($mode === 'traffic') {
  foreach (array_slice($argv,2) as $id) {
    $node = App\Models\Server::findOrFail((int)$id);
    if (!str_starts_with($node->name,'V24 ')) throw new RuntimeException('Synthetic node required');
    $node->update(['u'=>123456,'d'=>987654]);
  }
  echo json_encode(['fixtureTraffic'=>true]); exit;
}
if ($mode !== 'seed') throw new RuntimeException('Unknown fixture mode');
// Only synthetic namespace records are updated; never connect to real services.
$group = App\Models\ServerGroup::firstOrCreate(['name'=>'V24 group']);
$plan = App\Models\Plan::firstOrCreate(['name'=>'V24 sync plan'], ['group_id'=>$group->id,'transfer_enable'=>3,'speed_limit'=>12,'device_limit'=>2,'show'=>false,'sell'=>false,'reset_traffic_method'=>0,'prices'=>['monthly'=>12.34]]);
foreach (range(1,105) as $i) {
  App\Models\User::firstOrCreate(['email'=>sprintf('v24user%03d@fixture.invalid',$i)], ['password'=>password_hash('fixture-password-v24',PASSWORD_DEFAULT),'uuid'=>Illuminate\Support\Str::uuid()->toString(),'token'=>'v24fixture'.$i,'is_admin'=>false,'is_staff'=>false,'banned'=>false,'plan_id'=>$plan->id,'group_id'=>$group->id,'transfer_enable'=>1073741824,'speed_limit'=>1,'device_limit'=>1,'u'=>100+$i,'d'=>200+$i,'expired_at'=>time()+90*86400]);
}
foreach (['ban1','ban2','password','order','inviter'] as $label) {
  App\Models\User::firstOrCreate(['email'=>'v24'.$label.'@fixture.invalid'], ['password'=>password_hash('fixture-password-v24',PASSWORD_DEFAULT),'uuid'=>Illuminate\Support\Str::uuid()->toString(),'token'=>'v24fixture'.$label,'is_admin'=>false,'is_staff'=>false,'banned'=>false,'transfer_enable'=>1073741824,'u'=>0,'d'=>0,'expired_at'=>time()+86400*60]);
}
App\Models\User::where('email','like','v24ban%@fixture.invalid')->update(['banned'=>false]);
App\Models\User::where('email','v24password@fixture.invalid')->update(['password'=>password_hash('fixture-password-v24',PASSWORD_DEFAULT)]);
App\Models\Plugin::firstOrCreate(['code'=>'epay'],['name'=>'EPay','type'=>'payment','version'=>'1.0.0','is_enabled'=>true,'config'=>'{}']);
$user=App\Models\User::where('email','v24order@fixture.invalid')->first();
$inviter=App\Models\User::where('email','v24inviter@fixture.invalid')->first();
$ticket=App\Models\Ticket::firstOrCreate(['subject'=>'V24 ticket'],['user_id'=>$user->id,'level'=>1,'status'=>0,'reply_status'=>0,'last_reply_user_id'=>$user->id]);
$ticket->update(['status'=>0]);
if (!$ticket->messages()->exists()) App\Models\TicketMessage::create(['ticket_id'=>$ticket->id,'user_id'=>$user->id,'message'=>'Synthetic initial question']);
$commission=App\Models\Order::firstOrCreate(['trade_no'=>'v24-commission-fixture'],['user_id'=>$user->id,'plan_id'=>$plan->id,'period'=>'monthly','type'=>1,'total_amount'=>1234,'status'=>3,'invite_user_id'=>$inviter->id,'commission_balance'=>123,'commission_status'=>0]);
admin_setting(['app_name'=>'V24 isolated','subscribe_url'=>'https://subscription.fixture.invalid','email_host'=>null,'email_password'=>'fixture-smtp-secret-canary']);
$admin=App\Models\User::where('email','admin@fixture.invalid')->firstOrFail();
echo json_encode(['group'=>$group->id,'plan'=>$plan->id,'ticket'=>$ticket->id,'commissionOrder'=>$commission->id,'admin'=>$admin->id,'userCount'=>App\Models\User::count(),'productionWrites'=>0]);

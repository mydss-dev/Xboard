import json, zipfile
from pathlib import Path
root=Path(__file__).parent
schema={'version':1,'title':'V24 fixture records','id_field':'id','api':{'list':'/plugin/v24_fixture/records/fetch','save':'/plugin/v24_fixture/records/save','delete':'/plugin/v24_fixture/records/delete'},'columns':[{'key':'id','title':'ID','type':'number'},{'key':'name','title':'Name','type':'string','searchable':True}], 'form':{'name':{'type':'string','required':True,'value':''},'enabled':{'type':'boolean','value':False},'count':{'type':'number','value':0},'extra':{'type':'object','value':{'zero':0,'off':False}}},'actions':{'create':True,'edit':True,'delete':True}}
config={'code':'v24_fixture','name':'V24 fixture','type':'feature','description':'Synthetic only, no external transport','author':'Fixture','config':{'enabled':{'type':'boolean','default':False},'count':{'type':'number','default':0},'secret':{'type':'password','default':'fixture-plugin-secret'}},'admin_menus':[{'path':'v24-records','title':'V24 fixture records'}],'admin_crud':{'v24-records':schema}}
plugin='<?php\nnamespace Plugin\\V24Fixture;\nclass Plugin extends \\App\\Services\\Plugin\\AbstractPlugin {}\n'
routes=r'''<?php
if (!app()->environment('testing')) throw new \RuntimeException('Fixture plugin restricted to testing');
\Illuminate\Support\Facades\Route::prefix('api/v2/' . admin_setting('secure_path') . '/plugin/v24_fixture/records')->middleware(['admin','log'])->group(function () {
  $read = fn () => is_file(storage_path('v24-plugin-records.json')) ? json_decode(file_get_contents(storage_path('v24-plugin-records.json')),true) : [];
  $write = fn ($rows) => file_put_contents(storage_path('v24-plugin-records.json'),json_encode(array_values($rows)));
  \Illuminate\Support\Facades\Route::get('fetch', function (\Illuminate\Http\Request $r) use ($read) {
    $rows=$read();if($r->search)$rows=array_values(array_filter($rows,fn($v)=>str_contains($v['name'],$r->search)));
    return response()->json(['data'=>array_slice($rows,((int)$r->input('current',1)-1)*(int)$r->input('pageSize',20),(int)$r->input('pageSize',20)),'total'=>count($rows)]);
  });
  \Illuminate\Support\Facades\Route::post('save', function (\Illuminate\Http\Request $r) use ($read,$write) {
    $params=$r->validate(['name'=>'required|string','enabled'=>'boolean','count'=>'integer','extra'=>'array']);$rows=$read();$id=$r->input('id');
    if($id){foreach($rows as &$row)if($row['id']==$id)$row=array_merge($row,$params);unset($row);}else{$params['id']=count($rows)?max(array_column($rows,'id'))+1:1;$rows[]=$params;}
    $write($rows);return response()->json(['data'=>true]);
  });
  \Illuminate\Support\Facades\Route::post('delete', function (\Illuminate\Http\Request $r) use ($read,$write) {$write(array_filter($read(),fn($row)=>$row['id']!=$r->id));return response()->json(['data'=>true]);});
});
'''
for version in ['1.0.0','2.0.0']:
    with zipfile.ZipFile(root/f'v24-plugin-{version}.zip','w',zipfile.ZIP_STORED) as z:
        z.writestr('V24Fixture/config.json',json.dumps({**config,'version':version}))
        z.writestr('V24Fixture/Plugin.php',plugin)
        z.writestr('V24Fixture/routes/api.php',routes)
print('Created two synthetic fixture plugin versions, no network or migrations')

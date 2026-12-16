'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join}=require('node:path');
const {execFileSync}=require('node:child_process');
const {app,copyTree,read,json}=require('./env.cjs');
const {editTabs,members,find}=require('./toolbar.cjs');
const names=['team','git','monitor','usages'];
function orders(ids) {
  return ids.length?ids.flatMap(id=>orders(ids.filter(i=>i!==id)).map(rest=>[id,...rest])):[[]];
}
const original=read(join(app,'mods/sheet-tabs/main.js')).replaceAll('mods/sheet-tabs/','mods/drake-tabs/');
for(const order of orders(names)) {
  const all=order.reduce((bar,id)=>editTabs(bar,id),original);
  for(const remove of orders(names)) {
    assert.equal(remove.reduce((bar,id)=>editTabs(bar,id,true),all),original);
  }
}
console.log('PASS 576 toolbar combinations');
function integration() {
  const root=fs.mkdtempSync(join(require('node:os').tmpdir(),'Herdr 한글 test-'));
  const env={...process.env,HERDR_APP_HOME:root,CLAUDE_CONFIG_DIR:join(root,'fake-claude')};
  const layout=join(root,'layouts/drake-usages.json'),bar=join(root,'mods/drake-tabs/main.js');
  const run=(...args)=>execFileSync(process.execPath,[join(__dirname,'../../setup.cjs'),...args,'--offline'],
    {env,encoding:'utf8',windowsHide:true,timeout:180000});
  try {
    fs.mkdirSync(join(root,'layouts'));
    fs.copyFileSync(join(app,'layouts/main.json'),join(root,'layouts/main.json'));
    for(const n of ['sheet-tabs','sheet-side'])copyTree(join(app,'mods',n),join(root,'mods',n));
    for(const id of names) {
      run('install',id);
      assert.deepEqual(members(read(bar)),[id]);
      assert.equal(!!find(json(layout),'usages'),id==='usages');
      assert.equal(!!find(json(layout),'monitor'),id==='monitor');
      run('remove',id);
      assert.ok(!fs.existsSync(layout)&&!fs.existsSync(bar));
      console.log('PASS standalone '+id);
    }
    run('install',...names);
    const custom=json(layout);
    find(custom,'sidebar').size.px=359;
    fs.writeFileSync(layout,JSON.stringify(custom,null,2));
    const cfg=join(root,'data/drake-usages/paths.json');
    fs.writeFileSync(cfg,JSON.stringify({...json(cfg),claude:'custom CLI'}));
    run('update');
    assert.equal(json(cfg).claude,'custom CLI');
    run('remove','usages');
    assert.deepEqual(members(read(bar)),['git','monitor','team']);
    assert.equal(find(json(layout),'sidebar').size.px,359);
    assert.equal(find(json(layout),'agents').content.mod,'sheet-side');
    assert.equal(find(json(layout),'monitor').content.mod,'drake-monitor');
    run('install','usages');
    assert.deepEqual(members(read(bar)),['git','usages','monitor','team']);
    run('remove','all');
    assert.ok(!fs.existsSync(layout)&&!fs.existsSync(bar));
    assert.equal(read(join(root,'mods/sheet-tabs/main.js')),read(join(app,'mods/sheet-tabs/main.js')));
    assert.equal(read(join(root,'layouts/main.json')),read(join(app,'layouts/main.json')));
    console.log('PASS mixed setup, updates, partial removal, reinstall, custom settings and built-ins');
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
}
if(process.argv.includes('--herdr'))integration();

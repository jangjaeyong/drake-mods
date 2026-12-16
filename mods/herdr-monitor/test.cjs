'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
const { parsePs, sample } = require('./sample.cjs');
const { editTabs, editLayout, find } = require('./setup.cjs');

async function unit() {
  const { visible, activeTabRows, agentRows, expandedRows, elapsed, measure, topProcesses } = await import('./metrics.js');
  assert.equal(elapsed(1000,null),'—');
  assert.equal(elapsed(1000,2000),'—');
  assert.equal(elapsed(61000,1000),'01:00');
  assert.equal(elapsed(3724000,1000),'1:02:03');
  const agents = [
    {address:'t1',pane:'p',status:'idle',program:{name:'Claude'},title:'task',since:20},
    {address:'mac/t1',pane:'q',status:'working',program:{name:'Claude'},since:25},
    {address:'t2',pane:'r',status:'blocked',app:'Codex',since:null}
  ];
  const panes = [{terminal:'mac/t1',pane:'q',name:'Remote'}, {terminal:'t1',pane:'p',name:'Local'}];
  const terminals = [{address:'t1',created_ms:10},{address:'t2',created_ms:1,status_ms:2}];
  const rows = agentRows(agents,panes,terminals);
  assert.deepEqual(rows.map(r=>r.name),['Codex','Remote','Local']);
  assert.equal(rows[0].since,2);
  assert.equal(rows[1].created,undefined);
  assert.equal(rows[2].created,10);
  panes[1].name = null;
  assert.equal(agentRows(agents,panes,terminals)[2].name,'task');
  const family = agentRows(agents,panes,[
    {address:'t1',state:'live'},
    {address:'t2',parent:'t1',state:'live'},
    {address:'t3',parent:'t2',state:'live',name:'review',status:'error'},
    {address:'t4',parent:'t1',state:'finished'},
    {address:'mac/t3',parent:'mac/t1',state:'live',status:'working'},
  ]);
  assert.deepEqual(family.map(a=>[a.address,a.depth,a.descendants]),[
    ['mac/t1',0,1],['mac/t3',1,0],['t1',0,2],['t2',1,1],['t3',2,0]]);
  assert.equal(family[3].pane,'r');
  assert.equal(family[4].pane,undefined);
  assert.equal(family[4].status,'blocked');
  assert.equal(family[4].name,'review');
  assert.deepEqual(expandedRows(family,new Set(['t1'])).map(a=>a.address),['mac/t1','mac/t3','t1']);
  assert.deepEqual(expandedRows(family,new Set(['t2'])).map(a=>a.address),['mac/t1','mac/t3','t1','t2']);
  const cycle = agentRows(agents.slice(0,1),panes,[
    {address:'t1',parent:'t2',state:'live'},{address:'t2',parent:'t1',state:'live'}]);
  assert.equal(cycle.length,2);
  // Every space can have an active tab. Names and tab indexes are not unique.
  const spaces = [
    {id:'s1',active:true,tabs:[{id:'a',active:true,name:'1'},{id:'b',active:false,name:'2'}]},
    {id:'s2',active:false,tabs:[{id:'c',active:true,name:'1'}]}
  ];
  const scopedAgents = [
    {...agents[0],space:'s1',tab:'a',status:'working'},
    {...agents[1],space:'s2',tab:'c',status:'blocked',pinned:true},
    {...agents[2],space:'s1',tab:'b',status:'blocked',pinned:true}
  ];
  const scopedPanes = [
    {terminal:'t1',pane:'p',tab:'a',name:'Worker'},
    {terminal:'t2',pane:'r',tab:'b',name:'Reviewer'},
    {terminal:'mac/t1',pane:'q',tab:'c',name:'Worker'},
    {terminal:'t5',pane:'x',tab:'b'}
  ];
  const scopedTerminals = [
    {address:'t1'}, {address:'mac/t1'}, {address:'t2',parent:'t1'},
    {address:'t3',parent:'t1'}, {address:'t4',parent:'t2'},
    {address:'t5',parent:'t1'}, {address:'t6',parent:'t5'}
  ].map(t=>({...t,state:'live'}));
  const active = () => activeTabRows(spaces,scopedAgents,scopedPanes,scopedTerminals);
  assert.deepEqual(active().map(r=>[r.address,r.depth,r.descendants]),[['t1',0,1],['t3',1,0]]);
  assert.equal(active()[0].name,'Worker');
  assert.equal(active().filter(r=>r.status==='blocked').length,0);
  spaces[0].tabs[0].active=false;
  assert.deepEqual(active(),[]);
  spaces[0].tabs[1].active=true;
  assert.deepEqual(active().map(r=>[r.address,r.depth]),[['t2',0],['t4',1]]);
  spaces[0].active=false;
  assert.deepEqual(active(),[]);
  spaces[1].active=true;
  assert.deepEqual(active().map(r=>r.address),['mac/t1']);
  assert.deepEqual(activeTabRows(spaces,[],scopedPanes,scopedTerminals),[]);
  console.log('Active space/tab switching, pinned agents and cross-tab helper isolation passed');
  const panel={id:'panel',children:[{id:'panel-body',active:'monitor'}]};
  assert.equal(visible(panel),true);
  panel.hidden=true;
  assert.equal(visible(panel),false);
  panel.hidden=false;
  panel.children[0].active='usages';
  assert.equal(visible(panel),false);
  const old={time:100,cores:2,ticks:100,idle:30,total:1000,free:250,processes:[
    {name:'A',pid:1,rss:10,ms:10,start:'1'}, {name:'B',pid:2,rss:20,ms:5,start:'2'}]};
  const next={...old,time:1100,ticks:2100,idle:530,processes:[
    {...old.processes[0],ms:510}, {...old.processes[1],ms:250,start:'3'}]};
  const measured=measure(next,old);
  assert.equal(measured.cpu,75);
  assert.equal(measured.memory,75);
  assert.equal(measured.processes[0].cpu,25);
  assert.equal(measured.processes[1].cpu,null);
  assert.equal(topProcesses(measured.processes,'rss')[0].pid,2);
  assert.equal(topProcesses(measured.processes,'cpu')[0].pid,1);
  assert.equal(measure(old).cpu,null);
  assert.equal(measure({...next,time:30000},old).cpu,null);
  assert.equal(measure({...next,processes:null},old).processes,null);
  assert.deepEqual(parsePs('  42  1:02.05  1234 /Applications/Example App\n')[0],
    {name:'Example App',pid:42,rss:1234*1024,ms:62050});
  assert.equal(parsePs('12  01:10:01.50  12 /bin/app')[0].ms,4201500);
  assert.throws(()=>editTabs('unexpected'),/Unsupported/);
  assert.throws(()=>editLayout('{}'),/Unsupported/);
  const actual = sample();
  assert.ok(actual.cores > 0 && actual.ticks > 0 && actual.total >= actual.free);
  assert.ok(actual.processes?.some(p=>p.name && p.rss>0));
  console.log('Agent mapping, durations, panel visibility, CPU deltas, process sorting and local sampling passed');
}

function integration() {
  const source = process.env.HERDR_APP_HOME || join(os.homedir(),'.config','herdr-app');
  const app = fs.mkdtempSync(join(os.tmpdir(),'herdr monitor-'));
  const read = file => fs.readFileSync(file,'utf8');
  const bar=join(app,'mods/drake-tabs/main.js'), layout=join(app,'layouts/drake-usages.json');
  const panel=join(app,'mods/drake-monitor');
  function run(op,expected) {
    const result=spawnSync(process.execPath,[join(__dirname,'setup.cjs'),op],
      {env:{...process.env,HERDR_APP_HOME:app},windowsHide:true,encoding:'utf8'});
    if (expected) {
      assert.notEqual(result.status,0);
      assert.match(result.stderr,expected);
    } else assert.equal(result.status,0,result.stdout+result.stderr);
  }
  try {
    for(const id of ['sheet-tabs','sheet-side'])
      require('../herdr-common/env.cjs').copyTree(join(source,'mods',id),join(app,'mods',id));
    fs.mkdirSync(join(app,'layouts'));
    fs.copyFileSync(join(source,'layouts/main.json'),join(app,'layouts/main.json'));
    require('node:child_process').execFileSync(process.execPath,[join(__dirname,'../herdr-usages/setup.cjs'),'install','--offline'],
      {env:{...process.env,HERDR_APP_HOME:app,CLAUDE_CONFIG_DIR:join(app,'fake-claude')},windowsHide:true});
    const before=[read(bar),read(layout)];
    run('install');
    assert.equal(find(JSON.parse(read(layout)),'monitor').content.mod,'drake-monitor');
    assert.equal(find(JSON.parse(read(layout)),'usages').content.mod,'drake-usages');
    const installed=[read(bar),read(layout)];
    run('install',/already exists/);
    run('update');
    assert.deepEqual([read(bar),read(layout)],installed);
    fs.writeFileSync(join(panel,'custom.txt'),'do not remove');
    run('remove',/Unexpected files/);
    assert.deepEqual([read(bar),read(layout)],installed);
    fs.unlinkSync(join(panel,'custom.txt'));
    run('remove');
    assert.ok(!fs.existsSync(panel));
    assert.deepEqual([read(bar),read(layout)],before);
    console.log('Herdr checks, install, duplicate protection, update, local files and exact removal passed');
  } finally { fs.rmSync(app,{recursive:true,force:true}); }
}
unit().then(()=>{if(process.argv.includes('--herdr'))integration();})
  .catch(e=>{console.error(e);process.exitCode=1});

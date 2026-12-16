'use strict';
// Exercise the real hc transport with local OSC 7501 fixtures, no provider calls.
const {spawnSync,execFile}=require('node:child_process');
const execAsync=require('node:util').promisify(execFile);
const {randomUUID}=require('node:crypto');
const {join}=require('node:path');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {run,corePath}=require('./bridge.cjs');
async function test() {
  const {register,challenge,identity,defaults}=await import('./team.js');
  const session='draketest'+randomUUID().replaceAll('-','');
  const dir=fs.mkdtempSync(join(require('node:os').tmpdir(),'drake-team-'));
  const env={...process.env,HC_SESSION:session,XDG_DATA_HOME:dir,XDG_STATE_HOME:dir,
    XDG_CACHE_HOME:dir,XDG_RUNTIME_DIR:dir,XDG_CONFIG_HOME:dir};
  for(const key of ['HC_SOCKET','HC_TERMINAL_ID','HC_PARENT']) delete env[key];
  function cli(...args) {
    const r=spawnSync(corePath(),args,{env,windowsHide:true,cwd:dir,encoding:'utf8',timeout:15000});
    if(r.status!==0)throw Error(r.stderr||r.error?.message);
    return JSON.parse(r.stdout);
  }
  const hc=async args=>({code:0,stdout:JSON.stringify(cli(...args))});
  const slots=defaults(),team=challenge(),bindings={},list=[];
  const ctx={space:{id:'space'},tab:{id:'tab'},list,folder:dir};
  let core;
  try {
    assert.throws(()=>cli('server','status'),/unavailable/);
    core=cli('server','start').core.id;
    assert.ok(core);
    assert.equal(cli('ls').terminals.length,0);
    fs.writeFileSync(join(dir,'mock.cjs'),[
      "function report(state){process.stdout.write('\\x1b]7501;state='+state+':app='+process.argv[2]+'\\x07')}",
      "report('done');",
      "let pending=false;",
      "process.stdin.on('data',data=>{",
      "  if(data.toString().includes('MOCK_HOLD')){report('working');return;}",
      "  if(data.toString().includes('MOCK_BLOCK')){report('working');report('blocked');return;}",
      "  if(data.toString().includes('DROP_FIRST_ENTER')){",
      "    pending=true;const line='─'.repeat(60);",
      "    console.log(line+'\\n› '+data.toString().trim()+'\\n'+line+'\\nfooter');return;",
      "  }",
      "  report('working');if(pending && !data.toString().trim())console.log('ENTER_RECOVERED');",
      "  pending=false;console.log(data.toString());report('done');",
      "});"
    ].join('\n'));
    for(const slot of slots) {
      const {address}=cli('run','--bg','--cwd',dir,'--label','herdr.space=space','--label','herdr.tab=tab',
        '--',process.execPath,join(dir,'mock.cjs'),slot.ai==='claude'?'claude-code':slot.ai);
      const p={pane:'p'+address,terminal:address,cwd:dir,tab:'tab'};
      list.push(p);
      bindings[slot.role]=identity(p);
    }
    await register(hc,ctx,slots,bindings,team);
    const coreCall=(...args)=>cli(...args,'--json');
    const send=(i,...args)=>run(coreCall,list[i].terminal,[team,...args]);
    for(const [i,s] of slots.entries()){
      const r=spawnSync(process.execPath,[join(__dirname,'bridge.cjs'),team,'join',s.role],
        {cwd:dir,env:{...env,HC_TERMINAL_ID:list[i].terminal},encoding:'utf8',timeout:30000,windowsHide:true});
      assert.equal(r.status,0,r.stderr);
      assert.equal(JSON.parse(r.stdout).role,s.role);
    }
    const status=send(0,'status');
    assert.equal(status.members.filter(m=>m.pong).length,4);
    assert.throws(()=>send(1,'task','reviewer','T1','test'),/오케스트레이터/);
    assert.throws(()=>send(1,'report','T1','완료','a\nb'),/300/);
    assert.throws(()=>send(0,'task','worker','T1','a'.repeat(301)),/300/);
    assert.equal(send(0,'task','worker','T1','CHECK_WORKER').started,true);
    assert.match(send(0,'read','worker'),/CHECK_WORKER/);
    env.HC_TERMINAL_ID=list[0].terminal;
    try {
      const recovered=send(0,'task','worker','T2','DROP_FIRST_ENTER '+'한글 지시 테스트 '.repeat(18).trim());
      assert.equal(recovered.enterRetried,true);
      assert.match(cli('read',list[1].terminal,'--json').text,/ENTER_RECOVERED/);
      console.log('PASS isolated Core: Codex missed Enter, wrapped Korean task, single key recovery');
    } finally { delete env.HC_TERMINAL_ID; }
    assert.equal(send(0,'task','scout','S1','MOCK_HOLD').started,true);
    const waiting=execAsync(process.execPath,[join(__dirname,'bridge.cjs'),team,'wait','scout','S1'],
      {cwd:dir,env:{...env,HC_TERMINAL_ID:list[0].terminal},timeout:45000,windowsHide:true});
    waiting.catch(()=>{}); // Keep a rejection until the concurrent fixture finishes.
    assert.equal(send(1,'report','T1','완료','WORKER_OK').started,true);
    assert.match(cli('read',list[0].terminal,'--json').text,/WORKER_OK/);
    assert.equal(send(3,'report','S1','완료','SCOUT_OK').stored,true);
    const reply=JSON.parse((await waiting).stdout);
    assert.equal(reply.reason,'report');
    assert.equal(reply.report.summary,'SCOUT_OK');
    assert.equal(reply.state,'working');
    assert.equal(send(0,'wait','scout','S1').report.id,'S1');
    console.log('PASS targeted wait: unrelated worker reply, matching scout report while still working');
    cli('send',list[3].terminal,'FINISH','--json');
    cli('send',list[0].terminal,'MOCK_BLOCK','--json');
    assert.equal(cli('get',list[0].terminal).status.state,'blocked');
    const report=['report','T3','완료','SCOUT_HELD','근거 '.repeat(400)];
    const res=send(3,...report);
    assert.equal(res.stored,true);
    assert.equal(res.notification,'deferred');
    assert.equal(send(3,...report).notification,'duplicate');
    assert.equal(cli('get',list[0].terminal).status.state,'blocked');
    assert.doesNotMatch(cli('read',list[0].terminal,'--json').text,/SCOUT_HELD/);
    assert.equal(send(0,'reports','scout','T3').reports[0].detail,report[4]);
    assert.match(send(0,'read','scout','200'),/SCOUT_HELD/);
    assert.equal(send(0,'reports','scout','T1').reports.length,0);
    assert.throws(()=>send(1,'reports','scout'),/오케스트레이터/);
    console.log('PASS blocked lead: held report, exact detail, no keys, no duplicate, task ID lookup');
    cli('label',list[2].terminal,'drake.pong=');
    assert.throws(()=>send(0,'task','reviewer','T1','test'),/PONG/);
    cli('label',list[1].terminal,'herdr.tab=other');
    assert.throws(()=>send(0,'task','worker','T1','test'),/변경/);
    assert.throws(()=>run(coreCall,list[0].terminal,[challenge(),'status']),/만료/);
    console.log('PASS isolated Core: 4 PONGs, assignment, reply, readback, invalid role, stale team, foreign tab');
  } finally {
    if(core && cli('server','status').core.id===core) {
      for(const p of list)try{cli('kill',p.terminal);}catch{}
      cli('server','stop');
    }
    await fs.promises.rm(dir,{recursive:true,force:true,maxRetries:7});
  }
}
test().catch(e=>{console.error(e.message);process.exitCode=1;});

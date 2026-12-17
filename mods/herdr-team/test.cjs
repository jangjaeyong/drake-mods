'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const {run}=require('./bridge.cjs');

function testEnter(){
  const team='dt123456789',rule='─'.repeat(64);
  function simulate(mode){
    let sends=0,keys=0,reads=0,message='';
    const pauses=[];
    const ai=mode==='other'?'claude':'codex';
    function hc(op,address,...args){
      if(op==='get'){
        const lead=address==='t1';
        const role=lead?'orchestrator':'worker';
        const state=!lead && sends && ['working','blocked'].includes(mode)?mode:'done';
        const turn=(keys && mode!=='stuck') || (sends && mode==='late')?2:1;
        return {address,state:'live',cwd:'project',created_ms:1,turn,status_ms:2,
          status:{app:lead?'claude':ai,state},labels:{'drake.ping':team,'drake.pong':team,
            'drake.role':role,'herdr.tab':mode==='moved' && reads>1 && !lead?'else':'tab','herdr.space':'s',
            'drake.members':'orchestrator:t1:claude,worker:t2:'+ai}};
      }
      if(op==='read'){
        reads++;
        let input=mode==='rgb'?']10;rgb:d2d2/d4d4/d9d9':'Ask Codex to do anything';
        if(sends && mode!=='history'){
          input='<hc from="t1">'+message.replace('한글 지시','한글\n  지시')+'</hc>';
          if(mode==='edited')input+=' draft';
        }
        return {complete:true,how:'screen',text:[message,rule,'› '+input,rule,'footer'].join('\n')};
      }
      if(op==='send'){
        sends++;
        message=args.at(-1);
        return {started:mode==='ok',turn:1,status:'done'};
      }
      assert.deepEqual([op,address,...args],['keys','t2','enter']);
      keys++;
    }
    const send=()=>run(hc,'t1',[team,'task','worker','W1','한글 지시'],ms=>pauses.push(ms));
    if(['ok','late','working','retry'].includes(mode))assert.equal(send().started,true);
    else assert.throws(send,/미확인|변경|색상/);
    assert.equal(sends,mode==='rgb'?0:1,mode);
    assert.equal(keys,['retry','stuck'].includes(mode)?1:0,mode);
    if(keys)assert.deepEqual(pauses,[800,1500]);
  }
  for(const mode of ['ok','retry','late','working','blocked','other','stuck','edited','history','moved','rgb'])simulate(mode);
  console.log('PASS Codex single Enter recovery, no duplicate sends, changed drafts, RGB, moved and blocked targets');
}

function testRGB(){
  const team='dt123456789',rule='─'.repeat(64);
  const pair=']10;rgb:d2d2/d4d4/d9d9\\]11;rgb:1717/1919/1d1d\\';
  function simulate(input,mode='task',plain=false){
    const actions=[];
    let reads=0;
    function hc(op,address,arg){
      const lead=address==='t1';
      if(op==='get'||op==='label')return {address,state:'live',cwd:'project',created_ms:1,
        turn:mode==='changed'&&reads?3:2,status:{app:lead?'claude':'codex',
          state:mode==='blocked'?'blocked':mode==='join'?'working':'done'},
        labels:{'herdr.tab':'tab','herdr.space':'s','drake.ping':team,'drake.pong':team,
          'drake.role':lead?'orchestrator':'worker','drake.members':'orchestrator:t1:claude,worker:t2:codex'}};
      assert.equal(address,'t2');
      if(op==='read'){
        if(++reads===2 && mode==='edit')input+='draft';
        const screen=plain
          ? ['› '+pair,'', '  History', '', '› '+input,'','  GPT-6.3-Astra high · project · GPT-6.3-Astra']
          : [pair,rule,'› '+input,rule,'footer'];
        if(mode==='queue')screen.push('  tab to queue message');
        return {complete:mode!=='lost'||reads!==3,how:'screen',text:screen.join('\n')};
      }
      if(op==='keys'){
        actions.push(arg);
        if(mode!=='stuck')input='Ask Codex to do anything';
      }else if(op==='send'){actions.push(op);return {started:true};}
      else assert.fail(op);
    }
    if(mode==='join'||mode==='queue')assert.equal(run(hc,'t2',[team,'join','worker']).color,'cleared');
    else {
      const send=()=>run(hc,'t1',[team,'task','worker','W1','작업']);
      if(mode==='task')assert.equal(send().started,true);
      else assert.throws(send,/색상|승인/);
    }
    return actions;
  }
  assert.deepEqual(simulate(pair,'join'),['ctrl+u']);
  assert.deepEqual(simulate(pair,'join',true),['ctrl+u']);
  assert.deepEqual(simulate(pair,'queue',true),['ctrl+u']);
  assert.deepEqual(simulate(pair,'lost',true),['ctrl+u']);
  assert.deepEqual(simulate(pair,'task',true),['ctrl+u','send']);
  assert.deepEqual(simulate(pair+' draft','mixed',true),[]);
  assert.deepEqual(simulate(pair+'\n  draft','mixed',true),[]);
  assert.deepEqual(simulate('Ask Codex to do anything','task',true),['send']);
  assert.deepEqual(simulate(pair),['ctrl+u','send']);
  assert.deepEqual(simulate(pair,'stuck'),['ctrl+u']);
  for(const mode of ['blocked','changed','edit'])assert.deepEqual(simulate(pair,mode),[]);
  for(const draft of ['user '+pair,pair+' user',pair+'\n',pair.slice(0,-1),pair+pair])
    assert.deepEqual(simulate(draft,'mixed'),[]);
  console.log('PASS Codex RGB cleanup at join and task, mixed and changed input protected');
}

function testReports(){
  const team='dt123456789',panels={};
  for(const [address,role] of [['t1','orchestrator'],['t2','scout']]){
    panels[address]={address,state:'live',cwd:'project',status:{state:'done',app:'claude-code'},
      labels:{'herdr.tab':'tab','herdr.space':'space','drake.ping':team,'drake.pong':team,
        'drake.members':'orchestrator:t1:claude,scout:t2:claude','drake.role':role}};
  }
  let attempts=0;
  const hc=(op,address,arg,k)=>{
    if(op==='get')return panels[address];
    if(op==='label'){
      assert.equal(address,'t2');
      panels.t2.labels['drake.reports']=arg.slice('drake.reports='.length);
      return panels.t2;
    }
    if(op==='send'){
      attempts++;
      if(attempts===1)throw Error('blocked');
      return {started:false};
    }
    assert.equal(op,'read');
    assert.equal(arg,'--lines');
    return {text:'screen '+k,complete:false};
  };
  const ask=(...args)=>run(hc,'t1',[team,...args]);
  const report=id=>run(hc,'t2',[team,'report',id,'완료','요약','한글 근거']);
  assert.throws(()=>ask('read','scout','1001'),/1000/);
  assert.throws(()=>ask('read','scout','--force'),/1000/);
  assert.match(ask('read','scout'),/screen 120/);
  for(const id of ['A','B','C','D','E'])assert.equal(report(id).notification,'unconfirmed');
  assert.equal(report('E').notification,'duplicate');
  assert.equal(attempts,5);
  assert.deepEqual(ask('reports','scout').reports.map(r=>r.id),['E','D','C','B']);
  assert.equal(ask('reports','scout','A').reports.length,0);
  assert.match(ask('read','scout','1000'),/한글 근거.*\n.*일부.*\nscreen 1000/);
  const scout=panels.t2;
  scout.status.state='working';
  const query=(op,id,watch)=>run(hc,'t1',[team,op,'scout',...id],undefined,watch);
  assert.equal(ask('wait','scout','E').report.id,'E');
  assert.equal(ask('status').members[1].reportKind,'완료');
  assert.equal(ask('status').members[1].state,'working');
  assert.throws(()=>ask('wait','scout','bad id'),/ID/);
  const pending=query('reports',['F'],(address,ms,inspect)=>{
    assert.equal(address,'t2');
    assert.equal(ms,4000);
    assert.equal(inspect(),undefined);
    return inspect(true);
  });
  assert.equal(pending.pending,true);
  assert.equal(query('wait',['F'],(_,ms,inspect)=>{
    assert.equal(ms,180000);
    report('G');
    assert.equal(inspect(),undefined);
    return inspect(true);
  }).reason,'timeout');
  const received=query('reports',['F'],(_,ms,inspect)=>{
    report('F');
    return inspect();
  });
  assert.equal(received.pending,false);
  assert.equal(received.reports[0].id,'F');
  assert.equal(query('wait',[],(_,ms,inspect)=>{
    assert.equal(inspect(),undefined);
    scout.status.state='blocked';
    return inspect();
  }).reason,'blocked');
  scout.status.state='working';
  assert.throws(()=>query('wait',['Z'],(_,ms,inspect)=>{
    scout.labels['herdr.tab']='different';
    return inspect();
  }),/변경/);
  scout.labels['herdr.tab']='tab';
  scout.status.state='done';
  console.log('PASS targeted wait, pending report, timeout, blocked target and tab change');
  panels.t2.labels['drake.reports']=panels.t2.labels['drake.reports'].replace(team,'dt987654321');
  assert.equal(ask('reports','scout').reports.length,0);
  console.log('PASS held reports after notification failures, bounded retention, isolation and history limits');
}

async function test(){
  testEnter();
  testRGB();
  testReports();
  const model=await import('./team.js');
  const {defaults,assign,preset,serialize,context,argv,launch,sendable}=model;
  const known=Object.keys(model.providers).map(key=>({key,run:[key==='antigravity'?'agy':key],installed:true}));
  const slots=defaults();
  const scout=slots.find(s=>s.role==='scout');
  assert.match(model.roles.scout.rule,/인터넷/);
  assert.match(model.prompt(slots[0]),/인터넷 검색.*스카우터.*원문 링크/);
  for(const {key} of known){
    const slot={...scout};
    model.switchAI(slot,key);
    const guide=model.channel(slot,'dt123456789','bridge');
    const instruction=argv(slot,known,guide).at(-1);
    assert.equal(instruction,model.prompt(slot,guide));
    assert.match(instruction,/인터넷 검색.*공식 문서.*원문 URL.*join scout/);
    assert.match(instruction,/읽기 전용.*공개 정보만.*검색이 불가능하면.*외부 쓰기·비밀 전송/);
    assert.doesNotMatch(instruction,/외부 호출 없이/);
  }
  console.log('PASS scout web research and source reporting across CLI providers');
  const folder='한글 project';
  const space={id:'space',active:true,tabs:[{id:'tab',active:true}]};
  const panes=['claude','claude','codex','shell'].map((key,i)=>({pane:'p'+i,tab:'tab',terminal:'t'+i,cwd:folder,
    program:{key,agent:key!=='shell'},status:'idle'}));
  panes.push({...panes[0],tab:'different',terminal:'remote/t0'},{pane:'p99',tab:'tab',terminal:null});
  const ctx=context([space],panes);
  assert.equal(ctx.list.length,4);
  const named=ctx.list.map((p,i)=>({...p,name:['app-orch','app-reviewer','app-worker','app-scout'][i]}));
  const mapped={};
  assert.equal(model.matchNames(mapped,defaults(),[...named,{...named[3],terminal:'dup'}],folder),3);
  assert.ok(!mapped.scout);
  assert.equal(model.matchNames(mapped,defaults(),named,folder),1);
  assert.equal(model.matchNames({},defaults(),named,'elsewhere'),0);
  const bindings={};
  assign(bindings,slots[0],panes[0]);
  assign(bindings,slots[2],panes[1]);
  assert.notEqual(bindings.orchestrator,bindings.reviewer);
  assert.equal(sendable(slots[0],panes[0]),true);
  for(const p of [panes[3],panes[2],{...panes[0],status:'working'},{...panes[0],status:'blocked'}])
    assert.ok(!sendable(slots[0],p));
  assign(bindings,slots[1],panes[1]);
  assert.equal(bindings.reviewer,undefined);
  assert.equal(slots[1].ai,'claude');
  assign(bindings,slots[1],panes[2]);
  assert.equal(slots[1].ai,'codex');
  const portable=serialize(slots.map(r=>({...r,path:'secret',address:'t8',run:['shell']})));
  assert.doesNotMatch(portable,/secret|t8|shell/);
  assert.deepEqual(preset(JSON.parse(portable)),slots);
  for(const value of [{ai:'shell'},{model:'--unsafe'},{note:'a\nb'},{role:'worker'}])
    assert.throws(()=>serialize([{...slots[0],...value},...slots.slice(1)]));
  assert.equal(argv(slots[1],known)[1],'--no-daemon');
  assert.deepEqual(slots.map(s=>argv(s,known).slice(0,-1)),[
    ['claude','--model','claude-opus-5-5','--effort','xhigh'],
    ['codex','--no-daemon','--model','gpt-6.3-astra','-c','model_reasoning_effort="high"'],
    ['claude','--model','claude-sonnet-5-5','--effort','high'],
    ['agy','--model','gemini-4-carbon-medium','--prompt-interactive']
  ]);
  const old=slots.map(({effort,...s})=>({...s,model:''}));
  const launcher=['C:/Node Path/node.exe','C:/Team 모드/launch-agy.cjs'];
  const local=model.teamPrograms(known,launcher);
  const skip='--dangerously-skip-permissions';
  const flags=[skip,'--yolo',skip,skip];
  const bypass='--dangerously-bypass-approvals-and-sandbox';
  for(const [i,s] of slots.entries()){
    const args=argv(s,local,'PING',true);
    assert.equal(args.filter(a=>a===flags[i]).length,1);
    assert.deepEqual(args.filter(a=>a!==flags[i]),argv(s,local,'PING'));
    const configured=known.map(a=>({...a,run:[...a.run,flags[i]]}));
    assert.equal(argv(s,configured,'',true).filter(a=>a===flags[i]).length,1);
    assert.deepEqual(argv({...s,autoApprove:true},known),argv(s,known));
  }
  assert.ok(!argv(slots[1],[{key:'codex',installed:true,run:['codex',bypass]}],'',true).includes('--yolo'));
  assert.ok(argv({...slots[0],ai:'codex'},known,'',true).includes('--yolo'));
  assert.equal(model.teamPrograms(known,null),known);
  for(const s of slots.slice(0,3))assert.deepEqual(argv(s,local),argv(s,known));
  assert.deepEqual(argv(slots[3],local),[...launcher,...argv(slots[3],known)]);
  const custom={key:'agy',installed:true,run:['custom.cmd']};
  assert.equal(model.teamPrograms([custom],launcher)[0],custom);
  const native={...custom,run:['C:/Apps/AGY.exe','--mode','plan']};
  assert.deepEqual(model.teamPrograms([native],launcher)[0].run,[...launcher,...native.run]);
  const {start,executable}=require('./launch-agy.cjs');
  const env={HC_TERMINAL_ID:'t42',AGY_CLI_DISABLE_AUTO_UPDATE:'false'};
  const input=['--model','gemini-4-carbon-medium','--prompt-interactive',"한 줄 ' & | $ %"];
  const opts=start('agy.exe',input,env,(file,args,options)=>{
    assert.equal(file,'agy.exe');
    assert.deepEqual(args,input);
    return options;
  });
  assert.equal(opts.env.HC_TERMINAL_ID,'t42');
  assert.equal(opts.env.AGY_CLI_DISABLE_AUTO_UPDATE,'true');
  assert.equal(env.AGY_CLI_DISABLE_AUTO_UPDATE,'false');
  assert.equal(opts.stdio,'inherit');
  assert.equal(opts.shell,false);
  assert.throws(()=>executable('agy',{PATH:'.'}),/agy.exe/);
  assert.throws(()=>executable('cmd.exe',env),/Antigravity/);
  console.log('PASS Windows Team-only agy update suppression, PTY, argv and environment');
  assert.deepEqual(preset({version:1,slots:old}),slots);
  old[2].model='custom';
  assert.equal(preset({version:1,slots:old})[2].model,'custom');
  assert.throws(()=>serialize([{...slots[0],effort:'--unsafe'},...slots.slice(1)]));
  const alternate={...slots[1]};
  model.switchAI(alternate,'claude');
  assert.equal(alternate.model,'claude-sonnet-5-5');
  assert.equal(alternate.effort,'high');
  assert.notEqual(argv(slots[0],known).at(-1),argv(slots[2],known).at(-1));
  assert.deepEqual(argv({...slots[0],model:'custom'},known).slice(0,3),['claude','--model','custom']);
  const events=[];
  const call=async(cmd,opt)=>{
    events.push([cmd,opt]);
    if(cmd==='tab.new')return {tab:'new',terminal:'t10'};
    if(cmd==='ls')return {spaces:[{id:space.id,tabs:[{id:'new',terminals:[{terminal:'t10',pane:'p10'}]}]}]};
    if(cmd==='pane.split') {
      const n=10+events.filter(([cmd])=>cmd==='pane.split').length;
      return {pane:'p'+n,terminal:'t'+n};
    }
    return {};
  };
  await assert.rejects(launch(call,ctx,slots,known.slice(0,2)));
  assert.equal(events.length,0);
  const result=await launch(call,ctx,slots,local,null,undefined,true);
  assert.equal(result.length,4);
  const started=events.filter(([,o])=>o?.argv).map(([,o])=>o.argv);
  assert.deepEqual(started,slots.map(s=>argv(s,local,'',true)));
  assert.deepEqual(events.filter(([cmd])=>cmd==='pane.split').map(([,o])=>[o.pane,o.direction]),
    [['p10','right'],['p10','down'],['p11','down']]);
  events.length=0;
  await launch(call,ctx,slots.slice(1),known,panes[0],undefined,true);
  assert.deepEqual(events.filter(([,o])=>o?.argv).map(([,o])=>o.argv),slots.slice(1).map(s=>argv(s,known,'',true)));
  assert.ok(events.every(([cmd])=>['pane.split','pane.rename'].includes(cmd)));
  assert.equal(events[0][1].pane,'p0');
  assert.ok(events.every(([cmd,o])=>cmd!=='pane.rename'||o.pane!=='p0'));
  console.log('PASS portable presets, identity, providers, 2x2 launch, missing CLI and reuse');

  const clicks=new Map(),store=new Map(),sent=[];
  function node() {
    let id;
    const el=new Proxy({}, {get:(_,method)=>(...args)=>{
      if(method==='id')id=args[0];
      if(method==='when'&&args[0])args[1](el);
      if(method==='on_click')clicks.set(id,args[0]);
      return el;
    }});
    return el;
  }
  function field(){let value='';return {value:()=>value,set_value:s=>{value=s;}};}
  const code=fs.readFileSync(join(__dirname,'main.js'),'utf8').replace(/^import .*;$/gm,'').replace('export default class Team','class Team');
  const metadata={};
  async function hc(args){
    if(args[0]==='send'){sent.push([...args]);return {code:0,stdout:'{"started":true}'};}
    const [op,address]=args;
    const p=panes.find(x=>x.terminal===address);
    const labels=metadata[address]??={'herdr.tab':p.tab,'herdr.space':space.id};
    if(op==='label')for(const kv of args.slice(2,-1)){
      const [k,v]=kv.split('=');labels[k]=v;
    }
    return {code:0,stdout:JSON.stringify({state:'live',address,labels,cwd:'old project',foreground:{cwd:p.cwd},status:{state:p.status,app:p.program.key}})};
  }
  const Team=vm.runInNewContext(code+'\nTeam',{
    ...model,View:class{},div:node,h_flex:node,v_flex:node,svg:node,Input:{new:node},InputState:{new:field},
    theme:()=>({}),settings:()=>({zoom:1}),checking:()=>false,knownAgents:async()=>known,
    localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
    shared:k=>store.get(k),setShared:(k,v)=>store.set(k,v),terminals:()=>[],
    spaces:()=>[space],panes:()=>panes,hc,TEAM_BRIDGE:'node bridge.cjs',AGY_LAUNCHER:launcher
  });
  let pending;
  const cx={notify(){},spawn(fn){pending=fn(cx);}};
  const view=new Team();
  view.init(null,cx);
  await pending;
  async function click(id){
    clicks.clear();view.render();
    assert.ok(clicks.has(id),'Missing '+id);
    clicks.get(id)(null,cx);await pending;
  }
  await click('team-bind-p0');
  await click('slot-reviewer');
  await click('team-bind-p1');
  await click('team-save');
  await click('team-send');
  assert.equal(sent.length,0);
  await click('team-cancel');
  await click('team-send');
  panes[1].status='working';
  await click('team-confirm');
  assert.equal(sent.length,0);
  panes[1].status='idle';
  await click('team-send');
  await click('team-confirm');
  assert.deepEqual(sent[0].slice(0,4),['send','--if','idle','t1']);
  assert.match(sent[0][4],/리뷰어/);
  await click('team-new');
  clicks.clear();view.render();
  assert.ok(clicks.has('team-standard'));
  await click('team-cancel');
  assert.equal(sent.length,1);
  const confirmations=[];
  const confirm=view.confirm;
  view.confirm=function(cx,auto=false){ confirmations.push(auto); this.pending=null; };
  await click('team-new');
  await click('team-confirm');
  await click('team-new');
  await click('team-standard');
  assert.deepEqual(confirmations,[true,false]);
  view.confirm=confirm;
  await click('team-two');
  await click('team-bind-p0');
  await click('slot-worker');
  await click('team-bind-p2');
  await click('team-sync');
  clicks.clear();view.render();
  assert.ok(!clicks.has('team-standard'));
  assert.equal(sent.length,1);
  await click('team-confirm');
  assert.equal(sent.length,3,view.error);
  assert.match(sent[1][4],/join orchestrator/);
  assert.match(sent[2][4],/join worker/);
  assert.match(sent[2][4],/join 결과에서 주소와 PONG을 확인하고 대기/);
  assert.equal(metadata.t0['drake.ping'],metadata.t2['drake.ping']);
  assert.equal(metadata.t0['drake.members'],'orchestrator:t0:claude,worker:t2:codex');
  metadata.t2['herdr.tab']='other';
  await click('team-sync');
  await click('team-confirm');
  assert.match(view.error,/탭/);
  assert.equal(sent.length,3);
  console.log('PASS panel selection, confirmation, cancellation, busy guard and targeted role delivery');
}
test().catch(e=>{console.error(e);process.exitCode=1;});

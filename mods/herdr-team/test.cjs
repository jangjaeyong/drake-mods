'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const {join}=require('node:path');
const assert=require('node:assert/strict');

async function test(){
  const model=await import('./team.js');
  const {defaults,assign,preset,serialize,context,argv,launch,sendable}=model;
  const known=Object.keys(model.providers).map(key=>({key,run:[key==='antigravity'?'agy':key],installed:true}));
  const slots=defaults();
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
  assert.equal(argv(slots[3],known)[1],'--prompt-interactive');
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
  const result=await launch(call,ctx,slots,known);
  assert.equal(result.length,4);
  assert.deepEqual(events.filter(([cmd])=>cmd==='pane.split').map(([,o])=>[o.pane,o.direction]),
    [['p10','right'],['p10','down'],['p11','down']]);
  events.length=0;
  await launch(call,ctx,slots.slice(1),known,panes[0]);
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
  const Team=vm.runInNewContext(code+'\nTeam',{
    ...model,View:class{},div:node,h_flex:node,v_flex:node,svg:node,Input:{new:node},InputState:{new:field},
    theme:()=>({}),settings:()=>({zoom:1}),checking:()=>false,knownAgents:async()=>known,
    localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
    shared:k=>store.get(k),setShared:(k,v)=>store.set(k,v),terminals:()=>[],
    spaces:()=>[space],panes:()=>panes,hc:async args=>{sent.push([...args]);return {code:0};}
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
  await click('team-cancel');
  assert.equal(sent.length,1);
  console.log('PASS panel selection, confirmation, cancellation, busy guard and targeted role delivery');
}
test().catch(e=>{console.error(e);process.exitCode=1;});

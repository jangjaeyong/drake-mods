'use strict';
// Exercise the view's handlers with a real temporary repository and a minimal GPUI event adapter.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {join}=require('node:path');

module.exports=async function testView(repo) {
  const clicks=new Map(), lists=new Map(), presses=new Map();
  let popup, clipboard, tick, lease, fetchCount=0, failed=false;
  function node() {
    let id;
    const el=new Proxy({}, {get:(_,method)=>(...args)=>{
      if (method==='id') id=args[0];
      if (method==='when' && args[0]) args[1](el);
      if (method==='on_click') clicks.set(id,args[0]);
      if (method==='on_mouse_down') presses.set(id,args[1]);
      if (method==='children') for (const _ of args[0]) {}
      return el;
    }});
    return el;
  }
  function virtual(id,count,size,key,draw) {
    const keys=Array.from({length:count},(_,i)=>key(i));
    assert.equal(new Set(keys).size,count);
    draw({start:0,end:count});
    return {size_full(){return this;},on_item_click(fn){lists.set(id,{keys,fn});},
      on_item_secondary_click(fn){lists.get(id).right=fn;}};
  }
  function field() {
    let value='';
    return {value:()=>value,set_value:v=>{value=v;},on(){},focus(){}};
  }
  const src=fs.readFileSync(join(__dirname,'main.js'),'utf8')
    .replace(/^import .*;$/gm,'').replace('export default class Git','class Git');
  const Git=vm.runInNewContext(src+'\nGit',{
    ...await import('./git.js'),...await import('./model.js'),repository:()=>repo,
    View:class {},div:node,h_flex:node,v_flex:node,svg:node,Input:{new:node},InputState:{new:field},
    v_virtual_list:virtual,Scrollbar:{vertical:node},PathBuilder:{stroke:node},window:{paint_path:node},
    theme:()=>({}),settings:()=>({zoom:1}),checking:()=>false,readTextFile:null,
    setShared:(key,value)=>{assert.equal(key,'drake.git.dialogUntil');lease=value;},
    NODE_PATH:'node',appHome:()=>'/app',
    exec:async (exe,args)=>{
      assert.equal(exe,'node'); assert.equal(args[0],'/app/mods/drake-git/fetch.cjs');
      fetchCount++;
      return {code:failed?1:0};
    },
    props:()=>popup?.props,openOverlay:spec=>{popup=spec;},closeOverlay:()=>{popup=null;},
    appWindow:()=>({platform:'windows'}),nextCommand:()=>new Promise(()=>{}),
    run:command=>ui.command(command.slice('drake-git.'.length),cx),
    spaces:()=>[{active:true,folder:'demo'}],panes:()=>[],focused:()=>null
  });
  const ui=new Git();
  let task;
  const cx={notify(){},spawn(fn){task=fn(cx);},stop_propagation(){},focus_handle:()=>({focus(){}}),
    timer:{every(ms,fn){assert.equal(ms,300000);tick=fn;}},
    write_to_clipboard:value=>{clipboard=value;}};
  async function render() {
    await task;
    assert.ok(!ui.error,ui.error);
    clicks.clear();lists.clear();
    ui.render();
  }
  async function item(prefix,key,action) {
    const [id,list]=[...lists].find(([id])=>id.startsWith(prefix));
    assert.ok(list.keys.includes(key));
    if (typeof action==='string') {
      list.right(key,{position:{x:50,y:25}},cx);
      assert.equal(popup.kind,'popup');
      const menu=new Git(); menu.init({},cx); menu.render();
      await click('menu-'+action);
      return;
    }
    presses.get('hit-'+id)({click_count:1});
    list.fn(key,cx);
    if (action===2) {
      presses.get('hit-'+id)({click_count:2});
      list.fn(key,cx);
    }
    await task;
    await render();
  }
  async function click(id) {
    assert.ok(clicks.has(id),'missing button '+id);
    clicks.get(id)(null,cx);
    await render();
  }
  ui.init({},cx);
  await render();
  assert.equal(fetchCount,0);
  assert.ok(lease>Date.now());
  const other=ui.commits.at(-1);
  await item('git-log-',other.id,'hash');
  assert.equal(clipboard,other.id);
  await item('git-log-',other.id,'message');
  assert.equal(clipboard,other.subject);
  await item('git-log-',other.id,'tag');
  assert.equal(ui.pending,'tag');
  assert.equal(ui.subject.id,other.id);
  ui.name.set_value('test-view');
  ui.annotation.set_value('demo');
  await click('execute');
  assert.equal(ui.state.refs.find(x=>x.name==='test-view').id,other.id);
  await item('git-refs','refs/heads/feature/one','compare');
  assert.match(ui.diff.file,/main → feature/);
  await click('back');
  await item('git-refs','refs/heads/feature/one');
  assert.equal(ui.state.branch,'main');
  await item('git-log-',ui.commits[0].id,2);
  assert.ok(ui.diff.full && ui.diff.lines.includes('+feature'));
  await click('back');
  await item('git-log-',ui.commits[0].id);
  await item('files-','feature.txt','fileName');
  assert.equal(clipboard,'feature.txt');
  await item('files-','feature.txt','history');
  assert.equal(ui.commits.length,1);
  await click('clear-history');
  await item('files-','feature.txt',2);
  assert.equal(ui.diff.full,true);
  await click('back');
  await item('files-','feature.txt');
  assert.ok(ui.diff.lines.includes('+feature'));
  await click('back');
  await item('git-refs','refs/heads/feature/one',2);
  assert.equal(ui.pending,'switch');
  await click('cancel');
  assert.equal((await repo.snapshot()).branch,'main');
  await item('git-refs','refs/heads/feature/one','switch');await click('execute');
  assert.equal(ui.state.branch,'feature/one');
  await item('git-refs','refs/heads/main');
  await click('switch');await click('execute');
  assert.equal(ui.state.branch,'main');
  await item('git-refs','refs/heads/feature/one');
  await click('merge');
  assert.equal(ui.pending,'merge');
  assert.equal((await repo.snapshot()).head,ui.state.head);
  await click('execute');
  assert.equal(ui.state.branch,'main');
  assert.equal(ui.commits[0].parents.length,2);
  ui.close();assert.equal(lease,0);
  const state={...ui.state,remotes:['origin']};
  const preview=new Git();
  const selected=ui.commit;
  const fake={snapshot:async()=>state,history:async()=>({commits:ui.commits}),details:async()=>ui.detail};
  const init=preview.load;
  preview.load=function(ctx){this.repo=fake;init.call(this,ctx);};
  async function settle() {
    let last;
    do {last=task;await last;} while (last!==task);
    assert.ok(!preview.error,preview.error);
  }
  preview.init({},cx);await settle();
  assert.equal(fetchCount,1);assert.ok(preview.lastFetch);
  preview.diff={file:'keep',lines:['a']};
  preview.ask(cx,'switch',state.refs.find(r=>r.name==='feature/one'));tick(cx);
  assert.equal(fetchCount,1);
  preview.render();await click('cancel');await settle();
  assert.equal(fetchCount,2);
  failed=true;
  const lastSuccess=preview.lastFetch;
  tick(cx);tick(cx);await settle();
  assert.ok(preview.fetchFailed);assert.equal(preview.lastFetch,lastSuccess);
  assert.equal(fetchCount,3);assert.equal(preview.diff.file,'keep');
  assert.equal(preview.commit.id,selected.id);
  failed=false;tick(cx);await settle();
  assert.equal(fetchCount,4);assert.ok(!preview.fetchFailed);
  preview.close();assert.equal(lease,0);
  console.log('PASS on-open and five-minute fetch, overlap guard, confirmation deferral, failure recovery, diff preservation');
  console.log('PASS Git view context menus, double-clicks, tag, clipboard, compare, file history, diff, cancel, switch and merge confirmation');
};

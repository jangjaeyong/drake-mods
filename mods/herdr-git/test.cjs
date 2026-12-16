'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const {join} = require('node:path');
const {execFileSync,spawnSync} = require('node:child_process');
const {editTabs,copyTabs} = require('./setup.cjs');
const temp=fs.mkdtempSync(join(os.tmpdir(),'herdr git 테스트-'));
const cwd=join(temp,'repo');
const env={...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:join(temp,'empty'),GIT_TERMINAL_PROMPT:'0'};
for (const k of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_OBJECT_DIRECTORY']) delete env[k];
const opts={cwd,env,windowsHide:true,shell:false,encoding:'utf8'};
const git=(...args)=>execFileSync('git',args,opts).trim();
const put=(file,text)=>fs.writeFileSync(join(cwd,file),text);
const save=(file,text,msg)=>{ put(file,text);git('add','--',file);git('commit','-qm',msg); };
const read=f=>fs.readFileSync(f,'utf8');
async function test() {
  const {repository,guard,tracking}=await import('./git.js');
  const {backgroundFetch}=require('./fetch.cjs');
  assert.deepEqual(tracking('origin/topic','<>','앞섬 2, 뒤처짐 8'),{tracking:'ok',ahead:2,behind:8});
  const {graph,tree,matching}=await import('./model.js');
  fs.mkdirSync(cwd);
  git('init','-q','-b','main');
  git('config','user.name','개발자');
  git('config','user.email','test@example.invalid');
  const repo=repository(async (cmd,args,options)=>{
    assert.equal(cmd,'git'); assert.equal(fs.realpathSync.native(options.cwd),fs.realpathSync.native(cwd));
    const r=spawnSync(cmd,args,opts);
    if (r.error) throw r.error;
    return {code:r.status,stdout:r.stdout,stderr:r.stderr};
  },async f=>fs.existsSync(f)?read(f):null,cwd,null);
  const ref=(s,name)=>s.refs.find(r=>r.ref==='refs/heads/'+name);
  const change=async (name,action,local)=>{
    const s=await repo.snapshot();
    return repo.change(s,ref(s,name),action,local);
  };
  assert.equal((await repo.snapshot()).head,'');
  assert.equal(backgroundFetch(cwd),false);
  const file='공통 파일.txt';
  save(file,'start\n','첫 커밋');
  git('tag','-a','v1.0','-m','release');
  let s=await repo.snapshot();
  assert.equal(s.refs.find(r=>r.kind==='tags').id,s.head);
  const first=(await repo.history(s.head,100)).commits[0];
  assert.deepEqual((await repo.details(first)).files,[{status:'A',path:file}]);
  assert.match(await repo.patch(first,file),/\+start/);
  await assert.rejects(change('main','create','--force'));
  await change('main','create','feature/one');
  assert.equal(git('branch','--show-current'),'feature/one');
  save('feature.txt','feature\n','기능 추가');
  await change('main','switch');
  assert.equal(git('branch','--show-current'),'main');
  save('main.txt','main\n','독립 변경');
  s=await repo.snapshot();
  const feature=ref(s,'feature/one');
  assert.equal(tree(s.refs,new Set(['heads/feature']),'').some(x=>x.ref===feature),false);
  assert.equal(tree(s.refs,new Set(['heads/feature']),'one').some(x=>x.ref===feature),true);
  put(file,'dirty\n');
  for (const op of ['switch','merge']) await assert.rejects(repo.change(s,feature,op),/추적/);
  assert.equal(read(join(cwd,file)),'dirty\n');
  put(file,'start\n');
  save('other.txt','other\n','새 변경');
  await assert.rejects(repo.change(s,feature,'merge'),/변경됐습니다/);
  await require('./test-view.cjs')(repo);
  const {commits}=await repo.history('all',50);
  assert.equal(commits[0].parents.length,2);
  assert.equal(graph(commits)[0].edges.length,2);
  assert.ok(graph(commits).some(x=>x.width===2));
  assert.deepEqual((await repo.details(commits[0])).files,[{status:'A',path:'feature.txt'}]);
  assert.equal(matching(commits,'기능').length,1);
  assert.equal(matching(commits,'개발자').length,commits.length);
  assert.equal(matching(commits,commits[0].id).length,1);
  assert.equal((await repo.history('all',2)).more,true);
  git('branch','feature/remote');
  const remote=join(temp,'remote.git');
  git('clone','--bare','-q',cwd,remote);
  git('branch','-d','feature/remote');
  git('remote','add','origin',remote);
  await repo.fetch();
  s=await repo.snapshot();
  const remoteRef=s.refs.find(r=>r.name==='origin/feature/remote');
  assert.match(guard(s,s.refs.find(r=>r.name==='origin/main'),'switch'),/Local/);
  await repo.change(s,remoteRef,'switch');
  assert.equal(git('rev-parse','--abbrev-ref','@{upstream}'),'origin/feature/remote');
  save(file,'remote side\n','side');
  await change('main','switch');
  save(file,'main side\n','base');
  await assert.rejects(change('feature/remote','merge'));
  s=await repo.snapshot();
  assert.equal(s.operation,'머지');
  assert.deepEqual(s.conflicts,[file]);
  assert.match(guard(s,ref(s,'feature/one'),'switch'),/머지/);
  git('merge','--abort');
  assert.equal(read(join(cwd,file)),'main side\n');
  const baseline=git('rev-parse','HEAD');
  const commit=id=>({kind:'commit',id,parents:git('show','-s','--format=%P',id).split(' ').filter(Boolean)});
  async function apply(id,action,name,options) {
    return repo.change(await repo.snapshot(),commit(id),action,name,options);
  }
  await apply(first.id,'tag','demo/light');
  assert.equal(git('cat-file','-t','refs/tags/demo/light'),'commit');
  assert.equal(git('cat-file','-t','refs/tags/test-view'),'tag');
  await assert.rejects(apply(baseline,'tag','demo/light'));
  assert.equal(git('rev-parse','demo/light'),first.id);
  await assert.rejects(apply(first.id,'tag','-f'));
  await apply(baseline,'create','demo/source');
  save('picked.txt','demo\n','picked commit');
  const picked=git('rev-parse','HEAD');
  await change('main','switch');
  await apply(baseline,'create','demo/target');
  save('independent.txt','demo\n','independent');
  await change('demo/source','rebase');
  assert.equal(git('rev-parse','HEAD^'),picked);
  await apply(baseline,'reset','',{mode:'keep'});
  await apply(picked,'pick');
  assert.equal(read(join(cwd,'picked.txt')),'demo\n');
  await apply(git('rev-parse','HEAD'),'revert');
  assert.ok(!fs.existsSync(join(cwd,'picked.txt')));
  await apply(baseline,'reset','',{mode:'soft'});
  assert.equal(git('rev-parse','HEAD'),baseline);
  await assert.rejects(apply(first.id,'reset','wrong',{mode:'hard'}),/Hard Reset/);
  await apply(picked,'reset','demo/target',{mode:'hard'});
  assert.equal(git('rev-parse','HEAD'),picked);
  await apply(baseline,'reset','',{mode:'mixed'});
  assert.equal(git('status','--porcelain'),'?? picked.txt');
  await assert.rejects(apply(first.id,'reset','demo/target',{mode:'hard'}),/Hard Reset/);
  fs.unlinkSync(join(cwd,'picked.txt'));
  await change('demo/target','rename','demo/publish');
  await change('demo/publish','push');
  assert.equal(git('rev-parse','origin/demo/publish'),baseline);
  assert.equal(git('ls-remote','origin','refs/tags/demo/light'),'');
  await change('demo/publish','pull');
  await change('main','switch');
  await change('demo/publish','delete');
  assert.equal(git('branch','--list','demo/publish'),'');
  await assert.rejects(change('main','delete'),/삭제/);
  console.log('PASS tags, duplicate protection, rebase, reset, cherry-pick, revert, rename, push/pull and safe delete');
  git('switch','--detach','-q');
  assert.equal((await repo.snapshot()).branch,'');
  await assert.rejects(change('feature/one','merge'),/체크아웃/);
  git('branch','--set-upstream-to','origin/main','main');
  git('branch','--track','demo/equal','origin/main');
  git('branch','--track','demo/behind','origin/feature/remote');
  git('branch','--set-upstream-to','origin/feature/remote','demo/source');
  git('branch','--track','demo/gone','origin/feature/one');
  git('update-ref','-d','refs/remotes/origin/feature/one');
  s=await repo.snapshot();
  assert.equal(ref(s,'demo/gone').tracking,'missing');
  assert.equal(ref(s,'feature/one').tracking,'none');
  const oldHead=git('rev-parse','HEAD'), before=git('status','--porcelain');
  git('push','-q',remote,'feature/remote:refs/heads/feature/remote');
  const fetchHead='.git/FETCH_HEAD';
  put(fetchHead,'keep');
  assert.equal(backgroundFetch(cwd),true);
  assert.equal(read(join(cwd,fetchHead)),'keep');
  s=await repo.snapshot();
  for (const [name,ahead,behind] of [['demo/equal',0,0],['main',1,0],['demo/behind',0,1],['demo/source',2,1]]) {
    const r=ref(s,name);
    assert.deepEqual([r.tracking,r.ahead,r.behind],['ok',ahead,behind],name);
  }
  assert.equal(git('rev-parse','HEAD'),oldHead);
  assert.equal(git('status','--porcelain'),before);
  console.log('PASS real automatic fetch, per-branch counts, missing/no upstream, detached HEAD and FETCH_HEAD preservation');
  console.log('PASS Git refs, graph, history, details, diff, switch, create, merge, fetch, tracking, stale/dirty/conflict guards');
}

async function testTabTimer(source) {
  const {runInNewContext}=require('node:vm');
  const code=source.split('// drake-git background start')[1].split('// drake-git background end')[0];
  let tick,task,dialog=0,calls=0,remote=null;
  const cx={timer:{every(ms,fn){assert.equal(ms,300000);tick=fn;}},spawn(fn){task=fn(cx);}};
  const env={cx,checking:()=>false,shared:()=>dialog,spaces:()=>[{active:true,machine:remote}],
    settings:()=>({}),gitHome:()=>'/herdr',gitFocused:()=>({pane:'p2'}),
    panes:()=>[{pane:'p1',terminal:'t1',cwd:'/other'},{pane:'p2',terminal:'t2',cwd:'/selected'}],
    gitExec:async (exe,args,opts)=>{calls++;env.request=[exe,args[0],opts.cwd];}};
  runInNewContext(code,env);
  dialog=Date.now()+300000;tick(cx);
  assert.equal(calls,0);
  dialog=0;remote='other machine';tick(cx);
  assert.equal(calls,0);
  remote=null;tick(cx);tick(cx);await task;
  assert.equal(calls,1);
  assert.deepEqual(env.request,[process.execPath,'/herdr/mods/drake-git/fetch.cjs','/selected']);
  tick(cx);await task;
  assert.equal(calls,2);
  console.log('PASS background timer, focused folder, remote exclusion and duplicate suppression');
}

async function integration() {
  const source=process.env.HERDR_APP_HOME||join(os.homedir(),'.config','herdr-app');
  const app=join(temp,'app'),bar=join(app,'mods/drake-tabs/main.js'),panel=join(app,'mods/drake-git');
  for(const id of ['sheet-tabs','sheet-side']) copyTabs(join(source,'mods',id),join(app,'mods',id));
  fs.mkdirSync(join(app,'layouts'));
  fs.copyFileSync(join(source,'layouts/main.json'),join(app,'layouts/main.json'));
  execFileSync(process.execPath,[join(__dirname,'../herdr-team/setup.cjs'),'install','--offline'],
    {env:{...process.env,HERDR_APP_HOME:app},windowsHide:true});
  const original=read(bar);
  assert.equal(editTabs(editTabs(original),true),original);
  function setup(op,fail) {
    console.log('Herdr test:',op,fail?'(expected refusal)':'');
    const r=spawnSync(process.execPath,[join(__dirname,'setup.cjs'),op],
      {env:{...process.env,HERDR_APP_HOME:app},encoding:'utf8',windowsHide:true});
    if (fail) { assert.notEqual(r.status,0); assert.match(r.stderr,fail); }
    else assert.equal(r.status,0,r.stdout+r.stderr);
  }
  setup('install');
  assert.ok(read(bar).includes('drake-git-open'));
  assert.ok(read(bar).includes('cx.timer.every(300000'));
  await testTabTimer(read(bar));
  assert.ok(fs.existsSync(join(panel,'fetch.cjs')));
  setup('install',/already exists/);
  setup('update');
  assert.equal(read(bar).split('drake-git background start').length,2);
  fs.writeFileSync(join(panel,'local.txt'),'keep');
  setup('remove',/Unexpected files/);
  fs.unlinkSync(join(panel,'local.txt'));
  setup('remove');
  assert.equal(read(bar),original);
  assert.ok(!fs.existsSync(panel));
  console.log('PASS Herdr panel, toolbar, duplicate install, update, local edit protection, exact removal');
}
const onlyHerdr=process.argv.includes('--only-herdr');
(onlyHerdr?Promise.resolve():test()).then(()=>{ if (onlyHerdr || process.argv.includes('--herdr')) return integration(); })
  .catch(e=>{console.error(e);process.exitCode=1;})
  .finally(()=>fs.rmSync(temp,{recursive:true,force:true}));

'use strict';
const fs=require('node:fs'),p=require('node:path');
const {cloneSide,patch}=require('./side.cjs');
const read=f=>fs.readFileSync(f,'utf8'),json=f=>JSON.parse(read(f).replace(/^\uFEFF/,'')),write=(f,s)=>fs.writeFileSync(f,s);
const {app,home,local,win,which,check,switchTo,rename}=require('../herdr-common/env.cjs');
const {transaction,prepare,only}=require('../herdr-common/install.cjs');
const claude=process.env.CLAUDE_CONFIG_DIR||p.join(home,'.claude');
const status=p.join(claude,'statusline.sh'),snapshot=p.join(claude,'drake-usage.json');
const layout=p.join(app,'layouts','drake-usages.json'),tabs=p.join(app,'mods','drake-tabs'),panel=p.join(app,'mods','drake-usages'),data=p.join(app,'data','drake-usages');
const side=p.join(app,'mods','drake-side'),manifest=p.join(data,'installed.json');
const legacyPaths=[layout,tabs,panel,data],paths=[layout,tabs,panel,side,data];
const find=(o,id)=>o.id===id?o:(o.children||[]).map(c=>find(c,id)).find(Boolean);
function agentsBlock(l,expected){
 const block=find(l,'agents')?.content;
 assert(block?.mod===expected&&block.props?.part==='agents','Unsupported layout: expected '+expected+' Agents block');
 return block;
}
const start='# BEGIN herdr-drake-usage',end='# END herdr-drake-usage';
const hook=[
 start,
 '(',
 '  _drake_file="$(dirname "$0")/drake-usage.json"',
 '  _drake_tmp="$_drake_file.$$.tmp"',
 '  if printf "%s" "$input" | jq -ce \'select(.rate_limits.five_hour != null or .rate_limits.seven_day != null) | {model:.model.display_name,rate_limits:(.rate_limits | with_entries(select(.key | test("^(five_hour|seven_day)(_[a-z0-9_]+)?$"))) | map_values({used_percentage,resets_at}))}\' > "$_drake_tmp"; then',
 '    mv -f "$_drake_tmp" "$_drake_file"',
 '  else rm -f "$_drake_tmp"; fi',
 ') >/dev/null 2>&1 || :',
 end,''].join('\n');
const assert=(x,msg)=>{if(!x)throw Error(msg)};
function installation(file){
 const state=json(file);
 const expected=state.version==='1.2'?paths:legacyPaths;
 assert(state.id==='drake-usages-v1'&&JSON.stringify(state.paths)===JSON.stringify(expected),'Unexpected installation. No changes made.');
 return state;
}
function findCodex(){
 if(!win)return which('codex')||null;
 const direct=which('codex.exe');if(direct)return direct;
 const cmd=which('codex.cmd');if(!cmd)return null;
 const base=p.join(p.dirname(cmd),'node_modules','@openai','codex');
 if(!fs.existsSync(base))return null;
 const f=fs.readdirSync(base,{recursive:true}).find(x=>p.basename(x)==='codex.exe'&&x.includes(process.arch==='arm64'?'aarch64':'x86_64'));
 return f?p.join(base,f):null;
}
function getClaude(){
 return which(win?'claude.exe':'claude')||p.join(home,'.local','bin',win?'claude.exe':'claude');
}
function renderPanel(){
 return read(p.join(__dirname,'main.js')).replace('NODE_PATH',()=>JSON.stringify(process.execPath)).replace('HELPER_PATH',()=>JSON.stringify(p.join(data,'collector.cjs')));
}
function update(rollback){
 const state=installation(manifest),current=state.version==='1.2';
 const upgrade=!current&&!rollback;
 const backup=p.join(data,rollback&&!current?'backup-v1':'backup-v1.2');
 const config=p.join(data,'paths.json'),collector=p.join(data,'collector.cjs'),main=p.join(panel,'main.js');
 const files=[config,collector,main];
 if(current)only(side,fs.readdirSync(p.join(app,'mods','sheet-side')));
 if(upgrade){
  assert(!fs.existsSync(side),'Name conflict: drake-side already exists.');
  assert(!fs.existsSync(backup),'Existing backup-v1.2 found. Check the previous update.');
 }
 if(rollback)assert(fs.existsSync(backup),'No update backup for this version.');
 const saved=f=>p.join(backup,p.basename(f));
 const next=new Map();
 if(rollback){
  for(const f of files)next.set(f,read(saved(f)));
  if(current){
   const previous=installation(saved(manifest));
   assert(previous.version!=='1.2','Unexpected backup version');
   const l=json(layout);
   agentsBlock(l,'drake-side').mod='sheet-side';
   // Keep layout adjustments made since the upgrade.
   next.set(layout,JSON.stringify(l)===JSON.stringify(json(saved(layout)))?read(saved(layout)):JSON.stringify(l,null,2));
   next.set(manifest,read(saved(manifest)));
  }
 }else{
  const cfg=json(config);
  next.set(config,JSON.stringify({...cfg,claude:cfg.claude||getClaude(),codex:cfg.codex||findCodex(),
   agy:cfg.agy||getAgy(),claudeData:cfg.claudeData||snapshot},null,2));
  next.set(collector,read(p.join(__dirname,'collector.cjs')));
  next.set(main,renderPanel());
  const l=json(layout);
  const block=agentsBlock(l,current?'drake-side':'sheet-side');
  if(upgrade){
   block.mod='drake-side';
   next.set(layout,JSON.stringify(l,null,2));
   next.set(manifest,JSON.stringify({...state,version:'1.2',paths}));
  }
 }
 // Stage on the installation volume so directory renames also work on Windows.
 const originals=new Map([...next.keys()].map(f=>[f,read(f)]));
 const stage=fs.mkdtempSync(p.join(data,'.update-'));
 let keepStage=false;
 const stagedPanel=p.join(stage,'drake-usages'),stagedSide=p.join(stage,'drake-side');
 const undo=[];
 function move(from,to){
  rename(from,to);
  undo.push(()=>rename(to,from));
 }
 function swap(file,contents){
  const tmp=p.join(stage,'swap.tmp');
  write(tmp,contents);
  rename(tmp,file);
 }
 try{
  fs.mkdirSync(stagedPanel);
  for(const f of ['mod.json','chart.svg'])fs.copyFileSync(p.join(panel,f),p.join(stagedPanel,f));
  write(p.join(stagedPanel,'main.js'),next.get(main));
  check(stagedPanel);
  if(!rollback){
   cloneSide(app,stagedSide);
   check(stagedSide);
  }
  for(const [f,s] of originals)assert(read(f)===s,'File changed during validation: '+f);
  if(upgrade){
   const snapshotDir=p.join(stage,'previous');
   fs.mkdirSync(snapshotDir);
   for(const [f,s] of originals)write(p.join(snapshotDir,p.basename(f)),s);
   move(snapshotDir,backup);
  }
  if(!rollback){
   if(current)move(side,p.join(stage,'old-side'));
   move(stagedSide,side);
  }
  for(const [f,s] of next){
   swap(f,s);
   undo.push(()=>swap(f,originals.get(f)));
  }
  if(rollback&&current){
   move(side,p.join(stage,'old-side'));
   move(backup,p.join(stage,'restored'));
  }
 }catch(e){
  for(const restore of undo.reverse()){
   try{restore()}catch(err){
    keepStage=true;
    console.error('Recovery incomplete. Check '+stage,err.message);
   }
  }
  throw e;
 }finally{if(!keepStage)fs.rmSync(stage,{recursive:true,force:true})}
 console.log(rollback?'Restored previous version.':'Usages 1.2 updated. Open Usages and refresh.');
}
function getAgy(){
 return win?(which('agy.exe')||p.join(local,'agy','bin','agy.exe')):which('agy')||p.join(home,'.local','bin','agy');
}
function install(){
 assert([panel,data,side].every(f=>!fs.existsSync(f)),'Already installed or name conflict. Check drake-usages / drake-side first.');
 const cfg={claude:getClaude(),codex:findCodex(),agy:getAgy(),claudeData:snapshot};
 let before,after;
 if(win&&fs.existsSync(status)&&fs.existsSync(p.join(claude,'settings.json'))){
  const cmd=json(p.join(claude,'settings.json')).statusLine?.command;
  if(cmd==='~/.claude/statusline.sh'&&claude===p.join(home,'.claude')){
   before=read(status);
   const line='input="$(cat)"\n';
   if(before.includes(line)&&!before.includes(start)&&!fs.existsSync(snapshot)&&Buffer.from(before).equals(fs.readFileSync(status)))
    after=patch(before,line,line+hook);
  }
 }
 if(!after)console.log('Using direct Claude queries. Existing status line unchanged.');
 if(!cfg.codex)console.log('Codex executable not found. Check data/drake-usages/paths.json.');
 let activate=false;
 transaction(tx=>{
  const shell=prepare(tx,'usages','install');
  const staged=p.join(tx.stage,'drake-usages'),sidebar=p.join(tx.stage,'drake-side'),store=p.join(tx.stage,'data');
  fs.mkdirSync(p.dirname(data),{recursive:true});
  fs.mkdirSync(staged);
  fs.mkdirSync(store);
  cloneSide(app,sidebar);
  for(const f of ['mod.json','chart.svg'])fs.copyFileSync(p.join(__dirname,f),p.join(staged,f));
  fs.copyFileSync(p.join(__dirname,'collector.cjs'),p.join(store,'collector.cjs'));
  write(p.join(store,'paths.json'),JSON.stringify(cfg,null,2));
  write(p.join(staged,'main.js'),renderPanel());
  for(const d of [staged,sidebar])check(d);
  if(after)write(p.join(store,'statusline.sh.backup'),before);
  write(p.join(store,'installed.json'),JSON.stringify({id:'drake-usages-v1',version:'1.2',hook:!!after,paths,status}));
  tx.move(store,data);
  tx.move(staged,panel);
  tx.move(sidebar,side);
  shell.apply();
  if(after)tx.replace(status,after,before);
  activate=shell.first;
 });
 if(activate)switchTo('drake-usages');
 console.log('Usages 1.2 installed. Optional status line fallback: '+!!after);
}
function uninstall(){
 const state=installation(manifest);
 assert(!state.hook||state.status===status,'Path mismatch');
 only(panel,['mod.json','main.js','chart.svg']);
 if(state.version==='1.2')only(side,fs.readdirSync(p.join(app,'mods','sheet-side')));
 const backups=['backup-v1','backup-v1.2'];
 const generated=['paths.json','installed.json','collector.cjs','usage.json','statusline.sh.backup'];
 for(const e of fs.readdirSync(data,{withFileTypes:true})){
  if(e.isDirectory()&&backups.includes(e.name))
   only(p.join(data,e.name),[...generated,'main.js','drake-usages.json']);
  else assert(e.isFile()&&generated.includes(e.name),'Unexpected files in '+data+'. Back them up first.');
 }
 transaction(tx=>{
  const shell=prepare(tx,'usages','remove');
  if(state.hook){
   const s=read(status),next=s.includes(start)?patch(s,hook,''):s;
   assert(!next.includes(end),'Review Claude hook before removal');
   tx.replace(status,next,s);
  }
  shell.apply();
  for(const f of [panel,side,data])if(state.paths.includes(f))tx.move(f,p.join(tx.stage,'old-'+(f===data?'data':p.basename(f))));
 });
 if(state.hook)fs.rmSync(snapshot,{force:true});
 console.log('Removed drake-usages.');
}
try{
 const op=process.argv[2];
 if(op==='remove')uninstall();
 else if(op==='update'||op==='rollback')update(op==='rollback');
 else if(op==='install')install();
 else throw Error('Use install, update, rollback or remove');
}catch(e){console.error(e.message);process.exitCode=1}

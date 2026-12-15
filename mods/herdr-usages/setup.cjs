'use strict';
const fs=require('node:fs'),p=require('node:path'),os=require('node:os'),cp=require('node:child_process');
const {cloneSide,patch}=require('./side.cjs');
const read=f=>fs.readFileSync(f,'utf8'),json=f=>JSON.parse(read(f).replace(/^\uFEFF/,'')),write=(f,s)=>fs.writeFileSync(f,s);
const home=os.homedir(),local=p.join(home,'AppData','Local');
const app=process.env.HERDR_APP_HOME||p.join(home,'.config','herdr-app');
const win=process.platform==='win32';
const exe=process.env.HERDR_EXE||(win?p.join(local,'Programs','herdr-app','herdr-app.exe'):
 which('herdr-app')||['/Applications',p.join(home,'Applications')].flatMap(d=>['herdr-app','Herdr'].map(n=>p.join(d,'Herdr.app/Contents/MacOS',n))).find(f=>fs.existsSync(f))||'herdr-app');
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
function run(args){
 return cp.spawnSync(exe,args,{encoding:'utf8',windowsHide:true,shell:false,timeout:15000});
}
function switchTo(name){
 const r=run(['do','layout.switch',JSON.stringify({name})]);
 if(r.status!==0)console.log('Select '+name+' from the layout menu in Herdr (Ctrl+Shift+L to cycle).');
 return r.status===0;
}
function check(dir){
 const r=run(['check',dir]);
 assert(r.status===0,r.error?.message||r.stderr||r.stdout||'Herdr check failed');
 console.log(r.stdout.trim());
}
function installation(file){
 const state=json(file);
 const expected=state.version==='1.2'?paths:legacyPaths;
 assert(state.id==='drake-usages-v1'&&JSON.stringify(state.paths)===JSON.stringify(expected),'Unexpected installation. No changes made.');
 return state;
}
function which(n){
 if(!win)return (process.env.PATH||'').split(':').filter(p.isAbsolute).map(d=>p.join(d,n)).find(f=>{try{fs.accessSync(f,fs.constants.X_OK);return true}catch{return false}});
 return cp.spawnSync('where.exe',[n],{encoding:'utf8',windowsHide:true,shell:false,timeout:5000}).stdout?.trim().split(/\r?\n/)[0];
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
  next.set(config,JSON.stringify({...cfg,claude:cfg.claude||getClaude()},null,2));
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
  fs.renameSync(from,to);
  undo.push(()=>fs.renameSync(to,from));
 }
 function swap(file,contents){
  const tmp=p.join(stage,'swap.tmp');
  write(tmp,contents);
  fs.renameSync(tmp,file);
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
function install(){
 assert(paths.every(f=>!fs.existsSync(f)),'Already installed or name conflict. Check drake-usages / drake-tabs / drake-side first.');
 const base=p.join(app,'mods','sheet-tabs'),l=json(p.join(app,'layouts','main.json'));
 agentsBlock(l,'sheet-side').mod='drake-side';
 const tab=find(l,'tabs'),body=find(l,'panel-body');
 assert(tab?.content.mod==='sheet-tabs'&&body?.children.some(c=>c.id==='changes'),'Unsupported layout');
 tab.content.mod='drake-tabs';
 body.children.push({id:'usages',type:'block',content:{mod:'drake-usages'}});
 try{
  const opts=json(p.join(app,'settings.json')).layouts.main;
  for(const [key,v] of Object.entries(opts))if(l.options?.[key])l.options[key].default=v;
 }catch{}
 let js=read(p.join(base,'main.js'));
 js=patch(js,'const enabled = shared("workspace.panels") ?? ["files", "changes"];','const enabled = [...new Set([...(shared("workspace.panels") ?? ["files", "changes"]), "usages"])];');
 js=patch(js,'const panelWidths = ','const panelWidths = 98 + ');
 js=patch(js,'const iconWidths = ','const iconWidths = 32 + ');
 const anchor='.when(panelIcons && enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))';
 js=patch(js,anchor,anchor+'\n        .when(panelIcons, el => el.child(panelButton("usages", shared("drake.usage.warning") === 2 ? "Usages !!" : shared("drake.usage.warning") === 1 ? "Usages !" : "Usages", "mods/drake-usages/chart.svg")))');
 js=js.replaceAll('mods/sheet-tabs/','mods/drake-tabs/');
 const cfg={claude:getClaude(),codex:findCodex(),agy:win?(which('agy.exe')||p.join(local,'agy','bin','agy.exe')):which('agy')||p.join(home,'.local/bin/agy'),claudeData:snapshot};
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
 const created=[];
 try{
  fs.mkdirSync(p.dirname(data),{recursive:true});
  for(const d of [data,panel,tabs,side]){fs.mkdirSync(d);created.push(d)}
  cloneSide(app,side);
  fs.cpSync(base,tabs,{recursive:true});
  write(p.join(tabs,'main.js'),js);
  for(const f of ['mod.json','chart.svg'])fs.copyFileSync(p.join(__dirname,f),p.join(panel,f));
  fs.copyFileSync(p.join(__dirname,'collector.cjs'),p.join(data,'collector.cjs'));
  write(p.join(data,'paths.json'),JSON.stringify(cfg,null,2));
  write(p.join(panel,'main.js'),renderPanel());
  for(const d of [panel,tabs,side])check(d);
  if(after)write(p.join(data,'statusline.sh.backup'),before);
  write(manifest,JSON.stringify({id:'drake-usages-v1',version:'1.2',hook:!!after,paths,status}));
  fs.writeFileSync(layout,JSON.stringify(l,null,2),{flag:'wx'});created.push(layout);
  if(after){assert(read(status)===before,'Claude script changed');write(status+'.drake-tmp',after);fs.renameSync(status+'.drake-tmp',status)}
 }catch(e){for(const f of created.reverse())fs.rmSync(f,{recursive:true,force:true});throw e}
 console.log('Usages 1.2 installed. Optional status line fallback: '+!!after);
 if(!process.argv.includes('--offline'))switchTo('drake-usages');
}
function uninstall(){
 const state=installation(manifest);
 assert(state.status===status,'Path mismatch');
 if(!process.argv.includes('--offline')&&!switchTo('main'))throw Error('Close Herdr and run node setup.cjs remove --offline after selecting main.');
 if(state.hook){
  const s=read(status);
  if(s.includes(start)){const next=patch(s,hook,'');write(status+'.drake-tmp',next);fs.renameSync(status+'.drake-tmp',status)}
  assert(!read(status).includes(end),'Review Claude hook before removal');
  fs.rmSync(snapshot,{force:true});
 }
 for(const f of state.paths)fs.rmSync(f,{recursive:true,force:true});
 console.log('Removed drake-usages.');
}
try{
 const op=process.argv[2];
 if(op==='remove')uninstall();
 else if(op==='update'||op==='rollback')update(op==='rollback');
 else if(op==='install')install();
 else throw Error('Use install, update, rollback or remove');
}catch(e){console.error(e.message);process.exitCode=1}


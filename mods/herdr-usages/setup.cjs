'use strict';
const fs=require('node:fs'),p=require('node:path'),os=require('node:os'),cp=require('node:child_process');
const read=f=>fs.readFileSync(f,'utf8'),json=f=>JSON.parse(read(f).replace(/^\uFEFF/,'')),write=(f,s)=>fs.writeFileSync(f,s);
const home=os.homedir(),local=p.join(home,'AppData','Local');
const app=process.env.HERDR_APP_HOME||p.join(home,'.config','herdr-app');
const win=process.platform==='win32';
const exe=process.env.HERDR_EXE||(win?p.join(local,'Programs','herdr-app','herdr-app.exe'):
 which('herdr-app')||['/Applications',p.join(home,'Applications')].flatMap(d=>['herdr-app','Herdr'].map(n=>p.join(d,'Herdr.app/Contents/MacOS',n))).find(f=>fs.existsSync(f))||'herdr-app');
const claude=process.env.CLAUDE_CONFIG_DIR||p.join(home,'.claude');
const status=p.join(claude,'statusline.sh'),snapshot=p.join(claude,'drake-usage.json');
const layout=p.join(app,'layouts','drake-usages.json'),tabs=p.join(app,'mods','drake-tabs'),panel=p.join(app,'mods','drake-usages'),data=p.join(app,'data','drake-usages');
const paths=[layout,tabs,panel,data];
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
 return cp.spawnSync(exe,args,{encoding:'utf8',windowsHide:true,timeout:15000});
}
function switchTo(name){
 const r=run(['do','layout.switch',JSON.stringify({name})]);
 if(r.status!==0)console.log('Select '+name+' from the layout menu in Herdr (Ctrl+Shift+L to cycle).');
 return r.status===0;
}
function patch(s,a,b){
 assert(s.split(a).length===2,'Unsupported Herdr version: '+a);
 return s.replace(a,()=>b);
}
function which(n){
 if(!win)return (process.env.PATH||'').split(':').filter(p.isAbsolute).map(d=>p.join(d,n)).find(f=>{try{fs.accessSync(f,fs.constants.X_OK);return true}catch{return false}});
 return cp.spawnSync('where.exe',[n],{encoding:'utf8'}).stdout?.trim().split(/\r?\n/)[0];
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
 const state=json(p.join(data,'installed.json'));
 assert(state.id==='drake-usages-v1'&&JSON.stringify(paths)===JSON.stringify(state.paths),'Unexpected installation. No changes made.');
 const backup=p.join(data,'backup-v1');
 const files=[p.join(data,'paths.json'),p.join(data,'collector.cjs'),p.join(panel,'main.js')];
 const original=files.map(read);
 const next=rollback?files.map(f=>read(p.join(backup,p.basename(f)))):[
  JSON.stringify({...json(files[0]),claude:json(files[0]).claude||getClaude()},null,2),
  read(p.join(__dirname,'collector.cjs')),renderPanel()];
 const stage=fs.mkdtempSync(p.join(os.tmpdir(),'herdr-usage-'));
 function swap(f,s){
  const tmp=f+'.'+process.pid+'.tmp';
  write(tmp,s);fs.renameSync(tmp,f);
 }
 try{
  for(const f of ['mod.json','chart.svg'])fs.copyFileSync(p.join(panel,f),p.join(stage,f));
  write(p.join(stage,'main.js'),next[2]);
  const check=run(['check',stage]);
  assert(check.status===0,check.stderr||'Herdr validation failed');
  console.log(check.stdout.trim());
  if(!rollback&&!fs.existsSync(backup)){
   fs.mkdirSync(backup);
   files.forEach((f,i)=>write(p.join(backup,p.basename(f)),original[i]));
  }
  let done=0;
  try{for(const f of files){swap(f,next[done]);done++}}
  catch(e){while(done){done--;swap(files[done],original[done])}throw e}
 }finally{fs.rmSync(stage,{recursive:true,force:true})}
 console.log(rollback?'Restored previous version.':'Usages 1.1 updated. Open Usages and refresh.');
}
function install(){
 assert(paths.every(f=>!fs.existsSync(f)),'Already installed or name conflict. Check drake-usages / drake-tabs first.');
 const base=p.join(app,'mods','sheet-tabs'),l=json(p.join(app,'layouts','main.json'));
 const find=(o,id)=>o.id===id?o:(o.children||[]).map(c=>find(c,id)).find(Boolean);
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
  for(const d of [data,panel,tabs]){fs.mkdirSync(d);created.push(d)}
  fs.cpSync(base,tabs,{recursive:true});
  write(p.join(tabs,'main.js'),js);
  for(const f of ['mod.json','chart.svg'])fs.copyFileSync(p.join(__dirname,f),p.join(panel,f));
  fs.copyFileSync(p.join(__dirname,'collector.cjs'),p.join(data,'collector.cjs'));
  write(p.join(data,'paths.json'),JSON.stringify(cfg,null,2));
  write(p.join(panel,'main.js'),renderPanel());
  for(const d of [panel,tabs]){
   const r=run(['check',d]);assert(r.status===0,r.stderr||'Herdr check failed');console.log(r.stdout.trim());
  }
  if(after)write(p.join(data,'statusline.sh.backup'),before);
  write(p.join(data,'installed.json'),JSON.stringify({id:'drake-usages-v1',hook:!!after,paths,status}));
  fs.writeFileSync(layout,JSON.stringify(l,null,2),{flag:'wx'});created.push(layout);
  if(after){assert(read(status)===before,'Claude script changed');write(status+'.drake-tmp',after);fs.renameSync(status+'.drake-tmp',status)}
 }catch(e){for(const f of created.reverse())fs.rmSync(f,{recursive:true,force:true});throw e}
 console.log('Usages 1.1 installed. Optional status line fallback: '+!!after);
 if(!process.argv.includes('--offline'))switchTo('drake-usages');
}
function uninstall(){
 const state=json(p.join(data,'installed.json'));
 assert(state.id==='drake-usages-v1'&&JSON.stringify(paths)===JSON.stringify(state.paths)&&state.status===status,'Path mismatch');
 if(!process.argv.includes('--offline')&&!switchTo('main'))throw Error('Close Herdr and run node setup.cjs remove --offline after selecting main.');
 if(state.hook){
  const s=read(status);
  if(s.includes(start)){const next=patch(s,hook,'');write(status+'.drake-tmp',next);fs.renameSync(status+'.drake-tmp',status)}
  assert(!read(status).includes(end),'Review Claude hook before removal');
  fs.rmSync(snapshot,{force:true});
 }
 for(const f of paths)fs.rmSync(f,{recursive:true,force:true});
 console.log('Removed drake-usages.');
}
try{
 const op=process.argv[2];
 if(op==='remove')uninstall();
 else if(op==='update'||op==='rollback')update(op==='rollback');
 else if(op==='install')install();
 else throw Error('Use install, update, rollback or remove');
}catch(e){console.error(e.message);process.exitCode=1}


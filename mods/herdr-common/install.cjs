'use strict';
const fs=require('node:fs');
const {join}=require('node:path');
const {createHash,randomUUID}=require('node:crypto');
const {app,read,json,ensure,copyTree,check,switchTo,rename}=require('./env.cjs');
const {members,find,editTabs,editLayout,background}=require('./toolbar.cjs');
const tabs=join(app,'mods','drake-tabs'), bar=join(tabs,'main.js');
const layout=join(app,'layouts','drake-usages.json');
const exists=fs.existsSync;
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function only(dir,files) {
  const allowed=new Set([...files,'gpui-kit.d.ts','jsconfig.json','.DS_Store']);
  ensure(!fs.lstatSync(dir).isSymbolicLink() && fs.readdirSync(dir,{withFileTypes:true}).every(e=>e.isFile()&&allowed.has(e.name)),
    'Unexpected files in '+dir+'. Back them up first.');
}
function transaction(fn) {
  const stage=fs.mkdtempSync(join(app,'.drake-'));
  const undo=[];
  let keep=false;
  function move(from,to) {
    ensure(!exists(to),'Already exists: '+to);
    rename(from,to);
    undo.push(()=>rename(to,from));
  }
  function swap(file,data) {
    // A Claude config directory can be on another drive.
    const tmp=file+'.'+randomUUID()+'.tmp';
    fs.writeFileSync(tmp,data,{flag:'wx',mode:fs.statSync(file).mode});
    try { rename(tmp,file); }
    finally { fs.rmSync(tmp,{force:true}); }
  }
  function replace(file,data,old) {
    ensure(read(file)===old,'Changed during validation: '+file);
    if(data===old)return;
    swap(file,data);
    undo.push(()=>swap(file,old));
  }
  try { fn({stage,move,replace}); }
  catch(error) {
    for(const restore of undo.reverse()) {
      try { restore(); } catch(e) { keep=true; console.error('Recovery files:',stage,e.message); }
    }
    throw error;
  } finally { if(!keep) fs.rmSync(stage,{recursive:true,force:true}); }
}

function baseLayout() {
  const root=json(join(app,'layouts','main.json'));
  const tab=find(root,'tabs');
  ensure(tab?.content?.mod==='sheet-tabs','Unsupported main layout');
  tab.content.mod='drake-tabs';
  const settings=join(app,'settings.json');
  if(exists(settings)) {
    const opts=json(settings).layouts?.main || {};
    for(const [key,v] of Object.entries(opts)) if(root.options?.[key]) root.options[key].default=v;
  }
  return JSON.stringify(root,null,2);
}
// The first mod creates the personal layout. Only the last mod can retire it.
// Keep the historical layout name so existing widths and per-space choices survive.
function prepare(tx,id,op,state={}) {
  const first=!exists(tabs)&&!exists(layout);
  const removing=op==='remove', updating=op==='update';
  ensure(!first||op==='install','Missing personal layout');
  const staged=join(tx.stage,'drake-tabs');
  copyTree(first?join(app,'mods','sheet-tabs'):tabs,staged);
  const old=first?read(join(staged,'main.js')).replaceAll('mods/sheet-tabs/','mods/drake-tabs/'):read(bar);
  ensure(first||members(old).length,'Unrecognized drake-tabs. Check for a personal copy before installing.');
  const original=first?baseLayout():read(layout);
  const changed=editTabs(old,id,op!=='install');
  const next=updating?(id==='git'?background(old,false):old):changed;
  const changedLayout=editLayout(original,id,op!=='install');
  let nextLayout=updating?original:changedLayout;
  if(id==='monitor') {
    if(op==='install') state.original=original;
    if(removing && state.original && original===editLayout(state.original,id)) nextLayout=state.original;
  }
  const last=removing && !members(next).length;
  if(last) only(tabs,fs.readdirSync(join(app,'mods','sheet-tabs')));
  fs.writeFileSync(join(staged,'main.js'),next);
  check(staged);
  return {
    first,last,
    apply() {
      if(first) {
        const draft=join(tx.stage,'layout.json');
        fs.writeFileSync(draft,nextLayout);
        tx.move(staged,tabs);
        tx.move(draft,layout);
      } else if(last) {
        ensure(read(bar)===old && read(layout)===original,'Layout changed during validation');
        switchTo('main');
        tx.move(layout,join(tx.stage,'old-layout'));
        tx.move(tabs,join(tx.stage,'old-tabs'));
      } else {
        tx.replace(bar,next,old);
        tx.replace(layout,nextLayout,original);
      }
    }
  };
}
function addon({id,dir,files,version=1,legacy,render,validate},op) {
  ensure(['install','update','remove'].includes(op),'Use install, update or remove');
  const name='drake-'+id, marker='.'+name+'.json', panel=join(app,'mods',name);
  const installing=op==='install', removing=op==='remove';
  function verify() {
    const state=json(join(panel,marker));
    const installed=state.id===name+'-v'+version?files:legacy?.[state.id];
    ensure(installed,'Unrecognized installation: '+name);
    only(panel,[...installed,marker]);
    for(const f of installed) ensure(hash(join(panel,f))===state.hashes[f],'Local edits in '+f);
    return state;
  }
  if(installing) ensure(!exists(panel),name+' already exists.');
  const state=installing?{}:verify();
  let activate=false;
  transaction(tx=>{
    const shell=prepare(tx,id,op,state);
    const trial=join(tx.stage,name);
    if(!removing) {
      fs.mkdirSync(trial);
      state.id=name+'-v'+version;
      state.hashes={};
      for(const file of files) {
        const src=join(dir,file), dest=join(trial,file);
        if(file==='main.js'&&render) fs.writeFileSync(dest,render(read(src),panel));
        else fs.copyFileSync(src,dest);
        state.hashes[file]=hash(dest);
      }
      fs.writeFileSync(join(trial,marker),JSON.stringify(state));
      check(trial);
      validate?.(trial);
    }
    if(!installing) verify();
    if(op==='update') tx.move(panel,join(tx.stage,'old'));
    if(!removing) tx.move(trial,panel);
    shell.apply();
    if(removing) tx.move(panel,join(tx.stage,'old'));
    activate=shell.first;
  });
  if(activate) switchTo('drake-usages');
  console.log('Herdr '+id+' '+op+' OK');
}
function cli(config) {
  try { addon(config,process.argv[2]); }
  catch(error) { console.error(error.message); process.exitCode=1; }
}
module.exports={cli,transaction,prepare,only,hash};

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawnSync} = require('node:child_process');
const {join} = path;
const home = os.homedir();
const win = process.platform === 'win32';
const local = process.env.LOCALAPPDATA || join(home,'AppData','Local');
const app = path.resolve(process.env.HERDR_APP_HOME || join(home,'.config','herdr-app'));
const read = file => fs.readFileSync(file,'utf8');
const parse = text => JSON.parse(text.replace(/^\uFEFF/,''));
const json = file => parse(read(file));
const ensure = (ok,msg) => { if (!ok) throw Error(msg); };
function which(name) {
  const dirs = [...(process.env.PATH || '').split(path.delimiter),join(home,'.local','bin'),
    ...(win ? [join(local,'agy','bin')] : ['/opt/homebrew/bin','/usr/local/bin'])];
  return dirs.map(d=>d.replace(/^"(.*)"$/,'$1')).filter(path.isAbsolute).map(d=>join(d,name)).find(f=>{
    try {
      fs.accessSync(f,fs.constants.X_OK);
      return fs.statSync(f).isFile();
    } catch { return false; }
  });
}
const candidates = win
  ? [...new Set([local,join(home,'AppData','Local')])].map(d=>join(d,'Programs','herdr-app','herdr-app.exe'))
  : ['/Applications',join(home,'Applications')].flatMap(dir=>
      ['herdr-app','Herdr'].map(name=>join(dir,'Herdr.app/Contents/MacOS',name)));
const exe = process.env.HERDR_EXE || candidates.find(f=>fs.existsSync(f)) ||
  which(win?'herdr-app.exe':'herdr-app') || 'herdr-app';
function run(args) {
  return spawnSync(exe,args,{encoding:'utf8',windowsHide:true,shell:false,timeout:20000});
}
function check(dir) {
  const r=run(['check',dir]);
  ensure(r.status===0,r.error?.message||r.stderr||r.stdout||'Herdr check failed');
  console.log(r.stdout.trim());
}
function switchTo(name) {
  if(process.argv.includes('--offline')) return;
  const ok=run(['do','layout.switch',JSON.stringify({name})]).status===0;
  if (!ok && name==='main') throw Error('Select main in Herdr, close it, then retry with --offline.');
  if (!ok) console.log('Select '+name+' from the layout menu in Herdr.');
}
// Avoid recursive cpSync on Node 22 with non-ASCII Windows paths. Never follow links.
function copyTree(src,dest) {
  fs.mkdirSync(dest,{recursive:true});
  for(const entry of fs.readdirSync(src,{withFileTypes:true})) {
    const from=join(src,entry.name), to=join(dest,entry.name);
    if(entry.isDirectory()) copyTree(from,to);
    else {
      ensure(entry.isFile(),'Unexpected link in '+src);
      fs.copyFileSync(from,to,fs.constants.COPYFILE_EXCL);
    }
  }
}
// A Windows scanner or Herdr check can briefly hold a handle after validation.
function rename(from,to) {
  for(let i=0;;i++) {
    try { fs.renameSync(from,to); return; }
    catch(error) {
      if(!win || !['EPERM','EBUSY','EACCES'].includes(error.code) || i>=5) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,40*2**i);
    }
  }
}
module.exports={home,win,local,app,exe,read,parse,json,ensure,which,check,switchTo,copyTree,rename};

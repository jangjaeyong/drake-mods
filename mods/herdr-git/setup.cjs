'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {join} = path;
const home = os.homedir();
const app = path.resolve(process.env.HERDR_APP_HOME || join(home,'.config','herdr-app'));
const exe = process.env.HERDR_EXE || (process.platform === 'win32'
  ? join(home,'AppData','Local','Programs','herdr-app','herdr-app.exe')
  : ['/Applications',join(home,'Applications')].flatMap(dir =>
    ['herdr-app','Herdr'].map(name=>join(dir,'Herdr.app/Contents/MacOS',name))).find(f=>fs.existsSync(f)) || 'herdr-app');
const panel = join(app,'mods','drake-git'), tabs = join(app,'mods','drake-tabs');
const bar = join(tabs,'main.js'), marker = '.drake-git.json';
const legacyFiles = ['main.js','git.js','model.js','mod.json','git.svg'];
const files = [...legacyFiles,'fetch.cjs'];
const read = f=>fs.readFileSync(f,'utf8');
const hash = f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');
function ensure(ok,msg) { if (!ok) throw Error(msg); }

const button = [
  '        .when(panelIcons, el => el.child(h_flex().id("drake-git-open").h(28).px(9).gap(6).flex_none().items_center().rounded(7)',
  '          .accessibility_label("Git").tooltip("Git · 브랜치와 커밋").text_size(12.5).text_color(t.muted)',
  '          .hover(s => s.bg(t.hover)).on_mouse_down("left", stop).on_click(() => run("mod.open", { name: "drake-git" }))',
  '          .child(svg("mods/drake-git/git.svg").size(14)).when(panelLabels, e => e.child("Git"))))'
].join('\n')+'\n';
// The dialog is destroyed on close. Its periodic task then belongs to the
// active personal tab bar only, never to a popup or to an inactive space.
const bgImport='import { exec as gitExec, focused as gitFocused, appHome as gitHome } from "herdr";\n';
const bgAnchor='    this.scroll = ScrollHandle.new();';
const bgStart='    // drake-git background start\n', bgEnd='    // drake-git background end\n';
function background(source,remove) {
  if (source.includes(bgStart)) {
    ensure(source.split(bgStart).length===2 && source.split(bgEnd).length===2 && source.includes(bgImport),'Unexpected Git timer');
    const start=source.indexOf(bgStart), end=source.indexOf(bgEnd);
    ensure(end>start,'Unexpected Git timer');
    source=(source.slice(0,start)+source.slice(end+bgEnd.length)).replace(bgImport,'');
  }
  if (remove) return source;
  ensure(source.split(bgAnchor).length===2,'Unsupported drake-tabs initialization');
  const lines=[
    '    if (!checking()) cx.timer.every(300000, cx => {',
    '      if (shared("drake.git.dialogUntil") > Date.now() || this.gitFetching || settings().wsl) return;',
    '      const space=spaces().find(s=>s.active), f=gitFocused();',
    '      if (!space || space.machine || !f?.pane) return;',
    '      const cwd=panes().find(p=>p.pane===f.pane && p.terminal)?.cwd;',
    '      if (!cwd) return;',
    '      this.gitFetching=true;',
    '      cx.spawn(async () => {',
    '        try { await gitExec('+JSON.stringify(process.execPath)+',[gitHome()+"/mods/drake-git/fetch.cjs"],{cwd,timeout:100000}); }',
    '        catch {} finally { this.gitFetching=false; }',
    '      });',
    '    });',''
  ].join('\n');
  return bgImport+source.replace(bgAnchor,()=>bgStart+lines+bgEnd+bgAnchor);
}
function editTabs(source,remove=false) {
  const anchor='        .when(panelIcons, el => el.child(panelButton("usages",';
  ensure(source.split(anchor).length===2 && source.includes('drake-git-open')===remove,'Unsupported drake-tabs or duplicate Git button');
  if (remove) ensure(source.includes(button),'Git button has local edits');
  let next=source.replace(remove?button:anchor,()=>remove?'':button+anchor);
  for (const [key,width] of [['panelWidths',58],['iconWidths',32]]) {
    const pattern = new RegExp('const '+key+' = [^;\\n]+;','g');
    const matches=next.match(pattern);
    const suffix=' + '+width+' /* drake-git */;';
    ensure(matches?.length===1 && matches[0].endsWith(suffix)===remove,'Unsupported drake-tabs width');
    next=next.replace(pattern,line=>remove?line.slice(0,-suffix.length)+';':line.slice(0,-1)+suffix);
  }
  return background(next,remove);
}
function check(folder) {
  execFileSync(exe,['check',folder],{windowsHide:true,timeout:20000,stdio:'inherit'});
}
// Stage only the tab mod's source and assets. Node 22 on Windows can crash
// inside recursive cpSync when the destination path includes Korean text.
function copyTabs(from,to) {
  fs.mkdirSync(to,{recursive:true});
  for (const entry of fs.readdirSync(from,{withFileTypes:true})) {
    if (entry.isFile() && /\.(js|svg|json)$/.test(entry.name))
      fs.copyFileSync(join(from,entry.name),join(to,entry.name));
  }
}
function verify() {
  const state=JSON.parse(read(join(panel,marker)));
  ensure(['drake-git-v1','drake-git-v2'].includes(state.id),'Unrecognized installation');
  const installed=state.id==='drake-git-v1'?legacyFiles:files;
  for (const f of installed) ensure(hash(join(panel,f))===state.hashes[f],'Local edits in '+f);
  ensure(fs.readdirSync(panel).every(f=>[...installed,marker,'gpui-kit.d.ts','jsconfig.json','.DS_Store'].includes(f)),
    'Unexpected files in drake-git. Back them up first.');
}
function setup(op) {
  ensure(['install','update','remove'].includes(op),'Use install, update or remove');
  const install=op==='install', remove=op==='remove';
  ensure(fs.existsSync(bar),'Install Herdr Usages first.');
  if (install) ensure(!fs.existsSync(panel),'drake-git already exists.');
  else verify();
  const old=read(bar), edited=editTabs(old,!install), next=op==='update'?background(old,false):edited;
  const stage=fs.mkdtempSync(join(app,'.git-panel-'));
  const trial=join(stage,'drake-git'), toolbar=join(stage,'drake-tabs'), undo=[];
  let keep=false;
  function move(src,dest) {
    fs.renameSync(src,dest);
    undo.push(()=>fs.renameSync(dest,src));
  }
  function swap(contents) {
    const tmp=join(stage,'bar.tmp');
    fs.writeFileSync(tmp,contents);
    fs.renameSync(tmp,bar);
  }
  try {
    if (!remove) {
      fs.mkdirSync(trial);
      const hashes={};
      for (const f of files) {
        if (f==='main.js') fs.writeFileSync(join(trial,f),read(join(__dirname,f)).replace('NODE_PATH',()=>JSON.stringify(process.execPath)));
        else fs.copyFileSync(join(__dirname,f),join(trial,f));
        hashes[f]=hash(join(trial,f));
      }
      fs.writeFileSync(join(trial,marker),JSON.stringify({id:'drake-git-v2',hashes}));
      check(trial);
    }
    copyTabs(tabs,toolbar);
    fs.writeFileSync(join(toolbar,'main.js'),next);
    check(toolbar);
    ensure(read(bar)===old,'Tab bar changed during validation');
    if (!install) verify();
    if (op==='update') move(panel,join(stage,'old'));
    if (!remove) move(trial,panel);
    if (old!==next) { swap(next); undo.push(()=>swap(old)); }
    if (remove) move(panel,join(stage,'old'));
    console.log('Herdr Git '+op+' OK');
  } catch (err) {
    for (const restore of undo.reverse()) {
      try { restore(); } catch (e) { keep=true; console.error('Recovery files:',stage,e.message); }
    }
    throw err;
  } finally {
    if (!keep) fs.rmSync(stage,{recursive:true,force:true});
  }
}
if (require.main===module) {
  try { setup(process.argv[2]); }
  catch (err) { console.error(err.message); process.exitCode=1; }
}
module.exports={editTabs,copyTabs};

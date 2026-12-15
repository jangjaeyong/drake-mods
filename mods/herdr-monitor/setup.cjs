'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { join } = path;
const home = os.homedir();
const app = path.resolve(process.env.HERDR_APP_HOME || join(home,'.config','herdr-app'));
const exe = process.env.HERDR_EXE || (process.platform === 'win32'
  ? join(home,'AppData','Local','Programs','herdr-app','herdr-app.exe')
  : ['/Applications',join(home,'Applications')].flatMap(dir =>
      ['herdr-app','Herdr'].map(name => join(dir,'Herdr.app/Contents/MacOS',name))).find(f => fs.existsSync(f)) || 'herdr-app');
const panel = join(app,'mods','drake-monitor');
const tabs = join(app,'mods','drake-tabs');
const bar = join(tabs,'main.js');
const layout = join(app,'layouts','drake-usages.json');
const marker = join(panel,'.drake-monitor.json');
const files = ['main.js','metrics.js','monitor.svg','mod.json','sample.cjs'];
const read = file => fs.readFileSync(file,'utf8');
const hash = s => createHash('sha256').update(s).digest('hex');
const parse = s => JSON.parse(s.replace(/^\uFEFF/,''));
function ensure(value,message) { if (!value) throw Error(message); }
function find(root,id) {
  if (root.id === id) return root;
  for (const child of root.children || []) {
    const result = find(child,id);
    if (result) return result;
  }
}

// Reversible edits to the personal tab bar. Leave shipped mods and the Usages collector alone.
function editTabs(source,remove) {
  const button = '\n        .when(panelIcons, el => el.child(panelButton("monitor", "Monitor", "mods/drake-monitor/monitor.svg")))';
  const edits = [
    [', "usages"])];', ', "usages", "monitor"])];'],
    ['const panelWidths = 98 + ', 'const panelWidths = 90 + 98 + '],
    ['const iconWidths = 32 + ', 'const iconWidths = 32 + 32 + '],
    ['"mods/drake-usages/chart.svg")))', '"mods/drake-usages/chart.svg")))' + button],
  ];
  for (const [a,b] of edits) {
    const from = remove ? b : a;
    ensure(source.split(from).length === 2,'Unsupported drake-tabs version or local edits: '+from);
    source = source.replace(from,() => remove ? a : b);
  }
  return source;
}
function editLayout(source,remove) {
  const root = parse(source);
  const body = find(root,'panel-body');
  ensure(find(root,'tabs')?.content?.mod === 'drake-tabs' && body?.type === 'stack' &&
    body.children.some(c => c.id === 'usages' && c.content?.mod === 'drake-usages'),'Unsupported drake-usages layout');
  const block = find(root,'monitor');
  if (remove) {
    ensure(block?.content?.mod === 'drake-monitor' && body.children.includes(block),'Unexpected Monitor block');
    body.children.splice(body.children.indexOf(block),1);
    if (body.active === 'monitor') body.active = 'usages';
  } else {
    ensure(!block,'Monitor block already exists');
    const index = body.children.findIndex(c => c.id === 'usages');
    body.children.splice(index+1,0,{id:'monitor',type:'block',content:{mod:'drake-monitor'}});
  }
  return JSON.stringify(root,null,2);
}
function check(dir) {
  execFileSync(exe,['check',dir],{timeout:15000,windowsHide:true,stdio:'inherit'});
}
function setup(op) {
  ensure(['install','update','remove'].includes(op),'Use install, update or remove');
  const installing = op === 'install', removing = op === 'remove';
  ensure(fs.existsSync(layout) && fs.existsSync(bar),'Install Herdr Usages first.');
  ensure(installing ? !fs.existsSync(panel) : fs.existsSync(marker),
    installing ? 'drake-monitor already exists. Check before updating.' : 'Monitor installation not found.');
  const oldLayout = read(layout), oldTabs = read(bar);
  const state = installing ? {id:'drake-monitor-v1', original:oldLayout} : parse(read(marker));
  ensure(state.id === 'drake-monitor-v1','Unrecognized installation');
  if (!installing) {
    for (const name of files) ensure(hash(read(join(panel,name))) === state.hashes[name],'Local changes in '+name);
    ensure(!fs.readdirSync(panel).some(f => ![...files,'.drake-monitor.json','gpui-kit.d.ts','jsconfig.json','.DS_Store'].includes(f)),
      'Unexpected files in drake-monitor. Back them up first.');
  }
  const changedTabs = editTabs(oldTabs,!installing);
  const changedLayout = editLayout(oldLayout,!installing);
  const nextTabs = op === 'update' ? oldTabs : changedTabs;
  const nextLayout = op === 'update' ? oldLayout :
    removing && oldLayout === editLayout(state.original,false) ? state.original : changedLayout;
  const stage = fs.mkdtempSync(join(app,'.monitor-'));
  const stagedPanel = join(stage,'drake-monitor'), stagedTabs = join(stage,'drake-tabs');
  const undo = [];
  function move(from,to) {
    fs.renameSync(from,to);
    undo.push(() => fs.renameSync(to,from));
  }
  function swap(file,data) {
    const tmp = join(stage,'swap.tmp');
    fs.writeFileSync(tmp,data);
    fs.renameSync(tmp,file);
  }
  let keep = false;
  try {
    if (!removing) {
      fs.mkdirSync(stagedPanel);
      state.hashes = {};
      for (const name of files) {
        let data = read(join(__dirname,name));
        if (name === 'main.js') data = data.replace('NODE_PATH',()=>JSON.stringify(process.execPath))
          .replace('SAMPLE_PATH',()=>JSON.stringify(join(panel,'sample.cjs')));
        fs.writeFileSync(join(stagedPanel,name),data);
        state.hashes[name] = hash(data);
      }
      fs.writeFileSync(join(stagedPanel,path.basename(marker)),JSON.stringify(state));
      check(stagedPanel);
      const sample = JSON.parse(execFileSync(process.execPath,[join(stagedPanel,'sample.cjs')],{encoding:'utf8',windowsHide:true,timeout:6500}));
      ensure(sample.total > 0 && sample.cores > 0 && sample.processes?.length,'System sampling failed');
    }
    fs.cpSync(tabs,stagedTabs,{recursive:true});
    fs.writeFileSync(join(stagedTabs,'main.js'),nextTabs);
    check(stagedTabs);
    ensure(read(layout) === oldLayout && read(bar) === oldTabs,'Layout or tabs changed during validation');
    if (op === 'update') move(panel,join(stage,'old'));
    if (!removing) move(stagedPanel,panel);
    if (op !== 'update') {
      swap(bar,nextTabs);
      undo.push(()=>swap(bar,oldTabs));
      swap(layout,nextLayout);
      undo.push(()=>swap(layout,oldLayout));
    }
    if (removing) move(panel,join(stage,'old'));
    console.log('Herdr Monitor '+op+' OK');
  } catch (error) {
    for (const restore of undo.reverse()) {
      try { restore(); } catch (e) { keep=true; console.error('Recovery files:',stage,e.message); }
    }
    throw error;
  } finally {
    if (!keep) fs.rmSync(stage,{force:true,recursive:true});
  }
}
if (require.main === module) {
  try { setup(process.argv[2]); }
  catch (error) { console.error(error.message); process.exitCode=1; }
}
module.exports = { editTabs,editLayout,find };

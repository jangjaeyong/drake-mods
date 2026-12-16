'use strict';
const {ensure,parse} = require('./env.cjs');

const gitButton = [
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

const buttons = {
  git: gitButton.trimEnd(),
  usages: '        .when(panelIcons, el => el.child(panelButton("usages", shared("drake.usage.warning") === 2 ? "Usages !!" : shared("drake.usage.warning") === 1 ? "Usages !" : "Usages", "mods/drake-usages/chart.svg")))',
  monitor: '        .when(panelIcons, el => el.child(panelButton("monitor", "Monitor", "mods/drake-monitor/monitor.svg")))',
  team: gitButton.trimEnd().replaceAll('drake-git','drake-team').replaceAll('Git','Team')
    .replace('브랜치와 커밋','패널과 역할').replace('/git.svg','/team.svg')
};
const anchor='        .when(panelIcons && enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))';
const base='shared("workspace.panels") ?? ["files", "changes"]';
function patch(source,a,b) {
  ensure(source.split(a).length===2,'Unsupported Herdr version or local edits: '+a);
  return source.replace(a,()=>b);
}
function members(source) {
  return Object.keys(buttons).filter(id=>source.includes('mods/drake-'+id+'/'));
}
function parts(ids) {
  const panels=['usages','monitor'].filter(id=>ids.includes(id));
  const dialogs=['git','team'].filter(id=>ids.includes(id));
  const enabled=panels.length?'[...new Set([...('+base+'), '+panels.map(id=>JSON.stringify(id)).join(', ')+'])]':base;
  return {
    enabled:'const enabled = '+enabled+';',
    buttons:anchor+Object.keys(buttons).filter(id=>ids.includes(id)).map(id=>'\n'+buttons[id]).join(''),
    widths:(key,original)=>{
      const icon=key==='iconWidths';
      const prefix=panels.slice().reverse().map(id=>(icon?32:id==='usages'?98:90)+' + ').join('');
      const suffix=dialogs.map(id=>' + '+(icon?32:id==='git'?58:72)+' /* drake-'+id+' */').join('');
      return 'const '+key+' = '+prefix+original+suffix+';';
    }
  };
}
// Replace only the known expressions and buttons. The v1.2 toolbar is one
// of the supported combinations, including the original Git timer.
function editTabs(source,id,remove=false) {
  const ids=members(source);
  ensure(ids.includes(id)===remove,'Unsupported toolbar or duplicate '+id);
  const before=parts(ids), after=parts(remove?ids.filter(k=>k!==id):[...ids,id]);
  source=patch(source,before.buttons,after.buttons);
  source=patch(source,before.enabled,after.enabled);
  for(const [key,original] of [
    ['panelWidths','(enabled.includes("files") ? 64 : 0) + (enabled.includes("changes") ? 86 : 0)'],
    ['iconWidths','enabled.filter(panel => panel === "files" || panel === "changes").length * 32']
  ]) source=patch(source,before.widths(key,original),after.widths(key,original));
  return id==='git'?background(source,remove):source;
}
function find(node,id) {
  if(node.id===id) return node;
  for(const child of node.children||[]) {
    const match=find(child,id);
    if(match) return match;
  }
}
function editLayout(source,id,remove=false) {
  const root=parse(source), body=find(root,'panel-body');
  ensure(find(root,'tabs')?.content?.mod==='drake-tabs' && body?.type==='stack' &&
    body.children.some(c=>c.id==='changes'),'Unsupported drake-usages layout');
  if(id==='git'||id==='team') return source;
  const block=find(root,id);
  if (remove) {
    ensure(block?.content?.mod==='drake-'+id && body.children.includes(block),'Unexpected '+id+' block');
    body.children.splice(body.children.indexOf(block),1);
    if(body.active===id) body.active=body.children.find(c=>['usages','monitor'].includes(c.id))?.id || 'files';
  } else {
    ensure(!block,id+' block already exists');
    const sibling=id==='usages'?'monitor':'usages';
    const i=body.children.findIndex(c=>c.id===sibling);
    body.children.splice(i<0?body.children.length:i+Number(id==='monitor'),0,{id,type:'block',content:{mod:'drake-'+id}});
  }
  if(id==='usages') {
    const a=find(root,'agents')?.content;
    ensure(a?.props?.part==='agents' && (a.mod==='sheet-side'||(remove&&a.mod==='drake-side')),'Unsupported Agents block');
    a.mod=remove?'sheet-side':'drake-side';
  }
  return JSON.stringify(root,null,2);
}
module.exports={members,editTabs,editLayout,find,background};

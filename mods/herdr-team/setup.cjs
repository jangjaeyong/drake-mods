'use strict';
const {cli}=require('../herdr-common/install.cjs');
const {exe,win}=require('../herdr-common/env.cjs');
const {join}=require('node:path');
const legacy=['main.js','team.js','mod.json','team.svg'];
const v2=[...legacy,'bridge.cjs'];
function command(panel) {
  const quote=s=>"'"+s.replaceAll("'",win?"''":"'\\''")+"'";
  return (win?'& ':'')+quote(process.execPath)+' '+quote(join(panel,'bridge.cjs'));
}
if(require.main===module) cli({
  id:'team',dir:__dirname,
  version:3,legacy:{'drake-team-v1':legacy,'drake-team-v2':v2},
  files:[...v2,'launch-agy.cjs'],
  render:(js,panel)=>js.replace('HERDR_EXE',()=>JSON.stringify(exe))
    .replace('AGY_LAUNCHER',()=>JSON.stringify(win?[process.execPath,join(panel,'launch-agy.cjs')]:null))
    .replaceAll('TEAM_BRIDGE',()=>JSON.stringify(command(panel)))
});

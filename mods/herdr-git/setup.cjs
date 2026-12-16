'use strict';
const {cli}=require('../herdr-common/install.cjs');
const {copyTree}=require('../herdr-common/env.cjs');
const {editTabs}=require('../herdr-common/toolbar.cjs');
const legacy=['main.js','git.js','model.js','mod.json','git.svg'];
if(require.main===module) cli({
  id:'git',dir:__dirname,version:2,legacy:{'drake-git-v1':legacy},
  files:[...legacy,'fetch.cjs'],
  render:js=>js.replace('NODE_PATH',()=>JSON.stringify(process.execPath))
});
module.exports={editTabs:(s,r)=>editTabs(s,'git',r),copyTabs:copyTree};

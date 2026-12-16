'use strict';
const {cli}=require('../herdr-common/install.cjs');
const {exe}=require('../herdr-common/env.cjs');
if(require.main===module) cli({
  id:'team',dir:__dirname,
  files:['main.js','team.js','mod.json','team.svg'],
  render:js=>js.replace('HERDR_EXE',()=>JSON.stringify(exe))
});

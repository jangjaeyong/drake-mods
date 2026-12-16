'use strict';
const {join}=require('node:path');
const {execFileSync}=require('node:child_process');
const {cli}=require('../herdr-common/install.cjs');
const {ensure}=require('../herdr-common/env.cjs');
const {find,editTabs,editLayout}=require('../herdr-common/toolbar.cjs');

if(require.main===module) cli({
  id:'monitor',dir:__dirname,
  files:['main.js','metrics.js','monitor.svg','mod.json','sample.cjs'],
  render:(js,panel)=>js.replace('NODE_PATH',()=>JSON.stringify(process.execPath))
    .replace('SAMPLE_PATH',()=>JSON.stringify(join(panel,'sample.cjs'))),
  validate(trial) {
    const sample=JSON.parse(execFileSync(process.execPath,[join(trial,'sample.cjs')],{encoding:'utf8',windowsHide:true,timeout:6500}));
    ensure(sample.total>0 && sample.cores>0,'System sampling failed');
    if(!sample.processes?.length) console.warn('Process counters unavailable. System totals remain usable.');
  }
});
module.exports={find,editTabs:(s,r)=>editTabs(s,'monitor',r),editLayout:(s,r)=>editLayout(s,'monitor',r)};

'use strict';
const fs=require('node:fs');
const {join}=require('node:path');
const {execFileSync}=require('node:child_process');
const {createInterface}=require('node:readline/promises');
const {app,ensure}=require('./mods/herdr-common/env.cjs');
const names=['usages','monitor','git','team'];
function installed(name) {
  return fs.existsSync(name==='usages'?join(app,'data','drake-usages','installed.json'):
    join(app,'mods','drake-'+name,'.drake-'+name+'.json'));
}
async function main(args) {
  const offline=args.includes('--offline');
  let [op,...targets]=args.filter(a=>a!=='--offline');
  if(!op || op==='list') {
    console.log('Herdr Desktop · '+app);
    names.forEach((n,i)=>console.log('  '+(i+1)+'  '+n.padEnd(10)+(installed(n)?'설치됨':'미설치')));
    if(op==='list')return;
    const rl=createInterface({input:process.stdin,output:process.stdout});
    try {
      op=(await rl.question('작업 [install / update / remove] (기본 install) > ')).trim()||'install';
      const selection=await rl.question('모드 번호 또는 이름 (예 1 4, 전체 all, 엔터 취소) > ');
      if(!selection.trim())return;
      targets=selection.trim().split(/[,\s]+/).map(v=>names[Number(v)-1]||v);
      if(op==='remove' && (await rl.question('선택한 모드와 해당 설치 데이터를 삭제할까요? [y/N] ')).trim()!=='y')return;
    } finally { rl.close(); }
  }
  ensure(['install','update','remove'].includes(op),'node setup.cjs list | install | update | remove [all | usages monitor git team] [--offline]');
  if(targets.length===1 && targets[0]==='all')targets=[...names];
  else if(!targets.length && op==='update')targets=names.filter(installed);
  ensure(targets.length && targets.every(n=>names.includes(n)),'Select usages, monitor, git, team or all.');
  for(const name of new Set(targets)) {
    if(installed(name)===(op==='install')) { console.log(name+' · '+(op==='install'?'이미 설치됨 (update로 갱신)':'미설치')+' · 건너뜀');continue; }
    console.log('['+name+'] '+op);
    execFileSync(process.execPath,[join(__dirname,'mods','herdr-'+name,'setup.cjs'),op,...(offline?['--offline']:[])],
      {stdio:'inherit',windowsHide:true,shell:false});
  }
}
main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});

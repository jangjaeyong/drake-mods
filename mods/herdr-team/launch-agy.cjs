'use strict';
// Windows Team panels only. Keep the interactive PTY and Core identity.
const {spawn}=require('node:child_process');
const {isAbsolute,join,delimiter}=require('node:path');
const fs=require('node:fs');

function executable(program,env) {
  if(isAbsolute(program) && /[\\/]agy\.exe$/i.test(program))return program;
  if(!/^agy(?:\.exe)?$/i.test(program))throw Error('Antigravity 실행 경로를 확인하세요.');
  // Never search the project's working directory for agy.exe.
  const dirs=(env.PATH||'').split(delimiter).map(d=>d.replace(/^"|"$/g,''));
  if(env.LOCALAPPDATA)dirs.push(join(env.LOCALAPPDATA,'agy','bin'));
  const file=dirs.filter(d=>isAbsolute(d)).map(d=>join(d,'agy.exe'))
    .find(f=>fs.statSync(f,{throwIfNoEntry:false})?.isFile());
  if(!file)throw Error('agy.exe를 찾지 못했습니다. Antigravity 설치 경로와 PATH를 확인하세요.');
  return file;
}

function start(file,args,env,launch=spawn) {
  return launch(file,args,{shell:false,stdio:'inherit',
    env:{...env,AGY_CLI_DISABLE_AUTO_UPDATE:'true'}});
}

if(require.main===module) {
  // The CLI receives Ctrl+C from the shared console. Keep its parent alive.
  process.on('SIGINT',()=>{});
  const child=start(executable(process.argv[2],process.env),process.argv.slice(3),process.env);
  child.once('error',e=>{console.error(e.message);process.exitCode=1;});
  child.once('exit',code=>{process.exitCode=code??1;});
}
module.exports={start,executable};

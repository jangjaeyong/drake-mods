'use strict';
// No shell, terminal, password prompt or update UI for a scheduled fetch.
const {execFileSync}=require('node:child_process');
function backgroundFetch(cwd=process.cwd()) {
  const env={...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'Never',SSH_ASKPASS_REQUIRE:'never'};
  delete env.GIT_ASKPASS;
  delete env.SSH_ASKPASS;
  const run=args=>execFileSync('git',args,{cwd,env,shell:false,windowsHide:true,encoding:'utf8',
    stdio:['ignore','pipe','pipe'],timeout:90000,killSignal:'SIGKILL'});
  // A focused pane can point to an ordinary folder. Never fall back to another project.
  if (run(['rev-parse','--is-inside-work-tree']).trim()!=='true' || !run(['remote']).trim()) return false;
  if (!env.GIT_SSH_COMMAND && !env.GIT_SSH) {
    const custom=run(['config','--name-only','--list']).split(/\r?\n/).includes('core.sshcommand');
    if (!custom) env.GIT_SSH_COMMAND='ssh -o BatchMode=yes -o StrictHostKeyChecking=yes';
  }
  run(['-c','credential.interactive=false','-c','core.askPass=','fetch','--all','--no-prune',
    '--no-recurse-submodules','--no-write-fetch-head','--no-auto-maintenance','--quiet']);
  return true;
}
if (require.main===module) {
  try { backgroundFetch(); }
  catch { process.exitCode=1; } // Do not log remote URLs or credentials.
}
module.exports={backgroundFetch};

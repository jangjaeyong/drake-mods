'use strict';
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const { directClaude, readAgy, readCodex } = require('./collector.cjs');

// Exercise real pipes, process exits and timers without account or network access.
module.exports = async function testCli() {
  const { execFile, spawn } = cp;
  const key = 'AGY_CLI_DISABLE_AUTO_UPDATE';
  const previous = process.env[key];
  const children = [];
  let mode = 'success';
  const replies = {
    agy: `
      process.stdin.resume().on('end', () => {
        console.log(JSON.stringify({groups:[{name:process.env.AGY_CLI_DISABLE_AUTO_UPDATE,
          buckets:[{id:'weekly',remaining_fraction:0.7}]}]}));
      });`,
    claude: `
      process.stdin.on('data', s => {
        const m=JSON.parse(s);
        if(m.request.subtype!=='get_usage') process.exit(2);
        console.log(JSON.stringify({type:'control_response',response:{request_id:m.request_id,
          subtype:'success',response:{rate_limits:{five_hour:{utilization:0}}}}}));
      });`,
    codex: `
      require('node:readline').createInterface({input:process.stdin}).on('line',s=>{
        const m=JSON.parse(s);
        if(m.id===1) console.log(JSON.stringify({id:1,result:{}}));
        if(m.method==='account/rateLimits/read') console.log(JSON.stringify({id:2,result:{ok:true}}));
      });`,
  };
  function start(exe,args,opts,callback) {
    assert.equal(opts.windowsHide,true);
    assert.equal(opts.shell,false);
    assert.ok(!opts.detached);
    if(exe==='agy') assert.deepEqual(args,['usage','--json']);
    if(exe==='codex') assert.deepEqual(opts.stdio,['pipe','pipe','ignore']);
    if(exe!=='agy') assert.equal((opts.env || process.env)[key],'false');
    const script = mode==='hang' ? 'setInterval(()=>{},1000)' :
      mode==='error' ? 'process.exit(7)' :
      mode==='ignore-eof' ? replies[exe]+'\nsetInterval(()=>{},1000)' : replies[exe];
    const child = callback ? execFile(process.execPath,['-e',script],opts,callback) :
      spawn(process.execPath,['-e',script],opts);
    children.push(child);
    return child;
  }
  try {
    process.env[key]='false';
    cp.execFile=start;
    cp.spawn=start;
    const [a,c,x]=await Promise.all([readAgy('agy'),directClaude('claude'),readCodex('codex')]);
    assert.equal(a[0].label,(process.platform==='win32'?'true':'false')+' · weekly');
    assert.equal(process.env[key],'false');
    assert.equal(c.rows[0].used,0);
    assert.equal(x.ok,true);
    assert.equal(children[2].exitCode,0);
    mode='ignore-eof';
    assert.equal((await readCodex('codex')).ok,true);
    assert.equal(children.at(-1).killed,true);
    for(mode of ['error','hang']) {
      const timeout = mode==='hang' ? 400 : 5000;
      const results=await Promise.allSettled([
        readAgy('agy',timeout),directClaude('claude',timeout),readCodex('codex',timeout)
      ]);
      assert.ok(results.every(r=>r.status==='rejected'));
      for(const child of children.slice(-3)) {
        if(mode==='error') assert.equal(child.exitCode,7);
        else assert.equal(child.killed,true);
      }
    }
    assert.equal(children.length,10);
    assert.ok(children.every(child=>child.exitCode!==null || child.signalCode!==null));
    console.log('CLI isolation, stdio, nonzero exit and timeout cleanup passed (10 processes)');
  } finally {
    cp.execFile=execFile;
    cp.spawn=spawn;
    if(previous===undefined) delete process.env[key]; else process.env[key]=previous;
    for(const child of children) if(child.exitCode===null && child.signalCode===null) child.kill('SIGKILL');
  }
};

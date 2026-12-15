const assert=require('node:assert/strict');
const {claude,codex,agy}=require('./collector.cjs');
const c=claude({rate_limits:{five_hour:{used_percentage:48,resets_at:1800000000},seven_day:{used_percentage:0}}});
assert.equal(c[0].used,48);
assert.equal(c[0].reset,1800000000000);
assert.equal(c[1].used,0);
assert.deepEqual(claude({}),[]);
assert.deepEqual(claude({rate_limits:{five_hour:{used_percentage:null}}}),[]);
const x={primary:{usedPercent:0,windowDurationMins:300},secondary:{usedPercent:100,windowDurationMins:10080}};
assert.equal(codex({rateLimits:x})[1].used,100);
assert.equal(codex({rateLimits:x,rateLimitsByLimitId:{one:x,two:x}}).length,4);
assert.match(codex({rateLimits:x})[1].label,/7d/);
assert.deepEqual(codex({}),[]);
const a=agy({command:{data:{groups:[{name:'Gemini',buckets:[{id:'weekly',remaining_fraction:.08,reset_time:'2026-12-20T00:00:00Z'},{id:'5h',remaining_fraction:0,reset_time:'1970-01-01T00:00:00Z'},{id:'bad',remaining_fraction:1.5}]}]}}});
assert.equal(a.length,2);
assert.equal(a[0].used,92);
assert.equal(a[1].reset,null);
assert.equal(a[1].used,100);
assert.deepEqual(agy({}),[]);
const {collectClaude}=require('./collector.cjs');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const values=claude({rate_limits:{five_hour:{utilization:50,utilization_precise:49.5,resets_at:'2026-12-14T17:29:59.67404+09:00'},seven_day:{utilization:30},seven_day_fable:{utilization:21},model_scoped:[{display_name:'Fable',utilization:22}],seven_day_breakdown:{rows:[]}}});
assert.deepEqual(values.map(r=>r.used),[50,30,22]);
assert.equal(values[0].reset,1797237000000);
assert.equal(values[2].label,'Fable · 7d');
console.log('Provider parsers passed');

async function testClaudeRetry(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'drake-retry-'));
 const config={claude:'test-cli',claudeData:path.join(dir,'snap.json')};
 const settings=path.join(dir,'.claude.json'),now=Math.floor(Date.now()/1000)*1000;
 const recent=now-30000,old=now-300000;
 function status(time){
  fs.writeFileSync(config.claudeData,JSON.stringify({rate_limits:{five_hour:{used_percentage:43},seven_day:{used_percentage:37}}}));
  fs.utimesSync(config.claudeData,time/1000,time/1000);
 }
 const utilization={limits:[
  {kind:'session',percent:0,resets_at:new Date(now+3600000).toISOString()},
  {kind:'weekly_all',percent:35},
  {kind:'weekly_scoped',percent:23,scope:{model:{display_name:'Fable'}}}
 ]};
 function cache(time,data=utilization,accountUuid='private-account'){
  fs.writeFileSync(settings,JSON.stringify({oauthAccount:{accountUuid:'private-account'},private:'secret',
   cachedUsageUtilization:{accountUuid,fetchedAtMs:time,utilization:data}}));
 }
 const zero={rows:claude({rate_limits:{five_hour:{utilization:0,resets_at:null}}}),source:'direct',time:1};
 assert.deepEqual(zero.rows,[{label:'5h',used:0,reset:null}]);
 assert.deepEqual(claude({rate_limits:{five_hour:null,seven_day:{utilization:31}}}).map(r=>r.label),['7d']);
 async function simulate(failures,last){
  const calls=[];
  const result=await collectClaude(config,last,async (exe,timeout)=>{
   assert.equal(exe,config.claude);
   assert.ok(timeout>0&&timeout<=15000);
   calls.push('query');
   if(failures-- > 0)throw Error('Claude usage unavailable');
   return zero;
  },async ms=>calls.push(ms));
  return {calls,result};
 }
 try{
  assert.deepEqual(await simulate(0),{calls:['query'],result:zero});
  assert.deepEqual(await simulate(1),{calls:['query',2000,'query'],result:zero});
  const empty=await simulate(2);
  assert.deepEqual(empty.calls,['query',2000,'query']);
  assert.equal(empty.result.error,true);
  assert.equal(empty.result.rows,undefined);
  status(recent);
  const snap=await simulate(2);
  assert.deepEqual(snap.calls,[]);
  assert.equal(snap.result.source,'statusline');
  assert.equal(snap.result.error,undefined);
  assert.equal(snap.result.rows[0].used,43);
  cache(recent+10000);
  const local=await simulate(2);
  assert.deepEqual(local.calls,[]);
  assert.deepEqual(local.result,{time:recent+10000,source:'claude-cache',rows:[
   {label:'5h',used:0,reset:now+3600000},{label:'7d',used:35,reset:null},{label:'Fable · 7d',used:23,reset:null}
  ]});
  cache(recent-10000);
  const mixed=await simulate(2);
  assert.deepEqual(mixed.calls,[]);
  assert.equal(mixed.result.source,'statusline');
  assert.deepEqual(mixed.result.rows.map(r=>r.used),[43,37,23]);
  status(old-60000);
  cache(old);
  const stale=await simulate(2);
  assert.deepEqual(stale.calls,['query',2000,'query']);
  assert.equal(stale.result.source,'claude-cache');
  assert.equal(stale.result.time,old);
  assert.equal(stale.result.error,true);
  const cached=await simulate(2,{...zero,time:recent});
  assert.equal(cached.result.source,'cache');
  assert.equal(cached.result.error,true);
  assert.equal(cached.result.rows[0].used,0);
  cache(recent,utilization,'other-account');
  const mismatch=await simulate(2);
  assert.equal(mismatch.result.source,'statusline');
  assert.equal(mismatch.result.error,true);
  fs.writeFileSync(config.claudeData,'{');
  assert.equal((await simulate(2)).result.rows,undefined);
  cache(now+60000);
  assert.deepEqual((await simulate(0)).calls,['query']);
  cache(recent,{five_hour:{utilization:34,resets_at:(now-60000)/1000},seven_day:{utilization:48}});
  assert.deepEqual((await simulate(0)).calls,['query']);
  cache(recent,{limits:utilization.limits.slice(2)});
  assert.deepEqual((await simulate(0)).calls,['query']);
  fs.writeFileSync(settings,'{');
  let attempts=0;
  const refreshed=await collectClaude(config,null,async()=>{attempts++;throw Error()},async()=>cache(recent));
  assert.equal(attempts,1);
  assert.equal(refreshed.source,'claude-cache');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
 console.log('Claude freshness, source selection, account matching, retries, fallback and zero usage passed');
}
testClaudeRetry().then(require('./test-cli.cjs')).then(()=>{
 if(process.argv.includes('--herdr'))require('./test-herdr.cjs');
}).catch(e=>{console.error(e);process.exitCode=1});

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
const {fallback,collectClaude}=require('./collector.cjs');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const values=claude({rate_limits:{five_hour:{utilization:50,utilization_precise:49.5,resets_at:'2026-12-14T17:29:59.67404+09:00'},seven_day:{utilization:30},seven_day_fable:{utilization:21},model_scoped:[{display_name:'Fable',utilization:22}],seven_day_breakdown:{rows:[]}}});
assert.deepEqual(values.map(r=>r.used),[50,30,22]);
assert.equal(values[0].reset,1797237000000);
assert.equal(values[2].label,'Fable · 7d');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'drake-test-')),snap=path.join(dir,'snap.json');
try{
 assert.equal(fallback(snap,{}).error,true);
 fs.writeFileSync(snap,JSON.stringify({rate_limits:{five_hour:{used_percentage:43}}}));
 assert.equal(fallback(snap,{}).source,'statusline');
 assert.equal(fallback(snap,{time:Date.now()+10000,rows:values}).rows[0].used,50);
}finally{fs.rmSync(dir,{recursive:true,force:true})}
console.log('20 assertions passed');

async function testClaudeRetry(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'drake-retry-'));
 const config={claude:'test-cli',claudeData:path.join(dir,'snap.json')};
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
  fs.writeFileSync(config.claudeData,JSON.stringify({rate_limits:{five_hour:{used_percentage:43}}}));
  const snap=await simulate(2,zero);
  assert.equal(snap.result.source,'statusline');
  assert.equal(snap.result.rows[0].used,43);
  const cached=await simulate(2,{...zero,time:Date.now()+10000});
  assert.equal(cached.result.source,'cache');
  assert.equal(cached.result.error,true);
  assert.equal(cached.result.rows[0].used,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
 console.log('Claude retry, fallback, empty history and zero usage passed');
}
testClaudeRetry().then(require('./test-cli.cjs')).then(()=>{
 if(process.argv.includes('--herdr'))require('./test-herdr.cjs');
}).catch(e=>{console.error(e);process.exitCode=1});

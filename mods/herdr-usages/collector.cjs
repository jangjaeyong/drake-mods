'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const home=require('node:os').homedir(),claudeMaxAge=5*60*1000;
const dir=__dirname, cfg=()=>JSON.parse(fs.readFileSync(path.join(dir,'paths.json'),'utf8'));
// Only non-interactive usage queries run here. Never launch a shell or a PTY.
const background={cwd:dir,windowsHide:true,shell:false};
function row(label,p,reset){
 if(typeof p!=='number'||!Number.isFinite(p)||p<0||p>100)return null;
 const ms=typeof reset==='number'?reset*1000:Date.parse(reset);
 return {label:String(label).replace(/[\r\n]/g,' ').slice(0,80),used:Math.round(p*100)/100,reset:ms>0?ms:null};
}
function claude(data){
 const limits=data?.rate_limits||{}, windows=new Map();
 function add(label,v){
  const x=row(label,v?.utilization??v?.used_percentage??v?.percent??v?.utilization_precise??v?.percent_precise,v?.resets_at);
  if(!x)return;
  if(x.reset)x.reset=Math.round(x.reset/1000)*1000;
  windows.set(label.toLowerCase(),x);
 }
 for(const v of Array.isArray(limits.limits)?limits.limits:[]){
  if(v?.kind==='session')add('5h',v);
  if(v?.kind==='weekly_all')add('7d',v);
  const model=v?.scope?.model?.display_name;
  if(v?.kind==='weekly_scoped'&&typeof model==='string'&&model.trim())add(model.trim()+' · 7d',v);
 }
 add('5h',limits.five_hour);
 add('7d',limits.seven_day);
 for(const m of ['Fable','Opus','Sonnet'])add(m+' · 7d',limits['seven_day_'+m.toLowerCase()]);
 for(const v of Array.isArray(limits.model_scoped)?limits.model_scoped:[]){
  if(v?.display_name)add(v.display_name+' · 7d',v);
 }
 return [...windows.values()];
}
function directClaude(exe,timeout=15000){
 return new Promise((resolve,reject)=>{
  const id='herdr-usage';
  const args=['-p','--safe-mode','--input-format','stream-json','--output-format','stream-json','--verbose','--no-session-persistence'];
  const env={...process.env,CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1'};
  delete env.CLAUDECODE;
  const child=cp.execFile(exe,args,{...background,env,timeout,killSignal:'SIGKILL',maxBuffer:2097152},(err,out)=>{
   for(const line of out.split('\n')){
    let msg;try{msg=JSON.parse(line)}catch{continue}
    const r=msg?.response;
    if(msg?.type!=='control_response'||r?.request_id!==id||r.subtype!=='success')continue;
    const rows=claude(r.response);
    if(rows.some(sharedLimit))return resolve({rows,time:Date.now(),source:'direct'});
   }
   reject(Error('Claude usage unavailable'));
  });
  child.stdin.on('error',()=>{});
  child.stdin.end(JSON.stringify({type:'control_request',request_id:id,request:{subtype:'get_usage'}})+'\n');
 });
}
const sharedLimit=r=>r.label==='5h'||r.label==='7d';
function localClaude(file){
 if(!file)return [];
 const folder=path.dirname(file);
 const settings=path.join(path.relative(path.join(home,'.claude'),folder)?folder:home,'.claude.json');
 const snapshots=[];
 function add(source,time,rows){
  if(Number.isFinite(time)&&time>0&&time<=Date.now()&&rows.some(sharedLimit))
   snapshots.push({source,time,rows});
 }
 try{
  // Only normalized quota rows leave this function. Never copy Claude settings into usage.json.
  const {cachedUsageUtilization:cache,oauthAccount}=JSON.parse(fs.readFileSync(settings,'utf8'));
  if(cache?.accountUuid&&cache.accountUuid===oauthAccount?.accountUuid)
   add('claude-cache',cache.fetchedAtMs,claude({rate_limits:cache.utilization}));
 }catch{}
 try{
  // The status line atomically replaces this file. Read data and mtime from the same version.
  const fd=fs.openSync(file,'r');
  try{
   const time=Math.floor(fs.fstatSync(fd).mtimeMs);
   add('statusline',time,claude(JSON.parse(fs.readFileSync(fd,'utf8'))));
  }finally{fs.closeSync(fd)}
 }catch{}
 return snapshots.sort((a,b)=>b.time-a.time);
}
function freshClaude(snapshots){
 const now=Date.now(),active=r=>!r.reset||r.reset>now;
 const fresh=snapshots.filter(s=>now-s.time<claudeMaxAge&&s.rows.every(r=>!sharedLimit(r)||active(r)));
 if(!fresh.length)return;
 // A newer status line can omit model-specific weekly limits. Keep those while fresh.
 const rows=new Map();
 for(const s of fresh)for(const r of s.rows){
  const key=r.label.toLowerCase();
  if(active(r)&&!rows.has(key))rows.set(key,r);
 }
 const order=r=>r.label==='5h'?0:r.label==='7d'?1:2;
 return {...fresh[0],rows:[...rows.values()].sort((a,b)=>order(a)-order(b))};
}
function fallback(snapshots,last){
 const previous=last?.rows?.length&&last.time>0&&last.time<=Date.now()?last:null;
 const best=snapshots[0];
 if(best&&(!previous||best.time>previous.time))return {...best,error:true};
 return {...previous,source:'cache',error:true};
}
async function collectClaude(c,last,query=directClaude,wait=delay){
 // Leave two seconds of the panel's 24s timeout for startup and saving the result.
 const deadline=performance.now()+22000;
 for(let attempt=0;attempt<2;attempt++){
  if(attempt)await wait(2000);
  const local=freshClaude(localClaude(c.claudeData));
  if(local)return local;
  const remaining=Math.floor(deadline-performance.now());
  if(remaining<=0)break;
  try{return await query(c.claude,Math.min(15000,remaining))}catch{}
 }
 const snapshots=localClaude(c.claudeData);
 return freshClaude(snapshots)||fallback(snapshots,last);
}
process.env.PATH=path.dirname(process.execPath)+path.delimiter+(process.env.PATH||'');
function codex(data){
 const limits=data.rateLimitsByLimitId;
 const groups=limits&&Object.keys(limits).length?Object.entries(limits):[['Codex',data.rateLimits]];
 return groups.flatMap(([id,g])=>['primary','secondary'].map(key=>{
  const v=g?.[key],m=v?.windowDurationMins;
  const label=m?(m%1440===0?m/1440+'d':m%60===0?m/60+'h':m+'m'):key;
  return row((g?.limitName||id)+' · '+label,v?.usedPercent,v?.resetsAt);
 })).filter(Boolean);
}
function agy(data){
 const groups=data?.command?.data?.groups??data?.groups??[];
 return Object.entries(groups).flatMap(([key,g])=>Object.entries(g.buckets||{}).map(([k,b])=>{
  const x=b.remaining_fraction??b.remainingFraction;
  return row((g.display_name||g.name||g.id||('Group '+key))+' · '+(b.display_name||b.id||k),typeof x==='number'?(1-x)*100:null,b.reset_time??b.resetTime);
 })).filter(Boolean);
}
function readAgy(exe,timeout=17000){
 // agy may start an independent updater with its own visible Windows console.
 // Opt out for this invocation only, even when the user's shell enables updates.
 const env=process.platform==='win32'
  ? {...process.env,AGY_CLI_DISABLE_AUTO_UPDATE:'true'} : process.env;
 return new Promise((resolve,reject)=>{
  const child=cp.execFile(exe,['usage','--json'],{...background,env,timeout,killSignal:'SIGKILL'},(err,out)=>{
   if(err)return reject(err);
   try{resolve(agy(JSON.parse(out)))}catch(e){reject(e)}
  });
  // This command has no input. Claude and Codex use their own stdin protocols.
  child.stdin?.on('error',()=>{});
  child.stdin?.end();
 });
}
function readCodex(exe,timeout=16000){
 return new Promise((resolve,reject)=>{
  const child=cp.spawn(exe,['app-server','--listen','stdio://'],{...background,stdio:['pipe','pipe','ignore']});
  let buf='',done=false,result,grace;
  // Close only the private stdio server. Wait for its pipes to close before returning.
  const kill=()=>{if(child.pid&&child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL')};
  const stop=value=>{
   if(done)return;
   done=true;
   result=value;
   clearTimeout(timer);
   if(!value)return kill();
   child.stdin.end();
   grace=setTimeout(kill,500);
  };
  const timer=setTimeout(()=>stop(),timeout);
  child.on('error',()=>stop());
  child.once('close',()=>{
   clearTimeout(timer);clearTimeout(grace);
   if(result)resolve(result);else reject(Error('codex'));
  });
  child.stdin.on('error',()=>stop());
  const send=x=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',...x})+'\n');
  child.stdout.setEncoding('utf8').on('data',chunk=>{
   buf+=chunk;if(buf.length>4000000)return stop();
   const lines=buf.split('\n');buf=lines.pop();
   for(const line of lines){
    let msg;try{msg=JSON.parse(line)}catch{continue}
    if(msg.id===1&&msg.result){send({method:'initialized'});send({id:2,method:'account/rateLimits/read'})}
    if(msg.id===2)return stop(msg.result);
    if(msg.id===1&&msg.error)return stop();
   }
  });
  send({id:1,method:'initialize',params:{clientInfo:{name:'herdr_usages',version:'1.2.0'}}});
 });
}
async function collect(){
 const c=cfg(), cache=path.join(dir,'usage.json');
 let last={};try{last=JSON.parse(fs.readFileSync(cache,'utf8'))}catch{}
 const result={};
 await Promise.all(['Claude','Codex','Antigravity'].map(async name=>{
  try{
   let rows,time=Date.now(),model='';
   if(name==='Claude'){
    result.Claude=await collectClaude(c,last.Claude);
    return;
   }else if(name==='Codex')rows=codex(await readCodex(c.codex));
   else rows=await readAgy(c.agy);
   if(!rows.length)throw Error();
   result[name]={rows,time,model};
  }catch{result[name]={...last[name],error:true}}
 }));
 const tmp=cache+'.'+process.pid;
 fs.writeFileSync(tmp,JSON.stringify(result));fs.renameSync(tmp,cache);
 console.log(JSON.stringify(result));
}
if(require.main===module)collect().catch(()=>process.exitCode=1);
module.exports={claude,codex,agy,directClaude,collectClaude,readAgy,readCodex};

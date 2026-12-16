'use strict';
// Runs inside an agent's own shell. Keep the Core caller identity intact.
// No background daemon, project files or shell interpolation.
const {spawnSync,spawn}=require('node:child_process');
const {homedir}=require('node:os');
const {join,resolve}=require('node:path');
const fs=require('node:fs');
const win=process.platform==='win32';
function corePath() {
  const home=homedir();
  const dirs=win?[join(process.env.LOCALAPPDATA||join(home,'AppData','Local'),'Programs','core')]:
    [join(home,'.local','bin'),'/opt/homebrew/bin','/usr/local/bin','/usr/bin'];
  return process.env.HERDR_CORE_EXE || dirs.flatMap(d=>(win?['herdr-core.exe']:['hc','herdr-core']).map(n=>join(d,n)))
    .find(f=>fs.existsSync(f)) || (win?'herdr-core.exe':'hc');
}
function core(...args) {
  const r=spawnSync(corePath(),[...args,'--json'],{windowsHide:true,shell:false,encoding:'utf8',
    timeout:args[0]==='wait'?195000:75000,maxBuffer:4*1024*1024});
  if(r.error)throw r.error;
  if(r.status!==0)throw Error(r.stderr.trim()||'hc failed');
  return JSON.parse(r.stdout);
}
function check(ok,msg) { if(!ok)throw Error(msg); }
function pathKey(p) { return win?resolve(p).toLowerCase():resolve(p); }
function roster(me,team) {
  const l=me.labels;
  check(me.state==='live' && l?.['herdr.tab'] && l['herdr.space'] && l['drake.ping']===team,'팀 PING이 만료됐습니다. Team에서 다시 연결하세요.');
  const rows=String(l['drake.members']).split(',').map(part=>{
    const m=/^(orchestrator|worker|reviewer|scout):(t[a-z0-9]+):(claude|codex|antigravity)$/.exec(part);
    check(m,'잘못된 팀 주소입니다.');
    return {role:m[1],address:m[2],ai:m[3]};
  });
  check(['address','role'].every(k=>new Set(rows.map(r=>r[k])).size===rows.length),'팀 주소 중복');
  const self=rows.find(r=>r.address===me.address && r.role===l['drake.role']);
  check(self,'이 세션에 배정된 역할이 없습니다.');
  return {rows,self};
}
function peer(me,row,t) {
  const a=me.labels,b=t.labels;
  // Core's cwd is the launch directory. A shell may have changed folders since.
  const own=me.foreground?.cwd||me.cwd, other=t.foreground?.cwd||t.cwd;
  check(t.address===row.address && t.state==='live' && own && other && pathKey(other)===pathKey(own)
    && ['herdr.tab','herdr.space','drake.ping','drake.members'].every(k=>a[k]===b?.[k])
    && b['drake.role']===row.role,'패널, 폴더 또는 팀 변경 · '+row.role);
  const app=t.status?.app;
  check(app===row.ai || (row.ai==='claude' && app==='claude-code') ||
    (row.ai==='antigravity' && app==='agy'),'AI가 일치하지 않거나 준비 중입니다 · '+row.role);
  return t;
}
// Only inspect the bottom Codex composer, never an echoed message in history.
function composer(hc,address,exact=false) {
  const {text,how,complete}=hc('read',address,'--lines','0');
  if(!complete || how!=='screen')return [];
  const lines=text.trimEnd().split(/\r?\n/);
  if(exact){
    // Codex 0.177 can draw the composer with background colors only. Core's
    // text snapshot then has blank padding instead of box-drawing rules.
    // Keep this shape separate from the Enter recovery path.
    const i=lines.findLastIndex(line=>/^› /.test(line));
    if(i>0 && !lines[i-1].trim()){
      const footer=lines.findLastIndex((line,n)=>n>i+1 && lines[n-1]==='' &&
        /^  \S.*(?: · | for shortcuts\b)/.test(line));
      if(footer>i && lines.length-footer<=2)
        return [lines[i].slice(2),...lines.slice(i+1,footer-1)];
    }
  }
  const rules=lines.map((line,i)=>/^\s*─{6,}\s*$/.test(line)?i:-1).filter(i=>i>=0);
  if(rules.length<2 || lines.length-rules.at(-1)>5)return [];
  if(exact && lines.slice(rules.at(-1)+1).some(line=>/^\s*› /.test(line)))return [];
  const draft=lines.slice(rules.at(-2)+1,rules.at(-1));
  if(!/^\s*› /.test(draft[0]||''))return [];
  draft[0]=draft[0].replace(/^\s*› /,'');
  return exact?draft:draft.map(line=>line.trim()).filter(Boolean);
}
// A late OSC 10/11 reply may lose its ESC bytes in the Codex composer.
// Never clear a mixed draft, never press Enter, never touch an approval prompt.
const oscPair=/^\]10;rgb:[\da-f]{4}\/[\da-f]{4}\/[\da-f]{4}\\\]11;rgb:[\da-f]{4}\/[\da-f]{4}\/[\da-f]{4}\\$/i;
function cleanColorReply(hc,me,row,t,joining=false) {
  if(row.ai!=='codex')return;
  const allowed=state=>['idle','done'].includes(state) || (joining && state==='working');
  if(!allowed(t.status.state))return;
  const value=()=>composer(hc,row.address,true);
  const raw=value().join('\n');
  if(!/\]1[01];rgb:/i.test(raw))return;
  const stop='Codex 입력란에 색상 응답이 있습니다. 입력란을 확인하세요. 전송 안 함';
  check(oscPair.test(raw),stop);
  const now=peer(me,row,hc('get',row.address));
  check(now.labels['drake.pong']===me.labels['drake.ping'] && now.created_ms===t.created_ms &&
    Number.isInteger(t.turn) && now.turn===t.turn && allowed(now.status.state) && value().join('\n')===raw,stop);
  hc('keys',row.address,'ctrl+u');
  // A failed cleanup cannot be followed by an automatic submit.
  const after=value();
  check(after.length===1 && !/\]1[01];rgb:/i.test(after[0]),stop);
  return true;
}
function sameDraft(lines,me,message) {
  if(!lines.length)return false;
  const sender=[me.address,me.name].filter(Boolean).join(' ');
  // Soft wrapping may replace a space or break inside a long word.
  return [message,'<hc from="'+sender+'">'+message+'</hc>'].some(expected=>{
    for(const line of lines){
      if(!expected.startsWith(line))return false;
      expected=expected.slice(line.length).trimStart();
    }
    return !expected;
  });
}
function sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms); }
function recoverEnter(hc,me,row,before,message,result,pause) {
  const target=()=>{
    const t=peer(me,row,hc('get',row.address));
    check(t.labels['drake.pong']===me.labels['drake.ping'] && t.created_ms===before.created_ms,
      '워커 연결 변경 · Enter 중단');
    return t;
  };
  const unchanged=t=>t.turn===before.turn && t.status_ms===before.status_ms &&
    t.status.state===before.status.state && ['idle','done'].includes(t.status.state);
  const started=t=>t.turn>before.turn || t.status.state==='working';
  pause(800);
  const current=target();
  if(started(current))return {started:true};
  if(!Number.isInteger(before.turn) || result.turn!==before.turn || !unchanged(current) ||
    !sameDraft(composer(hc,row.address),me,message) || !unchanged(target()))return result;
  hc('keys',row.address,'enter');
  pause(1500);
  return {started:started(target()),enterRetried:true};
}
const validID=id=>typeof id==='string' && /^[a-zA-Z0-9가-힣._-]{1,48}$/.test(id);
// Keep a bounded outbox on each sender. A blocked CLI must never receive keys.
function reports(t,team) {
  const raw=t.labels['drake.reports'];
  if(!raw)return [];
  const box=JSON.parse(raw);
  if(box.team!==team || box.address!==t.address || box.role!==t.labels['drake.role'])return [];
  return box.items;
}
function storeReport(hc,me,self,team,item) {
  const items=reports(me,team);
  if(items.some(old=>old.id===item.id && old.kind===item.kind &&
    old.summary===item.summary && old.detail===item.detail))return false;
  const box={team,address:me.address,role:self.role,items:[item,...items.slice(0,3)]};
  const raw=JSON.stringify(box);
  const saved=peer(me,self,hc('label',me.address,'drake.reports='+raw));
  check(saved.labels['drake.pong']===team && saved.labels['drake.reports']===raw,'보고 보관 실패');
  return true;
}
// A normal hc wait also wakes on messages to the caller. Observe only the
// requested terminal so unrelated reports never finish this wait.
function queryReports(hc,me,row,target,team,op,args,watch) {
  check(!args.length || (args.length===1 && validID(args[0])),'작업 ID 확인');
  const id=args[0];
  const initial=reports(target,team)[0]?.at;
  function inspect(t,timeout=false) {
    peer(me,row,t);
    check(t.created_ms===target.created_ms && t.labels['drake.pong']===team,'대상 세션 변경');
    const state=t.status.state;
    const found=reports(t,team).filter(r=>!id || r.id===id);
    const result={role:row.role,address:row.address,state};
    if(op==='reports'){
      const pending=!!id && !found.length && state==='working';
      if(pending && !timeout)return;
      return {...result,reports:found,pending};
    }
    // Without an ID, a report left from a previous assignment is not a match.
    const report=found[0];
    if(report && (id || report.at!==initial))return {...result,reason:'report',report};
    if(state!=='working')return {...result,reason:state};
    if(timeout)return {...result,reason:'timeout'};
  }
  const ready=inspect(target);
  if(ready)return ready;
  return watch(row.address,op==='wait'?180000:4000,timeout=>{
    const caller=hc('get',me.address);
    check(caller.state==='live' && caller.created_ms===me.created_ms &&
      caller.labels?.['drake.pong']===team && caller.labels['drake.role']==='orchestrator',
      '오케스트레이터 연결 변경');
    const current=peer(caller,row,hc('get',row.address));
    return inspect(current,timeout);
  });
}
function run(hc,address,[team,op,...args],pause=sleep,watch=watchTerminal) {
  check(/^t[a-z0-9]+$/.test(address||'') && /^dt[a-z0-9]{8,40}$/.test(team||''),'Herdr 팀 터미널에서 실행하세요.');
  const me=hc('get',address);
  check(me.address===address,'호출 주소 불일치');
  const {rows,self}=roster(me,team);
  peer(me,self,me);
  const lead=self.role==='orchestrator';
  if(op==='join'||op==='status') {
    let color;
    if(op==='join') {
      check(args[0]===self.role,'현재 세션의 지정 역할이 아닙니다.');
      // Echo the per-launch challenge over Core, without typing into a busy TUI.
      const ack=hc('label',address,'drake.pong='+team);
      check(ack.labels?.['drake.ping']===team && ack.labels['drake.pong']===team,'PONG 확인 실패');
      if(self.ai==='codex'){
        try { if(cleanColorReply(hc,me,self,peer(me,self,ack),true))color='cleared'; }
        catch { color='입력란 확인 필요 · 직접 작성한 내용은 보존하세요.'; }
      }
    }
    return {team,role:self.role,address,color,members:rows.map(row=>{
      try {
        const t=peer(me,row,hc('get',row.address));
        const pong=t.labels['drake.pong']===team;
        const latest=lead && pong && reports(t,team)[0];
        return {...row,state:t.status.state,pong,...(latest?{latestReport:latest.id,reportKind:latest.kind}:{})};
      } catch { return {...row,pong:false,state:'unavailable'}; }
    }),commands:lead?'status | task ROLE ID "지시" | wait ROLE [ID] | reports ROLE [ID] | read ROLE [0-1000]':
      'status | report ID 완료|질문|막힘|실패 "한 줄 요약" ["상세 근거"]'};
  }
  check(me.labels['drake.pong']===team,'먼저 join으로 PING을 확인하세요.');
  check(lead?['task','wait','read','reports'].includes(op):op==='report','오케스트레이터만 지시하며, 팀원은 오케스트레이터에게만 보고합니다.');
  const role=lead?args.shift():'orchestrator';
  const row=rows.find(r=>r.role===role && r.address!==address);
  check(row,'해당 역할이 현재 팀에 없습니다.');
  const target=peer(me,row,hc('get',row.address));
  check(target.labels['drake.pong']===team,'상대 PONG 미확인');
  if(op==='wait'||op==='reports')return queryReports(hc,me,row,target,team,op,args,watch);
  if(op==='read'){
    const lines=args[0]??'120';
    check(args.length<=1 && /^(?:\d{1,3}|1000)$/.test(lines),'이력 줄 수는 0~1000입니다.');
    const latest=reports(target,team)[0];
    const screen=hc('read',row.address,'--lines',lines);
    return (latest?'[최근 보관 보고] '+JSON.stringify(latest)+'\n':'')+
      (screen.complete===false?'[화면 일부만 조회됨]\n':'')+screen.text;
  }
  const id=args.shift(),kind=lead?'지시':args.shift();
  check(validID(id) && (lead||['완료','질문','막힘','실패'].includes(kind)),'작업 ID 또는 보고 상태 확인');
  const message='['+team+']['+id+']['+self.role+' '+address+']['+kind+'] '+args[0];
  check((args.length===1 || (!lead && args.length===2)) && args[0].trim() && message.length<=300 && !/[\x00-\x1f\x7f]/.test(message),'작업 메시지는 머리말 포함 300자 이내 한 줄로 보내세요.');
  const receipt={target:row.address,role,id};
  if(!lead){
    const detail=args[1]||'';
    check(detail.length<=1200 && !/[\x00-\x1f\x7f]/.test(detail),'상세 근거는 한 줄 1200자 이내입니다.');
    const item={id,kind,summary:args[0],detail,at:Date.now()};
    if(!storeReport(hc,me,self,team,item))
      return {...receipt,stored:true,notification:'duplicate'};
  }
  const codexTask=op==='task' && row.ai==='codex';
  if(codexTask){
    check(['idle','done'].includes(target.status.state),'대상 작업 또는 승인 진행 중 · 전송 안 함');
    cleanColorReply(hc,me,row,target);
  }
  const before=peer(me,row,hc('get',row.address));
  check(before.labels['drake.pong']===team,'상대 PONG 미확인');
  const state=before.status.state;
  // Allow reports during a turn, never assign work to a busy teammate.
  if(!lead && !['idle','done','working'].includes(state))
    return {...receipt,stored:true,notification:'deferred',state};
  check(!lead || ['idle','done'].includes(state),'대상 작업 또는 승인 진행 중 · 전송 안 함');
  // Core 0.1.23 has no --if done, and rejects done with --if idle.
  let result;
  try {
    result=hc('send',...(state==='done'?[]:['--if',state]),row.address,message);
  } catch(error) {
    if(lead)throw error;
    return {...receipt,stored:true,notification:'unconfirmed',reason:error.message};
  }
  if(!lead)return {...receipt,stored:true,started:result.started===true,
    notification:result.started===true?'started':'unconfirmed'};
  if(codexTask && result.started===false)
    result=recoverEnter(hc,me,row,before,message,result,pause);
  check(result.started===true,'전송 시작 미확인 · 재전송이나 추가 Enter 없이 대상 상태를 확인하세요.');
  return {...receipt,started:true,enterRetried:!!result.enterRetried};
}

// Core sends an initial snapshot, then changes. Re-read on each signal to
// avoid parsing partial JSON chunks or missing a change during subscription.
function watchTerminal(address,ms,checkState) {
  return new Promise((ok,fail)=>{
    const child=spawn(corePath(),['events','--terminal',address,'--json'],{windowsHide:true,shell:false,stdio:['ignore','pipe','ignore']});
    let done=false;
    const timer=setTimeout(()=>inspect(true),ms);
    function finish(error,value) {
      if(done)return;
      done=true;clearTimeout(timer);child.kill();
      if(error)fail(error);else ok(value);
    }
    function inspect(timeout=false) {
      if(done)return;
      try {
        const value=checkState(timeout);
        if(value!==undefined)finish(null,value);
        else if(timeout)finish(Error('팀 등록 대기 시간 초과 · Team에서 다시 연결하세요.'));
      }
      catch(e){finish(e);}
    }
    child.once('error',finish);
    child.once('close',()=>finish(Error('Core 연결이 종료되었습니다.')));
    child.stdout.on('data',()=>inspect());
  });
}
async function main(){
  const address=process.env.HC_TERMINAL_ID,args=process.argv.slice(2);
  if(args[1]==='join' && /^t[a-z0-9]+$/.test(address||'')){
    const registered=()=>core('get',address).labels?.['drake.ping']===args[0]?true:undefined;
    if(!registered())await watchTerminal(address,25000,registered);
  }
  console.log(JSON.stringify(await run(core,address,args)));
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={run,corePath};

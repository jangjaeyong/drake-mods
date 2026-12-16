// Portable definitions contain no terminal IDs, paths or launch commands.
export const roles = {
  orchestrator: {name:"오케스트레이터", color:"#8e9ff8", ai:"claude",
    rule:"목표와 완료 조건을 정리하고 작업 범위를 나눠 조율하세요. 결과와 검증 근거를 종합해 사용자에게 보고하세요."},
  worker: {name:"워커", color:"#41b59c", ai:"codex",
    rule:"배정받은 범위만 구현하고 테스트하세요. 변경 파일, 실행한 테스트와 남은 문제를 보고하세요."},
  reviewer: {name:"리뷰어", color:"#e1a452", ai:"claude",
    rule:"코드를 수정하지 말고 변경점의 버그, 회귀 가능성, 테스트 누락을 검토하세요. 심각도와 파일·줄 근거를 제시하세요."},
  scout: {name:"스카우터", color:"#ba8ee6", ai:"antigravity",
    rule:"파일을 수정하지 말고 관련 코드, 문서와 의존성을 조사하세요. 확인한 사실과 추정을 구분해 근거와 함께 요약하세요."}
};
export const providers={claude:"Claude",codex:"Codex",antigravity:"Antigravity"};
export const defaults=()=>Object.entries(roles).map(([role,r])=>({role,ai:r.ai,model:"",note:"",enabled:true}));
export function prompt(slot) {
  return ["이 세션의 팀 역할은 "+roles[slot.role].name+"입니다.",roles[slot.role].rule,
    "현재 프로젝트의 지침을 따르고 다른 사람의 작업을 보존하세요. 명시적 요청 없이 커밋·푸시하거나 다른 세션을 실행하지 마세요.",
    slot.note,"지금은 역할만 확인하고 다음 작업 지시를 기다리세요."].filter(Boolean).join(" ");
}
export function preset(data) {
  const rows=data?.slots;
  if(data?.version!==1 || !Array.isArray(rows) || rows.length!==4)
    throw Error("Team 프리셋 형식을 확인하세요.");
  return defaults().map(({role})=>{
    const s=rows.find(r=>r?.role===role);
    if(!s || !Object.keys(providers).includes(s.ai) || typeof s.enabled!=="boolean" ||
      typeof s.model!=="string" || !/^(?:[a-zA-Z0-9][a-zA-Z0-9._:/+-]{0,99})?$/.test(s.model) ||
      typeof s.note!=="string" || s.note.length>500 || /[\x00-\x1f]/.test(s.note))
      throw Error(roles[role].name+" 설정을 확인하세요. 모델 ID 최대 100자, 지침 한 줄 최대 500자");
    return {role,ai:s.ai,enabled:s.enabled,model:s.model,note:s.note};
  });
}
export function serialize(slots) {
  return JSON.stringify({version:1,slots:preset({version:1,slots})},null,2);
}
export function context(spaces,panes) {
  const space=spaces.find(s=>s.active);
  const tab=space?.tabs.find(t=>t.active);
  const list=tab?panes.filter(p=>p.tab===tab.id && p.terminal):[];
  const folder=(list.find(p=>p.focused)||list[0])?.cwd || space?.folder;
  return {space,tab,list,folder};
}
export function detect(p) {
  const key=p?.program?.key;
  return key==="agy"?"antigravity":Object.keys(providers).includes(key)?key:null;
}
export function identity(p) {
  return JSON.stringify([p.tab,p.pane,p.terminal,p.cwd]);
}
export function assign(bindings,slot,p) {
  const key=identity(p);
  for(const role of Object.keys(bindings)) if(bindings[role]===key) delete bindings[role];
  if(slot) {
    bindings[slot.role]=key;
    slot.enabled=true;
    const ai=detect(p);
    if(ai && slot.ai!==ai) { slot.ai=ai; slot.model=""; }
  }
}
// Only fill unambiguous vacancies. A name like "worker-reviewer" is ambiguous.
export function matchNames(bindings,slots,list,folder) {
  const choices={};
  for(const p of list) {
    if(!p.name || p.cwd!==folder || Object.values(bindings).includes(identity(p))) continue;
    const words=p.name.toLowerCase().split(/[^a-z가-힣]+/);
    const matches=Object.keys(roles).filter(k=>words.includes(k)||words.includes(roles[k].name)||
      (k==="orchestrator"&&words.includes("orch")));
    if(matches.length===1) (choices[matches[0]]??=[]).push(p);
  }
  let count=0;
  for(const s of slots) {
    const hits=choices[s.role];
    if(!s.enabled || hits?.length!==1 || list.some(p=>identity(p)===bindings[s.role])) continue;
    assign(bindings,s,hits[0]);
    count++;
  }
  return count;
}
export function sendable(slot,p) {
  return !!p && p.program?.agent && p.status==="idle" && slot.enabled && detect(p)===slot.ai;
}
export function argv(slot,known) {
  const agent=known.find(a=>a.installed && (a.key===slot.ai || (slot.ai==="antigravity"&&a.key==="agy")));
  if(!agent?.run?.length) throw Error(providers[slot.ai]+" CLI를 Herdr에서 찾지 못했습니다. AI 선택 또는 설치 상태를 확인하세요.");
  const args=[...agent.run];
  if(slot.ai==="codex"&&!args.includes("--no-daemon")) args.push("--no-daemon");
  if(slot.model) args.push("--model",slot.model);
  if(slot.ai==="antigravity") args.push("--prompt-interactive");
  return [...args,prompt(slot)];
}

// The app returns a tab ID for tab.new and a pane ID for pane.split.
// Resolve the new tab's pane by terminal address, never by current focus.
export async function launch(call,ctx,slots,known,anchor) {
  const jobs=slots.map(s=>({s,args:argv(s,known)})); // preflight before creating anything
  if(!jobs.length || !ctx.folder || !ctx.space) throw Error("프로젝트 터미널과 역할을 선택하세요.");
  const created=[];
  const anchors=anchor?[anchor.pane]:[];
  try {
    for(const {s,args} of jobs) {
      const i=anchors.length;
      let result,pane;
      if(!i) {
        result=await call("tab.new",{space:ctx.space.id,folder:ctx.folder,focus:false,name:"Team",argv:args});
        const current=await call("ls");
        const tab=current.spaces.find(x=>x.id===ctx.space.id)?.tabs.find(x=>x.id===result.tab);
        pane=tab?.terminals.find(t=>t.terminal===result.terminal)?.pane;
      } else {
        result=await call("pane.split",{pane:anchors[i===3?1:0],direction:i===1?"right":"down",argv:args});
        pane=result.pane;
      }
      if(!pane || !result.terminal) throw Error("새 패널 주소를 확인할 수 없습니다.");
      anchors.push(pane);
      created.push({role:s.role,pane,terminal:result.terminal,tab:result.tab});
      await call("pane.rename",{pane,name:roles[s.role].name});
    }
  } catch(e) {
    throw Error("구성 중단 · 생성 확인 "+created.length+"개. 열린 패널을 확인하세요. "+e.message);
  }
  return created;
}

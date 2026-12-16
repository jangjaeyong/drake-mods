import {View,div,svg} from "gpui-kit";
import {h_flex,v_flex,Input,InputState} from "gpui-base";
import {checking,theme,spaces,panes,terminals,settings,knownAgents,exec,hc,run,props,closeOverlay,pickFiles,pickFolder,readTextFile,writeTextFile} from "herdr";
import {roles,providers,defaults,prompt,preset,serialize,context,detect,identity,assign,matchNames,sendable,launch,switchAI,efforts,challenge,channel,register,sendRole,teamPrograms} from "./team.js";

const row=()=>h_flex().items_center().min_w(0).gap(7);
const text=(s,c,n=12)=>div().text_size(n).text_color(c).child(String(s));
const fit=e=>e.flex_1().min_w(0).truncate();
const modelNames={"claude-opus-5-5":"Opus 5.5","claude-sonnet-5-5":"Sonnet 5.5","gpt-6.3-astra":"GPT-6.3 Astra","gemini-4-carbon":"Gemini 4 Carbon"};
const modelLabel=s=>(modelNames[s.model]||s.model||"CLI 기본 모델")+" · "+(s.effort||"기본 강도");
const field=state=>Input.new(state).h(30).px(9).border_1().border_color(theme().input).rounded(6)
  .bg(theme().background).text_color(theme().foreground).text_size(12);
const live=()=>context(spaces(),panes());
const states={working:"작업 중",idle:"대기",blocked:"확인 필요",done:"완료"};
const sample={space:{id:"s",name:"Sample"},tab:{id:"b",name:"Team"},folder:"project",
  list:defaults().map((s,i)=>({pane:"p"+i,terminal:"t"+i,tab:"b",cwd:"project",name:roles[s.role].name,
    program:{key:s.ai,name:providers[s.ai],agent:true},status:"idle"}))};

async function call(name,args) {
  const r=await exec(HERDR_EXE,name==="ls"?["ls"]:["do",name,JSON.stringify(args)],{timeout:15000});
  if(r.code!==0) throw Error(r.stderr||r.stdout||name+" 실패");
  if(name==="pane.rename")return;
  return JSON.parse(r.stdout);
}
export default class Team extends View {
  init(_,cx) {
    this.ctx=checking()?sample:live();
    this.selected=0;
    this.local=!this.ctx.space?.machine && !settings().wsl;
    this.known=[];
    this.bindings={};
    this.slots=defaults();
    this.width=960;
    this.model=InputState.new({placeholder:"기본 모델"});
    this.note=InputState.new({placeholder:"추가 지침 (선택 · 한 줄)"});
    if(checking()) return;
    const {space,tab,folder}=this.ctx;
    this.key="team."+JSON.stringify([space?.machine||"",folder]);
    this.link="drake.team."+JSON.stringify([space?.id,tab?.id]);
    try {
      const saved=localStorage.getItem(this.key) || localStorage.getItem("default");
      if(saved) this.slots=preset(JSON.parse(saved));
      const active=JSON.parse(localStorage.getItem(this.link)||"null");
      if(active?.key===this.key && this.ctx.list.some(p=>Object.values(active.bindings||{}).includes(identity(p)))) {
        this.slots=preset(active);
        this.bindings={...active.bindings};
        this.team=active.team;
      }
    } catch { this.error="저장된 설정을 읽을 수 없어 기본 구성을 표시합니다."; }
    this.edit(0);
    this.loading=true;
    cx.spawn(async cx=>{
      try { this.known=teamPrograms(await knownAgents({on:space?.machine}),this.local && AGY_LAUNCHER); }
      catch { this.error="Herdr에서 설치된 AI를 확인하지 못했습니다. 역할 복사는 가능합니다."; }
      this.loading=false;
      cx.notify();
    });
  }
  read() {
    this.slots[this.selected].model=this.model.value().trim();
    this.slots[this.selected].note=this.note.value().trim();
    return preset({version:2,slots:this.slots});
  }
  edit(i) {
    this.selected=i;
    this.model.set_value(this.slots[i].model);
    this.note.set_value(this.slots[i].note);
  }
  remember() {
    const slots=this.read();
    localStorage.setItem(this.link,JSON.stringify({key:this.key,version:2,slots,bindings:this.bindings,team:this.team}));
  }
  restore(slots) {
    this.team=null;
    this.slots=slots;
    this.bindings={};
    this.edit(0);
    this.remember();
  }
  current() {
    if(checking()) return sample;
    const c=live();
    if(!c.tab || c.space.id!==this.ctx.space?.id || c.tab.id!==this.ctx.tab?.id)
      throw Error("선택 탭이 변경됐습니다. Team을 다시 열어 주세요.");
    return {...c,folder:this.ctx.folder};
  }
  task(cx,fn) {
    this.busy=true;
    cx.spawn(async cx=>{
      try { await fn(); }
      catch(e) { this.error=e.message||String(e); }
      finally { this.busy=false; cx.notify(); }
    });
  }
  save(global) {
    const data=serialize(this.read());
    localStorage.setItem(global?"default":this.key,data);
    this.remember();
    this.message=global?"다른 프로젝트의 기본 구성으로 저장했습니다.":"이 폴더에 사용할 구성을 저장했습니다.";
  }
  transfer(cx,writing) {
    const data=writing?serialize(this.read()):null;
    this.task(cx,async()=>{
      if(writing) {
        const dir=await pickFolder({prompt:"Team 프리셋을 저장할 폴더"});
        if(!dir)return;
        await writeTextFile(dir+"/drake-team.json",data,null);
        this.message="drake-team.json 저장 완료 · 사용자 지침도 포함됩니다.";
      } else {
        const files=await pickFiles({prompt:"Team 프리셋 선택"});
        if(!files?.length)return;
        const source=await readTextFile(files[0]);
        this.restore(preset(JSON.parse(source)));
        this.message="구성을 불러왔습니다. 모든 역할의 추가 지침을 검토하고 저장하세요.";
      }
    });
  }
  ask(action,p) {
    const slots=this.read();
    const c=this.current();
    const selected=slots[this.selected];
    const assigned=s=>c.list.find(x=>identity(x)===this.bindings[s.role]);
    const enabled=slots.filter(s=>s.enabled);
    const missing=enabled.filter(s=>!assigned(s));
    const anchor=enabled.map(assigned).find(x=>x?.cwd===c.folder);
    if(action==="add" && (!anchor||!missing.length)) throw Error("현재 폴더에서 한 패널 이상 연결하고 빈 역할을 남겨 주세요.");
    if(action==="add" && enabled.some(s=>assigned(s) && assigned(s).cwd!==c.folder))
      throw Error("다른 폴더의 패널 연결을 해제한 뒤 추가하세요.");
    if(action==="send" && !sendable(selected,p)) throw Error("선택한 AI가 대기 중일 때 전달할 수 있습니다.");
    const jobs=action==="new"||action==="sync"?enabled:action==="add"?missing:[selected];
    if(action==="sync" && enabled.some(s=>!sendable(s,assigned(s))||assigned(s).cwd!==c.folder))
      throw Error("모든 역할을 같은 폴더의 대기 중인 AI에 연결하세요.");
    if(!jobs.length) throw Error("사용할 역할을 선택하세요.");
    const team=this.local && ["new","sync"].includes(action) && jobs.length>1 && jobs.some(s=>s.role==="orchestrator")?challenge():null;
    if(action==="sync"&&!team)throw Error("로컬 팀에 오케스트레이터와 팀원이 필요합니다.");
    this.pending={action,p,anchor,jobs,team};
  }
  confirm(cx,autoApprove=false) {
    const {action,p,anchor,jobs,team}=this.pending;
    this.pending=null;
    const c=this.current();
    const resolve=x=>c.list.find(a=>identity(a)===identity(x));
    if(p && !resolve(p) || action==="add" && (!resolve(anchor)||anchor.cwd!==c.folder))
      throw Error("대상 패널이 바뀌었습니다. 다시 선택하세요.");
    this.remember();
    if(action==="rename") {
      run("pane.rename",{pane:p.pane,name:roles[jobs[0].role].name});
      this.message="패널 이름을 변경했습니다.";
      return;
    }
    if(action==="send") {
      if(!sendable(jobs[0],resolve(p))) throw Error("대기 중인 AI가 아닙니다.");
      this.task(cx,async()=>{
        await sendRole(hc,c,resolve(p),jobs[0],prompt(jobs[0]));
        this.message=p.terminal+"에 역할을 전달했습니다.";
      });
      return;
    }
    const guide=s=>team?channel(s,team,TEAM_BRIDGE):"";
    if(action==="sync") {
      this.task(cx,async()=>{
        const rows=await register(hc,c,jobs,this.bindings,team,true);
        this.team=team;
        this.remember();
        const errors=[];
        await Promise.all(rows.map(async({p,s})=>{
          try {
            const now=this.current();
            const pane=now.list.find(x=>identity(x)===identity(p));
            await sendRole(hc,now,pane,s,prompt(s,guide(s)),team);
          } catch(e) { errors.push(roles[s.role].name+" · "+e.message); }
        }));
        if(errors.length)throw Error(errors.join(" / "));
        this.message="팀 지침 전달 완료 · 각 AI의 PONG 응답을 확인하세요.";
      });
      return;
    }
    this.task(cx,async()=>{
      const made=await launch(call,c,jobs,this.known,action==="add"?anchor:null,guide,autoApprove);
      const tab=made[0].tab||c.tab.id;
      const bindings=action==="add"?{...this.bindings}:{};
      for(const m of made) bindings[m.role]=identity({...m,tab,cwd:c.folder});
      const key="drake.team."+JSON.stringify([c.space.id,tab]);
      localStorage.setItem(key,JSON.stringify({version:2,key:this.key,slots:this.read(),bindings,team}));
      if(action==="new") {
        if(team) {
          try {
            const list=made.map(m=>({...m,cwd:c.folder,tab}));
            await register(hc,{...c,tab:{id:tab},list},jobs,bindings,team);
          } catch(e) {
            run("tab.select",{id:tab});
            throw Error("새 탭 생성됨 · 팀 연결 실패. Team을 다시 열어 팀 연결을 누르세요. "+e.message);
          }
        }
        run("tab.select",{id:tab});
        closeOverlay(props().overlay);
      } else {
        this.bindings=bindings;
        this.team=null;
        this.message=made.length+"개 패널 생성 · 대기 상태에서 팀 연결을 눌러 명단을 갱신하세요.";
      }
    });
  }
  render() {
    const t=theme();
    const button=(id,label,fn,active=false,reason="")=>{
      const b=row().id("team-"+id).flex_none().h(28).px(9).rounded(6).text_size(12).font_medium()
        .bg(active?t.solid:t.raised).text_color(active?t.solid_foreground:t.foreground).child(label);
      if(reason||this.busy)return b.opacity(0.46).tooltip(reason||"실행 중");
      return b.cursor_pointer().hover(e=>e.opacity(0.78)).on_click((_,cx)=>{
        this.message=this.error="";
        try { fn(cx); } catch(e) { this.error=e.message; }
        cx.notify();
      });
    };
    const root=v_flex().size_full().bg(t.background).text_color(t.foreground).min_w(0).min_h(0)
      .on_size_change(({width},cx)=>{const n=Math.round(width/settings().zoom);if(n && this.width!==n){this.width=n;cx.notify();}});
    const narrow=this.width<760;
    const {space,tab,folder}=this.ctx;
    const title=[space?.name,tab?.name,folder].filter(Boolean).join("   /   ");
    root.child(row().px(16).h(48).flex_none().bg(t.chrome)
      .child(svg("mods/drake-team/team.svg").size(17).text_color(t.accent))
      .child(text("Team",t.foreground,16).font_semibold())
      .child(fit(text(title,t.muted)).tooltip(title))
      .child(button("close","닫기",()=>closeOverlay(props().overlay))));
    let c;
    try { c=this.current(); }
    catch(e) { return root.child(text(this.error||e.message,t.blocked).p(18)); }
    const body=v_flex().id("team-content").flex_1().min_h(0).p(16).gap(12).overflow_y_scrollbar();
    const foot=row().flex_none().px(16).h(48).bg(t.chrome);
    const notice=this.error||this.message||(this.busy?"실행 중…":"연결만으로 기존 세션에 메시지를 보내지 않습니다.");
    const status=fit(text(notice,this.error?t.blocked:t.muted)).tooltip(notice);
    if(this.pending) {
      const {action,jobs,p,anchor,team}=this.pending;
      const starting=action==="new"||action==="add";
      const label={sync:"기존 팀에 지침 전송",new:"새 탭에 팀 실행",add:"빈 역할만 새 패널로 실행",send:"현재 AI에 지침 전송",rename:"패널 이름 변경"}[action];
      body.child(text(label,t.foreground,16).font_semibold())
        .child(text(p?[p.name,p.terminal,p.cwd].filter(Boolean).join("  ·  "):[folder,action==="add"&&anchor?.terminal].filter(Boolean).join("  ·  "),t.muted))
        .child(text(action==="rename"?"기존 패널 이름이 교체됩니다.":action==="sync"?"기존 AI 전체에 지침을 제출합니다. 현재 모델은 유지되며 사용량이 발생합니다.":action==="send"?"아래 지침을 기존 대화에 입력하고 제출합니다.":"AI 세션이 시작되어 사용량이 발생할 수 있습니다. 모델과 지침을 확인하세요.",t.blocked));
      if(starting)body.child(text("전체 자동 승인 시 새 패널 모두에서 확인 없이 파일을 변경하고 명령을 실행할 수 있습니다."+
        (jobs.some(s=>s.ai==="codex")?" Codex는 샌드박스도 해제됩니다.":""),t.blocked,13).flex_none());
      if(team)body.child(text("자동 연결 · 각 AI가 로컬 Team 도구로 주소를 확인하고 PONG을 등록합니다.",t.muted));
      else if(starting)body.child(text("역할만 실행합니다. 팀 통신은 로컬에서 오케스트레이터와 팀원이 필요합니다.",t.muted));
      for(const s of jobs) {
        body.child(text(roles[s.role].name+"  ·  "+providers[s.ai]+(action==="send"||action==="rename"?"":action==="sync"?"  /  "+c.list.find(p=>identity(p)===this.bindings[s.role])?.terminal:"  /  "+(s.model||"기본 모델")+"  ·  "+(s.effort||"기본 강도")),roles[s.role].color,14));
        if(action!=="rename")body.child(text(prompt(s,team?channel(s,team,TEAM_BRIDGE):""),t.foreground,13).flex_none());
      }
      foot.child(status).child(button("cancel","취소",()=>{this.pending=null;}));
      if(starting)foot.child(button("standard","CLI 기본 권한으로 실행",cx=>this.confirm(cx)));
      return root.child(body).child(foot.child(button("confirm",starting?"전체 자동 승인으로 실행":label,cx=>this.confirm(cx,starting),true)));
    }
    const selected=this.slots[this.selected], r=roles[selected.role];
    const assigned=s=>c.list.find(p=>identity(p)===this.bindings[s.role]);
    const target=assigned(selected);
    const tools=row().flex_none()
      .child(button("four","4인 팀",()=>this.restore(defaults())))
      .child(button("two","2인 팀",()=>this.restore(defaults().map((s,i)=>({...s,enabled:i<2})))))
      .child(button("import","불러오기",cx=>this.transfer(cx,false)))
      .child(button("export","내보내기",cx=>this.transfer(cx,true)));
    const save=row().flex_none()
      .child(button("global","기본값 저장",()=>this.save(true)))
      .child(button("save","프로젝트 저장",()=>this.save(false),false,!folder?"프로젝트 폴더를 확인하세요.":""));
    if(narrow) body.child(tools).child(save);
    else body.child(row().justify_between().flex_none().child(tools).child(save));
    const choices=v_flex().gap(6).min_w(0);
    choices.child(text("역할 선택   /   새 세션 설정",t.muted,12));
    for(const [i,s] of this.slots.entries()) {
      const a=roles[s.role], p=assigned(s);
      choices.child(row().id("slot-"+s.role).flex_none().h(60).rounded(8).px(10)
        .bg(i===this.selected?t.selected:t.surface).cursor_pointer().hover(e=>e.bg(t.hover))
        .on_click((_,cx)=>{
          if(this.busy)return;
          try { this.read(); this.edit(i); this.error=""; } catch(e) { this.error=e.message; }
          cx.notify();
        })
        .child(div().w(3).h(28).rounded(2).bg(s.enabled?a.color:t.border))
        .child(v_flex().min_w(0).flex_1().gap(3)
          .child(row().child(fit(text(a.name,s.enabled?t.foreground:t.muted,13).font_medium()))
            .child(text(!s.enabled?"제외":p?p.terminal:"미연결",t.muted,11)))
          .child(text(providers[s.ai]+"  ·  "+modelLabel(s),t.muted,11).truncate().tooltip(modelLabel(s)))));
    }
    const edit=v_flex().gap(8).min_w(0).rounded(10).bg(t.surface).p(13)
      .child(row().child(fit(text(r.name,r.color,15).font_semibold()))
        .child(button("toggle",selected.enabled?"팀에서 제외":"팀에 포함",()=>{
          selected.enabled=!selected.enabled; this.remember();
        })))
      .child(text(r.rule,t.muted,12));
    const ais=row();
    for(const [ai,name] of Object.entries(providers)) {
      const found=this.known.some(a=>a.installed && (a.key===ai||ai==="antigravity"&&a.key==="agy"));
      ais.child(button(ai,name+(this.loading||found||checking()?"":" ?"),()=>{
        if(selected.ai!==ai){switchAI(selected,ai);this.model.set_value(selected.model);}
        this.remember();
      },selected.ai===ai));
    }
    const level=selected.effort||"CLI 기본";
    edit.child(ais).child(text("새 세션 모델 ID   ·   추론 강도 버튼으로 변경   /   기존 세션은 유지",t.muted,11))
      .child(row().child(div().flex_1().min_w(0).child(field(this.model))).child(button("effort","강도  "+level,cx=>{
        const options=efforts(selected.ai,this.model.value().trim());
        selected.effort=options[(options.indexOf(selected.effort)+1)%options.length];
        this.remember();
      }))).child(field(this.note));
    const actions=row().child(button("copy","지침 복사",cx=>{
      this.read(); cx.write_to_clipboard(prompt(selected)); this.message="역할 지침을 복사했습니다.";
    })).child(button("rename","이름 적용",()=>this.ask("rename",target),false,!target?"패널을 먼저 연결하세요.":""))
      .child(button("send","지침 전달",()=>this.ask("send",target),false,
        sendable(selected,target)?"":"연결된 AI가 일치하고 대기 중이어야 합니다."));
    edit.child(actions);
    if(narrow)body.child(choices.flex_none()).child(edit.flex_none());
    else body.child(h_flex().items_stretch().gap(12).flex_none().child(choices.w(258)).child(edit.flex_1()));
    body.child(row().flex_none()
      .child(fit(text("현재 탭 패널  ·  "+c.list.length+"개     /     "+r.name+"에 연결할 패널을 선택하세요.",t.muted,12)))
      .child(button("match","이름으로 연결",()=>{
        this.read();
        const count=matchNames(this.bindings,this.slots,c.list,folder);
        this.edit(this.selected);
        this.remember();
        this.message=count+"개 연결 · 같은 폴더에서 역할 이름이 한 번만 나타나는 패널을 연결합니다.";
      })));
    const labels=new Map((checking()?[]:terminals()).map(t=>[t.address,t.labels]));
    for(const p of c.list) {
      const bound=this.slots.find(s=>assigned(s)===p);
      const source=detect(p);
      const heading=p.name||p.program?.name||p.terminal;
      const meta=labels.get(p.terminal);
      const connected=this.team && meta?.["drake.ping"]===this.team && meta["drake.role"]===bound?.role;
      const pong=connected?(meta["drake.pong"]===this.team?"PONG ✓":"PING 대기"):"";
      const detail=[p.terminal,providers[source]||p.program?.name,states[p.status],pong,p.cwd].filter(Boolean).join("  ·  ");
      body.child(row().flex_none().h(44).px(10).rounded(7).bg(t.surface)
        .child(div().size(7).rounded_full().bg(t[p.status]||t.muted))
        .child(v_flex().flex_1().min_w(0).child(text(heading,t.foreground,13).truncate())
          .child(text(detail,t.muted,11).truncate().tooltip(detail)))
        .when(!!bound,e=>e.child(text(roles[bound.role].name,roles[bound.role].color,12)))
        .child(button("bind-"+p.pane,bound===selected?"연결 해제":bound?"재배정":"연결",()=>{
          this.read();
          assign(this.bindings,bound===selected?null:selected,p);
          this.edit(this.selected);
          this.remember();
        },target===p)));
    }
    const enabled=this.slots.filter(s=>s.enabled);
    const count=enabled.filter(s=>!assigned(s)).length;
    const reason=this.loading?"설치된 AI 확인 중":!folder?"프로젝트 폴더를 확인하세요.":!enabled.length?"팀에 역할을 포함하세요.":"";
    const start=row().child(button("sync","팀 연결",()=>this.ask("sync"),false,
      !this.local?"로컬 터미널에서 지원합니다.":count?"모든 역할을 먼저 연결하세요.":""))
      .child(button("add","빈 역할 추가 ("+count+")",()=>this.ask("add"),false,
      reason||(!count||count===enabled.length?"기존 패널을 연결하고 빈 역할을 남겨 주세요.":"")))
      .child(button("new","새 탭에 "+enabled.length+"명 실행",()=>this.ask("new"),true,reason));
    if(narrow)body.child(start);
    else foot.child(start);
    return root.child(body).child(foot.child(status));
  }
}

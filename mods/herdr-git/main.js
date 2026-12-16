import { View, div, svg, PathBuilder } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, v_virtual_list, Scrollbar } from "gpui-base";
import { checking, closeOverlay, exec, focused, panes, props, readTextFile, settings, spaces, theme, openOverlay, nextCommand, run, window as appWindow, appHome, setShared } from "herdr";
import { repository, targetName, guard, remoteFor } from "./git.js";
import { graph, tree, matching } from "./model.js";

const row = () => h_flex().items_center().min_w(0);
const interval=300000;
const dialogKey="drake.git.dialogUntil";
function branchHint(r) {
  if (r.kind!=="heads") return r.name;
  if (!r.upstream) return r.name+" · 추적 브랜치 없음";
  const label=r.name+" → "+r.upstream.replace(/^refs\/remotes\//,"");
  return label+" · "+(r.tracking==="missing"?"추적 대상 확인 필요":
    r.ahead||r.behind?"보낼 커밋 "+r.ahead+"개, 받을 커밋 "+r.behind+"개":"동기화됨");
}
const txt = (s,c,n=12) => div().text_size(n).text_color(c).child(String(s));
const fit = el => el.flex_1().min_w(0).truncate();
const scroll = id => v_flex().id(id).flex_1().min_h(0).min_w(0).overflow_y_scrollbar();
function virtual(id,items,height,key,draw,click,context,owner) {
  const list=v_virtual_list(id,items.length,height,i=>key(items[i]),
    range=>items.slice(range.start,range.end).map(draw)).size_full();
  list.on_item_click((k,cx)=>{
    const item=items.find(item=>key(item)===k);
    if (!item || owner.pending) return;
    // The enclosing view receives the OS click count. Some hosts only send a list key.
    const now=Date.now();
    const twice=owner.lastRow===id+"\0"+k &&
      (owner.pressCount===2 || (!owner.pressCount && now-owner.lastClick<400));
    owner.pressCount=0;
    owner.lastRow=twice?null:id+"\0"+k;
    owner.lastClick=now;
    if (twice && owner.busy) owner.afterRead=next=>click(item,next,true);
    else click(item,cx,twice);
  });
  list.on_item_secondary_click((k,event,cx)=>{
    const item=items.find(item=>key(item)===k);
    owner.lastRow=null;
    if (item && !owner.pending && !owner.busy) context(item,event,cx);
  });
  return div().id("hit-"+id).on_mouse_down("left",e=>{owner.pressCount=e.click_count;})
    .flex_1().min_h(0).min_w(0).relative().child(list)
    .child(Scrollbar.vertical(id).viewport_from_layout().absolute().inset_0());
}
const icon = c => svg("mods/drake-git/git.svg").flex_none().size(15).text_color(c);
const date = ms => {
  const d = new Date(ms), pad = n => String(n).padStart(2,"0");
  return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+" "+pad(d.getHours())+":"+pad(d.getMinutes());
};
function button(id,label,fn,primary=false,reason="") {
  const t = theme();
  const b = row().id(id).h(27).px(10).rounded(6).flex_none()
    .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
    .text_size(12).font_medium().child(label);
  return reason ? b.opacity(0.48).tooltip(reason) : b.cursor_pointer().hover(s=>s.opacity(0.76)).on_click((_,cx)=>fn(cx));
}
function input(field) {
  const t = theme();
  return Input.new(field).h(29).px(9).border_1().border_color(t.input).rounded(6).bg(t.background).text_size(12).text_color(t.foreground);
}
function laneView(lane,width) {
  const colors = ["#5998ec","#21b897","#b284ed","#e79945","#da658b","#51b9d7"];
  const x = i => Math.min(10+i*13,width-8);
  const el = div().relative().h(30).w(width).flex_none().overflow_hidden();
  for (const e of lane.edges) {
    const start = e.half==="out" ? 15 : 0, end = e.half==="in" ? 15 : 30;
    const a=x(e.from), b=x(e.to), mid=(start+end)/2;
    const path = PathBuilder.stroke(1.8).move_to(a,start).cubic_bezier_to(b,end,a,mid,b,mid).build();
    el.child(globalThis.window.paint_path(path,colors[e.color%colors.length]).absolute().top(0).left(0).size_full());
  }
  return el.child(div().absolute().left(x(lane.at)-4).top(11).size(8).rounded_full().bg(colors[lane.color%colors.length]));
}
const title = {switch:"체크아웃",merge:"머지",create:"새 브랜치",fetch:"Fetch",tag:"New Tag",rename:"Rename",
  delete:"Delete",rebase:"Rebase",push:"Push",pull:"Pull",pick:"Cherry-Pick",revert:"Revert",reset:"Reset"};
const labels = {
  switch:"Checkout",create:"New Branch from Selected…",rename:"Rename…",merge:"Merge into Current…",
  rebase:"Rebase Current onto Selected…",compare:"Compare with Current",push:"Push…",pull:"Pull…",
  branchName:"Copy Branch Name",delete:"Delete…",fetch:"Fetch…",hash:"Copy Revision Number",
  message:"Copy Commit Message",diff:"Show Diff",tag:"New Tag…",pick:"Cherry-Pick…",revert:"Revert Commit…",
  reset:"Reset Current Branch to Here…",path:"Copy Path",fileName:"Copy File Name",reveal:"Open in Explorer",
  history:"Show History",tagName:"Copy Tag Name"
};
const menus = {
  heads:"switch create rename | merge rebase compare | push pull | branchName delete",
  remotes:"switch create | merge compare | fetch branchName",
  tags:"create compare | tagName",
  commit:"hash message diff | create tag | pick revert reset",
  file:"diff | path fileName reveal | history"
};
const commitTarget=c=>({...c,kind:"commit",name:c.id.slice(0,10)});
const modes=["soft","mixed","keep","hard"];
const resetHint={soft:"변경을 스테이지에 유지",mixed:"변경을 작업 폴더에 유지",keep:"로컬 변경과 충돌하면 중단",hard:"파일과 인덱스 교체 · 현재 브랜치 이름 입력"};
function menuView(view,t) {
  const {items,label,token}=view.popup;
  const choose=i=>{
    if (!items[i]?.action || items[i].reason) return;
    closeOverlay(props().overlay);
    run("drake-git."+token+"_"+i);
  };
  return v_flex().id("git-context").track_focus(view.handle).p(5).bg(t.popover).w_full()
    .on_key_down((e,cx)=>{
      if (e.key==="escape") closeOverlay(props().overlay);
      else if (e.key==="enter") choose(view.at);
      else if (e.key==="down" || e.key==="up") {
        for (let n=0;n<items.length;n++) {
          view.at=(view.at+items.length+(e.key==="down"?1:-1))%items.length;
          if (items[view.at].action && !items[view.at].reason) break;
        }
        cx.notify();
      }
    })
    .child(txt(label,t.muted,11).px(9).py(6).truncate().tooltip(label))
    .children(items.map(({action,reason,text},i)=>{
      if (!action) return div().h(1).my(4).mx(7).bg(t.border);
      const line=row().id("menu-"+action).h(28).rounded(5).px(9)
        .child(fit(txt(text,action==="delete"||action==="reset"?"#df6868":t.foreground,12.5)));
      return reason ? line.opacity(0.48).tooltip(reason) : line.cursor_pointer()
        .when(i===view.at,e=>e.bg(t.selected)).hover(e=>e.bg(t.hover)).on_click(()=>choose(i));
    }));
}
const current = s => s.branch || "HEAD · "+s.head.slice(0,8);
function sample() {
  const a = "a".repeat(40), b = "b".repeat(40), c = "c".repeat(40);
  const refs = [{name:"main",kind:"heads",ref:"refs/heads/main",id:a},
    {name:"feature/demo",kind:"heads",ref:"refs/heads/feature/demo",id:c}];
  const commits = [[a,[b,c]],[c,[b]],[b,[]]].map(([id,parents])=>({id,parents,author:"Dev",time:Date.now(),subject:"Sample commit"}));
  return {state:{branch:"main",head:a,refs,remotes:[],root:"demo",tracked:0,untracked:0,conflicts:[]},commits};
}

export default class Git extends View {
  init(_,cx) {
    this.popup=props()?.gitMenu;
    if (this.popup) {
      this.handle=cx.focus_handle(); this.handle.focus();
      this.at=this.popup.items.findIndex(i=>i.action&&!i.reason);
      return;
    }
    this.width = 1200;
    this.folded = new Set(["tags"]);
    this.limit = 100;
    this.commits = [];
    this.selection = "all";
    this.filter = InputState.new({placeholder:"브랜치 · 태그 찾기"});
    this.search = InputState.new({placeholder:"불러온 이력에서 메시지 · 해시 · 작성자 검색"});
    this.name = InputState.new({placeholder:"이름 입력"});
    this.annotation = InputState.new({placeholder:"태그 메시지 (선택)"});
    this.filter.on("change",(_,cx)=>cx.notify());
    this.search.on("change",(_,cx)=>{ this.page=0; cx.notify(); });
    this.page = 0;
    if (checking()) {
      const {state,commits} = sample();
      this.state = state; this.selection = state.refs[1].ref;
      this.setLog({commits}); this.commit = commits[0];
      this.detail = {body:"Sample commit",files:[{status:"M",path:"README.md"}]};
      return;
    }
    const space = spaces().find(s=>s.active), f=focused();
    const pane = panes().find(p=>p.pane===f?.pane);
    this.cwd = pane?.cwd || f?.cwd || space?.folder;
    this.on = f?.pane===null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine;
    if (!this.cwd) { this.error="프로젝트 터미널을 선택하고 다시 열어 주세요."; return; }
    this.repo = repository(exec,readTextFile,this.cwd,this.on);
    cx.spawn(async cx=>{
      for (;;) {
        const command=await nextCommand();
        try { this.command(command,cx); }
        catch (e) { this.error=e.message; cx.notify(); }
      }
    });
    this.ownsTimer=true;
    this.fetchDue=true;
    setShared(dialogKey,Date.now()+interval+30000);
    cx.timer.every(interval,ctx=>{
      setShared(dialogKey,Date.now()+interval+30000);
      if (!this.fetching) this.fetchDue=true;
      this.autoFetch(ctx);
    });
    this.load(cx);
  }

  close() {
    if (this.ownsTimer) setShared(dialogKey,0);
  }

  autoFetch(cx) {
    if (!this.fetchDue || this.busy || this.pending || this.fetching || !this.state) return;
    this.fetchDue=false;
    if (!this.state.remotes.length) return;
    this.fetching=true;
    const root=this.state.root;
    cx.notify();
    cx.spawn(async ctx=>{
      try {
        if (this.on || settings().wsl) await this.repo.fetch(true);
        else {
          const r=await exec(NODE_PATH,[appHome()+"/mods/drake-git/fetch.cjs"],{cwd:root,timeout:100000});
          if (r.code!==0) throw Error("Fetch 실패");
        }
        this.lastFetch=Date.now(); this.fetchFailed=false;
      } catch { this.fetchFailed=true; }
      finally {
        this.fetching=false;
        this.refreshDue=true;
        this.refreshRefs(ctx);
        ctx.notify();
      }
    });
  }

  refreshRefs(cx) {
    if (!this.refreshDue || this.busy || this.pending) return;
    this.refreshDue=false;
    this.read(cx,async()=>{
      const state=await this.repo.snapshot();
      const changed=state.head!==this.state.head || state.refs.length!==this.state.refs.length ||
        state.refs.some((r,i)=>r.id!==this.state.refs[i].id || r.ref!==this.state.refs[i].ref);
      this.state=state;
      if (!changed) return;
      if (this.selection!=="all" && this.selection!=="head" && !this.target()) this.selection="all";
      const selected=this.commit, detail=this.detail, diff=this.diff;
      await this.log();
      if (selected && (diff || this.commits.some(c=>c.id===selected.id))) {
        this.commit=selected; this.detail=detail; this.diff=diff;
      }
    },true);
  }

  target() {
    const key = this.selection==="all" || this.selection==="head" ? "refs/heads/"+this.state?.branch : this.selection;
    return this.state?.refs.find(r=>r.ref===key);
  }
  setLog(result) {
    const lanes = graph(result.commits);
    const refs = new Map();
    for (const r of this.state.refs) {
      if (!refs.has(r.id)) refs.set(r.id,[]);
      refs.get(r.id).push(r.name);
    }
    this.commits = result.commits.map((c,i)=>({...c,lane:lanes[i],labels:refs.get(c.id)||[]}));
    this.more = result.more;
    this.graphWidth = Math.min(124, Math.max(2,...lanes.map(l=>l.width))*13+10);
  }

  // Serialize operations. Re-read refs and status even after a failed merge.
  load(cx,action,name) {
    if (this.busy || this.fetching || !this.repo) return;
    const before=this.state, target=this.subject || this.target();
    const options={mode:this.mode,parent:this.parent,message:this.annotation.value()};
    this.subject=null; this.menu=null; this.lastRow=null; this.afterRead=null;
    this.pending=null; this.error=""; this.message="";
    this.busy=action ? title[action]+" 실행 중…" : "저장소 확인 중…";
    cx.notify();
    cx.spawn(async cx=>{
      try {
        if (action) {
          try {
            if (action==="fetch") {
              this.fetchDue=false;
              await this.repo.fetch(); this.lastFetch=Date.now(); this.fetchFailed=false;
              this.message="원격 정보 갱신 완료";
            }
            else {
              this.message=await this.repo.change(before,target,action,name,options);
              this.fileHistory=null;
              if (action==="tag") { this.folded.delete("tags"); this.filter.set_value(""); }
              this.selection="all"; this.limit=100; this.page=0; this.search.set_value("");
            }
          } catch (e) { this.error=e.message; if (action==="fetch") this.fetchFailed=true; }
        }
        this.state=null;
        this.state=await this.repo.snapshot();
        if (this.selection!=="all" && this.selection!=="head" && !this.target()) this.selection="all";
        await this.log();
      } catch (e) {
        this.error=[this.error,e.message].filter(Boolean).join("\n");
        this.clear();
      } finally { this.busy=""; this.afterRead=null; this.autoFetch(cx); cx.notify(); }
    });
  }
  clear() {
    this.commits=[]; this.more=false; this.commit=null; this.detail=null; this.diff=null;
  }
  async log() {
    this.clear();
    const revision = this.selection==="all" ? "all" : this.selection==="head" ? this.state.head : this.target()?.id;
    if (!revision || (!this.state.head && !this.state.refs.length)) return;
    this.setLog(await this.repo.history(revision,this.limit,this.fileHistory));
    const results=matching(this.commits,this.search.value());
    if (this.page*100>=results.length) this.page=0;
    const first=results[this.page*100];
    if (first) await this.inspect(first);
  }
  async inspect(c) {
    this.commit=c; this.detail=null; this.diff=null;
    this.detail=await this.repo.details(c);
  }
  read(cx,fn,background=false) {
    if (this.busy || this.pending) return;
    this.busy="조회 중…";
    if (!background) { this.message=""; this.error=""; }
    cx.notify();
    cx.spawn(async cx=>{
      try { await fn(cx); } catch(e) { this.error=e.message; this.afterRead=null; }
      finally {
        this.busy="";
        const next=this.afterRead; this.afterRead=null;
        if (next) next(cx);
        this.refreshRefs(cx); this.autoFetch(cx);
        cx.notify();
      }
    });
  }
  select(cx,key) {
    this.read(cx,async()=>{
      this.selection=key; this.fileHistory=null; this.limit=100; this.page=0; this.search.set_value("");
      await this.log();
    });
  }
  ask(cx,action,target=this.target()) {
    if (this.busy || this.pending) return;
    if (this.fetching) { this.message="Fetch가 끝난 뒤 다시 시도하세요."; cx.notify(); return; }
    const reason=action!=="fetch" && guard(this.state,target,action);
    if (reason) { this.error=reason; cx.notify(); return; }
    this.subject=target; this.mode="soft"; this.parent=1;
    this.error=""; this.message=""; this.pending=action;
    this.annotation.set_value("");
    this.name.set_value(action==="rename"?target.name:"");
    if (["create","rename","tag"].includes(action)) this.name.focus();
    cx.notify();
  }

  context(target,event,cx) {
    const platform=appWindow()?.platform;
    const items=menus[target.kind].split(" ").map(action=>{
      if (action==="|") return {};
      const text=action==="create"&&target.kind==="commit"?"Create Branch…":
        action==="reveal"&&platform==="macos"?"Show in Finder":labels[action];
      let reason=title[action] && this.fetching?"Fetch 진행 중":title[action]&&action!=="fetch"?guard(this.state,target,action):"";
      if (action==="reveal" && (this.on || settings().wsl)) reason="이 컴퓨터의 로컬 파일만 열 수 있습니다.";
      return {action,text,reason};
    });
    const token="menu"+Date.now()+"_"+Math.floor(Math.random()*100000);
    const label=target.path||target.name;
    this.menu={token,target,items};
    cx.stop_propagation();
    openOverlay({mod:"drake-git",kind:"popup",at:event.position,width:282,
      height:40+items.reduce((h,i)=>h+(i.action?28:9),0),props:{gitMenu:{items,label,token}}});
  }

  command(key,cx) {
    const menu=this.menu;
    if (!menu || this.busy || this.pending) return;
    const entry=menu.items.find((_,i)=>key===menu.token+"_"+i);
    if (!entry?.action || entry.reason) return;
    this.menu=null;
    const a=entry.action, r=menu.target;
    if (title[a]) return this.ask(cx,a,r);
    if (a==="diff") return this.showDiff(cx,r);
    if (a==="compare") return this.read(cx,async()=>{
      this.setDiff(current(this.state)+" → "+r.name,await this.repo.compare(this.state.head,r.id),true);
    });
    if (a==="history") return this.read(cx,async()=>{
      this.fileHistory=r.path; this.page=0; this.limit=100; this.search.set_value("");
      await this.log();
    });
    const full=this.state.root.replace(/\/$/,"")+"/"+r.path;
    if (a==="reveal") return this.read(cx,async()=>{
      const folder=full.slice(0,full.lastIndexOf("/"))||"/", platform=appWindow()?.platform;
      const win=platform==="windows";
      const result=await exec(win?"explorer.exe":platform==="macos"?"open":"xdg-open",
        [win?folder.replace(/\//g,"\\")+"\\":folder]);
      if (result.code!==0 && !(win && result.code===1)) throw Error(result.stderr||"폴더를 열 수 없습니다.");
    });
    const copy=(cx,value)=>{cx.write_to_clipboard(value); this.message="클립보드에 복사했습니다.";cx.notify();};
    if (a==="message") return this.read(cx,async ctx=>copy(ctx,(await this.repo.details(r)).body));
    const path=!this.on && !settings().wsl && appWindow()?.platform==="windows" ? full.replace(/\//g,"\\") : full;
    copy(cx,a==="hash"?r.id:a==="path"?path:a==="fileName"?r.path.split("/").pop():r.name);
  }

  setDiff(file,text,full) {
    const lines=(text||"변경 내용이 없습니다.").split("\n");
    const width=lines.reduce((w,line)=>Math.max(w,line.length*10+48),300);
    this.diff={file,lines,width,full};
  }
  showDiff(cx,r,full=true) {
    this.read(cx,async()=>{
      const c=r.kind==="file"?r.commit:r;
      if (c.id!==this.commit?.id) await this.inspect(c);
      this.setDiff(r.path||r.name+" · "+r.subject,await this.repo.patch(c,r.path),full);
    });
  }

  branches(t) {
    const s=this.state;
    const link=(key,label,mark)=>row().id("scope-"+key).px(9).h(29).gap(7).rounded(5).cursor_pointer().flex_none()
      .when(this.selection===key,e=>e.bg(t.selected)).hover(e=>e.bg(t.hover)).on_click((_,cx)=>this.select(cx,key))
      .child(txt(mark,t.accent,14)).child(fit(txt(label,t.foreground)));
    const list=v_flex().min_h(0).flex_1().p(6).gap(1)
      .child(link("all","전체 이력","⑂")).child(link("head","HEAD · "+current(s),"◎"));
    const items=tree(s.refs,this.folded,this.filter.value());
    list.child(virtual("git-refs",items,28,i=>i.ref?.ref||i.key,item=>{
      const r=item.ref, active=r?.ref==="refs/heads/"+s.branch;
      const line=row().pl(8+Math.min(5,item.depth)*13).pr(7).gap(6).h(28).rounded(5).flex_none().cursor_pointer()
        .hover(e=>e.bg(t.hover));
      if (r) {
        line.id("ref-"+r.ref).tooltip(branchHint(r))
          .when(r.ref===this.selection,e=>e.bg(t.selected))
          .child(active ? txt("●",t.done) : r.kind==="tags" ? txt("◆",t.blocked,10) : icon(r.kind==="heads" ? t.accent : t.muted))
          .child(fit(txt(item.text,active?t.done:t.foreground,12.5)))
          .when(r.ahead>0,e=>e.child(txt("↑ "+r.ahead,"#39b882",11.5).flex_none().font_semibold()))
          .when(r.behind>0,e=>e.child(txt("↓ "+r.behind,"#ed925e",11.5).flex_none().font_semibold()))
          .when(r.tracking==="missing",e=>e.child(txt("?",t.blocked,12).flex_none()))
          .when(active,e=>e.child(txt("HEAD",t.done,10).font_medium()));
      } else {
        line.id("group-"+item.key).child(txt(item.open?"▾":"▸",t.muted,13)).child(fit(txt(item.text,t.foreground).font_medium()))
          .when(item.count!=null,e=>e.child(txt(item.count,t.muted,11)));
      }
      return line;
    },(item,cx,twice)=>{
      if (twice && item.ref && item.ref.kind!=="tags") {
        if (item.ref.ref!=="refs/heads/"+s.branch) this.ask(cx,"switch",item.ref);
        return;
      }
      if (item.ref) return this.select(cx,item.ref.ref);
      if (!this.folded.delete(item.key)) this.folded.add(item.key);
      cx.notify();
    },(item,event,cx)=>{ if (item.ref) this.context(item.ref,event,cx); },this));
    return v_flex().flex_none().bg(t.chrome).w(Math.min(295,Math.max(165,this.width*0.21))).min_h(0)
      .child(div().p(9).child(input(this.filter))).child(list);
  }

  history(t) {
    const q=this.search.value(), matches=matching(this.commits,q);
    const offset=this.page*100;
    const wide=this.width>=1120;
    const list=virtual("git-log-"+this.selection+"-"+this.page,matches.slice(offset,offset+100),30,c=>c.id,c=>{
      const active=c.id===this.commit?.id, refs=c.labels.join(" · ");
      return row().id("commit-"+c.id).h(30).flex_none().px(8).gap(7).cursor_pointer()
        .when(active,e=>e.bg(t.selected)).hover(e=>e.bg(t.hover))
        .tooltip([c.subject,refs,c.author+"    "+date(c.time),c.id].filter(Boolean).join("\n"))
        .when(!q.trim()&&!this.fileHistory,e=>e.child(laneView(c.lane,this.graphWidth)))
        .child(fit(txt(c.subject||"(제목 없음)",c.parents.length>1&&!active?t.muted:t.foreground,12.5)))
        .when(!!refs,e=>e.child(txt(refs,t.accent,10.5).max_w(wide?132:74).truncate().bg(t.raised).rounded(4).px(6).py(2)))
        .when(wide,e=>e.child(txt(c.author,t.muted,11).w(80).truncate()))
        .child(txt(wide?date(c.time).slice(2):c.id.slice(0,7),t.muted,11).flex_none());
    },(c,cx,twice)=>twice?this.showDiff(cx,commitTarget(c)):this.read(cx,()=>this.inspect(c)),
      (c,event,cx)=>this.context(commitTarget(c),event,cx),this);
    if (!matches.length && !this.busy) list.child(txt(q?"검색 결과가 없습니다.":"표시할 커밋이 없습니다.",t.muted).p(16));
    const footer=row().flex_none().h(38).gap(7).px(10).border_t_1().border_color(t.border)
      .child(fit(txt(matches.length ? (offset+1)+"–"+Math.min(offset+100,matches.length)+" / "+matches.length+(this.more?"+":"") : "0",t.muted,11)))
      .when(this.page>0,e=>e.child(button("prev","이전",cx=>{this.page--;cx.notify();})))
      .when(matches.length>offset+100,e=>e.child(button("next","다음",cx=>{this.page++;cx.notify();})))
      .when(!!this.more,e=>e.child(button("more","100개 더 불러오기",cx=>this.read(cx,async()=>{
        this.limit+=100;
        if (!q && offset+100===this.commits.length) this.page++;
        await this.log();
      }))));
    return v_flex().flex_1().min_w(0).min_h(0).bg(t.background)
      .child(row().px(10).h(47).flex_none().gap(10)
        .child(div().flex_1().min_w(0).child(input(this.search)))
        .child(txt("LOG",t.dim,10.5).font_semibold()))
      .when(!!this.fileHistory,e=>e.child(row().px(9).gap(7).h(36)
        .child(fit(txt(this.fileHistory,t.accent).tooltip(this.fileHistory)))
        .child(button("clear-history","필터 해제",cx=>this.select(cx,this.selection)))))
      .child(list).child(footer);
  }

  details(t) {
    const c=this.commit, d=this.detail;
    const box=v_flex().bg(t.surface).w(Math.min(420,Math.max(196,this.width*0.25))).flex_none().min_h(0);
    if (!d) return box.child(txt(this.busy||"커밋을 선택하세요.",t.muted).p(16));
    const files=virtual("files-"+c.id,d.files,28,f=>f.path,f=>{
      const color=f.status==="A"?t.done:f.status==="D"?"#e26c71":t.accent;
      return row().id("file-"+f.path).px(10).gap(7).h(28).rounded(5).flex_none().cursor_pointer().tooltip(f.path)
        .when(this.diff?.file===f.path,e=>e.bg(t.selected)).hover(e=>e.bg(t.hover))
        .child(txt(f.status,color,11).w(13).font_semibold()).child(txt(f.path,t.foreground).flex_1().min_w(0).truncate().text_ellipsis_start());
    },(f,cx,twice)=>{
      if (twice && this.diff?.file===f.path) { this.diff.full=true; cx.notify(); }
      else this.showDiff(cx,{kind:"file",path:f.path,commit:c},twice);
    },(f,event,cx)=>this.context({kind:"file",path:f.path,commit:c},event,cx),this);
    const info=scroll("info-"+c.id).p(13).gap(7)
      .child(txt(c.id.slice(0,12),t.accent).tooltip(c.id).font_medium())
      .child(txt(c.author,t.foreground).font_medium()).child(txt(date(c.time),t.muted,11))
      .when(c.parents.length>1,e=>e.child(txt("첫 번째 부모 커밋과 비교",t.muted,11)))
      .child(txt(d.body||"(메시지 없음)",t.foreground,12.5).pt(6));
    return box.child(row().h(47).px(13).gap(8).flex_none().child(txt("변경 파일",t.foreground).font_semibold())
      .child(txt(d.files.length,t.accent)).child(div().flex_1()).child(txt("클릭하여 비교",t.muted,11)))
      .child(files).child(div().h(1).bg(t.border).flex_none()).child(info);
  }

  patch(t) {
    const {file,lines}=this.diff;
    const body=div().relative().flex_1().min_h(0).font_family(settings().font_family||"JetBrains Mono")
      .child(div().id("patch-x").size_full().overflow_x_scrollbar()
      .child(div().w_full().h_full().min_w(this.diff.width)
      .child(v_virtual_list("patch-"+file,lines.length,21,i=>String(i),range=>lines.slice(range.start,range.end).map(line=>{
      const c=line.startsWith("+")?t.done:line.startsWith("-")?"#e26c71":line.startsWith("@@")?t.accent:t.foreground;
      return txt(line.replace(/\t/g,"    ")||" ",c,11.5).px(10).h(21).truncate();
    })).size_full())))
      .child(Scrollbar.vertical("patch-"+file).viewport_from_layout().absolute().inset_0());
    return v_flex().min_w(0).min_h(0).flex_1().bg(t.background)
      .child(row().h(47).px(10).gap(8).flex_none()
        .child(button("back","‹ 이력",cx=>{ this.diff=null; cx.notify(); }))
        .child(fit(txt(file,t.foreground).tooltip(file)))
        .child(button("expand",this.diff.full?"분할 보기":"전체 보기",cx=>{this.diff.full=!this.diff.full;cx.notify();}))).child(body);
  }

  actions(t) {
    const s=this.state, id=this.pending, r=id?this.subject:this.target();
    const bar=row().px(13).gap(7).h(46).flex_none().bg(t.surface);
    if (id) {
      const remote=id==="push"||id==="pull"?remoteFor(s,r):null;
      const short=r?.name, branch=current(s);
      const desc=id==="fetch"?"모든 원격 저장소에서 최신 정보 가져오기":
        id==="tag"?short+" · 로컬 태그 생성":
        id==="reset"?branch+" → "+short+" · "+resetHint[this.mode]:
        id==="rename"?short+" 이름 변경":
        id==="delete"?short+" 로컬 브랜치 삭제 · 강제 삭제 안 함":
        id==="rebase"?branch+" → "+short+" 위로 커밋 재작성":
        id==="pick"||id==="revert"?title[id]+"  "+short+" → "+branch+" · 새 커밋 생성":
        remote?short+(id==="push"?" → ":" ← ")+remote.remote+"/"+remote.destination.slice(11)+(id==="pull"?" · Fast-forward only":""):
        id==="merge"? r.name+"  →  "+s.branch+" 머지 · 충돌이 발생할 수 있습니다":
        id==="create"?r.name+" 기준으로 생성 후 전환":
        r.kind==="remotes"?r.name+" 추적 브랜치 "+targetName(r)+" 생성 후 전환":current(s)+"  →  "+r.name;
      const hard=id==="reset" && this.mode==="hard";
      const parents=r?.parents?.length || 0;
      return bar.child(fit(txt(desc,hard||id==="delete"||id==="rebase"?t.blocked:t.foreground,13).font_medium().tooltip(desc)))
        .when(id==="reset",e=>e.children(modes.map(m=>button("mode-"+m,m,cx=>{
          this.mode=m; this.name.set_value(""); cx.notify();
        },this.mode===m))))
        .when((id==="pick"||id==="revert")&&parents>1,e=>e.child(button("parent","기준 부모 "+this.parent+" / "+parents,
          cx=>{this.parent=this.parent%parents+1;cx.notify();})))
        .when(["create","rename","tag"].includes(id)||hard,e=>e.child(div().w(185).child(input(this.name))))
        .when(id==="tag",e=>e.child(div().w(210).child(input(this.annotation))))
        .child(button("cancel","취소",cx=>{this.pending=null;this.subject=null;this.autoFetch(cx);cx.notify();}))
        .child(button("execute",title[id]+" 실행",cx=>this.load(cx,id,this.name.value()),true));
    }
    const selected=this.selection==="all" ? "전체 브랜치" : this.selection==="head" ? current(s) : r?.name;
    const reason=a=>this.busy || (this.fetching?"Fetch 진행 중":"") || guard(s,r,a);
    return bar.child(txt("선택",t.muted,11)).child(fit(txt(selected,t.accent,13).font_medium().tooltip(selected)))
      .child(button("create","+ 새 브랜치",cx=>this.ask(cx,"create"),false,reason("create")))
      .child(button("switch","체크아웃",cx=>this.ask(cx,"switch"),false,reason("switch")))
      .child(button("merge","현재 브랜치로 머지",cx=>this.ask(cx,"merge"),true,reason("merge")));
  }

  render() {
    const t=theme(), s=this.state;
    if (this.popup) return menuView(this,t);
    const root=v_flex().size_full().min_h(0).min_w(0).bg(t.background).text_color(t.foreground)
      .on_size_change(({width},cx)=>{const w=Math.round(width/settings().zoom); if (w && w!==this.width) {this.width=w;cx.notify();}});
    const path=(this.on?this.on+"  /  ":"")+(s?.root||this.cwd||"");
    root.child(row().h(48).flex_none().px(14).gap(10).bg(t.chrome)
      .child(icon(t.accent)).child(txt("Git",t.foreground,15).font_semibold())
      .child(fit(txt(path,t.muted,12).tooltip(path)))
      .when(!!s,e=>e.child(txt(current(s),t.done,12.5).max_w(220).truncate().font_medium().tooltip(current(s))))
      .when(!!s?.upstream,e=>e.child(txt(s.tracking==="missing"?"추적 대상 확인":"↑ "+s.ahead+"   ↓ "+s.behind,t.muted,11.5).tooltip(s.upstream)))
      .when(!!s,e=>e.child(button("fetch",this.fetching?"Fetch 중…":"Fetch",cx=>this.ask(cx,"fetch"),false,
        this.busy||this.pending||(this.fetching?"Fetch 진행 중":!s.remotes.length?"원격 저장소 없음":""))))
      .child(button("refresh","새로고침",cx=>this.load(cx),false,this.busy||this.pending||this.fetching&&"Fetch 진행 중"||!this.repo&&"저장소 없음"))
      .child(button("close","닫기",()=>closeOverlay(props().overlay))));
    if (s) root.child(this.actions(t));
    if (s?.operation || s?.conflicts.length) {
      const warn=(s.operation||"충돌 해결")+" 진행 중  ·  "+(s.conflicts.length?"충돌 "+s.conflicts.length+"개   "+s.conflicts.join(", "):"터미널에서 작업을 마무리해 주세요.");
      root.child(txt(warn,t.blocked).px(14).py(6).truncate().tooltip(warn));
    }
    if (this.error) root.child(txt(this.error.replace(/\r?\n/g,"   "),t.blocked).px(14).py(7).truncate().tooltip(this.error));
    if (s) root.child(h_flex().items_stretch().min_h(0).flex_1().gap(1).bg(t.border)
      .when(!this.diff?.full,e=>e.child(this.branches(t)))
      .child(this.diff?this.patch(t):this.history(t)).when(!this.diff?.full,e=>e.child(this.details(t))));
    else root.child(v_flex().flex_1().items_center().justify_center()
      .child(txt(this.busy||"Git 저장소가 있는 터미널에서 다시 열어 주세요.",t.muted,14)));
    return root.child(row().px(13).h(30).gap(10).flex_none().bg(t.chrome)
      .child(fit(txt(this.busy||this.message||(s?.tracked?"추적 파일 변경을 먼저 커밋하거나 stash에 보관하세요.":"우클릭으로 작업 선택   ·   더블클릭으로 체크아웃 확인 또는 전체 Diff"),this.message?t.done:t.muted,11.5)))
      .when(!!s,e=>e.child(txt(!s.remotes.length?"원격 없음":this.fetching?"원격 확인 중…":
        this.fetchFailed?"Fetch 실패 · 로컬 기록 표시":"자동 Fetch 5분"+(this.lastFetch?" · "+date(this.lastFetch).slice(-5):""),
        this.fetchFailed?t.blocked:t.muted,11.5)))
      .when(!!s,e=>e.child(txt("변경 "+s.tracked+"    미추적 "+s.untracked,t.muted,11.5))));
  }
}

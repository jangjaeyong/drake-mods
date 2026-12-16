import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, agents, panes, terminals, layout, theme, window, exec, run, checking } from "herdr";
import { activeTabRows, expandedRows, elapsed, measure, topProcesses, visible } from "./metrics.js";

const statusText = { working: "작업 중", blocked: "확인 필요", done: "완료", idle: "대기", unknown: "미보고" };
const text = (s,c,n=12) => div().text_color(c).text_size(n).child(String(s));
const line = () => h_flex().w_full().items_center().gap(7);
const dot = c => div().size(7).rounded_full().flex_none().bg(c);
const pct = x => x == null ? "—" : x.toFixed(1) + "%";
const gib = n => (n / 1073741824).toFixed(1);
const memory = n => n >= 1073741824 ? gib(n) + " GB" : Math.round(n / 1048576) + " MB";
const time = ms => {
  const d = new Date(ms);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2,"0")).join(":");
};
function button(t,id,label,action,active=false) {
  return text(label,active ? t.foreground : t.muted,11.5).id(id).px(8).py(4).rounded(5).flex_none()
    .when(active,el => el.bg(t.selected)).hover(s => s.bg(t.hover)).cursor_pointer().on_click(action);
}

function agentRow(t,a,now,folded) {
  const color = t[a.status] || t.muted;
  const icon = a.program?.icon;
  const identity = [a.programName,a.space_name,a.address].filter(Boolean).join(" · ");
  const collapsed = folded.has(a.address);
  const age = elapsed(now,a.created);
  return v_flex().id("monitor-agent-"+a.address).flex_none().gap(4).pl(8+Math.min(a.depth,3)*13).pr(8).py(7).rounded(7)
    .when(a.focused,el => el.bg(t.selected)).hover(s => s.bg(t.hover)).cursor_pointer()
    .tooltip([a.name,identity,"터미널 실행 "+age,"상태 경과 "+elapsed(now,a.since)].join("\n"))
    .on_click(() => a.pane ? run("pane.focus",{pane:a.pane}) : run("terminal.peek",{terminal:a.address}))
    .child(line()
      .when(a.depth > 0,el => el.child(text("└",t.dim,11)))
      .child(icon ? (a.program.tint ? svg(icon).text_color(t.foreground) : image(icon)).size(14).flex_none() : dot(color))
      .child(text(a.name,t.foreground,13).font_medium().flex_1().min_w(0).truncate())
      .child(text(statusText[a.status] || a.status,color,11.5).flex_none())
      .child(text(elapsed(now,a.since),t.foreground,11.5).flex_none()))
    .child(line()
      .when(a.descendants > 0,el => el.child(button(t,"children-"+a.address,
        (collapsed?"▸ ":"▾ ")+"하위 "+a.descendants,(_,cx)=>{
          cx.stop_propagation();
          if (collapsed) folded.delete(a.address); else folded.add(a.address);
          cx.notify();
        },true)))
      .child(text(identity,t.muted,11).flex_1().min_w(0).truncate())
      .child(text("터미널 "+age,t.muted,11).flex_none()));
}

function metric(t,label,detail,value,color) {
  const tint = value >= 90 ? t.blocked : color;
  const bar = h_flex().w_full().h(5).rounded(3).overflow_hidden().bg(t.selected);
  if (value > 0) bar.child(div().h(5).w(0).flex_grow(value).bg(tint));
  if (value < 100) bar.child(div().h(5).w(0).flex_grow(100-value));
  return v_flex().w_full().gap(6).child(line().child(text(label,t.foreground,13))
    .child(text(detail,t.muted,11).flex_1().truncate())
    .child(text(value == null ? "측정 중" : pct(value),value == null ? t.muted : tint,13).font_semibold()))
    .child(bar);
}

function processRow(t,p) {
  return line().h(25).flex_none().tooltip(p.name+" · PID "+p.pid)
    .child(text(p.name,t.foreground).flex_1().min_w(0).truncate())
    .child(text(p.pid,t.dim,10.5).w(43).text_right())
    .child(text(pct(p.cpu),t.muted,11.5).w(48).text_right())
    .child(text(memory(p.rss),t.muted,11.5).w(63).text_right());
}

export default class Monitor extends View {
  init(_,cx) {
    this.sort = "cpu";
    this.folded = new Set();
    this.next = 0;
    if (checking()) {
      this.stats = { time:Date.now(), cores:8, cpu:23, memory:50, used:8*2**30, total:16*2**30,
        processes:[{name:"example",pid:123,cpu:4.5,rss:12345678}] };
      return;
    }
    const tick = cx => {
      if (!window()?.visible || !visible(layout())) {
        this.next = 0;
        this.previous = null;
        return;
      }
      if (Date.now() >= this.next) this.sample(cx);
      cx.notify();
    };
    cx.timer.every(1000,tick);
    tick(cx);
  }

  sample(cx) {
    if (this.busy || checking()) return;
    this.busy = true;
    this.next = Date.now()+5000;
    cx.spawn(async cx => {
      try {
        const result = await exec(NODE_PATH,[SAMPLE_PATH],{timeout:4500});
        if (result.code !== 0) throw Error("collector");
        const raw = JSON.parse(result.stdout);
        this.stats = measure(raw,this.previous);
        this.previous = raw;
        this.failed = false;
      } catch {
        this.failed = true;
        this.previous = null;
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }

  render() {
    const now = Date.now(), t = theme(), stats = this.stats;
    const rows = activeTabRows(spaces(),agents(),panes(),terminals());
    if (checking() && !rows.length) rows.push(
      {name:"Example",programName:"Agent",address:"t1",status:"working",since:now-5000,created:now-120000,depth:0,descendants:1},
      {name:"Helper",programName:"Agent",address:"t2",status:"idle",since:now-5000,created:now-10000,depth:1,descendants:0});
    const running = rows.filter(a => a.status === "working").length;
    const blocked = rows.filter(a => a.status === "blocked").length;
    const summary = ["작업 중 "+running,blocked ? "확인 필요 "+blocked : ""].filter(Boolean).join(" · ");
    const section = () => v_flex().w_full().flex_none().bg(t.surface).rounded(10).p(11).gap(9);
    const heading = s => text(s,t.foreground,14).font_semibold();
    const list = section().gap(3)
      .child(line().mb(4).child(heading("Agents")).child(text(rows.length,t.muted))
        .child(div().flex_1()).child(text(summary,blocked?t.blocked:t.muted,11.5)));
    if (!rows.length) list.child(text("현재 탭에 상태를 보고하는 에이전트가 없습니다.",t.muted));
    list.children(expandedRows(rows,this.folded).map(a => agentRow(t,a,now,this.folded)));

    const stale = this.failed || (stats && now-stats.time>15000);
    const system = section().gap(12)
      .child(line().child(heading("System")).child(text("로컬",t.muted,11)).child(div().flex_1())
        .child(text(stale ? "이전 기록" : stats ? time(stats.time) : "측정 중",stale?t.blocked:t.muted,11)));
    if (stats) {
      system.child(metric(t,"CPU",stats.cores+" 논리 코어",stats.cpu,t.accent))
        .child(metric(t,"메모리",gib(stats.used)+" / "+gib(stats.total)+" GB",stats.memory,t.working));
    }
    if (this.failed) system.child(text("시스템 조회 실패 · 다음 갱신에 재시도",t.blocked,11.5));

    const sort = key => (_,cx) => { this.sort=key; cx.notify(); };
    const processes = section().gap(4)
      .child(line().mb(4).child(heading("프로세스")).child(div().flex_1())
        .child(button(t,"sort-cpu","CPU",sort("cpu"),this.sort==="cpu"))
        .child(button(t,"sort-mem","메모리",sort("rss"),this.sort==="rss")));
    if (stats?.processes?.length) {
      processes.child(line().child(text("상위 6개",t.dim,11).flex_1())
        .child(text("PID",t.dim,11).w(43).text_right())
        .child(text("CPU",t.dim,11).w(48).text_right())
        .child(text("메모리",t.dim,11).w(63).text_right()))
        .children(topProcesses(stats.processes,this.sort).map(p => processRow(t,p)));
    } else processes.child(text(stats || this.failed ? "프로세스 정보를 읽을 수 없습니다." : "조회 중…",t.muted));
    return v_flex().size_full().bg(t.background).p(10).gap(10)
      .child(line().flex_none().child(text("Monitor",t.foreground,16).font_semibold())
        .child(div().flex_1()).child(dot(stale?t.blocked:t.working)).child(text("5초",t.muted,11))
        .child(button(t,"monitor-refresh",this.busy?"조회 중…":"새로고침",(_,cx)=>{this.sample(cx);cx.notify()},true)))
      .child(v_flex().id("monitor-scroll").flex_1().min_h(0).gap(9).overflow_y_scrollbar()
        .child(list).child(system).child(processes));
  }
}

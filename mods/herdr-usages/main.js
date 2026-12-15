import {View,div} from "gpui-kit";
import {v_flex,h_flex} from "gpui-base";
import {checking,exec,theme,setShared,shared,window} from "herdr";
const colors=["#4ab697","#d89b41","#ea6565"];
const claudeSources={"claude-cache":"Claude 캐시",statusline:"상태줄 기록",direct:"CLI 직접 조회"};
const tone=p=>p>=90?2:p>=70?1:0;
const pad=n=>String(n).padStart(2,"0");
function clock(ms){
 const d=new Date(ms);
 return pad(d.getMonth()+1)+"/"+pad(d.getDate())+" "+pad(d.getHours())+":"+pad(d.getMinutes());
}
function reset(ms,now){
 if(!ms)return "초기화 시각 미제공";
 if(ms<=now)return "초기화 시각 경과 · 갱신 대기";
 const m=Math.ceil((ms-now)/60000);
 return clock(ms)+"   ·   "+(m>=1440?Math.floor(m/1440)+"일 ":"")+Math.floor(m/60)%24+"시간 "+m%60+"분 후";
}
const test={rows:[{label:"Check",used:48,reset:Date.now()+600000}],time:Date.now()};
export default class Usage extends View{
 init(_,cx){
  this.data=checking()?{Claude:test,Codex:test,Antigravity:test}:{};
  if(checking())return;
  this.refresh(cx);
  cx.timer.every(60000,cx=>{if(window()?.visible!==false)this.refresh(cx)});
 }
 refresh(cx){
  if(this.busy||checking())return;
  this.busy=true;cx.notify();
  cx.spawn(async cx=>{
   try{
    const r=await exec(NODE_PATH,[HELPER_PATH],{timeout:24000});
    this.data=JSON.parse(r.stdout);this.failed=false;
   }catch{this.failed=true}
   let level=0;
   for(const d of Object.values(this.data)){
    if(!d.error&&!this.failed&&Date.now()-d.time<300000)
     for(const r of d.rows||[])if(!r.reset||r.reset>Date.now())level=Math.max(level,tone(r.used));
   }
   this.busy=false;
   if(shared("drake.usage.warning")!==level)setShared("drake.usage.warning",level);
   cx.notify();
  });
 }
 render(){
  const t=theme(),now=Date.now();
  const txt=(s,c=t.foreground,n=12)=>div().text_size(n).text_color(c).child(s);
  const pair=()=>h_flex().items_center().justify_between().w_full();
  const section=(name,sub,hint)=>{
   const d=this.data[name]||{},old=this.failed||d.error||now-d.time>=300000;
   const box=v_flex().w_full().flex_none().rounded(9).bg(t.surface).p(12).gap(7)
    .child(pair().child(txt(name,t.foreground,15)).child(txt(d.time?clock(d.time):"—",t.muted,11)))
    .child(txt(sub,t.muted,11));
   if(!d.rows?.length){
    const retry=name==="Claude"&&d.error;
    return box.child(txt(this.busy?"조회 중…":retry?"잠시 후 다시 시도해 주세요":hint,t.muted));
   }
   if(old)box.child(txt("이전 기록 · 최신 값 확인 필요",colors[1],11));
   else if(name==="Claude"&&claudeSources[d.source])box.child(txt(claudeSources[d.source],colors[0],11));
   for(const r of d.rows){
    const expired=r.reset&&r.reset<=now,p=r.used,c=expired||old?t.muted:colors[tone(p)];
    const bar=h_flex().w_full().h(5).rounded(2).overflow_hidden().bg(t.selected);
    if(p>0&&!expired)bar.child(div().h(5).w(0).flex_grow(p).bg(c));
    if(p<100)bar.child(div().h(5).w(0).flex_grow(100-p));
    const pct=x=>Number(x.toFixed(2))+"%";
    box.child(txt(r.label,t.foreground,12));
    if(!expired)box.child(pair().child(txt("사용 "+pct(p),t.muted)).child(txt(p===100?"소진":"잔여 "+pct(100-p),c,13))).child(bar);
    box.child(txt(reset(r.reset,now),t.muted,11));
   }
   return box;
  };
  return v_flex().size_full().bg(t.background).p(12).gap(10)
   .child(pair().child(txt("Usages  1.2",t.foreground,15)).child(h_flex().id("usage-refresh").px(8).py(5).rounded(5).bg(t.selected)
    .hover(s=>s.bg(t.hover)).on_click((_,cx)=>this.refresh(cx)).child(txt(this.busy?"조회 중…":"새로고침",t.foreground))))
   .child(txt(this.failed?"수집기 실행 실패 · Node 경로 확인":"로컬 계정   /   60초마다 확인   /   PC 시간",this.failed?colors[2]:t.muted,11))
   .child(v_flex().id("usage-scroll").flex_1().min_h(0).w_full().gap(10).overflow_y_scrollbar()
    .child(section("Claude","01 Opus  ·  02 Sonnet  /  공유 한도","Claude CLI 로그인 및 경로 확인"))
    .child(section("Codex","03  /  Astra  ·  계정 한도","Codex 로그인 및 CLI 확인"))
    .child(section("Antigravity","04  /  Carbon  ·  모델 그룹","agy usage --json 확인")));
 }
}

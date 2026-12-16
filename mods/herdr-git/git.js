// All commands use separate argv entries. The host supplies Herdr exec, tests use real Git.
const hash = id => /^[a-f0-9]{40}([a-f0-9]{24})?$/.test(id);
const lines = text => text.split(/\r?\n/).filter(Boolean);
const chomp = s => s.replace(/\r?\n$/, "");
function ensure(value, message) { if (!value) throw Error(message); }

function parseStatus(raw) {
  const state = { head: "", branch: "", upstream: "", ahead: 0, behind: 0, tracked: 0, untracked: 0, conflicts: [] };
  for (const line of raw.split("\0")) {
    if (!line) continue;
    const [, key, value, behind] = line.split(" ");
    if (line.startsWith("# ")) {
      if (key === "branch.oid" && hash(value)) state.head = value;
      if (key === "branch.head" && value !== "(detached)") state.branch = value;
      if (key === "branch.upstream") state.upstream = value;
      if (key === "branch.ab") { state.ahead = Number(value); state.behind = -Number(behind); }
    } else if (line.startsWith("? ")) state.untracked++;
    else {
      state.tracked++;
      if (line.startsWith("u ")) state.conflicts.push(line.split(" ").slice(10).join(" "));
    }
  }
  return state;
}

// trackshort is language-independent. The long form supplies the counts in
// ahead/behind order, but its words are localized by Git.
export function tracking(upstream, sign, description="") {
  if (!upstream) return {tracking:"none"};
  const counts=(description.match(/[0-9]+/g)||[]).map(Number);
  if (sign==="=") return {tracking:"ok",ahead:0,behind:0};
  if (sign===">" && counts.length===1) return {tracking:"ok",ahead:counts[0],behind:0};
  if (sign==="<" && counts.length===1) return {tracking:"ok",ahead:0,behind:counts[0]};
  if (sign==="<>" && counts.length===2) return {tracking:"ok",ahead:counts[0],behind:counts[1]};
  return {tracking:"missing"};
}

function parseRefs(raw) {
  const refs = [];
  for (const line of lines(raw)) {
    const [ref, id, peeled, symref, upstream, remote, destination, sign, description] = line.split("\t");
    if (symref) continue;
    const [,kind,...parts] = ref.split("/");
    refs.push({ref, kind, name:parts.join("/"), id:peeled || id, upstream, remote, destination,
      ...tracking(upstream,sign,description)});
  }
  return refs;
}

export function targetName(ref) {
  return ref.kind === "remotes" ? ref.name.split("/").slice(1).join("/") : ref.name;
}

export function remoteFor(state,r) {
  const remote=r.remote || (state.remotes.includes("origin") ? "origin" : state.remotes.length===1 ? state.remotes[0] : "");
  return {remote, destination:r.destination || r.ref};
}

export function guard(state, target, action) {
  if (!state.head) return "첫 커밋을 만든 뒤 사용할 수 있습니다.";
  if (!target || !hash(target.id)) return "브랜치나 커밋을 선택해 주세요.";
  if (action==="tag") return "";
  if (state.operation) return state.operation + " 작업을 먼저 완료하거나 취소해 주세요.";
  const current=target.ref==="refs/heads/"+state.branch;
  if (["push","pull","rename","delete"].includes(action) && target.kind!=="heads") return "로컬 브랜치를 선택해 주세요.";
  if (action==="rename") return "";
  if (action==="delete") return current ? "현재 브랜치는 삭제할 수 없습니다." : "";
  if (action==="push" || action==="pull") {
    if (action==="pull" && (!current || !target.remote)) return "업스트림이 있는 현재 브랜치에서 가능합니다.";
    const {remote,destination}=remoteFor(state,target);
    if (!state.remotes.includes(remote) || remote.startsWith("-") || !destination.startsWith("refs/heads/"))
      return "원격 저장소와 업스트림 설정을 확인해 주세요.";
    if (action==="push") return "";
  }
  if (state.tracked) return "추적 중인 파일에 변경이 있습니다. 먼저 커밋하거나 stash에 보관해 주세요.";
  if (["merge","rebase","pick","revert","reset"].includes(action) && !state.branch)
    return "로컬 브랜치를 먼저 체크아웃해 주세요.";
  if (["pull","pick","revert","reset"].includes(action)) return "";
  if (action === "create") return "";
  if (target.kind === "tags") return "태그에서 새 브랜치를 만들 수 있습니다.";
  if (target.ref === "refs/heads/" + state.branch) return "현재 브랜치입니다.";
  if (action === "switch" && target.kind === "remotes" &&
      state.refs.some(r => r.ref === "refs/heads/" + targetName(target)))
    return "같은 이름의 로컬 브랜치가 있습니다. Local에서 선택해 주세요.";
  return "";
}

export function repository(execute, readFile, cwd, on) {
  let rootDir;
  async function git(args, write = false, root = false) {
    const options = write ? [] : ["--no-optional-locks", "-c", "core.fsmonitor=false"];
    const r = await execute("git", ["--no-pager", "-c", "color.ui=false", ...options, ...args],
      { cwd:root && rootDir || cwd, on, timeout:write ? 120000 : 30000 });
    if (r.code !== 0) throw Error((r.stderr || r.stdout || "Git 종료 코드 " + r.code).trim().slice(0,1400));
    return r.stdout;
  }
  async function snapshot() {
    const paths = lines(await git(["rev-parse","--show-toplevel","--absolute-git-dir"]));
    ensure(paths.length === 2, "저장소 경로를 확인할 수 없습니다.");
    const [root, dir] = paths;
    const markers = [["MERGE_HEAD","머지"],["rebase-merge/head-name","리베이스"],
      ["rebase-apply/head-name","리베이스"],["rebase-apply/applying","패치"],
      ["CHERRY_PICK_HEAD","체리픽"],["REVERT_HEAD","되돌리기"],["sequencer/todo","시퀀서"]];
    const [status, refs, remotes, operations] = await Promise.all([
      git(["status","--porcelain=v2","--branch","--no-renames","-z"]),
      git(["for-each-ref","--format=%(refname)%09%(objectname)%09%(*objectname)%09%(symref)%09%(upstream)%09%(upstream:remotename)%09%(upstream:remoteref)%09%(upstream:trackshort)%09%(upstream:track,nobracket)",
        "refs/heads","refs/remotes","refs/tags"]),
      git(["remote"]),
      Promise.all(markers.map(async ([file,label]) => (await readFile(dir+"/"+file,{on})) == null ? "" : label))
    ]);
    rootDir=root;
    const state=parseStatus(status), branches=parseRefs(refs);
    const active=branches.find(r=>r.ref==="refs/heads/"+state.branch);
    return {...state, root, dir, remotes:lines(remotes), refs:branches, tracking:active?.tracking,
      operation:operations.find(Boolean) || ""};
  }
  async function history(revision, limit, file) {
    ensure(revision === "all" || hash(revision), "커밋 해시를 확인해 주세요.");
    const args = ["--literal-pathspecs","log","--date-order","--no-show-signature","--format=%H%x00%P%x00%an%x00%ct%x00%s",
      "-n",String(limit+1),revision === "all" ? "--all" : revision,"--",...(file?[file]:[])];
    const records = lines(await git(args,false,true));
    const commits = records.slice(0,limit).map(line => {
      const [id,parents,author,seconds,subject] = line.split("\0");
      return {id,parents:parents.split(" ").filter(Boolean),author,time:Number(seconds)*1000,subject};
    });
    return { commits, more:records.length>limit };
  }
  // Merge details compare against the first parent. Root commits compare against the empty tree.
  function changes(commit, options, paths=[]) {
    ensure(hash(commit.id) && commit.parents.every(hash), "커밋 해시 오류");
    const between = commit.parents.length ? [commit.parents[0],commit.id] : ["--root",commit.id];
    return git(["--literal-pathspecs","diff-tree","--no-commit-id","--no-ext-diff","--no-textconv",
      "--no-renames","-r",...options,...between,"--",...paths],false,true);
  }
  async function details(commit) {
    const raw = await changes(commit,["--name-status","-z"]);
    const body = await git(["show","--no-show-signature","-s","--format=%B",commit.id,"--"]);
    const parts = raw.split("\0"), files = [];
    for (let i=0;i+1<parts.length;i+=2) files.push({status:parts[i],path:parts[i+1]});
    return {body:body.trim(),files};
  }
  const patch = (commit,file) => changes(commit,["-p"],file?[file]:[]);
  async function compare(from,to) {
    ensure(hash(from)&&hash(to),"비교할 커밋을 확인해 주세요.");
    return git(["diff","--no-ext-diff","--no-textconv","--stat","-p",from,to,"--"],false,true);
  }
  async function change(before, target, action, name = "", options = {}) {
    const commit=target.kind==="commit";
    const allowed=commit ? ["create","tag","pick","revert","reset"] :
      ["merge","switch","create","rename","delete","push","pull","rebase","tag"];
    ensure(allowed.includes(action),"지원하지 않는 작업입니다.");
    const state = await snapshot();
    const actual = commit ? target : state.refs.find(r => r.ref === target.ref);
    ensure(state.root === before.root && state.dir === before.dir && state.head === before.head &&
      state.branch === before.branch && actual && actual.id === target.id,
      "저장소 또는 브랜치가 변경됐습니다. 다시 확인해 주세요.");
    const reason = guard(state,actual,action);
    ensure(!reason,reason);
    name=name.trim();
    if (commit) await git(["cat-file","-e",actual.id+"^{commit}"]);
    if (action==="tag") {
      ensure(name && !name.startsWith("-"),"태그 이름을 확인해 주세요.");
      await git(["check-ref-format","refs/tags/"+name]);
      const message=options.message?.trim();
      await git(["tag",...(message?["-a","-m",message]:["--no-sign"]),"--",name,actual.id],true);
      return "로컬 태그 "+name+" 생성 완료 · "+actual.id.slice(0,10);
    }
    if (action==="pick" || action==="revert") {
      const parents=actual.parents || [];
      const mainline=options.parent || 1;
      ensure(Number.isInteger(mainline) && mainline>=1 && mainline<=Math.max(1,parents.length),"기준 부모를 확인해 주세요.");
      await git([action==="pick"?"cherry-pick":"revert","--no-edit",
        ...(parents.length>1?["-m",String(mainline)]:[]),actual.id],true);
      return action==="pick"?"Cherry-Pick 완료":"Revert 커밋 생성 완료";
    }
    if (action==="reset") {
      const mode=options.mode || "soft";
      ensure(["soft","mixed","keep","hard"].includes(mode),"Reset 모드를 확인해 주세요.");
      if (mode==="hard") {
        ensure(!state.untracked && name===state.branch,"Hard Reset은 미추적 파일이 없고 현재 브랜치 이름을 입력해야 합니다.");
        // Never let hard reset remove an ignored file obstructing the target tree.
        const ignored=(await git(["ls-files","--others","--ignored","--exclude-standard","-z"],false,true)).split("\0").filter(Boolean);
        if (ignored.length) {
          const paths=(await git(["ls-tree","-rz","--name-only",actual.id],false,true)).split("\0");
          const keys=new Set(), dirs=new Set();
          for (const path of paths) {
            const key=path.toLowerCase();
            keys.add(key);
            for (let i=key.indexOf("/");i>=0;i=key.indexOf("/",i+1)) dirs.add(key.slice(0,i));
          }
          for (const path of ignored) {
            const key=path.toLowerCase();
            ensure(!dirs.has(key) && !keys.has(key),"무시된 파일과 충돌합니다.");
            for (let i=key.indexOf("/");i>=0;i=key.indexOf("/",i+1))
              ensure(!keys.has(key.slice(0,i)),"무시된 파일과 충돌합니다.");
          }
        }
      }
      await git(["reset","--"+mode,actual.id],true);
      return "Reset ("+mode+") 완료 · 이전 HEAD "+state.head.slice(0,10);
    }
    if (action==="push" || action==="pull") {
      const {remote,destination}=remoteFor(state,actual), planned=remoteFor(before,target);
      ensure(remote===planned.remote && destination===planned.destination,"업스트림이 변경되었습니다.");
      const args=action==="push" ? ["push","--no-force","--no-follow-tags","--no-recurse-submodules",
        ...(actual.remote?[]:["--set-upstream"]),"--",remote,actual.ref+":"+destination] :
        ["pull","--ff-only","--no-rebase","--no-autostash","--no-recurse-submodules","--",remote,destination];
      await git(["-c","credential.interactive=false",...args],true);
      return action+" 완료 · "+remote;
    }
    if (action==="delete") {
      await git(["branch","-d","--",actual.name],true);
      return actual.name+" 로컬 브랜치 삭제 완료";
    }
    if (action==="rebase") {
      await git(["rebase","--no-autostash","--no-update-refs",actual.id],true);
      return state.branch+" 리베이스 완료";
    }
    if (action === "merge") {
      await git(["merge","--no-edit","--no-autostash","--no-overwrite-ignore","--no-squash",
        "--commit","--",actual.ref],true);
      return actual.name + " → " + state.branch + " 머지 완료";
    }
    const local = action === "create" || action==="rename" ? name : targetName(actual);
    ensure(local && !local.startsWith("-") && local !== "HEAD" && !local.includes("@{"),"브랜치 이름을 확인해 주세요.");
    ensure(chomp(await git(["check-ref-format","--branch",local])) === local,"브랜치 이름이 올바르지 않습니다.");
    if (action==="rename") {
      await git(["branch","-m","--",actual.name,local],true);
      return actual.name+" → "+local+" 이름 변경 완료";
    }
    const args = ["switch","--no-guess","--no-overwrite-ignore"];
    if (action === "create") args.push("--no-track","-c",local,actual.id);
    else if (actual.kind === "remotes") args.push("--track","-c",local,actual.ref);
    else args.push(local);
    await git(args,true);
    return local + " 체크아웃 완료";
  }
  async function fetch(background=false) {
    await git(["-c","credential.interactive=false","fetch","--all","--no-prune","--no-recurse-submodules",
      ...(background?["--no-write-fetch-head","--no-auto-maintenance"]:[])],true);
  }
  return {snapshot,history,details,patch,compare,change,fetch};
}

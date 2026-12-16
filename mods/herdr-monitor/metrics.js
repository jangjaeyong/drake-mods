export function elapsed(now, start) {
  if (!Number.isFinite(start) || start <= 0 || start > now) return "—";
  const secs = Math.floor((now - start) / 1000);
  const pad = n => String(n).padStart(2, "0");
  const hours = Math.floor(secs / 3600);
  return (hours ? hours + ":" : "") + pad(Math.floor(secs / 60) % 60) + ":" + pad(secs % 60);
}

export function activeTabRows(spaces, agents, panes, terminals) {
  const space = spaces.find(s => s.active);
  const tab = space?.tabs.find(t => t.active);
  if (!space?.id || !tab?.id) return [];

  // Filter before building the family tree. A helper with its own pane in
  // another tab must not reappear through its parent's terminal address.
  const outside = new Set();
  for (const a of agents) {
    if (a.space !== space.id || a.tab !== tab.id) outside.add(a.address);
  }
  for (const p of panes) {
    if (p.terminal && p.tab !== tab.id) outside.add(p.terminal);
  }
  return agentRows(
    agents.filter(a => !outside.has(a.address)),
    panes.filter(p => p.tab === tab.id),
    terminals.filter(t => !outside.has(t.address))
  );
}

export function agentRows(agents, panes, terminals) {
  const byPane = new Map(panes.map(p => [p.pane, p]));
  const byAddress = new Map(terminals.map(t => [t.address, t]));
  const byTerminal = new Map(panes.filter(p => p.terminal).map(p => [p.terminal,p]));
  const listed = new Map(agents.map(a => [a.address,a]));
  const children = new Map();
  for (const t of terminals) {
    if (!t.parent || t.state !== "live" || t.address === t.parent) continue;
    if (!children.has(t.parent)) children.set(t.parent,[]);
    children.get(t.parent).push(t.address);
  }
  // Traverse from listed ancestors first. A helper may have its own pane and
  // appear in agents() as well. Detached helpers can only be opened in a peek.
  const rank = { blocked:0, working:1, done:2, idle:3 };
  const sorted = [...agents].sort((a,b) => rank[a.status] - rank[b.status] || Number(!!b.pinned) - Number(!!a.pinned));
  const seen = new Set(), rows = [];
  function visit(address,depth) {
    if (seen.has(address)) return;
    seen.add(address);
    const t = byAddress.get(address), a = listed.get(address);
    const pane = a ? byPane.get(a.pane) : byTerminal.get(address);
    const name = pane?.terminal === address ? pane.name : a?.pane_name;
    const program = a?.program || t?.program;
    const programName = program?.name || a?.app || t?.template || "Terminal";
    const row = { address, depth, program, programName, pane:a?.pane || pane?.pane,
      status:a?.status || (t?.status === "error" ? "blocked" : t?.status || "unknown"),
      name:name || t?.name || a?.title || t?.template || a?.tab_name || programName,
      focused:a?.focused || pane?.focused, space_name:a?.space_name,
      created:t?.created_ms, since:a?.since ?? t?.status_ms };
    rows.push(row);
    const start = rows.length;
    for (const child of children.get(address) || []) visit(child,depth+1);
    row.descendants = rows.length - start;
  }
  const nested = new Set([...children.values()].flat());
  for (const a of sorted) if (!nested.has(a.address)) visit(a.address,0);
  // Keep agents whose parent is absent, parked, or no longer running.
  for (const a of sorted) visit(a.address,0);
  return rows;
}

export function expandedRows(rows,folded) {
  const visible = [];
  for (let i=0; i<rows.length; i++) {
    const row = rows[i];
    visible.push(row);
    if (folded.has(row.address)) i += row.descendants;
  }
  return visible;
}

function find(root, id) {
  if (root?.id === id) return root;
  for (const child of root?.children ?? []) {
    const node = find(child, id);
    if (node) return node;
  }
}

export function visible(root) {
  const panel = find(root, "panel");
  return !!panel && !panel.hidden && find(panel, "panel-body")?.active === "monitor";
}

const percent = value => Math.min(100, Math.max(0, value * 100));
export function measure(now, before) {
  const elapsedMs = now.time - before?.time;
  const delta = now.ticks - before?.ticks;
  const valid = elapsedMs > 0 && elapsedMs <= 15000 && delta > 0 && now.cores > 0 && now.cores === before?.cores;
  const cpu = valid ? percent(1 - (now.idle - before.idle) / delta) : null;
  const previous = new Map((before?.processes ?? []).map(p => [p.pid, p]));
  const processes = now.processes?.map(p => {
    const last = previous.get(p.pid);
    const matched = valid && last && last.name === p.name && last.start === p.start &&
      Number.isFinite(last.ms) && Number.isFinite(p.ms) && p.ms >= last.ms;
    return { pid:p.pid, name:p.name, rss:p.rss,
      cpu: matched ? percent((p.ms - last.ms) / elapsedMs / now.cores) : null };
  }) ?? null;
  return { time:now.time, cpu, cores:now.cores, memory:percent(1 - now.free / now.total),
    used:now.total - now.free, total:now.total, processes };
}

export function topProcesses(processes, sort) {
  return [...processes].sort((a,b) => (b[sort] ?? -1) - (a[sort] ?? -1) || b.rss - a.rss).slice(0, 6);
}

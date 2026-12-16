// Lanes are the parent commits that have not been visited in topological order yet.
export function graph(commits) {
  let lanes = [], next = 0;
  return commits.map(commit => {
    const before = lanes.slice();
    let at = lanes.findIndex(l => l.id === commit.id);
    if (at < 0) { at = lanes.length; lanes.push({id:commit.id,color:next++}); }
    const [node] = lanes.splice(at,1);
    const edges = [];
    let pos = at;
    for (const [i,id] of commit.parents.entries()) {
      if (!lanes.some(l => l.id === id)) lanes.splice(pos++,0,{id,color:i ? next++ : node.color});
    }
    before.forEach((lane,i) => {
      if (lane === node) edges.push({from:i,to:at,color:lane.color,half:"in"});
      else edges.push({from:i,to:lanes.indexOf(lane),color:lane.color});
    });
    for (const id of commit.parents) {
      const to = lanes.findIndex(l => l.id === id);
      edges.push({from:at,to,color:lanes[to].color,half:"out"});
    }
    return {at,color:node.color,edges,width:Math.max(at+1,before.length,lanes.length)};
  });
}

// Folders are keyed by full ref prefixes so Local and Remote collapse independently.
export function tree(refs, folded, filter) {
  const rows = [], q = filter.trim().toLowerCase();
  function visit(items, depth, prefix) {
    const groups = new Map();
    for (const r of items) {
      const part = r.name.slice(prefix.length).split("/")[0];
      if (!groups.has(part)) groups.set(part,[]);
      groups.get(part).push(r);
    }
    for (const [part, group] of groups) {
      if (group[0].name === prefix+part) rows.push({text:part,depth,ref:group[0]});
      else {
        const key = group[0].kind+"/"+prefix+part;
        const open = !!q || !folded.has(key);
        rows.push({text:part,key,open,depth});
        if (open) visit(group,depth+1,prefix+part+"/");
      }
    }
  }
  for (const [kind,label] of [["heads","Local"],["remotes","Remote"],["tags","Tags"]]) {
    const items = refs.filter(r=>r.kind===kind && r.name.toLowerCase().includes(q));
    const open = !!q || !folded.has(kind);
    rows.push({text:label, key:kind, count:items.length, depth:0, open});
    if (open) visit(items,1,"");
  }
  return rows;
}

export function matching(commits, query) {
  const q = query.trim().toLowerCase();
  return commits.filter(c => !q || [c.id,c.author,c.subject].some(v=>v.toLowerCase().includes(q)));
}

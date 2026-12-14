'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Refuse ambiguous matches when Herdr changes its rendering code.
function patch(source, anchor, replacement) {
  if (source.split(anchor).length !== 2) throw Error('Unsupported Herdr version: ' + anchor);
  return source.replace(anchor, () => replacement);
}

function patchAgents(source) {
  // Share one live snapshot with the original automatic title calculation.
  let js = patch(source, 'function labelsFor(list)', 'function labelsFor(list, paneList)');
  js = patch(js, 'for (const pane of panes())', 'for (const pane of paneList)');
  js = patch(js, 'labelsFor(ordered.map(({ agent }) => agent))',
    'labelsFor(ordered.map(({ agent }) => agent), paneList)');
  js = patch(js, 'const list = agents().map(agent => {', `const paneList = panes();
    const byTerminal = new Map(paneList.filter(p => p.terminal).map(p => [p.terminal, p]));
    const list = agents().map(agent => {
      const pane = byTerminal.get(agent.address);
      // A null name on a matching pane means Rename was cleared.
      if (pane && pane.pane === agent.pane) agent = { ...agent, pane_name: pane.name };`);

  js = patch(js, 'const full = byPriority || a.pinned;',
    'const full = !a.pane_name && (byPriority || a.pinned);');
  js = patch(js, 'const title = full ?', 'const title = a.pane_name ? a.pane_name : full ?');
  js = patch(js, '.tooltip([a.space_name, detail, machine]',
    '.tooltip([a.pane_name, a.space_name, detail, machine]');
  js = patch(js, '.tooltip(`${a.space_name} · ${a.tab_name}`)',
    '.tooltip(a.pane_name || `${a.space_name} · ${a.tab_name}`)');
  // Nested helpers have a terminal address but need not have an AgentInfo.
  js = patch(js, '{ terminal: k, status, lines: ', '{ terminal: k, paneName: byTerminal.get(k.address)?.name, status, lines: ');
  js = patch(js, '{ terminal: k, status, lines }', '{ terminal: k, paneName, status, lines }');
  return patch(js, '.child(k.name || k.template', '.child(paneName || k.name || k.template');
}

function cloneSide(app, target) {
  const source = path.join(app, 'mods', 'sheet-side');
  fs.cpSync(source, target, { recursive: true, errorOnExist: true, force: false });
  for (const file of fs.readdirSync(target).filter(f => f.endsWith('.js'))) {
    const dest = path.join(target, file);
    const original = fs.readFileSync(dest, 'utf8');
    let js = original.replaceAll('mods/sheet-side/', 'mods/drake-side/')
      .replaceAll('mod: "sheet-side"', 'mod: "drake-side"');
    // Herdr's check loads main.js without layout props. Check the Agents view.
    if (file === 'main.js') js = patch(js, 'options?.part ?? "spaces"', 'options?.part ?? "agents"');
    if (file === 'agents.js') js = patchAgents(js);
    if (js !== original) fs.writeFileSync(dest, js);
  }
  if (!fs.existsSync(path.join(target, 'agents.js'))) throw Error('Unsupported Herdr version: missing agents.js');
}

module.exports = { cloneSide, patch, patchAgents };

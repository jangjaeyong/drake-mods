'use strict';
// Run against the installed Herdr sources, never against the active layout.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { join } = path;
const source = process.env.HERDR_APP_HOME || join(os.homedir(), '.config', 'herdr-app');
const read = f => fs.readFileSync(f, 'utf8');
const write = (f, data) => fs.writeFileSync(f, JSON.stringify(data, null, 2));
const json = f => JSON.parse(read(f));
const find = (node, id) => node.id === id ? node : node.children?.map(c => find(c, id)).find(Boolean);

// Capture the actual AgentList's text, tooltips and actions while ignoring GPUI styling.
function element(icon) {
  const node = { icon, items: [] };
  const view = new Proxy(node, { get(target, key) {
    if (key in target) return target[key];
    return (...args) => {
      if (key === 'when' && args[0]) args[1](view);
      if (key === 'child') target.items.push(args[0]);
      if (key === 'children') target.items.push(...args[0]);
      if (key === 'id') target.id = args[0];
      if (key === 'tooltip') target.tip = args[0];
      if (key === 'on_click') target.click = args[0];
      return view;
    };
  }});
  return view;
}
function flatten(node) {
  if (typeof node === 'string') return [node];
  return [node, ...node.items.flatMap(flatten)];
}
function testRows(side) {
  const program = { name: 'Claude Code', key: 'claude', agent: true, icon: 'claude.svg' };
  const list = ['t1','t2','remote/t1','t4','t5','t6'].map((address, i) => ({
    address, pane: 'p'+i, space: 's', space_name: 'Repo', tab: 'tab', tab_name: 'Tab',
    title: 'Task '+i, pinned: !i, seq: i, program, pane_name: null,
    status: ['working','working','idle','blocked','done','idle'][i],
  }));
  const panes = list.map((a, i) => ({
    terminal: a.address, pane: a.pane, tab: a.tab, program, title: a.title, name: '패널 '+i,
  })).reverse();
  panes.push({ terminal: null, name: 'Mod' });
  const terminals = list.map(a => ({ ...a, state: 'live', parent: a.address === 't6' ? 't2' : null }));
  let grouped = false, order, clicked;
  const code = read(join(side, 'agents.js')).replace(/^import .*;$/gm, '').replace(/^export /gm, '');
  const AgentList = vm.runInNewContext(code + '\nAgentList', {
    div: element, h_flex: element, svg: element, image: element,
    localStorage: { getItem: () => null }, layoutOptions: () => ({}), focused: () => null,
    panes: () => panes, agents: () => list, terminals: () => terminals,
    spaces: () => [{ tabs: [{ id: 'tab', name: 'Tab' }] }],
    shared: () => grouped ? 'grouped' : null, setAgentOrder: ids => { order = [...ids]; },
    run: (cmd, args) => { clicked = [cmd, args.pane || args.terminal]; },
  });
  const view = new AgentList({}, false);
  view.idleOpen = true;
  const render = (rail = false) => view.rows({}, rail).flatMap(flatten);
  const row = (nodes, address) => nodes.find(n => n.id === 'agent-'+address);
  const nodes = render();
  for (const [i,a] of list.entries()) {
    const item = i === 5 ? nodes.find(n => n.id === 'helper-t2-t6') : row(nodes,a.address);
    const content = flatten(item);
    assert.ok(content.includes('패널 '+i));
    assert.ok(content.some(n => n.icon === program.icon));
    if (i !== 5) assert.ok(content.includes('<1m'));
    item.click();
    assert.deepEqual(clicked, ['pane.focus', i === 5 ? a.address : a.pane]);
  }
  assert.ok(nodes.some(n => n.icon === 'mods/workspace-chrome/spinner.svg'));
  const originalOrder = order;
  const p = panes.find(p => p.terminal === 't2');
  p.name = '123';
  assert.ok(flatten(row(render(),'t2')).includes('123'));
  assert.deepEqual(order, originalOrder);
  assert.equal(row(render(true),'t2').tip, '123');
  grouped = true;
  assert.ok(flatten(row(render(),'t2')).includes('123'));
  assert.ok(flatten(row(render(),'t1')).includes('패널 0'));
  list[1].pane_name = 'stale';
  p.name = null;
  assert.ok(flatten(row(render(),'t2')).includes('Task 1'));
  grouped = false;
  const restored = flatten(row(render(),'t2'));
  assert.ok(restored.includes('Repo') && restored.includes('· Task 1'));
  assert.ok(flatten(row(render(),'remote/t1')).includes('패널 2'));
  assert.equal(row(render(true),'t2').tip, 'Repo · Tab');
  p.pane = 'different-pane';
  p.name = 'unrelated';
  list[1].pane_name = null;
  assert.ok(!flatten(row(render(),'t2')).includes('unrelated'));
  panes.splice(panes.indexOf(p),1);
  list[1].pane_name = 'From AgentInfo';
  assert.ok(flatten(row(render(),'t2')).includes('From AgentInfo'));
  console.log('Agent rows, Rename, clear, grouping, helper, rail and focus passed');
}

function testSetup(app) {
  const mods = join(app,'mods'), layouts = join(app,'layouts');
  const side = join(mods,'drake-side'), panel = join(mods,'drake-usages');
  const data = join(app,'data','drake-usages'), layout = join(layouts,'drake-usages.json');
  const manifest = join(data,'installed.json');
  const env = { ...process.env, HERDR_APP_HOME: app, CLAUDE_CONFIG_DIR: join(app,'fake-claude') };
  function setup(op, failure) {
    const result = spawnSync(process.execPath, [join(__dirname,'setup.cjs'),op,'--offline'],
      { env, encoding: 'utf8', windowsHide: true });
    if (failure) {
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, failure);
    } else assert.equal(result.status, 0, result.stdout + result.stderr);
  }
  fs.mkdirSync(layouts);
  fs.copyFileSync(join(source,'layouts','main.json'),join(layouts,'main.json'));
  for (const mod of ['sheet-side','sheet-tabs']) {
    require('../herdr-common/env.cjs').copyTree(join(source,'mods',mod),join(mods,mod));
  }
  const shipped = join(mods,'sheet-side','agents.js'), original = read(shipped);
  setup('install');
  const installed = json(layout);
  assert.equal(find(installed,'agents').content.mod,'drake-side');
  assert.equal(find(installed,'spaces').content.mod,'sheet-side');
  assert.equal(find(installed,'usages').content.mod,'drake-usages');
  assert.equal(find(installed,'tabs').content.mod,'drake-tabs');
  testRows(side);
  setup('rollback',/No update backup/);

  // Represent a v1.1 installation with an older v1.0 backup and a custom width.
  const legacy = json(manifest);
  delete legacy.version;
  legacy.paths = legacy.paths.filter(f => f !== side);
  write(manifest,legacy);
  find(installed,'agents').content.mod = 'sheet-side';
  find(installed,'sidebar').size.px = 321;
  write(layout,installed);
  const main = join(panel,'main.js');
  fs.writeFileSync(main,read(main).replace('Usages  1.2','Usages  1.1'));
  const before = [manifest,layout,main,join(data,'paths.json'),join(data,'collector.cjs')];
  const contents = before.map(read);
  fs.mkdirSync(join(data,'backup-v1'));
  fs.writeFileSync(join(data,'backup-v1','main.js'),'older');
  setup('update',/Name conflict/);
  assert.deepEqual(before.map(read),contents);
  fs.rmSync(side,{recursive:true});
  fs.writeFileSync(shipped,'// incompatible');
  setup('update',/Unsupported Herdr version/);
  assert.deepEqual(before.map(read),contents);
  assert.ok(!fs.existsSync(side));
  fs.writeFileSync(shipped,original);
  setup('update');
  setup('update');
  const updated = json(layout);
  assert.equal(find(updated,'agents').content.mod,'drake-side');
  find(updated,'agents').content.mod = 'sheet-side';
  assert.deepEqual(updated,installed);
  assert.match(read(main),/Usages  1\.2/);
  setup('rollback');
  assert.deepEqual(before.map(read),contents);
  assert.ok(!fs.existsSync(side));
  assert.equal(read(join(data,'backup-v1','main.js')),'older');
  setup('update');
  const resized = json(layout);
  find(resized,'sidebar').size.px = 360;
  write(layout,resized);
  setup('rollback');
  assert.equal(find(json(layout),'sidebar').size.px,360);
  assert.equal(find(json(layout),'agents').content.mod,'sheet-side');
  setup('update');
  setup('remove');
  for (const f of [...legacy.paths,side]) assert.ok(!fs.existsSync(f));
  assert.equal(read(shipped),original);
  assert.equal(read(join(layouts,'main.json')),read(join(source,'layouts','main.json')));
  console.log('Herdr checks, install, conflicts, update, repeat, rollback and removal passed');
}

const temp = fs.mkdtempSync(join(os.tmpdir(),'herdr usages-'));
try { testSetup(temp); }
finally { fs.rmSync(temp,{recursive:true,force:true}); }

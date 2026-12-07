const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const context = vm.createContext({ window: {} });
for (const file of ['demo-data.js', 'pool.js', 'rules.js', 'engine.js', 'routes.js']) {
  vm.runInContext(readFileSync(join(__dirname, '..', 'src', file), 'utf8'), context, { filename: file });
}

const { SG_DATA: data, SG_ROUTES: routes, SG_RULES: rules } = context.window;
const options = {
  coreId: '烛煌', bondName: '炎', targetNeed: 6,
  secondaryBonds: ['迅捷', '奥术'],
  locked: ['风絮', '焰尾'].map(id => ({ id, elite: false })),
};
const overlap = data.chars.filter(card => ['炎', '奥术'].every(name => card.bonds.includes(name)));
assert.equal(overlap.map(card => card.name).join('、'), '夕');

for (const { banned, maxSize, feasible } of [
  { banned: [], maxSize: 8, feasible: true },
  { banned: ['夕'], maxSize: 8, feasible: false },
  { banned: ['夕'], maxSize: 9, feasible: true },
]) {
  const { late, endgameBlocked } = routes.plan({ ...options, banned, maxSize });
  assert.equal(late.length > 0, feasible);
  for (const { squad } of late) {
    const ids = new Set(squad.map(slot => slot.id));
    const active = new Map(rules.evaluate(squad).map(row => [row.bond.name, row]));
    assert.ok(squad.length <= maxSize);
    assert.ok(['烛煌', '风絮', '焰尾'].every(id => ids.has(id)));
    assert.ok(banned.every(id => !ids.has(id)));
    assert.ok(active.get('炎').advanced && active.get('炎').actual >= 6);
    assert.ok(active.get('迅捷').active && active.get('奥术').active);
    assert.ok(rules.hasHealer(squad));
  }
  console.log(`${maxSize} 位，夕${banned.length ? '禁用' : '可用'}：${late.length} 套`);
  if (late.length) console.log(`  ${late[0].squad.map(({ id }) => id).join('、')}`);
  else console.log(`  ${endgameBlocked}`);
}

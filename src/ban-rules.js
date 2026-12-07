(() => {
  'use strict';

  // 仅供用户主动点击交叉预选时参考，实际禁用始终以最终勾选名单为准。
  const bonds = window.SG_DATA.bonds.filter(bond => ['核心', '附加'].includes(bond.category));
  const byBond = new Map(bonds.map(bond => [bond.name, bond]));
  const protectedBonds = new Set(['协防干员', '独行', '绝技']);
  const asSet = values => new Set(Array.isArray(values) || values instanceof Set ? values : []);

  function cardsByName() {
    const cards = new Map();
    for (const card of window.SG_DATA.chars) {
      if (!window.SG_POOL.isStrategyCard(card) && !cards.has(card.name)) cards.set(card.name, card);
    }
    return cards;
  }

  function infer(selectedBonds) {
    const selected = asSet(selectedBonds);
    for (const name of protectedBonds) selected.delete(name);
    const inferred = new Map();
    for (const [name, card] of cardsByName()) {
      const majors = card.bonds.filter(bond => byBond.get(bond)?.category === '核心');
      const category = majors.length ? '核心' : '附加';
      const required = majors.length ? majors : card.bonds.filter(bond => byBond.get(bond)?.category === '附加');
      if (!required.length || !required.every(bond => selected.has(bond))) continue;
      const label = category === '核心' ? '大盟约' : '小盟约';
      const reason = required.length === 1
        ? `${label}「${required[0]}」被禁用`
        : `所属${required.length}个${label}均被禁用：${required.join('、')}`;
      inferred.set(name, { name, id: card.id, category, bonds: required, reason });
    }
    return inferred;
  }

  window.SG_BAN_RULES = { bonds, infer };
})();

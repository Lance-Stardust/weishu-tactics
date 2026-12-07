(() => {
  'use strict';

  const data = window.SG_DATA;
  const tiers = [5, 6];
  const presetLimit = 6;
  const runLimit = 2;
  const strategies = {
    eunectes: { id: 'eunectes', name: '森蚺', grantedIds: ['“暴躁铁皮”'] },
    shapeshifter: { id: 'shapeshifter', name: '变形者集群', grantedIds: [] },
    sussurro: { id: 'sussurro', name: '苏苏洛', grantedIds: [] },
    pith: { id: 'pith', name: 'Pith', grantedIds: ['盟约·辅助干员'] },
    wang: { id: 'wang', name: '望', grantedIds: [] },
    narantuya: { id: 'narantuya', name: '娜仁图亚', grantedIds: [] },
    lolo: { id: 'lolo', name: '洛洛', grantedIds: [] },
    gladiia: { id: 'gladiia', name: '歌蕾蒂娅', grantedIds: [] },
    flametail: { id: 'flametail', name: '焰尾', grantedIds: [] },
    kjera: { id: 'kjera', name: '耶拉', grantedIds: [] },
    tailor: { id: 'tailor', name: '裁度', grantedIds: [] },
    recitative: { id: 'recitative', name: '复奏', grantedIds: [] },
    thorns: { id: 'thorns', name: '引星棘刺', grantedIds: [] },
  };
  const strategyByCard = new Map(Object.values(strategies).flatMap(strategy => (
    strategy.grantedIds.map(id => [id, strategy])
  )));
  const baseCount = data.chars.length;
  const records = [...window.SG_EXPANSION_A, ...window.SG_EXPANSION_B];
  const variants = new Map();
  const seen = new Set();

  for (const [name, bonds, job, screenshot, branch] of records) {
    if (seen.has(name) || !bonds.length || bonds.some(bond => !Object.hasOwn(data.bondMembers, bond))) {
      throw new Error(`扩充数据需核对：${name}`);
    }
    seen.add(name);
    for (const tierNum of tiers) {
      const card = {
        id: `exp:${tierNum}:${name}`, name, tierNum, tier: tierNum === 5 ? 'Ⅴ' : 'Ⅵ',
        bonds, job, branch, screenshot, isExpansion: true, proto: '', tags: ['自选扩充'], type: '', orig: '', adv: '',
      };
      variants.set(card.id, card);
      data.chars.push(card);
      for (const bond of card.bonds) data.bondMembers[bond].push(card.id);
    }
  }

  const byId = new Map(data.chars.map(card => [card.id, card]));
  const names = new Set(data.chars.filter(card => !isStrategyCard(card)).map(card => card.name));
  const catalog = [...variants.values()];

  function isStrategyCard(card) {
    return strategyByCard.has(typeof card === 'string' ? card : card?.id);
  }

  function normalizeStrategy(value) {
    return typeof value === 'string' && Object.hasOwn(strategies, value) ? value : '';
  }

  function strategyGrants(strategyId) {
    return strategies[normalizeStrategy(strategyId)]?.grantedIds || [];
  }

  function excludedStrategyIds(strategyId) {
    return [...strategyByCard.keys()].filter(id => strategyByCard.get(id).id !== strategyId);
  }

  function readPreset(saved) {
    const usedNames = new Set();
    return Object.fromEntries(tiers.map(tier => {
      const valid = [];
      for (const id of Array.isArray(saved?.[tier]) ? saved[tier] : []) {
        const card = variants.get(id);
        if (card?.tierNum !== tier || usedNames.has(card.name)) continue;
        usedNames.add(card.name);
        valid.push(id);
        if (valid.length === presetLimit) break;
      }
      return [tier, valid];
    }));
  }

  function readRun(saved, preset, blocked) {
    const wanted = new Set(Array.isArray(saved) ? saved : []);
    return new Set(tiers.flatMap(tier => preset[tier].filter(id => wanted.has(id) && !blocked.has(id)).slice(0, runLimit)));
  }

  function selectable(id, state) {
    const card = variants.get(id);
    return Boolean(card && state.expansionPreset[card.tierNum].includes(id) && !state.expansionBlocked.has(id) && !state.banned.has(card.name));
  }

  function inRun(card, state) {
    const strategy = strategyByCard.get(card.id);
    if (strategy) return state.strategyId === strategy.id;
    return !card.isExpansion || state.expansionRun.has(card.id);
  }

  function reason(id, state) {
    const card = byId.get(id);
    if (!card) return '未知干员';
    const strategy = strategyByCard.get(id);
    if (strategy) return inRun(card, state) ? '' : `需选择「${strategy.name}」策略`;
    if (state.banned.has(card.name)) return '本局禁用';
    if (card.isExpansion && state.expansionBlocked.has(id)) return '本局不可选';
    if (!inRun(card, state)) return '未进入本局池';
    return '';
  }

  function excluded(state) {
    return new Set(data.chars.filter(card => reason(card.id, state)).map(card => card.id));
  }

  window.SG_POOL = { baseCount, names, tiers, presetLimit, runLimit, catalog, strategies, isStrategyCard, normalizeStrategy, strategyGrants, excludedStrategyIds, readPreset, readRun, inRun, reason, excluded, selectable };
})();

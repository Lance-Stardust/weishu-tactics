(() => {
  'use strict';

  const { chars, bonds, bondMembers, equips } = window.SG_DATA;
  const { excludedStrategyIds, strategyGrants } = window.SG_POOL;
  const charById = new Map(chars.map((char) => [char.id, char]));
  const emptyCounts = Object.fromEntries(bonds.map(({ name }) => [name, 0]));
  const HARMONY = '调和';
  const SOLO = '独行';
  const AID = '助力';
  const MORPH = '变形同构体';
  const GEAR_RESERVE_CAP = 5;
  const equipByName = new Map(equips.map(equip => [equip.name, equip]));
  // Source: https://prts.wiki/w/变形同构体 (device talent).
  const gearBonds = new Map(Object.entries({
    炎国短刀: '炎', 阿戈尔重刃: '阿戈尔', 萨尔贡浓茶: '萨尔贡', 伊比利亚骨刺刀: '伊比利亚',
    莱塔尼亚小鼓: '莱塔尼亚', 谢拉格不融冰: '谢拉格', 乌萨斯呼吸器: '乌萨斯',
    卡西米尔竞技旗: '卡西米尔', 叙拉古正装: '叙拉古', 精准狙击镜: '精准', 突袭手雷: '突袭',
    坚守盾牌: '坚守', 不屈弹射器: '不屈', 迅捷作战粮: '迅捷', 灵巧涡轮手套: '灵巧',
    奥术法阵: '奥术', 聚合急救箱: '聚合',
  }));
  for (const { name } of equips) if (name.endsWith('维式重锤')) gearBonds.set(name, '维多利亚');

  function gearLimit({ id, elite }) {
    return id === '“暴躁铁皮”' ? (elite ? 6 : 4) : 2;
  }

  function hasAdvancedGear(equip) {
    return Boolean(equip.adv && equip.adv !== '—' && equip.adv !== equip.base);
  }

  function canWearGear(equip, advanced = false) {
    const effect = advanced ? equip.adv : equip.base;
    return Boolean(effect && !/^装备时[^，。；]*销毁/.test(effect));
  }

  function readGear(value, limit = GEAR_RESERVE_CAP, worn = false) {
    if (!Array.isArray(value) || limit <= 0) return [];
    const gear = [];
    for (const item of value) {
      const equip = equipByName.get(item?.name);
      if (!equip) continue;
      const advanced = item.advanced === true && hasAdvancedGear(equip);
      if (worn && !canWearGear(equip, advanced)) continue;
      gear.push({ name: equip.name, advanced });
      if (gear.length >= limit) break;
    }
    return gear;
  }

  const fusions = new Map(equips.flatMap(equip => {
    const pair = equip.base?.match(/与[“"](.+?)[”"]同时持有则组合为[“"](.+?)[”"]/);
    return pair && equipByName.has(pair[2]) ? [[equip.name, { partner: pair[1], result: pair[2] }]] : [];
  }));

  function fuseGear(gear, item) {
    const recipe = fusions.get(item.name);
    const partner = recipe ? gear.findIndex(worn => worn.name === recipe.partner) : -1;
    if (partner < 0) return null;
    return gear.map((worn, index) => index === partner ? { name: recipe.result, advanced: false } : worn);
  }

  function equippedBonds(slot) {
    if (!slot.gear?.length) return [];
    const gear = slot.gear.slice(0, gearLimit(slot));
    if (!gear.some(item => item.name === MORPH)) return [];
    return [...new Set(gear.map(item => gearBonds.get(item.name)).filter(Boolean))];
  }

  function isHealer(card) {
    return card?.job === '医疗' || Boolean(card?.bonds?.includes('聚合'));
  }

  function hasHealer(squad) {
    return squad.some(slot => isHealer(charById.get(slot.id)) || equippedBonds(slot).includes('聚合'));
  }

  function normalize(text) {
    return String(text ?? '').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, '');
  }

  function countMembers(ids) {
    const counts = { ...emptyCounts };
    for (const id of ids) {
      for (const bond of charById.get(id).bonds) counts[bond] += 1;
    }
    return counts;
  }

  function countSquad(squad) {
    const members = new Map();
    const aidGroups = new Map();
    let eliteCount = 0;
    for (const slot of squad) {
      const { id, elite } = slot;
      const card = charById.get(id);
      if (!card) continue;
      if (!members.has(id)) members.set(id, new Set(card.bonds));
      const memberBonds = members.get(id);
      for (const bond of equippedBonds(slot)) memberBonds.add(bond);
      if (elite) eliteCount += 1;
      if (card.bonds.includes(AID)) {
        aidGroups.set(id, (aidGroups.get(id) || 0) | (elite ? 2 : 1));
      }
    }
    const mixedAid = [...aidGroups.values()].filter(group => group === 3).length;
    const counts = { ...emptyCounts };
    for (const memberBonds of members.values()) {
      for (const bond of memberBonds) counts[bond] += 1;
    }
    return { counts, eliteCount, mixedAid };
  }

  function evaluate(squad = []) {
    const { counts, eliteCount, mixedAid } = countSquad(squad);
    return evaluateCounts(counts, eliteCount, bonds, counts[AID] + mixedAid);
  }

  function evaluateCounts(counts, eliteCount, selectedBonds, aidCount = counts[AID]) {
    return selectedBonds.map((bond) => {
      const actual = bond.needType ? eliteCount : counts[bond.name];
      const advancedActual = bond.name === AID ? aidCount : actual;
      const harmony = Number(bond.category === '核心' && counts[HARMONY] > 0);
      const count = actual + harmony;
      const overLimit = bond.name === SOLO && actual > 1;
      const active = count >= bond.need && !overLimit;
      return {
        bond, count, actual, needed: bond.need, active, harmony, overLimit,
        advancedNeed: bond.advancedNeed, advancedActual,
        advanced: Boolean(active && bond.advancedNeed && advancedActual >= bond.advancedNeed),
        missing: Math.max(0, bond.need - count),
      };
    });
  }

  function integer(value, fallback, upper = Infinity) {
    const number = Math.floor(Number(value));
    return Number.isFinite(number) ? Math.max(1, Math.min(number, upper)) : fallback;
  }

  function strategyPool(banned, strategyId) {
    const banIds = new Set(banned);
    for (const id of excludedStrategyIds(strategyId)) banIds.add(id);
    return { banIds, grantedIds: strategyGrants(strategyId) };
  }

  // A locked pair can count as two Aid cards at its advanced threshold if
  // one remains standard and the other is already elite or can be promoted.
  function aidPair(slots) {
    const first = new Map();
    for (const [index, slot] of slots.entries()) {
      if (!charById.get(slot.id)?.bonds.includes(AID)) continue;
      const previous = first.get(slot.id);
      if (previous === undefined) first.set(slot.id, index);
      else if (!slot.elite) return { standard: index, elite: previous };
      else if (!slots[previous].elite) return { standard: previous, elite: index };
    }
    return null;
  }

  function prepare({ banned = [], avoided = [], locked = [], maxSize, maxTier, requireHealer = false, strategyId } = {}) {
    const { banIds, grantedIds } = strategyPool(banned, strategyId);
    const avoidedIds = avoided instanceof Set ? avoided : new Set(avoided);
    const lockedSlots = locked.filter(({ id }) => charById.has(id));
    const conflicts = [...new Set(lockedSlots.map(({ id }) => id).filter((id) => banIds.has(id)))];
    const validLocked = lockedSlots.filter(({ id }) => !banIds.has(id));
    const lockedIds = new Set(validLocked.map(({ id }) => id));
    const lockedCounts = countSquad(validLocked).counts;
    const tierCap = integer(maxTier, 6, 6);
    const slotCap = integer(maxSize, 12, chars.length + lockedSlots.length);
    const openSlots = Math.max(0, slotCap - validLocked.length);
    const pool = chars.filter(({ id, tierNum }) => (
      !banIds.has(id) && !avoidedIds.has(id) && !lockedIds.has(id)
      && (tierNum <= tierCap || grantedIds.includes(id))
    ));
    const poolCounts = countMembers(pool.map(({ id }) => id));
    return { banIds, lockedSlots, conflicts, validLocked, lockedIds, lockedCounts, slotCap, openSlots, pool, poolCounts, requireHealer, healerLocked: hasHealer(validLocked) };
  }

  function availabilityRows(context) {
    const { banIds, openSlots, validLocked, lockedCounts, pool, poolCounts } = context;
    return bonds.map((bond) => {
      const { name, category, needType } = bond;
      const members = needType ? chars.map(({ id }) => id) : bondMembers[name];
      const locked = needType ? validLocked.length : lockedCounts[name];
      const candidates = needType ? pool.length : poolCounts[name];
      const available = locked + candidates;
      const actualMax = locked + Math.min(candidates, openSlots);
      const harmonyLocked = category === '核心' && lockedCounts[HARMONY] > 0;
      const harmonyPossible = category === '核心' && poolCounts[HARMONY] > 0 && openSlots > 0;
      const harmonyMax = harmonyLocked ? actualMax + 1 : locked + Math.min(candidates, openSlots - 1) + 1;
      const harmony = Number((harmonyLocked || harmonyPossible) && harmonyMax > actualMax);
      return {
        bond, available, locked, candidates, actualMax, harmony,
        advancedMax: actualMax + Number(name === AID && actualMax >= bond.need && Boolean(aidPair(validLocked))),
        max: name === SOLO ? Number(locked <= 1 && actualMax >= 1) : actualMax + harmony,
        total: members.length,
        banned: members.filter((id) => banIds.has(id)).length,
      };
    });
  }

  function availability(options) {
    return availabilityRows(prepare(options));
  }

  window.SG_RULES = {
    normalize, countMembers, evaluate, evaluateCounts, integer, prepare, availabilityRows, availability,
    isHealer, hasHealer, strategyPool, aidPair, MORPH, GEAR_RESERVE_CAP, equipByName, gearBonds,
    gearLimit, hasAdvancedGear, canWearGear, readGear, equippedBonds, fuseGear,
  };
})();

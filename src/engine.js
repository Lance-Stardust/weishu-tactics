(() => {
  'use strict';

  const { chars, bonds } = window.SG_DATA;
  const { normalize, evaluate, integer, prepare, availabilityRows, availability, isHealer, hasHealer, aidPair } = window.SG_RULES;
  const charById = new Map(chars.map((char) => [char.id, char]));
  const bondByName = new Map(bonds.map((bond) => [bond.name, bond]));
  const HARMONY = '调和';
  const ELITE = '绝技';
  const SOLO = '独行';
  const AID = '助力';
  const HEALER_SLOT = Symbol('治疗位');
  const SEARCH_STEPS = 90000;
  const SAMPLE_LIMIT = 1500;

  function constraints(context, targets, eliteNeed, useHarmony, aid) {
    const required = new Map(targets.map(({ bond, need }) => [
      bond.name,
      aid && bond.name === AID ? bond.need : need - Number(useHarmony && bond.category === '核心' && need === bond.need),
    ]));
    if (useHarmony) required.set(HARMONY, Math.max(1, required.get(HARMONY) || 0));
    const remaining = [...required]
      .map(([name, need]) => [name, need - context.lockedCounts[name]])
      .filter(([, need]) => need > 0);
    if (context.requireHealer && !context.healerLocked) remaining.push([HEALER_SLOT, 1]);
    const left = remaining.map(([, need]) => need);
    const needsIndex = new Map(remaining.map(([name], index) => [name, index]));
    const healerIndex = needsIndex.get(HEALER_SLOT);
    const eliteCapacity = context.validLocked.length - Number(Boolean(aid));
    const allowFiller = eliteNeed > eliteCapacity;
    const soloTarget = required.has(SOLO);
    const soloLocked = soloTarget && context.lockedCounts[SOLO] === 1;

    const pool = context.pool
      .filter((char) => !soloLocked || !char.bonds.includes(SOLO))
      .map((char) => {
        const hits = char.bonds.map((name) => needsIndex.get(name)).filter((index) => index !== undefined);
        if (healerIndex !== undefined && isHealer(char)) hits.push(healerIndex);
        return { char, hits, solo: soloTarget && char.bonds.includes(SOLO) };
      })
      .filter(({ hits }) => hits.length > 0 || allowFiller)
      .sort((a, b) => b.hits.length - a.hits.length || a.char.tierNum - b.char.tierNum);

    const suffix = [new Uint16Array(remaining.length)];
    const hitTally = [new Uint16Array(1 + Math.max(0, ...pool.map(({ hits }) => hits.length)))];
    for (let i = pool.length - 1; i >= 0; i -= 1) {
      const current = suffix[0].slice();
      const hits = pool[i].hits;
      for (const index of hits) current[index] += 1;
      suffix.unshift(current);
      const tally = hitTally[0].slice();
      tally[hits.length] += 1;
      hitTally.unshift(tally);
    }
    const sum = left.reduce((total, need) => total + need, 0);
    const min = Math.max(0, ...left, eliteNeed - eliteCapacity);
    return { left, pool, suffix, hitTally, sum, min, soloLocked, aid };
  }

  function findAtSize(mode, size, budget, record) {
    if (size < mode.min || size > mode.pool.length) return;
    const { left, pool, suffix, hitTally } = mode;
    const chosen = [];

    function canFinish(start, spaces, demand) {
      if (demand === 0) return true;
      const available = suffix[start];
      if (left.some((need, index) => need > spaces || need > available[index])) return false;
      const tally = hitTally[start];
      let capacity = 0;
      let free = spaces;
      for (let hits = tally.length - 1; hits > 0 && free > 0; hits -= 1) {
        const usable = Math.min(free, tally[hits]);
        capacity += hits * usable;
        free -= usable;
      }
      return capacity >= demand;
    }

    function visit(start, spaces, demand, soloSelected) {
      budget.remaining -= 1;
      if (budget.remaining < 0) return true;
      if (spaces === 0) return demand === 0 && record(chosen);

      for (let index = start; index <= pool.length - spaces; index += 1) {
        if (!canFinish(index, spaces, demand)) break;
        const candidate = pool[index];
        if (candidate.solo && soloSelected) continue;

        let nextDemand = demand;
        for (const hit of candidate.hits) {
          left[hit] -= 1;
          if (left[hit] >= 0) nextDemand -= 1;
        }
        chosen.push(candidate.char);
        const stop = visit(index + 1, spaces - 1, nextDemand, soloSelected || candidate.solo);
        chosen.pop();
        for (const hit of candidate.hits) left[hit] += 1;
        if (stop) return true;
      }
      return false;
    }

    visit(0, size, mode.sum, mode.soloLocked);
  }

  function makePlan(locked, picked, eliteNeed, aid) {
    const squad = [
      ...locked.map((slot) => ({ ...slot, elite: Boolean(slot.elite) })),
      ...picked.slice().sort((a, b) => a.tierNum - b.tierNum).map(({ id }) => ({ id, elite: false })),
    ];
    if (aid) squad[aid.elite].elite = true;
    let eliteCount = squad.filter(({ elite }) => elite).length;
    if (eliteCount < eliteNeed) {
      const eliteOrder = squad.slice().sort((a, b) => charById.get(a.id).tierNum - charById.get(b.id).tierNum);
      for (const slot of eliteOrder) {
        if (eliteCount >= eliteNeed) break;
        if (slot.elite || (aid && slot === squad[aid.standard])) continue;
        slot.elite = true;
        eliteCount += 1;
      }
    }
    const rows = evaluate(squad);
    return {
      squad, bonds: rows, added: picked.length, eliteCount,
      activeCount: rows.filter(({ active }) => active).length,
      advancedCount: rows.filter(({ advanced }) => advanced).length,
      avgTier: squad.length ? squad.reduce((sum, { id }) => sum + charById.get(id).tierNum, 0) / squad.length : 0,
    };
  }

  function recommend(options = {}) {
    const targets = Object.entries(options.targets ?? {}).flatMap(([name, value]) => {
      const bond = bondByName.get(name);
      return bond ? [{ bond, need: integer(value, bond.need) }] : [];
    });
    const result = { plans: [], shortfalls: [], minimumProven: false, incomplete: false, truncated: false, totalFound: 0 };
    if (!targets.length) return { ...result, reason: '请先选择至少一个目标盟约。' };

    const context = prepare(options);
    if (context.conflicts.length) {
      return { ...result, conflicts: context.conflicts, reason: `锁定阵容中有已禁用的干员：${context.conflicts.join('、')}。` };
    }
    if (context.lockedSlots.length > context.slotCap) {
      return { ...result, reason: `锁定的 ${context.lockedSlots.length} 个部署位超过人数上限。` };
    }
    if (context.requireHealer && !context.healerLocked && !context.openSlots) {
      return { ...result, reason: '锁定阵容缺少治疗位，且没有空余部署位。' };
    }
    const avoiding = options.avoided?.size || options.avoided?.length;
    const restrictions = avoiding ? '禁用、构筑避开' : '禁用';
    if (context.requireHealer && !context.healerLocked && !context.pool.some(isHealer)) {
      return { ...result, reason: `当前${restrictions}和等阶限制下没有可担任治疗位的干员。` };
    }

    const eliteNeed = targets.find(({ bond }) => bond.name === ELITE)?.need ?? 0;
    const aidTarget = targets.find(({ bond, need }) => bond.name === AID && need === bond.advancedNeed);
    const pair = aidTarget && eliteNeed < context.slotCap ? aidPair(context.validLocked) : null;
    const rows = new Map(availabilityRows(context).map((row) => [row.bond.name, row]));
    for (const { bond, need } of targets) {
      const row = rows.get(bond.name);
      let available = row.max;
      if (bond.category === '核心' && need !== bond.need) available = row.actualMax;
      if (pair && bond.name === AID && need === bond.advancedNeed) available = row.advancedMax;
      if (available >= need) continue;
      const reason = row.bond.name === SOLO && row.locked > 1
        ? '锁定阵容已包含两名或以上不同的独行干员。'
        : `当前${restrictions}、等阶和部署限制下最多可计入 ${available} 名${bond.needType ? '精锐' : '干员'}。`;
      result.shortfalls.push({ bond, need, available, reason });
    }
    if (result.shortfalls.length) return { ...result, reason: '至少一个目标在当前条件下无法达成。' };

    const normalTargets = targets.filter(({ bond }) => bond.name !== ELITE);
    const harmonyHelps = normalTargets.some(({ bond, need }) => bond.category === '核心' && need === bond.need);
    const harmonyLocked = context.lockedCounts[HARMONY] > 0;
    const harmonyModes = [harmonyLocked];
    if (harmonyHelps && !harmonyLocked && context.poolCounts[HARMONY]) {
      harmonyModes.push(true);
    }
    const modes = harmonyModes.map(useHarmony => constraints(context, normalTargets, eliteNeed, useHarmony, null));
    if (pair) {
      for (const useHarmony of harmonyModes) modes.push(constraints(context, normalTargets, eliteNeed, useHarmony, pair));
    }

    const limit = integer(options.limit, 12, 500);
    const found = [];
    const seen = modes.length > 1 ? new Set() : null;
    const budget = { remaining: SEARCH_STEPS };
    let sampled = false;

    for (let size = Math.min(...modes.map(({ min }) => min)); size <= context.openSlots; size += 1) {
      for (let index = 0; index < modes.length; index += 1) {
        const ceiling = Math.ceil(SAMPLE_LIMIT * (index + 1) / modes.length);
        findAtSize(modes[index], size, budget, (picked) => {
          if (seen) {
            const key = JSON.stringify(picked.map(({ id }) => id).sort());
            if (seen.has(key)) return found.length >= ceiling;
            seen.add(key);
          }
          found.push({ picked: picked.slice(), aid: modes[index].aid, tierTotal: picked.reduce((total, card) => total + card.tierNum, 0) });
          if (found.length < ceiling) return false;
          sampled = true;
          return true;
        });
        if (budget.remaining < 0) break;
      }
      if (found.length || budget.remaining < 0) break;
    }

    result.incomplete = budget.remaining < 0;
    if (!found.length) {
      const noPlan = context.requireHealer ? '人数上限内没有同时满足盟约目标并安排治疗位的阵容。' : '人数上限内没有同时达成所有目标的阵容。';
      const unknown = context.requireHealer ? '搜索已达上限，尚未确认能否同时达成盟约目标并安排治疗位。' : '搜索已达上限，尚未确认这些目标能否同时达成。';
      const reason = result.incomplete ? unknown : noPlan;
      return { ...result, reason };
    }
    // All candidates have the same size and locked slots. Higher total tiers cannot outrank the cutoff.
    found.sort((a, b) => a.tierTotal - b.tierTotal);
    const tierCutoff = found[Math.min(limit, found.length) - 1].tierTotal;
    result.plans = found.filter(({ tierTotal }) => tierTotal <= tierCutoff)
      .map(({ picked, aid }) => makePlan(context.validLocked, picked, eliteNeed, aid))
      .sort((a, b) => a.avgTier - b.avgTier || b.activeCount - a.activeCount || b.advancedCount - a.advancedCount)
      .slice(0, limit);
    result.minimumProven = true;
    result.minSize = result.plans[0].squad.length;
    result.truncated = found.length > limit || sampled || result.incomplete;
    result.totalFound = sampled || result.incomplete ? null : found.length;
    return result;
  }

  window.SG_ENGINE = { evaluate, recommend, availability, normalize, hasHealer };
})();

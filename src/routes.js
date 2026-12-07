(() => {
  'use strict';

  const { chars, bonds } = window.SG_DATA;
  const engine = window.SG_ENGINE;
  const { countMembers, evaluateCounts, isHealer, strategyPool } = window.SG_RULES;
  const charById = new Map(chars.map(char => [char.id, char]));
  const bondByName = new Map(bonds.map(bond => [bond.name, bond]));
  const stackOrder = { fixed: 0, conditional: 1, positional: 2, once: 3, modifier: 4 };
  const damageJobs = new Set(['近卫', '狙击', '术师', '特种']);
  const tierLabels = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ'];
  const renewable = source => !source.temporary && ['fixed', 'conditional', 'positional'].includes(source.kind);
  const aegirRoles = {
    歌蕾蒂娅: { label: '补件与升精锐', weight: 5, text: '进入休整期时，基础特质要求同一行有 3 名干员，随后获得幽灵鲨、安哲拉、深巡或斯卡蒂中的 1 名。精锐后无同行要求，可用所得干员补件或合成。' },
    乌尔比安: { label: '邻位攻击增益', weight: 20, text: '部署时每 20 层阿戈尔使自身及周围四格干员攻击力 +1%，持续 30 秒。精锐后每 10 层触发同等增益，主核需在覆盖内。' },
    浊心斯卡蒂: { label: '部署叠层', weight: 12, text: '攻击范围内每部署 1 名我方干员，已激活的阿戈尔 +2 层，每场至多 20 层。精锐后为 +4 层、至多 40 层。' },
    深巡: { label: '邻位攻速增益', weight: 6, text: '部署时每 20 层阿戈尔使自身及周围四格干员攻速 +1，持续 30 秒。精锐后每 10 层触发同等增益。' },
  };

  function readStackSource(text, char, bond) {
    if (!text) return null;
    const clauses = text.split(/(?=<[^<>]+>)/u).filter(Boolean);
    const name = `【${bond.name}】`;
    const when = [...text.matchAll(/<([^<>]+)>/gu)].map(([, timing]) => timing).join('、');

    let acquisition = null;
    for (const clause of clauses) {
      const directPattern = /((?:【[^】]+】\s*)+)(?:盟约)?(临时)?层数\s*\+\s*(\d+)/gu;
      const directMatches = [...clause.matchAll(directPattern)];
      const directIndex = directMatches.findIndex(([, names]) => names.includes(name));
      const direct = directMatches[directIndex];
      const positional = /(?:身[前后]一格|整备区每名干员|被召唤干员).*?(?:盟约层数\s*\+|盟约叠加)/u.test(clause);
      const own = char.bonds.includes(bond.name) && /自身(?:已激活的|所属)盟约层数\s*\+/u.test(clause);
      const highest = /已激活且层数最多的盟约层数\s*\+/u.test(clause);
      const coreWide = bond.category === '核心' && /已激活的核心盟约层数\s*\+/u.test(clause);
      const extraWide = bond.category === '附加' && /已激活的附加盟约层数\s*\+/u.test(clause);
      const variable = clause.includes(name) && /等同于.*?层数/u.test(clause);
      const convertsTemporary = clause.includes(name) && /临时层数为固定层数/u.test(clause);
      if (!direct && !positional && !own && !highest && !coreWide && !extraWide && !variable && !convertsTemporary) continue;

      const time = [...clause.matchAll(/<([^<>]+)>/gu)].map(([, timing]) => timing).join('、') || when;
      const amount = direct ? Number(direct[3]) : variable ? null : Number(clause.match(/盟约层数\s*\+\s*(\d+)/u)?.[1]) || null;
      const capText = direct ? clause.slice(direct.index + direct[0].length, directMatches[directIndex + 1]?.index) : clause;
      const cap = Number(capText.match(/(?:至多叠加|最多叠加)\s*(\d+)\s*层/u)?.[1]) || null;
      const fixed = /^(?:持续叠加)?(?:<[^<>]+>)+\s*使已激活的/u.test(clause) && !variable && !own && !positional;
      const kind = convertsTemporary ? 'modifier' : time === '获得时' ? 'once' : positional ? 'positional' : fixed ? 'fixed' : 'conditional';
      const source = { amount, cap, kind, when: time, temporary: Boolean(direct?.[2]), text };
      if (kind !== 'once') return source;
      acquisition ??= source;
    }
    if (acquisition) return acquisition;

    // The nested skill trigger is granted to a neighbor and depends on that unit's alliance.
    if (/身[前后]一格干员获得特质.*?使自身已激活的盟约层数\s*\+/u.test(text)) {
      return { amount: Number(text.match(/盟约层数\s*\+\s*(\d+)/u)[1]), cap: Number(text.match(/至多叠加(\d+)层/u)?.[1]) || null, kind: 'positional', when, temporary: false, text };
    }
    if (/身[前后]一格干员提升盟约层数时/u.test(text)) {
      return { amount: Number(text.match(/额外\+(\d+)/u)?.[1]) || null, cap: null, kind: 'modifier', when, temporary: false, text };
    }
    const modifiesCap = /叠层上限\s*\+/u.test(text) && (text.includes(name)
      || (/拥有相同盟约/u.test(text) && char.bonds.includes(bond.name)) || /周围八格干员/u.test(text));
    if (modifiesCap) return { amount: null, cap: null, kind: 'modifier', when, temporary: false, text };
    return null;
  }

  const sourceIndex = new Map();

  function stackSources(bondName) {
    if (sourceIndex.has(bondName)) return sourceIndex.get(bondName);
    const bond = bondByName.get(bondName);
    if (!bond || bond.needType || bondName === '独行' || bondName === '调和') return [];
    const records = chars.flatMap(char => {
      const base = readStackSource(char.orig, char, bond);
      const elite = readStackSource(char.adv, char, bond);
      const known = base || elite;
      if (!known) return [];
      return [{
        id: char.id, name: char.name, tier: char.tier, tierNum: char.tierNum,
        kind: known.kind, when: known.when, temporary: known.temporary,
        base: base?.amount ?? null, elite: elite?.amount ?? null, cap: base?.cap ?? null, eliteCap: elite?.cap ?? null,
        baseText: base?.text ?? '', eliteText: elite?.text ?? '', eliteOnly: !base,
      }];
    }).sort((a, b) => stackOrder[a.kind] - stackOrder[b.kind] || a.tierNum - b.tierNum || (b.base || 0) - (a.base || 0));
    sourceIndex.set(bondName, records);
    return records;
  }

  function stackMilestones(bond, count) {
    const current = count === '' || count == null || !Number.isFinite(Number(count)) ? null : Math.max(0, Math.floor(Number(count)));
    const milestones = bond.effects.flatMap(effect => {
      const matched = effect.match(/^<([^<>]*?)(\d+)层>/u);
      if (!matched) return [];
      const threshold = Number(matched[2]);
      const repeat = matched[1].startsWith('每');
      return [{
        threshold, effect: effect.slice(matched[0].length), repeat,
        remaining: current === null ? null : repeat ? threshold - current % threshold : Math.max(0, threshold - current),
        reached: current === null ? null : current >= threshold,
      }];
    });
    return { current, threshold: null, remaining: null, reached: null, effect: '', ...milestones[0], milestones };
  }

  function supportOptions(damage = 'unknown') {
    const magic = ['magic', 'arts', 'mixed', '法术', '混合'].includes(damage);
    const unknown = !damage || ['unknown', 'auto', '未知'].includes(damage);
    const arts = {
      bond: '奥术', need: 3, scope: '敌方减益', effect: '场上敌人每次受到伤害时降低法术抗性。',
      condition: '法术伤害受益。2 名时的额外法伤只属于奥术干员。',
    };
    return [
      ...(magic ? [arts] : []),
      { bond: '助力', need: 2, scope: '全队 / 叠层', effect: '全队增加防御力并缩短再部署时间，休整期结束时给所有已激活盟约 +2 层。', condition: '达到 3 名不同助力干员后，休整期叠层改为 +4。' },
      { bond: '坚守', need: 2, scope: '全队', effect: '全队提高生命上限。', condition: '3 名不同干员时增加分摊伤害等进阶效果。' },
      { bond: '协防干员', need: 2, scope: '全队', effect: '全队受到的物理和法术伤害降低 20%。', condition: '额外伤害加成由协防成员享受。' },
      { bond: '灵巧', need: 2, scope: '站位覆盖', effect: '灵巧干员及其周围 4 格的干员获得攻速。', condition: '主核需位于覆盖内，40 层时范围扩大到周围 8 格。' },
      { bond: '绝技', need: 2, scope: '精锐干员', effect: '精锐干员攻击力 +30%。', condition: '主核本身也要晋升精锐。5 名精锐时再获得技力消耗降低。' },
      ...(unknown ? [arts] : []),
    ];
  }

  function addCore(locked, id, elite = false) {
    const existing = locked.findIndex(slot => slot.id === id);
    if (existing === -1) return [{ id, elite }, ...locked];
    return locked.map((slot, index) => index === existing && elite ? { ...slot, elite: true } : slot);
  }

  function sourcesForPlan(plan, sources) {
    const ids = new Set(plan.squad.map(slot => slot.id));
    const elites = new Set(plan.squad.filter(slot => slot.elite).map(slot => slot.id));
    const output = sources.filter(source => ids.has(source.id) && (!source.eliteOnly || elites.has(source.id)));
    const help = plan.bonds.find(row => row.bond.name === '助力');
    if (help.active) output.push({
      id: null, name: '助力盟约', kind: 'fixed', when: '休整期结束时', base: help.advanced ? 4 : 2, elite: null,
      cap: null, baseText: `休整期结束时，给所有已激活盟约增加 ${help.advanced ? 4 : 2} 层。`, eliteText: '',
    });
    return output;
  }

  function compareStackSources(a, b) {
    for (const kind of ['fixed', 'conditional', 'positional']) {
      const count = item => item.sources.filter(source => source.kind === kind && !source.temporary).length;
      const diff = count(b) - count(a);
      if (diff) return diff;
    }
    return 0;
  }

  function compareStackPlans(a, b) {
    return compareStackSources(a, b) || a.plan.avgTier - b.plan.avgTier || b.plan.activeCount - a.plan.activeCount;
  }

  function compareTransitions(a, b, earlyIds, acquiredIds) {
    const hasRenewable = item => Number(item.sources.some(renewable));
    const highDraws = item => new Set(item.plan.squad.filter(slot => !acquiredIds.has(slot.id) && charById.get(slot.id).tierNum >= 5).map(slot => slot.id)).size;
    const retained = item => new Set(item.plan.squad.filter(slot => earlyIds.has(slot.id)).map(slot => slot.id)).size;
    return hasRenewable(b) - hasRenewable(a) || highDraws(a) - highDraws(b) || retained(b) - retained(a) || compareStackPlans(a, b);
  }

  function stage(targets, context, sources, { goal, label, message, earlySquad }) {
    const result = engine.recommend({ ...context, targets, limit: 100 });
    if (!result.plans.length) return {
      goal, label, message: result.shortfalls[0]?.reason || result.reason || '当前条件下未找到方案。',
      status: result.incomplete ? 'unknown' : 'blocked', squad: [], sources: [], alternatives: [],
    };
    const choices = result.plans.map(plan => ({ plan, sources: sourcesForPlan(plan, sources) }));
    const stackLeader = choices.slice().sort(compareStackPlans)[0];
    const earlyIds = new Set(earlySquad?.map(slot => slot.id));
    const acquiredIds = new Set([...context.locked.map(slot => slot.id), ...context.grantedIds]);
    const best = earlySquad ? choices.slice().sort((a, b) => compareTransitions(a, b, earlyIds, acquiredIds))[0] : stackLeader;
    const cheapest = choices[0];
    const alternatives = [];
    if (earlySquad && compareStackSources(stackLeader, best) < 0) {
      alternatives.push({ label: '强化叠层', message: '保留主核与盟约门槛，搭档到手后可换用这组叠层来源。', squad: stackLeader.plan.squad, sources: stackLeader.sources });
    }
    if (cheapest !== best && (!alternatives.length || cheapest !== stackLeader)) {
      alternatives.push({ label: '低阶替代', squad: cheapest.plan.squad, sources: cheapest.sources });
    }
    return {
      goal, label, message, status: 'ready', squad: best.plan.squad, sources: best.sources,
      alternatives,
    };
  }

  function addStackAlternative(formed, context, sources, bond) {
    if (!formed.squad.length || formed.squad.length >= context.maxSize || formed.sources.some(renewable)) return;
    const existing = new Set(formed.squad.map(slot => slot.id));
    for (const source of sources) {
      if (existing.has(source.id) || source.eliteOnly || !renewable(source)) continue;
      const squad = [...formed.squad, { id: source.id, elite: false }];
      const rows = engine.evaluate(squad);
      if (!rows.find(row => row.bond.name === bond.name).active) continue;
      formed.alternatives.push({
        label: '多用一槽 · 持续叠层',
        message: `增加${source.name}，在满足其触发条件时持续为${bond.name}叠层。`,
        squad, sources: sourcesForPlan({ squad, bonds: rows }, sources),
      });
      break;
    }
  }

  function stageRoles(squad, core, bond, sources, locked, support) {
    const roles = [];
    const ids = new Set(squad.map(slot => slot.id));
    if (ids.has(core.id)) roles.push({ id: core.id, label: '输出核心', text: core.orig || `本方案保留${core.name}作为主核，其卫戍特质暂无核实文本。` });
    const healer = squad.find(slot => isHealer(charById.get(slot.id)));
    if (support && healer) roles.push({ id: healer.id, label: '治疗位', text: '医疗职业或带「聚合」盟约的干员可担任治疗位。' });
    if (bond.name === '阿戈尔') {
      for (const [id, { label, text }] of Object.entries(aegirRoles)) if (ids.has(id) && id !== core.id) roles.push({ id, label, text });
    }
    const source = sources.find(item => item.id && renewable(item) && !roles.some(role => role.id === item.id));
    if (source) roles.push({ id: source.id, label: '主盟约叠层', text: source.baseText || source.eliteText });
    if (support && support.bond !== bond.name) {
      const slot = squad.find(slot => !roles.some(role => role.id === slot.id) && (support.bond === '绝技' ? slot.elite : charById.get(slot.id).bonds.includes(support.bond)));
      if (slot) roles.push({ id: slot.id, label: `${support.bond} · ${support.scope}`, text: support.effect });
    }
    for (const { id } of locked) {
      if (id !== core.id && ids.has(id)) roles.push({ id, label: '锁定', text: '构筑时指定必须保留的干员。' });
    }
    return roles;
  }

  function allowed(id, context) {
    return !context.banned.has(id) && !context.avoided.has(id);
  }

  function eligible(card, context) {
    return card && allowed(card.id, context) && (
      card.tierNum <= context.maxTier || context.grantedIds.includes(card.id) || context.locked.some(slot => slot.id === card.id)
    );
  }

  function middleStage(core, bond, context, early, sources) {
    const earlyIds = new Set(early.squad.map(slot => slot.id));
    const acquisition = bond.name === '阿戈尔' ? charById.get('歌蕾蒂娅') : null;
    const stacker = sources.find(source => source.id !== core.id && !earlyIds.has(source.id) && source.tierNum >= 4 && source.tierNum <= 5
      && !source.eliteOnly && renewable(source) && eligible(charById.get(source.id), context) && charById.get(source.id).bonds.includes(bond.name));
    const card = eligible(acquisition, context) ? acquisition : stacker && charById.get(stacker.id);
    if (!card) return null;

    const reserved = addCore(context.locked, card.id);
    if (reserved.some(slot => !charById.has(slot.id) || !allowed(slot.id, context))) return null;
    const reservedIds = new Set(reserved.map(slot => slot.id));
    const carried = [...reserved, ...early.squad.filter(slot => !reservedIds.has(slot.id))];
    const rows = engine.evaluate(carried);
    const message = card.id === '歌蕾蒂娅'
      ? '保留能叠阿戈尔的过渡成员，加入歌蕾蒂娅收集低阶组件，争取补件或晋升精锐。'
      : `${card.name}到手后可加入中期阵容，增加${bond.name}的叠层来源。`;
    const description = { goal: bond.need, label: '中期补强', message, earlySquad: early.squad };
    const candidate = carried.length <= context.maxSize && rows.find(row => row.bond.name === bond.name).active
      ? { ...description, status: 'ready', squad: carried, sources: sourcesForPlan({ squad: carried, bonds: rows }, sources), alternatives: [] }
      : stage({ [bond.name]: bond.need }, { ...context, locked: reserved }, sources, description);
    if (!candidate.squad.length) return null;
    const { earlySquad, ...result } = candidate;
    return { ...result, roles: stageRoles(result.squad, core, bond, result.sources, context.locked) };
  }

  function lateStyles(bond, supports, selected) {
    const byName = new Map(supports.map(support => [support.bond, support]));
    const select = (...names) => names.flatMap(name => byName.has(name) ? [byName.get(name)] : []);
    if (Array.isArray(selected)) return supports.filter(support => selected.includes(support.bond)).slice(0, 4).map(support => ({ label: `${support.bond}终盘`, choices: [support] }));
    const primary = { bond: bond.name, need: bond.need, scope: '主核协同', effect: bond.effects[0] || '', condition: '主盟约基础激活。' };
    const aid = byName.get('助力');
    const focusArts = supports[0]?.bond === '奥术';
    const styles = [
      { label: '持续叠层阵', choices: aid ? [{ ...aid, need: 3, effect: '3 名不同助力干员在休整期结束时给已激活的盟约 +4 层。', condition: '主盟约需要同时处于激活状态。' }, aid] : [] },
      { label: '输出强化阵', choices: focusArts ? select('奥术', '灵巧', '绝技') : select('灵巧', '绝技', '奥术') },
      { label: '站场保护阵', choices: select('协防干员', '坚守') },
    ];
    if (bond.advancedNeed) styles.unshift({ label: `${bond.name}进阶阵`, choices: [{
      ...primary, need: bond.advancedNeed, scope: '主盟约进阶',
      effect: bond.effects.find(line => line.startsWith(`<在场${bond.advancedNeed}名`)) || '',
      condition: `需要 ${bond.advancedNeed} 名不同干员。`,
    }] });
    return [...styles, { label: '主核收束阵', choices: [primary], fallbackOnly: true }];
  }

  function completionScorer(core, bond, supports, chosen, sources, prior, secondaryGoals) {
    const previous = new Set(prior.map(slot => slot.id));
    const sourceWeights = new Map(sources.filter(source => renewable(source) && !source.eliteOnly).map(source => [source.id, source.kind === 'fixed' ? 5 : source.kind === 'conditional' ? 3 : 2]));
    const priorities = new Map(supports.map(support => [support.bond, { need: support.need, weight: support.bond === '助力' ? 13 : 8 }]));
    if (chosen.bond !== bond.name) priorities.set(chosen.bond, { need: chosen.need, weight: 18 });
    for (const goal of secondaryGoals) priorities.set(goal.name, { need: goal.need, weight: 18 });
    const affiliations = new Set([bond.name, ...core.bonds, ...priorities.keys()]);

    function cardScore(card) {
      const relevant = card.bonds.some(name => affiliations.has(name));
      const source = sourceWeights.get(card.id) || 0;
      const role = bond.name === '阿戈尔' ? aegirRoles[card.id]?.weight || 0 : 0;
      if (!relevant && !source && !role) return 0;
      const own = card.bonds.includes(bond.name);
      return source + role + (own ? 2 : 0) + (card.tierNum >= 5 && relevant ? (card.tierNum - 4) * 4 : 0) + (previous.has(card.id) ? 2 : 0) + 1;
    }

    const cardScores = new Map(chars.map(card => [card.id, cardScore(card)]));
    const selectedBonds = bonds.filter(({ name }) => name === bond.name || priorities.has(name));

    function score(rows, cardTotal, eliteCore) {
      return rows.reduce((total, row) => {
        const name = row.bond.name;
        if (name === bond.name) {
          return total + Math.min(row.actual, bond.advancedNeed || bond.need) * 4 + (row.advanced ? 22 : 0);
        }
        const priority = priorities.get(name);
        if (!priority || (name === '绝技' && !eliteCore)) return total;
        const contribution = Math.min(row.advanced ? row.advancedActual : row.actual, priority.need);
        return total + contribution * priority.weight / priority.need + (contribution >= priority.need ? priority.weight : 0)
          + (name === '助力' && row.advanced ? 10 : 0);
      }, cardTotal);
    }
    return { score, cardScores, selectedBonds };
  }

  function completeLate(core, bond, context, supports, support, sources, prior, label, targetNeed, secondaryGoals = []) {
    const needsElite = support.bond === '绝技' || secondaryGoals.some(goal => goal.name === '绝技');
    const locked = needsElite ? addCore(context.locked, core.id, true) : context.locked;
    const attack = bond.name === '阿戈尔' ? charById.get('乌尔比安') : null;
    const targets = { [bond.name]: targetNeed };
    targets[support.bond] = Math.max(targets[support.bond] || 0, support.need);
    for (const goal of secondaryGoals) targets[goal.name] = Math.max(targets[goal.name] || 0, goal.need);
    const search = { ...context, targets, limit: secondaryGoals.length ? 45 : 100, requireHealer: true };
    const preferred = eligible(attack, context) && engine.recommend({ ...search, locked: addCore(locked, attack.id) });
    const result = preferred && preferred.plans.length ? preferred : engine.recommend({ ...search, locked });
    if (!result.plans.length) {
      const reason = result.shortfalls.length
        ? result.shortfalls.map(item => `${item.bond.name}需 ${item.need}，当前最多 ${item.available}`).join('、') + '。'
        : result.reason;
      return { lineups: [], reason };
    }

    const scorer = completionScorer(core, bond, supports, support, sources, prior, secondaryGoals);
    const scored = result.plans.map(plan => {
      const cardTotal = plan.squad.reduce((sum, slot) => sum + scorer.cardScores.get(slot.id), 0);
      const eliteCore = plan.squad.some(slot => slot.id === core.id && slot.elite);
      const value = scorer.score(plan.bonds, cardTotal, eliteCore);
      return { plan, cardTotal, eliteCore, value };
    }).sort((a, b) => b.value - a.value);
    const requirements = Object.entries(targets);
    const finish = seed => finishLateSeed(seed, scorer, context, requirements, locked, core, bond, support, sources, prior, label);
    if (!secondaryGoals.length) return { lineups: [finish(scored[0])] };

    const lineups = [];
    const seen = new Set();
    for (const seed of scored.slice(0, 6)) {
      const lineup = finish(seed);
      const signature = lineupSignature(lineup.squad);
      if (seen.has(signature)) continue;
      seen.add(signature);
      lineups.push(lineup);
      if (lineups.length === 3) break;
    }
    return { lineups };
  }

  function finishLateSeed(seed, scorer, context, requirements, locked, core, bond, support, sources, prior, label) {
    const { score, cardScores, selectedBonds } = scorer;
    let squad = seed.plan.squad;
    let total = seed.value;
    let cardTotal = seed.cardTotal;
    const eligibleCards = chars.filter(card => eligible(card, context) && cardScores.get(card.id) > 0);
    const ids = new Set(squad.map(slot => slot.id));
    const counts = countMembers(ids);
    let eliteCount = squad.filter(slot => slot.elite).length;
    const mixedAidCopies = seed.plan.bonds.find(row => row.bond.name === '助力').advancedActual - counts.助力;
    function adjustCounts(card, amount) {
      for (const name of card.bonds) counts[name] += amount;
    }
    function evaluateAddition(card, nextEliteCount) {
      adjustCounts(card, 1);
      const evaluation = evaluateCounts(counts, nextEliteCount, selectedBonds, counts.助力 + mixedAidCopies);
      adjustCounts(card, -1);
      return evaluation;
    }
    function keepsGoals(evaluation) {
      return requirements.every(([name, need]) => {
        const row = evaluation.find(row => row.bond.name === name);
        return row.active && (need > row.bond.need ? row.advancedActual : row.count) >= need;
      });
    }
    while (squad.length < context.maxSize) {
      let upgrade = null;
      for (const card of eligibleCards) {
        if (ids.has(card.id)) continue;
        const evaluation = evaluateAddition(card, eliteCount);
        if (!keepsGoals(evaluation)) continue;
        const nextCardTotal = cardTotal + cardScores.get(card.id);
        const value = score(evaluation, nextCardTotal, seed.eliteCore);
        if (value > (upgrade?.value ?? total)) upgrade = { card, nextCardTotal, value };
      }
      if (!upgrade) break;
      squad = [...squad, { id: upgrade.card.id, elite: false }];
      cardTotal = upgrade.nextCardTotal;
      total = upgrade.value;
      ids.add(upgrade.card.id);
      adjustCounts(upgrade.card, 1);
    }

    // Minimum-slot seeds are sampled with a low-tier preference in the general planner.
    // Upgrade a sampled slot only when the full endgame squad improves and keeps its goals.
    const lockedIds = new Set(locked.map(slot => slot.id));
    let healers = squad.filter(slot => isHealer(charById.get(slot.id))).length;
    for (let index = 0; index < squad.length; index += 1) {
      const previous = squad[index];
      const previousCard = charById.get(previous.id);
      if (lockedIds.has(previous.id) || previousCard.tierNum >= 5) continue;
      const wasHealer = Number(isHealer(previousCard));
      const nextEliteCount = eliteCount - Number(previous.elite);
      adjustCounts(previousCard, -1);
      let upgrade = null;
      for (const card of eligibleCards) {
        if (card.tierNum < 5 || ids.has(card.id)) continue;
        const nextHealers = healers - wasHealer + Number(isHealer(card));
        if (!nextHealers) continue;
        const evaluation = evaluateAddition(card, nextEliteCount);
        if (!keepsGoals(evaluation)) continue;
        const nextCardTotal = cardTotal + cardScores.get(card.id) - cardScores.get(previous.id);
        const value = score(evaluation, nextCardTotal, seed.eliteCore);
        if (value >= total + 2 && value > (upgrade?.value ?? total)) upgrade = { card, nextCardTotal, nextHealers, value };
      }
      if (!upgrade) {
        adjustCounts(previousCard, 1);
        continue;
      }
      squad = squad.slice();
      squad[index] = { id: upgrade.card.id, elite: false };
      cardTotal = upgrade.nextCardTotal;
      healers = upgrade.nextHealers;
      eliteCount = nextEliteCount;
      total = upgrade.value;
      ids.delete(previous.id);
      ids.add(upgrade.card.id);
      adjustCounts(upgrade.card, 1);
    }

    const coreIndex = squad.findIndex(slot => slot.id === core.id);
    if (coreIndex > 0) squad = [squad[coreIndex], ...squad.filter((slot, index) => index !== coreIndex)];

    const rows = engine.evaluate(squad);
    const contributions = sourcesForPlan({ squad, bonds: rows }, sources);
    const priorIds = new Set(prior.map(slot => slot.id));
    const unfilled = context.maxSize - squad.length;
    return {
      goal: support.need, label, status: 'ready', squad, sources: contributions, alternatives: [], support,
      roles: stageRoles(squad, core, bond, contributions, locked, support), activeBonds: rows.filter(row => row.active), unfilled,
      added: [...ids].filter(id => !priorIds.has(id)), removed: [...priorIds].filter(id => !ids.has(id)),
      message: `保留${core.name}，综合已激活盟约、站位增益和后期卡牌质量做启发式配队。${unfilled ? `尚余 ${unfilled} 槽，可按本局实际抓牌补足。` : ''}`,
    };
  }

  function lineupSignature(squad) {
    return JSON.stringify(squad.map(slot => [slot.id, Boolean(slot.elite)]).sort());
  }

  function lateLineups(core, bond, context, supports, sources, prior, selected, targetNeed) {
    const output = [];
    const seen = new Set();
    for (const { label, choices, fallbackOnly } of lateStyles(bond, supports, selected)) {
      if (fallbackOnly && output.length) continue;
      for (const support of choices) {
        const [route] = completeLate(core, bond, context, supports, support, sources, prior, label, targetNeed).lineups;
        if (!route) continue;
        const signature = JSON.stringify(route.squad.map(slot => slot.id).sort());
        if (seen.has(signature)) continue;
        seen.add(signature);
        output.push(route);
        break;
      }
    }
    return output;
  }

  function fallbackCores(core, primary, context) {
    const candidates = chars.filter(char => (
      char.id !== core?.id && char.tierNum >= 5 && allowed(char.id, context)
      && (damageJobs.has(char.job) || char.job === core?.job)
    ));
    const locked = context.locked.filter(slot => slot.id !== core?.id && allowed(slot.id, context));
    const banned = new Set(context.banned);
    if (core) banned.add(core.id);
    return candidates.flatMap(char => {
      const reserved = addCore(locked, char.id);
      if (reserved.length > context.maxSize) return [];
      const rows = engine.availability({ ...context, banned, locked: reserved });
      const reachable = char.bonds.filter(name => rows.some(row => row.bond.name === name && row.max >= row.bond.need));
      if (!reachable.length) return [];
      const sameBond = reachable.includes(primary?.name);
      const shared = char.bonds.filter(name => core?.bonds.includes(name)).length;
      return [{
        id: char.id, name: char.name, tier: char.tier, tierNum: char.tierNum, bonds: char.bonds,
        sameBond, shared, suggestedBond: sameBond ? primary.name : reachable[0],
      }];
    }).sort((a, b) => Number(b.sameBond) - Number(a.sameBond) || b.shared - a.shared || a.tierNum - b.tierNum).slice(0, 5);
  }

  function plan({ coreId, bondName, banned = [], avoided = [], locked = [], maxSize = 8, maxTier = 6, earlyMaxTier = 3, stackCount, damage = 'unknown', supportBonds, secondaryBonds, targetNeed, strategyId } = {}) {
    const core = charById.get(coreId) || null;
    const bond = bondByName.get(core?.bonds.includes(bondName) ? bondName : core?.bonds[0]);
    const locksById = new Map();
    for (const { id, elite } of locked) locksById.set(id, { id, elite: Boolean(elite || locksById.get(id)?.elite) });
    const locks = [...locksById.values()];
    const { banIds, grantedIds } = strategyPool(banned, strategyId);
    const avoidedIds = new Set(avoided);
    const context = { banned: banIds, avoided: avoidedIds, locked: locks, maxSize: Number(maxSize), maxTier: Number(maxTier), strategyId, grantedIds };
    const supports = supportOptions(damage).filter(item => item.bond !== bond?.name);
    const secondaryGoals = Array.isArray(secondaryBonds) ? [...new Set(secondaryBonds)].flatMap(name => name !== bond?.name && bondByName.has(name) ? [bondByName.get(name)] : []) : [];
    const response = { core, primary: null, blocked: null, early: null, middle: null, formed: null, late: [], endgameBlocked: null, stackSources: [], supportOptions: supports, fallbacks: [], secondaryGoals: secondaryGoals.map(({ name, need, needType }) => ({ name, need, needType })) };
    const lockNames = slots => slots.map(({ id }) => charById.get(id)?.name || id).join('、');
    const additional = locks.filter(slot => slot.id !== core?.id);
    const unavailable = additional.filter(({ id }) => !charById.has(id) || context.banned.has(id));
    if (unavailable.length) {
      response.blocked = { code: 'unavailable-locks', message: `锁定干员当前不在可用卡池：${lockNames(unavailable)}。`, ids: unavailable.map(({ id }) => id) };
      return response;
    }

    if (!core || !bond || context.banned.has(core.id)) {
      const code = !core ? 'missing-core' : context.banned.has(core.id) ? 'unavailable-core' : 'missing-bond';
      const messages = { 'missing-core': '请选择一名主核。', 'missing-bond': '该干员还没有已核实的活动盟约。', 'unavailable-core': `${core?.name} 当前不在可用卡池。` };
      response.blocked = { code, message: messages[code] };
      if (core) response.fallbacks = fallbackCores(core, bond, context);
      return response;
    }

    const required = addCore(locks, core.id);
    const avoidedRequired = required.filter(({ id }) => avoidedIds.has(id));
    if (avoidedRequired.length) {
      response.blocked = {
        code: 'avoided-required',
        message: `已设为「构筑避开」的${lockNames(avoidedRequired)}同时被选为主核或锁定干员。请解除避开，或调整主核和锁定名单。`,
        ids: avoidedRequired.map(({ id }) => id),
      };
      return response;
    }
    if (required.length > context.maxSize) {
      response.blocked = { code: 'too-many-locks', message: `主核与锁定干员合计占用 ${required.length} 个部署位，超过 ${context.maxSize} 槽上限。`, ids: required.map(({ id }) => id) };
      return response;
    }

    const targets = { [bond.name]: bond.need };
    const advancedTarget = bond.category === '核心' && bond.advancedNeed === 6 && Number(targetNeed) === 6;
    const endgameNeed = advancedTarget ? bond.advancedNeed : bond.need;
    const coreContext = { ...context, locked: required };
    const pool = engine.availability(coreContext).find(row => row.bond.name === bond.name);
    const knownSources = stackSources(bond.name).filter(source => allowed(source.id, context));
    const sources = knownSources.filter(source => eligible(charById.get(source.id), coreContext));
    const stackData = stackMilestones(bond, stackCount);
    response.primary = {
      bond, requirement: bond.need, targetNeed: endgameNeed, effect: bond.effects[0] || '', stacks: stackData,
      members: { required: bond.need, advanced: bond.advancedNeed ?? null, available: pool.available, max: pool.max },
    };
    response.stackSources = sources;
    const unrestricted = avoidedIds.size ? { ...coreContext, avoided: new Set() } : null;
    const healerAvailable = settings => chars.some(card => isHealer(card) && eligible(card, settings));
    if (advancedTarget && pool.actualMax < endgameNeed) {
      const poolLimit = avoidedIds.size ? '按本局禁用、避开和等阶条件筛选后，候选'
        : additional.length ? '本局可用候选' : '本局符合等阶限制的候选';
      const maxWithoutAvoiding = unrestricted && engine.availability(unrestricted).find(row => row.bond.name === bond.name).actualMax;
      const hint = maxWithoutAvoiding >= endgameNeed ? '放宽「构筑避开」可恢复达到人数门槛的候选。' : '';
      response.endgameBlocked = `${bond.name}进阶需要 ${endgameNeed} 名不同的本盟约干员。${poolLimit}有 ${pool.available} 名，按 ${context.maxSize} 槽上限${additional.length ? '并保留锁定干员' : ''}最多可部署 ${pool.actualMax} 名。${hint}`;
    } else if (additional.length && required.length === context.maxSize && !required.some(({ id }) => isHealer(charById.get(id)))) {
      response.endgameBlocked = '主核与锁定干员已占满部署位，阵容缺少治疗位。';
    } else if (!healerAvailable(coreContext)) {
      response.endgameBlocked = unrestricted && healerAvailable(unrestricted)
        ? '当前「构筑避开」名单排除了所有符合本局卡池和等阶条件的治疗位候选。'
        : '本局在当前等阶限制下没有可担任治疗位的干员。';
    }

    const earlyCap = Math.min(4, Math.max(1, Math.floor(Number(earlyMaxTier)) || 3));
    const middleCap = Math.min(5, context.maxTier);
    const fitsStage = (id, cap) => grantedIds.includes(id) || charById.get(id).tierNum <= cap;
    const startsWithCore = grantedIds.includes(core.id);
    const stageLocks = startsWithCore ? required : additional;
    const earlyDeferred = additional.filter(({ id }) => !fitsStage(id, earlyCap));
    const middleDeferred = additional.filter(({ id }) => !fitsStage(id, middleCap));
    const stageBans = startsWithCore ? context.banned : new Set([...context.banned, core.id]);
    const earlyContext = {
      ...context, maxTier: earlyCap, banned: stageBans,
      locked: stageLocks.filter(({ id }) => fitsStage(id, earlyCap)),
    };
    const middleContext = {
      ...context, maxTier: middleCap, banned: stageBans,
      locked: stageLocks.filter(({ id }) => fitsStage(id, middleCap)),
    };
    const earlyMessage = startsWithCore
      ? `为开局可取得的主核搭配干员，先激活${bond.name}。`
      : `用${earlyCap === 1 ? 'Ⅰ' : `Ⅰ–${tierLabels[earlyCap - 1]}`}阶干员先激活${bond.name}，主核到手后再调整。`;
    response.early = stage(targets, earlyContext, knownSources, {
      goal: bond.need, label: '低阶过渡', message: earlyMessage + (earlyDeferred.length ? `锁定干员${lockNames(earlyDeferred)}留待后续阶段。` : ''),
    });
    response.middle = middleStage(core, bond, additional.length || startsWithCore ? middleContext : context, response.early, sources);
    if (response.middle && middleDeferred.length) response.middle.message += `锁定干员${lockNames(middleDeferred)}留待主核成型。`;
    for (const stage of [response.early, response.middle]) {
      const grants = stage?.squad.filter(({ id }) => grantedIds.includes(id));
      if (grants?.length) stage.message += `本局策略在第 1 回合发放${lockNames(grants)}。`;
    }
    response.formed = stage(targets, coreContext, sources, {
      goal: bond.need, label: '主核成型', message: `${core.name}固定上场，优先安排能继续叠加${bond.name}的搭档。`,
      earlySquad: response.early.squad,
    });
    if (response.middle?.roles.some(role => role.id === '歌蕾蒂娅') && response.formed.squad.length) {
      const formedIds = new Set(response.formed.squad.map(slot => slot.id));
      const carry = [...response.formed.squad, ...response.middle.squad.filter(slot => !formedIds.has(slot.id))];
      if (carry.length <= context.maxSize) {
        response.formed.squad = carry;
        response.formed.sources = sourcesForPlan({ squad: carry, bonds: engine.evaluate(carry) }, sources);
        response.formed.message = `${core.name}加入，保留中期有用的阿戈尔干员及歌蕾蒂娅的补件能力。`;
      }
    }
    response.formed.roles = stageRoles(response.formed.squad, core, bond, response.formed.sources, additional);
    response.fallbacks = fallbackCores(core, bond, context);

    if (response.formed.squad.length) {
      addStackAlternative(response.formed, coreContext, sources, bond);
    }
    if (!response.endgameBlocked && secondaryGoals.length) {
      const focus = { bond: bond.name, need: endgameNeed };
      const result = completeLate(core, bond, coreContext, supports, focus, sources, response.formed.squad, '副盟约组合', endgameNeed, secondaryGoals);
      response.late = result.lineups.map((lineup, index) => ({ ...lineup, label: `副盟约组合 ${index + 1}` }));
      if (!response.late.length) response.endgameBlocked = result.reason;
    } else if (!response.endgameBlocked && response.formed.squad.length) {
      response.late = lateLineups(core, bond, coreContext, supports, sources, response.formed.squad, supportBonds, endgameNeed);
    }
    if ((advancedTarget || response.formed.squad.length || additional.length) && !response.late.length && !response.endgameBlocked) {
      const allianceGoal = advancedTarget ? `${bond.name} ${endgameNeed} 人进阶` : `${bond.name}激活`;
      response.endgameBlocked = `当前条件下未找到${additional.length ? '保留锁定干员、' : ''}同时满足${allianceGoal}并安排治疗位的后期阵容。`;
    }
    return response;
  }

  window.SG_ROUTES = { plan, stackSources, supportOptions };
})();

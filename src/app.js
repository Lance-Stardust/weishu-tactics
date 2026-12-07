(() => {
  'use strict';

  const { chars, bonds, equips, bondMembers, jobs } = window.SG_DATA;
  const rules = window.SG_RULES;
  const engine = window.SG_ENGINE;
  const pool = window.SG_POOL;
  const banRules = window.SG_BAN_RULES;
  const routes = window.SG_ROUTES;
  const roster = window.SG_ROSTER;
  const { strategyNotes, guides, bondEffects } = window.SG_STRATEGY_GUIDES;
  const $ = id => document.getElementById(id);
  const byId = new Map(chars.map(char => [char.id, char]));
  const byName = new Map(chars.map(char => [char.name, char]));
  const byBond = new Map(bonds.map(bond => [bond.name, bond]));
  const tiers = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ'];
  const maxBanImageSize = 20 * 1024 * 1024;
  const storageKey = 'weishu-tactics-public-demo-v1';
  const sortByTier = (a, b) => b.tierNum - a.tierNum || a.name.localeCompare(b.name, 'zh-CN');
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const option = (value, label = value) => `<option value="${escape(value)}">${escape(label)}</option>`;
  const empty = (title, description = '') => `<div class="empty"><strong>${escape(title)}</strong>${description ? `<p>${escape(description)}</p>` : ''}</div>`;
  const tierTag = tier => `<span class="tier-tag" data-tier="${Number(tier)}">${tiers[tier - 1]}阶</span>`;
  const button = (label, action, attrs = '', style = '') => `<button type="button" class="button ${style}" data-action="${action}" ${attrs}>${label}</button>`;
  const dot = bond => {
    const icon = window.SG_BOND_ICONS?.[bond.name];
    return icon ? `<img class="bond-icon" src="${escape(icon)}" alt="" aria-hidden="true" decoding="async">` : `<span class="dot" style="--dot:${escape(bond.color)}" aria-hidden="true"></span>`;
  };
  const bounded = (number, min, max, fallback) => Math.min(max, Math.max(min, Math.trunc(Number(number)) || fallback));

  let storageAvailable = true;
  let page = 'mission';
  let result = null;
  let stale = false;
  let route = null;
  let routeStale = false;
  const requests = {
    route: { controller: null, error: '' },
    recommend: { controller: null, error: '' },
  };
  let lastAllianceRows = null;
  let manualAllianceReference = null;
  let banImageRequest = 0;
  let banImageBatch = null;
  let banReviewBatch = null;
  let captureBatch = null;
  let dialogId = null;
  let bondDialogName = null;
  let gearDialogIndex = null;
  let gearDialogTrigger = null;
  let operatorMainBond = '';
  let operatorExtraBond = '';
  const operatorDetailOpen = new Map();
  const bondDetailOpen = new Map();
  let statusTimer;
  const state = readState();
  const banRuleDraft = new Set(state.banPickerBonds);
  const banRuleSelected = new Set(state.banned);
  const orderedChars = [...chars].sort(sortByTier);
  const banRuleCards = [...byName.values()].filter(char => !pool.isStrategyCard(char)).sort(sortByTier);
  const hasBanTemplates = Boolean(window.SG_PORTRAITS);
  const banCapture = hasBanTemplates && window.SG_BAN_CAPTURE?.isSupported() ? window.SG_BAN_CAPTURE.create({
    recognize: blob => window.SG_BAN_VISION.recognize(blob, captureBatch.options),
    onState: renderBanCaptureState,
    onResult: collectBanCaptureResult,
  }) : null;

  const jobIcons = {
    先锋: 'M12 3 4 10h5v10h6V10h5L12 3Z',
    近卫: 'm18 3 3 3-9 9-3-3 9-9ZM7 11l6 6M10 14l-6 6m0-3v3h3',
    重装: 'm12 3 7 3v6c0 5-4 8-7 9-3-1-7-4-7-9V6l7-3Z',
    狙击: 'M4 12h16M12 4v16M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z',
    术师: 'm12 3 3 6 6 3-6 3-3 6-3-6-6-3 6-3 3-6Z',
    医疗: 'M9 4h6v5h5v6h-5v5H9v-5H4V9h5V4Z',
    辅助: 'M12 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6ZM6 14a3 3 0 1 1 0 6 3 3 0 0 1 0-6Zm12 0a3 3 0 1 1 0 6 3 3 0 0 1 0-6ZM10 9l-2 5m6-5 2 5m-7 3h6',
    特种: 'm14 3-9 11h6l-1 7 9-11h-6l1-7Z',
  };

  function avatar(char) {
    const source = window.SG_PORTRAITS?.[char.name];
    const path = jobIcons[char.job] || 'M12 3 21 12 12 21 3 12l9-9Z';
    const picture = source ? `<img src="${escape(source)}" alt="" loading="lazy" decoding="async">` : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
    return `<span class="operator-portrait" data-tier="${char.tierNum}" aria-hidden="true" style="--portrait-ink:${escape(jobs[char.job] || 'var(--muted)')}">${picture}</span>`;
  }

  function equipmentIcon(equip) {
    const source = window.SG_EQUIPMENT_ICONS?.[equip.name];
    return source ? `<span class="equipment-icon" data-tier="${equip.tier}" aria-hidden="true"><img src="${escape(source)}" alt="" width="96" height="96" loading="lazy" decoding="async"></span>` : '';
  }

  function readState() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(storageKey)) || {};
    } catch {
      storageAvailable = false;
    }
    const expansionPreset = pool.readPreset(saved.expansionPreset);
    const presetIds = new Set(Object.values(expansionPreset).flat());
    const expansionBlocked = new Set((Array.isArray(saved.expansionBlocked) ? saved.expansionBlocked : []).filter(id => presetIds.has(id)));
    const core = byId.get(saved.coreId);
    const coreBond = core?.bonds.includes(saved.coreBond) ? saved.coreBond : preferredBond(core);
    const validBanBonds = new Set(banRules.bonds.map(bond => bond.name));
    const banPickerBonds = new Set((Array.isArray(saved.banPickerBonds) ? saved.banPickerBonds : Array.isArray(saved.banRuleBonds) ? saved.banRuleBonds : []).filter(name => validBanBonds.has(name)));
    // 旧版推导结果按已登记名单保留，此后不再根据盟约自动生成禁用。
    const savedBans = Array.isArray(saved.banned) ? saved.banned : Array.isArray(saved.manualBans) ? saved.manualBans : [];
    const deploymentDocument = saved.deploymentDocument === true;
    const sizeCap = deploymentLimit(deploymentDocument);
    return {
      banned: new Set(savedBans.filter(name => pool.names.has(name))),
      banPickerBonds,
      avoided: new Set((Array.isArray(saved.avoided) ? saved.avoided : []).filter(name => byName.has(name))),
      squad: (Array.isArray(saved.squad) ? saved.squad : []).filter(slot => byId.has(slot?.id)).map(readLineupSlot),
      gearReserve: rules.readGear(saved.gearReserve),
      squadReference: Array.isArray(saved.squadReference) ? saved.squadReference.filter(row => byBond.has(row?.name)).map(row => ({ name: row.name, advanced: Boolean(row.advanced) })) : null,
      targets: Object.fromEntries(Object.entries(saved.targets || {}).filter(([name]) => byBond.has(name)).map(([name, need]) => [name, bounded(need, 1, maxGoal(byBond.get(name)), byBond.get(name).need)])),
      deploymentDocument,
      maxSize: bounded(saved.maxSize, 1, sizeCap, sizeCap),
      maxTier: bounded(saved.maxTier, 1, 6, 6),
      limit: [6, 12, 24, 48, 100].includes(saved.limit) ? saved.limit : 12,
      keepLineup: Boolean(saved.keepLineup),
      banBond: saved.banBond === '' || byBond.has(saved.banBond) ? saved.banBond : bonds[0].name,
      expansionPreset,
      expansionBlocked,
      expansionRun: pool.readRun(saved.expansionRun, expansionPreset, expansionBlocked),
      strategyId: pool.normalizeStrategy(saved.strategyId),
      coreId: core?.id || '',
      coreBond,
      coreGoal: saved.coreGoal === 6 && hasSixMemberGoal(coreBond) ? 6 : null,
      routeLocks: [...new Set(Array.isArray(saved.routeLocks) ? saved.routeLocks.filter(id => byId.has(id)) : [])],
      routeSecondaryBonds: [...new Set(Array.isArray(saved.routeSecondaryBonds) ? saved.routeSecondaryBonds.filter(name => byBond.has(name) && name !== coreBond) : [])],
      routeTier: bounded(saved.routeTier, 1, 4, 3),
      routeSize: bounded(saved.routeSize, 1, sizeCap, sizeCap),
      stackCount: Number.isInteger(saved.stackCount) && saved.stackCount >= 0 && saved.stackCount <= 99999 ? saved.stackCount : null,
      coreDamage: ['physical', 'arts', 'mixed', 'other'].includes(saved.coreDamage) ? saved.coreDamage : 'unknown',
    };
  }

  function readLineupSlot(slot) {
    const { id } = slot;
    const elite = Boolean(slot.elite);
    const gear = rules.readGear(slot.gear, rules.gearLimit({ id, elite }), true);
    const skill = [1, 2, 3].includes(slot.skill) ? slot.skill : 0;
    return { id, elite, gear, skill };
  }

  function persist() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ ...state, banned: [...state.banned], banPickerBonds: [...state.banPickerBonds], avoided: [...state.avoided], expansionRun: [...state.expansionRun], expansionBlocked: [...state.expansionBlocked] }));
      storageAvailable = true;
    } catch {
      storageAvailable = false;
    }
    $('footer-source').textContent = `本局数据 · ${storageAvailable ? '保存在此浏览器' : '仅在此页面有效'}`;
  }

  function announce(message) {
    const status = $('live-status');
    window.clearTimeout(statusTimer);
    status.textContent = message;
    statusTimer = window.setTimeout(() => { status.textContent = ''; }, 3100);
  }

  function clearRequest(mode) {
    const request = requests[mode];
    request.controller?.abort();
    request.controller = null;
    request.error = '';
  }

  function renderRequest(mode, badge, results) {
    const request = requests[mode];
    if (request.controller) {
      badge.textContent = '正在规划';
      results.innerHTML = empty('正在计算阵容');
    } else if (request.error) {
      badge.textContent = '生成失败';
      results.innerHTML = empty('本次规划未完成', request.error);
    } else return false;
    return true;
  }

  async function solve(mode, options, local, render, accept) {
    if (requests[mode].controller) return;
    clearRequest(mode);
    if (!window.SG_SOLVE) {
      accept(local(options));
      render();
      persist();
      return;
    }

    const request = requests[mode];
    const controller = new AbortController();
    request.controller = controller;
    render();
    try {
      const value = await window.SG_SOLVE(mode, options, controller.signal);
      if (request.controller === controller) accept(value);
    } catch (error) {
      if (request.controller === controller) request.error = error.message;
    } finally {
      if (request.controller === controller) {
        request.controller = null;
        render();
        persist();
      }
    }
  }

  function maxGoal(bond) {
    if (bond.name === '独行') return 1;
    if (bond.needType === '精锐') return 24;
    const members = bondMembers[bond.name] || [];
    const base = members.filter(id => !byId.get(id).isExpansion).length;
    return Math.max(bond.need, base + Math.min(4, members.length - base));
  }

  function goalLabel(bond, count) {
    const unit = bond.needType === '精锐' ? ' 名精锐' : ' 人';
    if (count < bond.need) return `${count}${unit} · 未激活`;
    if (count === bond.need) return `${count}${unit} · 激活`;
    if (count === bond.advancedNeed) return `${count}${unit} · 进阶`;
    return `${count}${unit}`;
  }

  function goalOptions(bond) {
    return Array.from({ length: maxGoal(bond) }, (_, index) => option(index + 1, goalLabel(bond, index + 1))).join('');
  }

  function bondOptions(includeAll = false) {
    const groups = ['核心', '附加', '特殊'].map(category => {
      const list = bonds.filter(bond => bond.category === category && (!includeAll || bond.needType !== '精锐'));
      return list.length ? `<optgroup label="${category}盟约">${list.map(bond => option(bond.name)).join('')}</optgroup>` : '';
    });
    return `${includeAll ? option('', '全部干员') : ''}${groups.join('')}`;
  }

  function tierOptions(includeAll = false) {
    return `${includeAll ? option('', '全部等阶') : ''}${tiers.map((tier, index) => option(index + 1, `${tier}阶`)).join('')}`;
  }

  function charMatches(char, query) {
    return [char.name, char.proto].some(text => rules.normalize(text).includes(query));
  }

  function preferredBond(core) {
    return core?.bonds.includes('迅捷') ? '迅捷' : core?.bonds[0] || '';
  }

  function hasSixMemberGoal(name) {
    const bond = byBond.get(name);
    return bond?.category === '核心' && bond.advancedNeed === 6;
  }

  function runCards() {
    return orderedChars.filter(char => pool.inRun(char, state));
  }

  function banCards() {
    return runCards().filter(char => !pool.isStrategyCard(char));
  }

  function unavailable(id) {
    return pool.reason(id, state);
  }

  function deploymentLimit(withDocument = state.deploymentDocument) {
    return withDocument ? 9 : 8;
  }

  function deploymentFull() {
    return state.squad.length >= deploymentLimit();
  }

  function maxRouteLocks() {
    return deploymentLimit() - 1;
  }

  function renderDeploymentOptions() {
    const limit = deploymentLimit();
    $('deployment-document').checked = state.deploymentDocument;
    for (const [id, field] of [['route-size', 'routeSize'], ['max-size', 'maxSize']]) {
      $(id).max = limit;
      $(id).value = state[field];
    }
  }

  function setDeploymentDocument(enabled) {
    const previous = deploymentLimit();
    state.deploymentDocument = enabled;
    const limit = deploymentLimit();
    for (const field of ['routeSize', 'maxSize']) {
      state[field] = state[field] === previous ? limit : Math.min(state[field], limit);
    }
    renderDeploymentOptions();
  }

  function openMissionSection(headingId) {
    navigate('mission');
    const heading = $(headingId);
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start' });
  }

  function avoidedIds() {
    return chars.filter(char => state.avoided.has(char.name)).map(char => char.id);
  }

  function rosterOptions() {
    return {
      targets: state.targets,
      strategyId: state.strategyId,
      banned: pool.excluded(state),
      avoided: avoidedIds(),
      locked: state.keepLineup ? state.squad : [],
      maxSize: state.maxSize,
      maxTier: state.maxTier,
      limit: state.limit,
      requireHealer: true,
    };
  }

  function shownBanCards() {
    const query = rules.normalize($('ban-search').value);
    const members = state.banBond ? new Set(bondMembers[state.banBond]) : null;
    const shown = banCards().filter(char => query ? charMatches(char, query) : !members || members.has(char.id));
    return { shown, scope: query ? '搜索结果' : state.banBond || '全部干员' };
  }

  function renderBans() {
    renderBanRule();
    const { shown, scope } = shownBanCards();
    const available = shown.filter(char => !unavailable(char.id)).length;
    const bannedCount = shown.filter(char => state.banned.has(char.name)).length;
    $('ban-pool-count').textContent = `${scope} · ${available} / ${shown.length} 可用 · 按等阶降序`;
    $('ban-shown').disabled = available === 0;
    $('ban-shown').title = `禁用当前显示的 ${shown.length} 名干员`;
    $('unban-shown').disabled = bannedCount === 0;
    $('unban-shown').textContent = scope === '搜索结果' ? '清空搜索结果禁用' : scope === '全部干员' ? '清空当前列表禁用' : '清空当前组禁用';
    $('ban-grid').innerHTML = shown.length ? shown.map(char => {
      const banned = state.banned.has(char.name);
      return `<button type="button" class="ban-operator" data-action="ban" data-id="${escape(char.id)}" data-banned="${banned}" aria-pressed="${banned}" aria-label="${escape(char.name)} · 禁用">${avatar(char)}<span class="operator-label">${escape(char.name)}</span>${tierTag(char.tierNum)}<span class="ban-indicator" aria-hidden="true">${banned ? '×' : '+'}</span></button>`;
    }).join('') : empty('没有匹配的干员');

    const recorded = [...state.banned];
    $('ban-list').innerHTML = recorded.length ? `
      <div class="controls"><strong>已登记 ${recorded.length} 名</strong>${button('清空全部禁用', 'clear-bans', '', 'small subtle')}</div>
      <div class="chips">${recorded.map(name => `<button type="button" class="token" data-action="unban" data-name="${escape(name)}" aria-label="解除 ${escape(name)} 的禁用">${escape(name)} <span aria-hidden="true">×</span></button>`).join('')}</div>`
      : '<p class="muted">尚未登记禁用干员。</p>';
  }

  function sameNames(left, right) {
    return left.size === right.size && [...left].every(name => right.has(name));
  }

  function renderBanRule() {
    for (const [id, category] of [['ban-rule-core', '核心'], ['ban-rule-extra', '附加']]) {
      $(id).innerHTML = banRules.bonds.filter(bond => bond.category === category).map(bond => (
        `<button type="button" class="ban-rule-bond" data-action="toggle-ban-rule" data-bond="${escape(bond.name)}" aria-pressed="${banRuleDraft.has(bond.name)}" aria-label="筛选盟约 ${escape(bond.name)}">${dot(bond)}<span>${escape(bond.name)}</span></button>`
      )).join('');
    }
    const shown = shownBanRuleCards();
    const visibleNames = new Set(shown.map(char => char.name));
    const visibleSelected = shown.filter(char => banRuleSelected.has(char.name)).length;
    const hiddenSelected = [...banRuleSelected].filter(name => !visibleNames.has(name)).length;
    const added = [...banRuleSelected].filter(name => !state.banned.has(name)).length;
    const removed = [...state.banned].filter(name => !banRuleSelected.has(name)).length;
    const unchanged = sameNames(banRuleSelected, state.banned);
    $('ban-next-hint').textContent = unchanged
      ? `当前已登记 ${state.banned.size} 名禁用干员。需要修正时可返回调整。`
      : `将应用 ${banRuleSelected.size} 名已勾选干员，然后前往干员库。`;
    $('ban-rule-summary').textContent = `当前显示 ${shown.length} 名，已勾选 ${visibleSelected} 名 · 全部已勾选 ${banRuleSelected.size} 名${hiddenSelected ? `（另有 ${hiddenSelected} 名在当前结果之外）` : ''}。`;
    $('apply-ban-rule').disabled = unchanged;
    $('reset-ban-rule-draft').disabled = banRuleSelected.size === 0;
    $('ban-rule-revert').disabled = unchanged;
    $('ban-rule-select-shown').disabled = !shown.length || visibleSelected === shown.length;
    $('ban-rule-unselect-shown').disabled = visibleSelected === 0;
    $('ban-rule-suggest').disabled = banRuleDraft.size === 0;
    $('ban-rule-preview').innerHTML = shown.length ? shown.map(char => (
      `<label class="ban-rule-card" data-selected="${banRuleSelected.has(char.name)}"><input type="checkbox" data-ban-rule-name="${escape(char.name)}" aria-label="待禁用 ${escape(char.name)}" ${banRuleSelected.has(char.name) ? 'checked' : ''}>${avatar(char)}<span><strong>${escape(char.name)}${char.isExpansion ? ' <small>自选扩充</small>' : ''}</strong><small>${escape(char.bonds.join(' / '))}${state.banned.has(char.name) ? ' · 已登记' : ''}</small></span></label>`
    )).join('') : '<p class="muted">没有匹配的干员，可清空筛选或输入准确姓名。</p>';
    $('ban-rule-selected').innerHTML = [...banRuleSelected].map(name => (
      `<button type="button" class="token" data-action="remove-ban-rule-name" data-name="${escape(name)}" aria-label="取消待选 ${escape(name)}">${escape(name)} <span aria-hidden="true">×</span></button>`
    )).join('');
    $('ban-rule-status').textContent = unchanged ? `已登记 ${state.banned.size} 名。选择盟约、输入搜索都只筛选候选，禁用以勾选名单为准。` : `待应用：新增 ${added} 名，解除 ${removed} 名。应用时将录入全部 ${banRuleSelected.size} 名已勾选干员，包含当前筛选外的选择。`;
  }

  function shownBanRuleCards() {
    const query = rules.normalize($('ban-rule-search').value);
    return banRuleCards.filter(char => query ? charMatches(char, query) : !banRuleDraft.size || char.bonds.some(bond => banRuleDraft.has(bond)));
  }

  function selectBanRuleNames() {
    const names = [...new Set($('ban-rule-names').value.split(/[\s,，、;；]+/u).filter(Boolean))];
    if (!names.length) {
      $('ban-rule-names-status').textContent = '请先输入干员姓名。';
      return;
    }
    const unknown = [];
    const ambiguous = [];
    let matched = 0;
    let added = 0;
    for (const name of names) {
      const query = rules.normalize(name);
      const exact = banRuleCards.filter(char => rules.normalize(char.name) === query);
      const matches = exact.length ? exact : banRuleCards.filter(char => char.proto && rules.normalize(char.proto) === query);
      if (!matches.length) unknown.push(name);
      else if (matches.length > 1) ambiguous.push(name);
      else {
        matched += 1;
        if (!banRuleSelected.has(matches[0].name)) added += 1;
        banRuleSelected.add(matches[0].name);
      }
    }
    renderBanRule();
    $('ban-rule-names-status').textContent = `匹配 ${matched} 名，新勾选 ${added} 名，尚未应用。${unknown.length ? `未找到：${unknown.join('、')}。` : ''}${ambiguous.length ? `名称对应多名干员，请输入具体干员名：${ambiguous.join('、')}。` : ''}`;
  }

  function createBanBatch(live = false) {
    return {
      live, matches: new Map(), uncertain: [], issues: [], scanned: 0, fileCount: 0,
      selections: new Map(), choices: new Map(),
      options: { cards: banCards(), portraits: window.SG_PORTRAITS, live },
    };
  }

  function mergeBanResult(batch, result, imageNumber) {
    batch.scanned += result.scanned;
    for (const item of result.uncertain) {
      const duplicate = batch.live && item.preview && batch.uncertain.some(previous => previous.preview === item.preview && previous.group === item.group);
      if (!duplicate) batch.uncertain.push({ ...item, imageNumber, reviewKey: String(batch.uncertain.length) });
    }
    for (const item of result.matches) {
      const char = byId.get(item.id);
      if (!char || pool.isStrategyCard(char)) continue;
      const current = batch.matches.get(char.name);
      if (!current || Number(item.verified) > Number(current.verified) || (item.verified === current.verified && item.confidence > current.confidence)) {
        batch.matches.set(char.name, item);
      }
    }
  }

  function rememberBanImageReview(batch = banReviewBatch) {
    if (!batch || batch !== banReviewBatch) return;
    for (const input of $('ban-image-review').querySelectorAll('[data-import-id]')) {
      const char = byId.get(input.dataset.importId);
      if (char) batch.selections.set(char.name, input.checked);
    }
    for (const input of $('ban-image-review').querySelectorAll('[data-import-choice]')) {
      batch.choices.set(input.dataset.importKey, input.value);
    }
  }

  function clearBanImageReview() {
    banImageRequest += 1;
    banImageBatch = null;
    banReviewBatch = null;
    $('ban-image-status').textContent = '';
    $('ban-image-review').innerHTML = '';
    $('ban-image-clear').hidden = true;
  }

  function renderBanImageReview(batch) {
    rememberBanImageReview(batch);
    const { matches, uncertain, scanned, issues, fileCount, live, selections } = batch;
    banReviewBatch = batch;
    $('ban-image-clear').hidden = false;
    const found = [...matches.values()];
    const status = $('ban-image-status');
    const review = $('ban-image-review');
    const hasReview = found.length > 0 || uncertain.length > 0;
    const selected = item => selections.has(byId.get(item.id).name) ? selections.get(byId.get(item.id).name) : item.verified;
    const confirmedCount = found.filter(selected).length;
    const summary = hasReview ? `扫描 ${scanned} 个头像位 · ${confirmedCount} 名已勾选${uncertain.length ? ` · ${uncertain.length} 处待核对` : ''}。` : '未识别到禁用干员。';
    status.textContent = `已处理 ${fileCount} ${live ? '屏游戏画面' : '张截图'} · ${summary}`;
    const suggestions = found.length ? `<div class="ban-review-list">${found.map(item => {
      const char = byId.get(item.id);
      return `<label class="ban-review-match"><input type="checkbox" data-import-id="${escape(char.id)}" ${selected(item) ? 'checked' : ''}>${avatar(char)}<span>${escape(char.name)}${state.banned.has(char.name) ? ' <small>已登记</small>' : ''}</span></label>`;
    }).join('')}</div>` : '';
    const unresolved = uncertain.length ? `<details class="ban-review-uncertain"><summary>核对未确定的头像</summary>${uncertain.map(item => {
      const preview = item.preview ? `<img class="ban-review-preview" src="${escape(item.preview)}" alt="">` : '';
      const choices = item.candidates.filter(candidate => byId.has(candidate.id) && !pool.isStrategyCard(candidate.id));
      const location = `第 ${item.imageNumber} ${live ? '屏' : '张'} · 第 ${Number(item.row)} 行第 ${Number(item.column)} 列`;
      const chosen = batch.choices.get(item.reviewKey) || '';
      const choiceOption = (id, label) => `<option value="${escape(id)}"${id === chosen ? ' selected' : ''}>${escape(label)}</option>`;
      return `<label class="ban-review-choice">${preview}<span>${location}${item.group ? ` · ${escape(item.group)}` : ''}</span><select data-import-choice data-import-key="${escape(item.reviewKey)}" aria-label="${location}">${choiceOption('', '跳过')}${choices.map(candidate => choiceOption(candidate.id, byId.get(candidate.id).name)).join('')}</select></label>`;
    }).join('')}</details>` : '';
    const skipped = issues.length ? `<details class="ban-review-uncertain" ${hasReview ? '' : 'open'}><summary>${issues.length} 张截图未识别</summary><ul class="effect-list">${issues.map(({ fileName, reason }) => `<li><strong>${escape(fileName)}</strong> · ${escape(reason)}</li>`).join('')}</ul></details>` : '';
    const confirm = hasReview ? `<div class="controls">${button('确认录入所选', 'import-bans', '', 'small primary')}</div>` : '';
    review.innerHTML = `${suggestions}${unresolved}${skipped}${confirm}`;
  }

  function recognizeBanImages(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    enqueueBanImages(files);
  }

  function enqueueBanImages(files, append = false) {
    if (!files.length) return;
    banCapture?.stop();
    $('ban-import').open = true;
    if (!append || !banImageBatch) {
      clearBanImageReview();
      banImageBatch = { ...createBanBatch(), request: banImageRequest, queue: [], processed: 0, processing: false };
    }
    const batch = banImageBatch;
    rememberBanImageReview(batch);
    for (const file of files) batch.queue.push({ file, imageNumber: ++batch.fileCount });
    $('ban-image-clear').hidden = false;
    $('ban-image-status').textContent = `正在比对禁用头像 · 第 ${batch.processed + 1} / ${batch.fileCount} 张…`;
    processBanImageQueue(batch);
  }

  async function processBanImageQueue(batch) {
    if (batch.processing) return;
    batch.processing = true;
    const request = batch.request;
    const confirm = $('ban-image-review').querySelector('[data-action="import-bans"]');
    if (confirm) confirm.disabled = true;
    while (batch.queue.length) {
      const { file, imageNumber } = batch.queue.shift();
      $('ban-image-status').textContent = `正在比对禁用头像 · 第 ${imageNumber} / ${batch.fileCount} 张…`;
      if (file.size > maxBanImageSize) {
        batch.issues.push({ fileName: file.name, reason: '超过单张 20 MB 上限。' });
        batch.processed += 1;
        continue;
      }
      const result = await window.SG_BAN_VISION.recognize(file, batch.options).catch(() => ({
        matches: [], uncertain: [], scanned: 0, reason: '无法读取截图，请换用 PNG、JPEG 或 WebP 图片。',
      }));
      if (batch !== banImageBatch || request !== banImageRequest) return;
      if (result.reason) batch.issues.push({ fileName: file.name, reason: result.reason });
      mergeBanResult(batch, result, imageNumber);
      batch.processed += 1;
    }
    batch.processing = false;
    renderBanImageReview(batch);
  }

  function pasteBanImages(event) {
    if (event.defaultPrevented || page !== 'mission' || $('operator-dialog').open || $('bond-dialog').open) return;
    const clipboard = event.clipboardData;
    if (!clipboard) return;
    const editable = event.target instanceof Element && event.target.closest('input:not([type="file"]), textarea, [contenteditable]:not([contenteditable="false"])');
    if (editable && clipboard.getData('text/plain')) return;
    const isImage = file => file && /^image\/(png|jpeg|webp)$/i.test(file.type);
    let files = Array.from(clipboard.items || []).filter(item => item.kind === 'file').map(item => item.getAsFile()).filter(isImage);
    if (!files.length) files = Array.from(clipboard.files || []).filter(isImage);
    if (!files.length) return;
    event.preventDefault();
    enqueueBanImages(files, true);
    announce(`已接收 ${files.length} 张截图，正在合并识别`);
  }

  function collectBanCaptureResult(result) {
    if (!captureBatch) return;
    if (!captureBatch.fileCount) {
      clearBanImageReview();
    }
    mergeBanResult(captureBatch, result, ++captureBatch.fileCount);
    $('ban-capture-stop').textContent = '结束共享并核对';
    $('ban-image-status').textContent = `已识别 ${captureBatch.fileCount} 屏 · ${captureBatch.matches.size} 名候选 · ${captureBatch.uncertain.length} 处待核对。`;
  }

  function renderBanCaptureState({ state: captureState, message }) {
    const sharing = !['idle', 'error'].includes(captureState);
    $('ban-capture-start').disabled = sharing;
    $('ban-capture-stop').hidden = !sharing;
    $('ban-capture-rescan').hidden = !sharing || captureState === 'requesting';
    $('ban-capture-status').textContent = message;
    if (!sharing) {
      if (captureBatch?.fileCount) renderBanImageReview(captureBatch);
      captureBatch = null;
    }
  }

  async function startBanCapture() {
    if (!banCapture || captureBatch) return;
    // Freeze the current screenshot review while the window chooser is open.
    // A cancelled chooser keeps the completed review available for confirmation.
    rememberBanImageReview();
    if (banImageBatch?.processing) {
      banImageRequest += 1;
      banImageBatch.queue.length = 0;
      banImageBatch.processing = false;
      banImageBatch.request = banImageRequest;
      banImageBatch.fileCount = banImageBatch.processed;
      if (banImageBatch.fileCount) renderBanImageReview(banImageBatch);
      else clearBanImageReview();
    }
    const batch = createBanBatch(true);
    captureBatch = batch;
    $('ban-capture-stop').textContent = '停止共享';
    if (!await banCapture.start() && captureBatch === batch) captureBatch = null;
  }

  function renderLineup() {
    const valid = state.squad.filter(slot => !unavailable(slot.id));
    const conflictCount = state.squad.length - valid.length;
    const distinct = new Set(valid.map(slot => slot.id)).size;
    const elite = valid.filter(slot => slot.elite).length;
    const rows = rules.evaluate(valid);
    const active = rows.filter(row => row.active);
    manualAllianceReference = lastAllianceRows;
    lastAllianceRows = allianceSnapshot(active);
    $('hero-available').textContent = runCards().filter(char => !unavailable(char.id)).length;
    $('hero-banned').textContent = String(state.banned.size).padStart(2, '0');
    $('hero-active').textContent = String(active.length).padStart(2, '0');
    const limit = deploymentLimit();
    $('lineup-stats').innerHTML = `<span class="summary-tag"><b>${valid.length} / ${limit}</b> 部署</span><span class="summary-tag"><b>${distinct}</b> 不同干员</span><span class="summary-tag"><b>${elite}</b> 精锐干员</span>${valid.length > limit ? `<span class="pill danger">超出 ${valid.length - limit} 个部署位</span>` : ''}${valid.length && !rules.hasHealer(valid) ? '<span class="pill danger">缺少治疗位</span>' : ''}`;
    $('lineup-list').innerHTML = state.squad.length ? state.squad.map((slot, index) => {
      const char = byId.get(slot.id);
      const conflict = unavailable(slot.id);
      return `<div class="lineup-row" data-conflict="${Boolean(conflict)}">
        <div class="lineup-info">${avatar(char)}${tierTag(char.tierNum)}<button type="button" class="text-button" data-action="detail" data-id="${escape(char.id)}">${escape(char.name)}</button>${conflict ? `<span class="pill danger">${escape(conflict)}</span>` : `<span class="muted">${escape(char.job)}</span>`}</div>
        <div class="row-actions">${button(slot.elite ? '★ 精锐' : '☆ 精锐', 'elite', `data-index="${index}" aria-pressed="${slot.elite}" ${conflict ? 'disabled' : ''}`, 'small')}${button('×', 'remove', `data-index="${index}" aria-label="移除 ${escape(char.name)}"`, 'small subtle')}</div>
        ${roster.gearSummary(slot, index, char, button, escape, conflict)}
      </div>`;
    }).join('') : empty('当前阵容为空', '应用一份方案，或从干员库手动加入。');
    $('lineup-controls').innerHTML = roster.reserveButton(state.gearReserve, button) + (state.squad.length ? `${conflictCount ? button(`移除 ${conflictCount} 个冲突槽位`, 'remove-conflicts', '', 'small danger') : ''}${button('清空阵容', 'clear-lineup', '', 'small subtle')}` : '');
    const showInactive = $('inactive-bonds')?.open;
    $('activation-list').innerHTML = `<h3>盟约激活</h3>${active.length ? active.map(bondState).join('') : '<p class="muted">部署干员后可查看激活进度。</p>'}
      <details id="inactive-bonds" ${showInactive ? 'open' : ''}><summary>未激活盟约 · ${rows.length - active.length}</summary>${rows.filter(row => !row.active).map(bondState).join('')}</details>`;
    $('distribution').innerHTML = valid.length ? [
      ['职业分布', Object.keys(jobs), char => char.job],
      ['等阶分布', tiers, char => char.tier],
    ].map(([label, keys, value]) => `<div><h3>${label}</h3><div class="chips">${keys.map(key => {
      const count = valid.filter(slot => value(byId.get(slot.id)) === key).length;
      return count ? `<span class="token">${escape(key)} <b>${count}</b></span>` : '';
    }).join('')}</div></div>`).join('') : '';
    for (const control of $('operator-grid').querySelectorAll('[data-action="add"]')) {
      control.disabled = deploymentFull() || Boolean(unavailable(control.dataset.id));
    }
    if ($('operator-dialog').open) {
      const add = $('operator-dialog').querySelector('[data-action="add"]');
      if (add) add.disabled = deploymentFull() || Boolean(unavailable(add.dataset.id));
    }
  }

  function allianceSnapshot(rows) {
    return rows.filter(row => row.active).map(row => ({ name: row.bond.name, advanced: row.advanced }));
  }

  function bondState(row) {
    const { bond, count, advancedActual, harmony, active, advanced } = row;
    const displayed = advanced ? row.advancedNeed : bond.need;
    const status = bond.name === '独行' && count > 1 ? '人数超出' : `${advanced ? advancedActual : count} / ${displayed}${advanced ? ' · 进阶' : ''}`;
    return `<details class="bond-state" data-active="${active}"><summary>${dot(bond)}<strong>${escape(bond.name)}</strong><span>${status}${harmony && !advanced ? '（含调和）' : ''}</span></summary>${effects(bond)}</details>`;
  }

  function renderTargetNeed() {
    const bond = byBond.get($('target-bond').value);
    $('target-need').innerHTML = goalOptions(bond);
    $('target-need').value = state.targets[bond.name] || bond.need;
  }

  function renderTargets() {
    const settings = rosterOptions();
    const availability = new Map(rules.availability(settings).map(row => [row.bond.name, row]));
    const entries = Object.entries(state.targets);
    $('clear-targets').disabled = !entries.length;
    $('generate').disabled = !entries.length;
    $('target-list').innerHTML = entries.length ? entries.map(([name, need]) => {
      const { bond, available, max, actualMax, advancedMax, harmony } = availability.get(name);
      const total = runCards().filter(char => char.bonds.includes(name)).length;
      const upper = bond.category === '核心' && need !== bond.need ? actualMax : need === bond.advancedNeed ? advancedMax : max;
      const blocked = upper < need;
      const poolText = bond.needType ? `最多 ${upper} 名可标精锐` : `候选 ${available} / ${total}${harmony && need === bond.need ? ' · 可用调和补 1 人' : ''}`;
      return `<div class="target-row" data-blocked="${blocked}">
        <div class="target-name">${dot(bond)}<strong>${escape(name)}</strong><span class="target-progress">${escape(poolText)}${blocked ? ' · 低于目标' : ''}</span></div>
        <div class="target-actions"><select data-target-need="${escape(name)}" aria-label="${escape(name)}目标人数">${goalOptions(bond).replace(`value="${need}"`, `value="${need}" selected`)}</select>${button('×', 'remove-target', `data-bond="${escape(name)}" aria-label="移除目标 ${escape(name)}"`, 'small subtle')}</div>
      </div>`;
    }).join('') : empty('还没有目标盟约', '例如选择「精准 · 2 人」和「坚守 · 3 人」。');
  }

  function renderResults() {
    const badge = $('result-badge');
    const list = $('result-list');
    if (renderRequest('recommend', badge, list)) return;
    if (!result) {
      badge.textContent = stale ? '条件已更新' : '等待规划';
      list.innerHTML = stale ? empty('请重新生成方案', '当前禁用名单、阵容或规划条件已有更新。') : empty('方案会显示在这里', '生成后可查看推荐成员、达成的盟约和需要标记精锐的干员。');
      return;
    }

    if (!result.plans.length) {
      const blocked = state.keepLineup && state.squad.some(slot => unavailable(slot.id));
      badge.textContent = blocked ? '阵容冲突' : result.incomplete ? '搜索达到上限' : '暂无可行方案';
      if (blocked) {
        list.innerHTML = empty('当前阵容含有本局不可用干员', '请移除冲突槽位，或关闭「保留当前阵容」后重新生成。');
      } else if (state.keepLineup && state.squad.length > state.maxSize) {
        list.innerHTML = empty('当前阵容超过人数上限', `已部署 ${state.squad.length} 槽，上限 ${state.maxSize} 槽。`);
      } else if (result.shortfalls.length) {
        const rows = result.shortfalls.map(({ bond, need, reason }) => `<li><strong>${escape(bond.name)}</strong> · 目标 ${escape(goalLabel(bond, need))}。${escape(reason)}</li>`).join('');
        list.innerHTML = `<div class="notice" data-kind="warning"><strong>当前条件无法达到以下目标</strong><ul>${rows}</ul></div>`;
      } else if (result.reason) {
        list.innerHTML = empty('当前条件下没有可行方案', result.reason);
      } else {
        list.innerHTML = result.incomplete ? empty('搜索限额内暂未找到方案', '可以缩小目标范围，或调整人数与等阶限制再试。') : empty('当前条件下没有可行方案', '可以提高阵容人数上限、放宽新增干员等阶，或调整目标盟约。');
      }
      return;
    }

    badge.textContent = `${result.plans.length} 套方案`;
    const size = result.plans[0].squad.length;
    const note = result.minimumProven ? `最少 ${size} 个部署槽位` : `已找到 ${size} 个部署槽位的方案`;
    const constraint = result.incomplete ? ' · 搜索达到限额，已展示找到的方案' : result.truncated ? ' · 仅展示部分可行方案' : '';
    list.innerHTML = `<p class="muted">${note}${constraint}</p>` + result.plans.map((plan, index) => {
      const members = plan.squad.map((slot, slotIndex) => {
        const char = byId.get(slot.id);
        const locked = state.keepLineup && slotIndex < state.squad.length;
        return memberToken(char.id, `${rules.isHealer(char) ? ' <span class="muted">治疗</span>' : ''}${slot.elite ? ' <span class="elite-mark">★精锐</span>' : ''}${locked ? ' <span class="muted">已部署</span>' : ''}`);
      }).join('');
      const gained = plan.bonds.filter(row => row.active || row.bond.name in state.targets);
      const tags = gained.map(row => `<span class="pill${row.bond.name in state.targets ? ' goal-hit' : ''}">${dot(row.bond)}${escape(row.bond.name)}${row.advanced ? ' · 进阶' : row.active ? '' : ' · 未激活'}</span>`).join('');
      return `<article class="result-card"><div class="result-header"><div><strong>方案 ${String(index + 1).padStart(2, '0')}</strong><div class="result-meta">${plan.squad.length} 槽 · ${plan.activeCount} 项盟约 · 平均 ${Number(plan.avgTier).toFixed(1)} 阶${state.keepLineup ? ` · 新增 ${plan.added} 名` : ''}</div></div>${button('应用阵容', 'apply-plan', `data-index="${index}"`, 'small')}</div><div class="result-members">${members}</div><div class="result-bonds">${tags}</div></article>`;
    }).join('');
  }

  function effects(bond) {
    return `<ul class="effect-list">${bondEffects(bond, state.strategyId).map(effect => `<li>${escape(effect)}</li>`).join('')}</ul>${bond.note ? `<p class="muted">${escape(bond.note)}</p>` : ''}`;
  }

  function bondTags(char) {
    return char.bonds.map(name => `<button type="button" class="pill bond-link" data-action="bond-detail" data-bond="${escape(name)}" aria-label="查看${escape(name)}盟约详情" title="查看${escape(name)}盟约详情">${dot(byBond.get(name))}${escape(name)}</button>`).join('');
  }

  function memberToken(id, extra = '') {
    const char = byId.get(id);
    return `<button type="button" class="token member-token" data-action="detail" data-id="${escape(id)}">${avatar(char)}${tierTag(char.tierNum)} ${escape(char.name)}${extra}</button>`;
  }

  function renderOperators() {
    rememberCatalogDetails('operator-grid', operatorDetailOpen, 'operatorDetail');
    const query = rules.normalize($('operator-search').value);
    const tier = $('operator-tier').value;
    const job = $('operator-job').value;
    const type = $('operator-type').value;
    const allowed = $('operator-available').checked;
    const full = deploymentFull();
    const current = runCards();
    const visible = current.filter(char => (!tier || char.tierNum === Number(tier)) && (!job || char.job === job) && (!type || char.type === type) && (!operatorMainBond || char.bonds.includes(operatorMainBond)) && (!operatorExtraBond || char.bonds.includes(operatorExtraBond)) && (!allowed || !unavailable(char.id)) && (!query || charMatches(char, query)));
    renderOperatorBondFilters();
    const selectedBonds = [operatorMainBond, operatorExtraBond].filter(Boolean);
    $('operator-count').textContent = `显示 ${visible.length} / ${current.length} 名 · 本局禁用 ${state.banned.size} 名${selectedBonds.length ? ` · ${selectedBonds.join(' ＋ ')}` : ''}`;
    $('operator-grid').innerHTML = visible.length ? visible.map(char => {
      const blocked = unavailable(char.id);
      const id = `data-id="${escape(char.id)}"`;
      const source = char.isExpansion ? '本局扩充' : pool.isStrategyCard(char) ? '策略赠送' : '';
      return `<article class="operator-card" data-banned="${Boolean(blocked)}"><div class="card-header operator-identity">${avatar(char)}<div><h3>${escape(char.name)}</h3><span class="muted">${escape([char.job, char.branch, char.proto, char.type].filter(Boolean).join(' · '))}</span></div>${tierTag(char.tierNum)}</div>${blocked ? `<span class="pill danger">${escape(blocked)}</span>` : source ? `<span class="pill">${source}</span>` : ''}
        <div class="chips">${bondTags(char)}${state.avoided.has(char.name) ? '<span class="pill">构筑避开</span>' : ''}</div>
        <details class="catalog-details" data-operator-detail="${escape(char.id)}" ${operatorDetailOpen.get(char.id) ? 'open' : ''}><summary>特质详情</summary><div class="catalog-detail-content">${operatorTraitDetails(char)}</div></details>
        <div class="card-actions">${button('档案', 'detail', `${id} aria-label="${escape(char.name)}详情"`, 'small subtle')}${button('加入阵容', 'add', `${id} aria-label="加入阵容 ${escape(char.name)}" ${blocked || full ? 'disabled' : ''}`, 'small')}</div></article>`;
    }).join('') : empty('没有匹配的干员', '可以清空筛选，或查看本局禁用干员。');
    renderCatalogDetailButtons('operator');
  }

  function operatorTraitDetails(char) {
    return char.isExpansion ? '<p class="muted">自选扩充干员不计入模式特质叠层来源，盟约可正常计入。</p>' : `<dl class="detail-section"><dt>基础特质</dt><dd>${escape(char.orig || '—')}</dd><dt>进阶特质</dt><dd>${escape(char.adv || '—')}</dd></dl>`;
  }

  function skillOptions(char) {
    return window.SG_SKILLS?.options(char) || [];
  }

  function skillLabel(skill) {
    return skill.name ? `${skill.index} · ${skill.name}` : `技能 ${skill.index}`;
  }

  function skillDescription(skill, elite) {
    const stats = elite ? skill.elite : skill.base;
    return [skill.recovery, skill.activation,
      stats?.cost > 0 ? `初始技力 ${stats.init} / ${stats.cost}` : '',
      stats?.duration > 0 ? `持续 ${stats.duration} 秒` : '',
      skill.durationKind, stats?.charges > 1 ? `可充能 ${stats.charges} 次` : '',
      skill.trigger !== skill.activation ? skill.trigger : '', ...(stats?.notes || [])].filter(Boolean).join(' · ');
  }

  function operatorSkillDetails(char) {
    const skills = skillOptions(char);
    if (!skills.length) return '';
    const prototype = window.SG_SKILLS.prototype?.(char);
    const source = window.SG_SKILLS.detailsUrl?.(char) || window.SG_SKILLS.reference;
    return `<section class="operator-skills" aria-label="可选技能"><h4>本体技能</h4><ul>${skills.map(skill => {
      const text = skillDescription(skill, false);
      return `<li><strong>${escape(skillLabel(skill))}</strong>${text ? `<div class="muted">${escape(text)}</div>` : ''}</li>`;
    }).join('')}</ul>${prototype ? `<p class="muted">使用原型时：${escape(prototype.name)} · ${escape(skillDescription(prototype, false))}</p>` : ''}${source ? `<p class="muted"><a href="${escape(source)}" target="_blank" rel="noreferrer">PRTS 技能资料 ↗</a></p>` : ''}</section>`;
  }

  function skillEditor(slot, index, char) {
    const skills = skillOptions(char);
    if (!skills.length) return '';
    const selected = skills.find(skill => skill.index === slot.skill);
    const preset = skills.find(skill => skill.index === window.SG_SKILLS.defaultSkill?.(char));
    const description = selected && skillDescription(selected, slot.elite);
    const label = preset ? `默认 · ${preset.name || `技能 ${preset.index}`}` : '记录技能…';
    return `<div class="lineup-skill"><select data-lineup-skill="${index}" aria-label="${escape(char.name)}的技能">${option(0, label)}${skills.map(skill => `<option value="${skill.index}" ${selected === skill ? 'selected' : ''}>${escape(skillLabel(skill))}</option>`).join('')}</select>${description ? `<p class="muted">${escape(description)}</p>` : ''}</div>`;
  }

  function renderOperatorBondFilters() {
    for (const [id, category, selected, label] of [
      ['operator-main-bonds', '核心', operatorMainBond, '主盟约'],
      ['operator-extra-bonds', '附加', operatorExtraBond, '副盟约'],
    ]) {
      const choices = [{ name: '', label: '不限' }, ...bonds.filter(bond => bond.category === category)];
      $(id).innerHTML = choices.map(bond => `<button type="button" class="operator-bond-filter" data-action="filter-operator-bond" data-category="${category}" data-bond="${escape(bond.name)}" aria-pressed="${selected === bond.name}" aria-label="筛选${label} ${escape(bond.name || '不限')}">${bond.name ? dot(bond) : ''}<span>${escape(bond.name || bond.label)}</span></button>`).join('');
    }
  }

  function rememberCatalogDetails(id, target, key) {
    for (const detail of $(id).querySelectorAll('details.catalog-details')) target.set(detail.dataset[key], detail.open);
  }

  function renderCatalogDetailButtons(kind) {
    const details = [...$(`${kind}-grid`).querySelectorAll('details.catalog-details')];
    const expanded = details.filter(detail => detail.open).length;
    document.querySelector(`[data-action="expand-${kind}-details"]`).disabled = !details.length || expanded === details.length;
    document.querySelector(`[data-action="collapse-${kind}-details"]`).disabled = expanded === 0;
  }

  function setCatalogDetails(kind, expanded) {
    const target = kind === 'operator' ? operatorDetailOpen : bondDetailOpen;
    const key = kind === 'operator' ? 'operatorDetail' : 'bondDetail';
    for (const detail of $(`${kind}-grid`).querySelectorAll('details.catalog-details')) {
      detail.open = expanded;
      target.set(detail.dataset[key], expanded);
    }
    renderCatalogDetailButtons(kind);
  }

  function renderLibraryLineup(forceOpen = false) {
    const target = $('library-lineup');
    const expanded = forceOpen || (target.querySelector('details')?.open ?? (window.innerWidth > 790));
    const scrollTop = forceOpen ? 0 : target.querySelector('.library-lineup-content')?.scrollTop;
    const reference = state.squadReference ? { label: '套用方案', rows: state.squadReference } : manualAllianceReference ? { label: '调整前', rows: manualAllianceReference } : null;
    target.innerHTML = roster.render({ squad: state.squad, byId, unavailable, evaluate: rules.evaluate, hasHealer: rules.hasHealer, tierTag, button, escape, avatar, bondIcon: dot, expanded, reference, deploymentLimit: deploymentLimit(), gearReserve: state.gearReserve, skillEditor });
    if (scrollTop) target.querySelector('.library-lineup-content').scrollTop = scrollTop;
  }

  function renderBondLibrary() {
    rememberCatalogDetails('bond-grid', bondDetailOpen, 'bondDetail');
    const query = rules.normalize($('bond-search').value);
    const category = $('bond-category').value;
    const visible = bonds.filter(bond => (!category || bond.category === category) && rules.normalize(`${bond.name} ${bondEffects(bond, state.strategyId).join(' ')}`).includes(query));
    $('bond-count').textContent = `${visible.length} / ${bonds.length} 项`;
    $('bond-grid').innerHTML = visible.length ? visible.map(bond => {
      const ids = bondMembers[bond.name].filter(id => pool.inRun(byId.get(id), state));
      const available = ids.filter(id => !unavailable(id)).length;
      const members = ids.map(id => byId.get(id)).sort(sortByTier);
      const memberSummary = ids.length ? `成员 · 本局 ${available} / ${ids.length} 可用` : '任意干员的精锐状态均可计入';
      return `<article class="reference-card bond-reference-card"><div class="card-header">${dot(bond)}<h3>${escape(bond.name)}</h3><span class="pill">${escape(bond.category)}</span></div><p class="muted">${goalLabel(bond, bond.need)}${bond.advancedNeed ? ` / ${goalLabel(bond, bond.advancedNeed)}` : ''}</p><p class="muted">${memberSummary}</p>
        <details class="catalog-details" data-bond-detail="${escape(bond.name)}" ${bondDetailOpen.get(bond.name) ? 'open' : ''}><summary>盟约详情</summary><div class="catalog-detail-content">${effects(bond)}${ids.length ? `<h4>本局成员</h4><div class="chips">${members.map(char => `<button type="button" class="token" data-banned="${Boolean(unavailable(char.id))}" data-action="detail" data-id="${escape(char.id)}">${tierTag(char.tierNum)} ${escape(char.name)}</button>`).join('')}</div>` : ''}</div></details></article>`;
    }).join('') : empty('没有匹配的盟约');
    renderCatalogDetailButtons('bond');
  }

  function renderEquipment() {
    const query = rules.normalize($('equipment-search').value);
    const tier = $('equipment-tier').value;
    const visible = equips.filter(equip => (!tier || equip.tier === Number(tier)) && rules.normalize(`${equip.name} ${equip.base} ${equip.adv} ${equip.desc}`).includes(query));
    $('equipment-count').textContent = `${visible.length} / ${equips.length} 件`;
    $('equipment-grid').innerHTML = visible.length ? visible.map(equip => `<article class="reference-card"><div class="card-header equipment-identity">${equipmentIcon(equip)}<div class="equipment-heading"><h3>${escape(equip.name)}</h3><div class="equipment-meta">${tierTag(equip.tier)}<span class="pill">${escape(equip.price)} 资金</span></div></div></div><dl class="detail-section"><dt>基础</dt><dd>${escape(equip.base || '—')}</dd><dt>进阶</dt><dd>${escape(equip.adv || '—')}</dd></dl>${equip.desc ? `<p class="muted">${escape(equip.desc)}</p>` : ''}</article>`).join('') : empty('没有匹配的装备');
  }

  function gearTarget() {
    return gearDialogIndex === null ? undefined : state.squad[gearDialogIndex];
  }

  function reserveTarget() {
    const index = $('gear-reserve-target')?.value;
    const slot = gearTarget() || (index ? state.squad[Number(index)] : undefined);
    return slot && !unavailable(slot.id) ? slot : undefined;
  }

  function renderGearResults() {
    const slot = gearTarget();
    const worn = slot?.gear || [];
    const query = rules.normalize($('gear-search').value);
    const matches = equips.filter(equip => rules.normalize(`${equip.name} ${rules.gearBonds.get(equip.name) || ''}`).includes(query));
    $('gear-results').innerHTML = matches.map(equip => {
      const { name } = equip;
      const bonus = rules.gearBonds.get(name);
      const variants = [false, true].filter(advanced => !advanced || rules.hasAdvancedGear(equip));
      const controls = variants.map(advanced => {
        const room = slot ? worn.length < rules.gearLimit(slot) || rules.fuseGear(worn, { name, advanced }) : state.gearReserve.length < rules.GEAR_RESERVE_CAP || canMergeReserve({ name, advanced });
        const canAdd = room && (!slot || rules.canWearGear(equip, advanced));
        const label = advanced ? '进阶' : '基础';
        return button(label, 'gear-add', `data-name="${escape(name)}" data-advanced="${advanced}" aria-label="${slot ? '登记佩戴' : '收入装备栏'} ${escape(name)}（${label}）" ${canAdd ? '' : 'disabled'}`, 'small');
      }).join('');
      return `<article class="gear-result"><div class="gear-result-title">${roster.gearIcon(name, escape)}<strong>${escape(name)}</strong>${bonus ? `<span class="pill">转职 ${escape(bonus)}</span>` : ''}</div><div class="controls">${controls}</div><p>${escape(equip.base)}</p>${variants.length > 1 ? `<p><b>进阶</b> ${escape(equip.adv)}</p>` : ''}</article>`;
    }).join('') || empty('没有匹配的装备');
  }

  function gearEntry(item, index, owner, actions) {
    const equip = rules.equipByName.get(item.name);
    return `<li class="gear-entry"><div class="gear-result-title">${roster.gearIcon(item.name, escape, item.advanced)}<strong>${escape(item.name)}${item.advanced ? ' · 进阶' : ''}</strong></div>
      <p>${escape(item.advanced ? equip.adv : equip.base)}</p>
      <div class="controls">${actions}${button('移除', 'gear-remove', `data-index="${index}" data-owner="${owner}" aria-label="移除${escape(item.name)}"`, 'small subtle')}</div></li>`;
  }

  function renderGearDialog() {
    const slot = gearTarget();
    const char = byId.get(slot?.id);
    const worn = slot?.gear || [];
    const wornLimit = slot ? rules.gearLimit(slot) : 0;
    const held = state.gearReserve;
    const reserveLimit = rules.GEAR_RESERVE_CAP;
    const stockTargetIndex = $('gear-reserve-target')?.value || '';
    const stockTarget = reserveTarget();
    $('gear-dialog-title').textContent = char ? `${char.name} · ${slot.elite ? '精锐' : '基础'}配装` : '备战装备栏';
    $('gear-equipped').innerHTML = char ? `<section class="detail-section"><h3>已佩戴 ${worn.length} / ${wornLimit}</h3>${worn.length ? `<ul class="gear-entry-list">${worn.map((item, index) => gearEntry(item, index, 'worn', '')).join('')}</ul>` : '<p class="muted">可从备战装备栏佩戴，也可搜索装备直接登记。</p>'}</section>` : '';
    const paired = slot ? rules.equippedBonds(slot) : [];
    const added = char ? paired.filter(name => !char.bonds.includes(name)) : [];
    const conversionOptions = [...new Set(equips.map(equip => rules.gearBonds.get(equip.name)).filter(Boolean))]
      .filter(name => char && !char.bonds.includes(name));
    const exactPairs = conversionOptions.map(name => option(name));
    const previousBond = $('gear-bond-choice')?.value;
    const previousPartner = $('gear-pair-choice')?.value;
    $('gear-conversion').innerHTML = slot ? `<section class="detail-section"><h3>变形转职${added.length ? ` · ${added.map(escape).join('、')}` : ''}</h3>
      <p class="muted">同一干员同时佩戴变形同构体与对应装备才计入盟约。已有同名盟约时人数不重复计算。</p>
      <div class="gear-conversion-controls"><label>转职盟约<select id="gear-bond-choice">${option('', '选择盟约')}${exactPairs.join('')}</select></label><label>搭配装备<select id="gear-pair-choice"></select></label>${button('登记转职配装', 'gear-pair', 'id="gear-pair-submit" disabled', 'small')}</div>
      <p id="gear-pair-note" class="muted"></p>
    </section>` : '';
    if (slot) {
      if (conversionOptions.includes(previousBond)) $('gear-bond-choice').value = previousBond;
      renderGearPairChoices(previousPartner);
    }
    const reserveTargets = slot ? '' : state.squad.map((item, index) => unavailable(item.id) ? '' : option(index, `${index + 1} · ${byId.get(item.id).name}${item.elite ? '（精锐）' : ''}`)).join('');
    const reserveTargetSelect = reserveTargets ? `<label>选择装备接受者<select id="gear-reserve-target">${option('', '选择当前阵容的干员')}${reserveTargets}</select></label>` : '';
    $('gear-stock').innerHTML = `<section class="detail-section"><h3>备战装备栏 ${held.length} / ${reserveLimit}</h3>
      ${held.length >= reserveLimit ? '<p class="pill danger">已满 · 可佩戴或移除一件后补货</p>' : `<p class="muted">剩余 ${reserveLimit - held.length} 格</p>`}
      ${held.length ? reserveTargetSelect : ''}
      ${held.length ? `<ul class="gear-entry-list">${held.map((item, index) => {
        const equip = rules.equipByName.get(item.name);
        const canWear = rules.canWearGear(equip, item.advanced);
        const existing = stockTarget?.gear || [];
        const room = stockTarget && (existing.length < rules.gearLimit(stockTarget) || rules.fuseGear(existing, item));
        const actions = canWear && (slot || reserveTargets) ? button('佩戴', 'gear-equip', `data-index="${index}" aria-label="佩戴${escape(item.name)}" ${room ? '' : 'disabled'}`, 'small') : '';
        return gearEntry(item, index, 'reserve', actions);
      }).join('')}</ul>` : ''}
    </section>`;
    if ($('gear-reserve-target')) $('gear-reserve-target').value = stockTargetIndex;
    renderGearResults();
  }

  function renderGearPairChoices(previousPartner) {
    const bond = $('gear-bond-choice').value;
    const names = [...rules.gearBonds].filter(([, name]) => name === bond).map(([name]) => name);
    $('gear-pair-choice').innerHTML = names.length ? names.map(name => option(name)).join('') : option('', '先选择盟约');
    if (names.includes(previousPartner)) $('gear-pair-choice').value = previousPartner;
    $('gear-pair-choice').disabled = !names.length;
    renderGearPairNote();
  }

  function gearPairItems(slot, partner) {
    if (!partner || !rules.gearBonds.has(partner)) return [];
    return [rules.MORPH, partner].filter(name => !slot.gear?.some(item => item.name === name));
  }

  function renderGearPairNote() {
    const slot = gearTarget();
    const partner = $('gear-pair-choice').value;
    const missing = gearPairItems(slot, partner);
    const space = rules.gearLimit(slot) - (slot.gear?.length || 0);
    $('gear-pair-submit').disabled = !partner || !missing.length || missing.length > space;
    $('gear-pair-note').textContent = !partner ? '普通干员的转职配装会占用两件装备位。' : missing.length > space ? `还需 ${missing.length} 个佩戴位，当前剩 ${space} 个。可先编辑已佩戴装备。` : missing.length ? `将登记 ${missing.join('、')}，若备战栏有同名装备则优先使用。` : '这套转职装备已佩戴。';
  }

  function openGearDialog(index, control) {
    if (index !== null && (!state.squad[index] || unavailable(state.squad[index].id))) return;
    gearDialogIndex = index;
    gearDialogTrigger = control;
    $('gear-search').value = '';
    if ($('gear-bond-choice')) $('gear-bond-choice').value = '';
    if ($('gear-reserve-target')) $('gear-reserve-target').value = '';
    renderGearDialog();
    $('gear-dialog').showModal();
    $('gear-search').focus();
  }

  function canMergeReserve(item) {
    return !item.advanced && rules.hasAdvancedGear(rules.equipByName.get(item.name))
      && state.gearReserve.some(entry => entry.name === item.name && !entry.advanced);
  }

  function storeGear(item) {
    if (canMergeReserve(item)) {
      const index = state.gearReserve.findIndex(entry => entry.name === item.name && !entry.advanced);
      state.gearReserve[index] = { ...item, advanced: true };
      announce(`${item.name}已在备战装备栏合为进阶品质`);
      return true;
    }
    if (state.gearReserve.length >= rules.GEAR_RESERVE_CAP) return false;
    state.gearReserve.push(item);
    return true;
  }

  function equipGear(slot, item) {
    const equip = rules.equipByName.get(item.name);
    if (!rules.canWearGear(equip, item.advanced)) return false;
    const worn = slot.gear || [];
    const fused = rules.fuseGear(worn, item);
    if (!fused && worn.length >= rules.gearLimit(slot)) return false;
    slot.gear = fused || [...worn, item];
    return true;
  }

  function refreshGear(wornChanged) {
    const focused = document.activeElement;
    update({ invalidate: wornChanged && state.keepLineup, lineup: true, targets: wornChanged && state.keepLineup });
    renderGearDialog();
    if (focused instanceof HTMLButtonElement && !focused.isConnected) {
      const keys = ['action', 'owner', 'name', 'index', 'advanced'];
      const same = [...$('gear-dialog').querySelectorAll('button:not([disabled])')].find(button => keys.every(key => button.dataset[key] === focused.dataset[key]));
      (same || $('gear-search')).focus({ preventScroll: true });
    }
  }

  function renderDialog() {
    if (!dialogId) return;
    const char = byId.get(dialogId);
    const banned = state.banned.has(char.name);
    const blocked = unavailable(char.id);
    const id = `data-id="${escape(char.id)}"`;
    const details = char.isExpansion ? `<p class="muted">自选扩充按盟约计入阵容。</p><p class="muted">${char.screenshot ? `来源截图 ${escape(char.screenshot)}` : '盟约来源为 PRTS 规程更新记录'} · <a href="https://prts.wiki/w/${encodeURIComponent(char.name)}" target="_blank" rel="noreferrer">PRTS 档案 ↗</a></p>` : operatorTraitDetails(char);
    $('dialog-body').innerHTML = `<header class="dialog-header"><div class="operator-identity">${avatar(char)}<div><div class="section-label">干员档案</div><h2 id="dialog-title">${escape(char.name)}</h2><p>${tierTag(char.tierNum)} <span class="muted">${escape([char.job, char.branch, char.proto, char.type, ...char.tags].filter(Boolean).join(' · '))}</span></p></div></div>${button('×', 'close-dialog', 'aria-label="关闭详情"', 'small subtle')}</header>
      <div class="chips">${bondTags(char)}</div>${details}${operatorSkillDetails(char)}
      <div class="dialog-actions">${!pool.isStrategyCard(char) && (pool.inRun(char, state) || banned) ? button(banned ? '解除本局禁用' : '标记本局禁用', 'ban', id, banned ? '' : 'danger') : ''}${button('加入阵容', 'add', `${id} ${blocked || deploymentFull() ? 'disabled' : ''}`, 'primary')}</div>`;
  }

  function openDialog(id) {
    if (!byId.has(id)) return;
    if ($('bond-dialog').open) $('bond-dialog').close();
    dialogId = id;
    renderDialog();
    if (!$('operator-dialog').open) $('operator-dialog').showModal();
    else $('dialog-body').querySelector('[data-action="close-dialog"]')?.focus();
  }

  function renderBondDialog() {
    const bond = byBond.get(bondDialogName);
    if (!bond) return;
    const ids = bondMembers[bond.name].filter(id => pool.inRun(byId.get(id), state));
    const members = ids.map(id => byId.get(id)).sort(sortByTier);
    const available = ids.filter(id => !unavailable(id)).length;
    const category = bond.category === '核心' ? '主盟约 · 核心' : bond.category === '附加' ? '副盟约 · 附加' : '特殊盟约';
    $('bond-dialog-body').innerHTML = `<header class="dialog-header"><div class="operator-identity">${dot(bond)}<div><div class="section-label">盟约详情</div><h2 id="bond-dialog-title">${escape(bond.name)}</h2><p class="muted">${category} · ${escape(goalLabel(bond, bond.need))}${bond.advancedNeed ? ` / ${escape(goalLabel(bond, bond.advancedNeed))}` : ''}</p></div></div>${button('×', 'close-bond-dialog', 'aria-label="关闭盟约详情"', 'small subtle')}</header>
      ${effects(bond)}<section class="catalog-detail-content"><h3>本局成员</h3><p class="muted">${ids.length ? `${available} / ${ids.length} 名可用 · 点击成员查看干员档案` : '任意干员的精锐状态均可计入'}</p>${ids.length ? `<div class="chips">${members.map(char => memberToken(char.id, unavailable(char.id) ? ` <span class="muted">${escape(unavailable(char.id))}</span>` : '')).join('')}</div>` : ''}</section>`;
  }

  function openBondDialog(name) {
    if (!byBond.has(name)) return;
    bondDialogName = name;
    renderBondDialog();
    if (!$('bond-dialog').open) $('bond-dialog').showModal();
  }

  function renderPage() {
    if (page === 'mission' && route) renderRoute();
    if (page === 'expansion') renderPreset();
    if (page === 'operators') {
      renderOperators();
      renderLibraryLineup();
    }
    if (page === 'bonds') renderBondLibrary();
    if (page === 'equipment') renderEquipment();
  }

  function renderPreset() {
    $('preset-slots').innerHTML = pool.tiers.map(tier => {
      const ids = state.expansionPreset[tier];
      return `<section class="preset-slot"><div class="controls">${tierTag(tier)}<strong>${ids.length} / ${pool.presetLimit} 名</strong></div><div class="chips">${ids.length ? ids.map(id => `<button type="button" class="token" data-action="preset-toggle" data-id="${escape(id)}" aria-label="移出预设 ${escape(byId.get(id).name)}">${escape(byId.get(id).name)} <span aria-hidden="true">×</span></button>`).join('') : '<span class="muted">待登记</span>'}</div></section>`;
    }).join('');
    const tier = Number($('preset-tier').value);
    const query = rules.normalize($('preset-search').value);
    const bond = $('preset-bond').value;
    const picked = state.expansionPreset[tier];
    const elsewhere = state.expansionPreset[tier === 5 ? 6 : 5].map(id => byId.get(id).name);
    const visible = pool.catalog.filter(char => char.tierNum === tier && (!bond || char.bonds.includes(bond)) && (!query || charMatches(char, query))).sort(sortByTier);
    $('preset-count').textContent = `显示 ${visible.length} / ${pool.catalog.length / pool.tiers.length} 名扩充干员`;
    $('preset-grid').innerHTML = visible.length ? visible.map(char => {
      const inPreset = picked.includes(char.id);
      const inOther = elsewhere.includes(char.name);
      const id = `data-id="${escape(char.id)}"`;
      const label = inPreset ? '移出预设' : inOther ? '已在另一档' : '编入预设';
      return `<article class="operator-card" data-selected="${inPreset}"><div class="card-header operator-identity">${avatar(char)}<div><h3>${escape(char.name)}</h3><span class="muted">${escape([char.job, char.branch].filter(Boolean).join(' · '))}</span></div>${tierTag(tier)}</div><div class="chips">${bondTags(char)}${inPreset ? '<span class="pill goal-hit">已编入</span>' : ''}</div><div class="card-actions">${button('详情', 'detail', id, 'small subtle')}${button(label, 'preset-toggle', `${id} aria-pressed="${inPreset}" ${!inPreset && (inOther || picked.length >= pool.presetLimit) ? 'disabled' : ''}`, 'small')}</div></article>`;
    }).join('') : empty('没有匹配的扩充干员');
  }

  function guideBlocker(guide) {
    if (guide.needsStrategy && state.strategyId !== guide.strategyId) {
      return `需要「${pool.strategies[guide.strategyId].name}」策略`;
    }
    const missing = guide.required.filter(id => unavailable(id)).map(id => byId.get(id).name);
    if (missing.length) return `本局不可用：${missing.join('、')}`;
    const avoided = guide.required.map(id => byId.get(id).name).filter(name => state.avoided.has(name));
    return avoided.length ? `已设为避开：${avoided.join('、')}` : '';
  }

  function renderStrategy() {
    $('run-strategy').value = state.strategyId;
    $('run-strategy-hint').textContent = strategyNotes[state.strategyId] || '记录与攻略相关的本局策略，策略赠送的干员会随之调整。';
    $('strategy-guide-list').innerHTML = guides.map(guide => {
      const blocker = guideBlocker(guide);
      const missingLocks = guide.required.filter(id => id !== state.coreId && !state.routeLocks.includes(id));
      const canLock = !blocker && missingLocks.length && state.routeLocks.length + missingLocks.length <= maxRouteLocks();
      const label = `${guide.needsStrategy ? '需要' : '推荐'}「${pool.strategies[guide.strategyId].name}」`;
      return `<article class="result-card strategy-guide"><div class="result-header"><strong>${escape(guide.title)}</strong><span class="pill${blocker ? ' danger' : ' goal-hit'}">${escape(blocker || '关键干员可用')}</span></div>
        <p class="muted">${escape(label)} · 关键干员 ${guide.required.map(id => escape(byId.get(id).name)).join('、')}</p>
        <p>${escape(guide.plan)}</p><p class="muted">${escape(guide.gear)}</p>
        <div class="controls">${button(missingLocks.length ? '锁定关键干员' : '已保留关键干员', 'lock-guide', `data-guide="${escape(guide.id)}" ${canLock ? '' : 'disabled'}`, 'small')}</div></article>`;
    }).join('');
  }

  function renderRunExpansion() {
    $('run-expansion').innerHTML = pool.tiers.map(tier => {
      const ids = state.expansionPreset[tier];
      const entered = ids.filter(id => state.expansionRun.has(id)).length;
      const list = ids.map(id => {
        const char = byId.get(id);
        const selected = state.expansionRun.has(id);
        const blocked = state.expansionBlocked.has(id);
        const banned = state.banned.has(char.name);
        const attr = `data-id="${escape(id)}"`;
        return `<div class="run-card" data-selected="${selected}"><div class="operator-identity">${avatar(char)}<div><strong>${escape(char.name)}</strong><div class="chips">${bondTags(char)}${banned ? '<span class="pill danger">本局禁用</span>' : ''}</div></div></div><div class="row-actions">${button(selected ? '已带入' : '带入', 'run-toggle', `${attr} aria-label="${selected ? '移出本局' : '带入本局'} ${escape(char.name)}" aria-pressed="${selected}" ${!selected && (banned || blocked || entered >= pool.runLimit) ? 'disabled' : ''}`, 'small')}${button(blocked ? '解除置灰' : '标为置灰', 'run-block', `${attr} aria-label="${blocked ? '解除置灰' : '标为置灰'} ${escape(char.name)}" aria-pressed="${blocked}"`, 'small subtle')}</div></div>`;
      }).join('');
      return `<section class="run-tier"><div class="controls">${tierTag(tier)}<strong>已带入 ${entered} / ${pool.runLimit}</strong></div>${list || '<p class="muted">这个档位尚未登记预设。</p>'}</section>`;
    }).join('');
    const core = byId.get(state.coreId);
    const advice = $('expansion-advice');
    const name = state.coreBond;
    if (!core || !name) {
      advice.innerHTML = '';
      return;
    }
    const supportNames = new Set(['助力', '坚守', '协防干员', '灵巧', '绝技']);
    if (['arts', 'mixed', 'unknown'].includes(state.coreDamage)) supportNames.add('奥术');
    const suggestions = pool.tiers.flatMap(tier => {
      const choices = state.expansionPreset[tier];
      if (choices.filter(id => state.expansionRun.has(id)).length >= pool.runLimit) return [];
      return choices.filter(id => pool.selectable(id, state) && !state.expansionRun.has(id)).flatMap(id => {
        const char = byId.get(id);
        const same = char.bonds.includes(name);
        const shared = char.bonds.filter(bond => core.bonds.includes(bond));
        const assist = char.bonds.filter(bond => supportNames.has(bond));
        const note = same ? `补${name}人数` : shared.length ? `共用${shared.join('、')}` : assist.length ? `可补${assist.join('、')}` : '';
        return note ? [{ id, note, score: Number(same) * 10 + shared.length * 2 + assist.length }] : [];
      }).sort((a, b) => b.score - a.score).slice(0, 2);
    });
    advice.innerHTML = suggestions.length ? `<div class="notice"><strong>可考虑带入</strong><div class="chips">${suggestions.map(({ id, note }) => memberToken(id, ` <span class="muted">${escape(note)}</span>`)).join('')}</div></div>` : '';
  }

  function routeCardLabel(char) {
    const source = char.isExpansion ? ' · 扩充' : pool.isStrategyCard(char) ? ' · 策略赠送' : '';
    return `${char.tier} · ${char.name}${source}`;
  }

  function renderSecondaryCount() {
    const selected = state.routeSecondaryBonds;
    $('route-secondary-count').textContent = selected.length ? `已选 ${selected.length} 项 · ${selected.join('、')}` : '可选';
  }

  function renderSecondaryChoices() {
    const groups = ['核心', '附加', '特殊'].map(category => {
      const choices = bonds.filter(bond => bond.category === category && bond.name !== state.coreBond);
      return `<div><h4>${category}盟约</h4><div class="chips">${choices.map(bond => {
        const selected = state.routeSecondaryBonds.includes(bond.name);
        return `<label class="route-secondary-choice" title="${escape(bondEffects(bond, state.strategyId)[0])}"><input type="checkbox" data-secondary-bond="${escape(bond.name)}"${selected ? ' checked' : ''}>${dot(bond)}${escape(bond.name)}</label>`;
      }).join('')}</div></div>`;
    });
    $('route-secondary-bonds').innerHTML = groups.join('');
    renderSecondaryCount();
  }

  function renderCoreChoices() {
    const query = rules.normalize($('core-search').value);
    const current = byId.get(state.coreId);
    const available = runCards().filter(char => !unavailable(char.id) && !state.avoided.has(char.name) && char.bonds.length && (!query || charMatches(char, query)));
    const groups = [['Ⅴ–Ⅵ阶', available.filter(char => char.tierNum >= 5)], ['Ⅰ–Ⅳ阶', available.filter(char => char.tierNum < 5)]];
    const currentHidden = current && !available.some(char => char.id === current.id);
    $('core-id').innerHTML = option('', available.length ? '选择干员' : '没有匹配的干员') +
      (currentHidden ? option(current.id, `${routeCardLabel(current)}${unavailable(current.id) ? ` · ${unavailable(current.id)}` : ''}`) : '') +
      groups.filter(([, cards]) => cards.length).map(([name, cards]) => `<optgroup label="${name}">${cards.map(char => option(char.id, routeCardLabel(char))).join('')}</optgroup>`).join('');
    $('core-id').value = state.coreId;
    $('core-bond').innerHTML = current?.bonds.map(name => {
      const need = byBond.get(name).need;
      const basic = option(name, `${name} · ${need} 人${hasSixMemberGoal(name) ? '基础' : ''}`);
      return basic + (hasSixMemberGoal(name) ? option(`${name}|6`, `${name} · 6 人进阶`) : '');
    }).join('') || option('', '先选择主核');
    $('core-bond').value = state.coreGoal === 6 ? `${state.coreBond}|6` : state.coreBond;
    $('core-bond').disabled = !current;
    renderSecondaryChoices();
    $('generate-route').disabled = !current;
    $('core-status').textContent = current ? unavailable(current.id) || (state.avoided.has(current.name) ? '主核已设为避开' : `${current.tier}阶 · ${current.name}`) : '待选主核';
    $('core-preview').innerHTML = current ? `<div class="chips">${bondTags(current)}</div>${state.coreGoal === 6 ? '<p class="muted">后期要求 6 名不同成员。过渡阶段仍可用 3 人激活并叠层。</p>' : ''}` : '';
  }

  function renderLockChoices() {
    const field = $('route-lock-id');
    const selected = field.value;
    const query = rules.normalize($('route-lock-search').value);
    const choices = runCards().filter(char => char.id !== state.coreId && !state.routeLocks.includes(char.id) && !state.avoided.has(char.name) && !unavailable(char.id) && (!query || charMatches(char, query)));
    field.innerHTML = option('', choices.length ? '选择干员' : '没有可添加的干员') + choices.map(char => option(char.id, routeCardLabel(char))).join('');
    field.value = choices.some(char => char.id === selected) ? selected : query && choices.length === 1 ? choices[0].id : '';
    renderPreferenceButtons();
  }

  function renderPreferenceButtons() {
    const selected = $('route-lock-id').value;
    $('add-route-lock').disabled = !selected || state.routeLocks.length >= maxRouteLocks();
    $('add-route-avoid').disabled = !selected;
  }

  function renderRouteLocks() {
    const list = $('route-lock-list');
    list.hidden = !state.routeLocks.length;
    $('route-lock-count').textContent = `${state.routeLocks.length} 名`;
    list.innerHTML = state.routeLocks.map(id => {
      const char = byId.get(id);
      const conflict = unavailable(id);
      const status = conflict ? ` <span class="pill danger">${escape(conflict)}</span>` : id === state.coreId ? ' <span class="muted">主核</span>' : '';
      return `<li>${memberToken(id, status)}${button('×', 'remove-route-lock', `data-id="${escape(id)}" aria-label="解除锁定 ${escape(char.name)}"`, 'small subtle')}</li>`;
    }).join('');
    const avoidedList = $('route-avoid-list');
    avoidedList.hidden = !state.avoided.size;
    $('route-avoid-count').textContent = `${state.avoided.size} 名`;
    const currentCards = new Map(runCards().map(char => [char.name, char]));
    avoidedList.innerHTML = [...state.avoided].map(name => {
      const char = currentCards.get(name) || byName.get(name);
      return `<li>${memberToken(char.id)}${button('×', 'remove-route-avoid', `data-name="${escape(name)}" aria-label="解除避开 ${escape(name)}"`, 'small subtle')}</li>`;
    }).join('');
    renderLockChoices();
  }

  function updateRoutePreferences(avoidanceChanged = false) {
    invalidateRoute();
    if (avoidanceChanged) renderCoreChoices();
    renderRouteLocks();
    renderStrategy();
    if (avoidanceChanged) update();
    else persist();
  }

  function setCore(id, chosenBond, goal = chosenBond === state.coreBond ? state.coreGoal : null) {
    const core = byId.get(id);
    const nextBond = core?.bonds.includes(chosenBond) ? chosenBond : preferredBond(core);
    if (state.coreBond !== nextBond) {
      state.stackCount = null;
      $('core-stacks').value = '';
    }
    state.coreId = core?.id || '';
    state.coreBond = nextBond;
    state.routeSecondaryBonds = state.routeSecondaryBonds.filter(name => name !== nextBond);
    state.coreGoal = goal === 6 && nextBond === chosenBond && hasSixMemberGoal(nextBond) ? 6 : null;
    invalidateRoute();
    renderCoreChoices();
    renderRouteLocks();
    renderStrategy();
    renderRunExpansion();
    persist();
  }

  function invalidateRoute() {
    if (route || requests.route.controller) routeStale = true;
    clearRequest('route');
    route = null;
    renderRoute();
  }

  function stageMembers(squad, coreId) {
    return `<div class="route-members">${squad.map(slot => {
      const char = byId.get(slot.id);
      const core = slot.id === coreId;
      const role = core ? ' · 主核' : state.routeLocks.includes(slot.id) ? ' · 锁定' : '';
      return `<button type="button" class="route-member" data-action="detail" data-id="${escape(slot.id)}" data-core="${core}">${avatar(char)}<span class="route-member-label"><strong>${escape(char.name)}</strong><small>${char.tier}阶${role}${rules.isHealer(char) ? ' · 治疗' : ''}${slot.elite ? ' · 精锐' : ''}</small></span></button>`;
    }).join('')}</div>`;
  }

  function sourceDetails(sources, label = '叠层来源') {
    if (!sources.length) return '';
    return `<details class="stack-sources"><summary>${escape(label)} · ${sources.length} 项</summary><ul class="effect-list">${sources.map(source => {
      const hint = [source.when, source.temporary ? '临时层数' : '', source.kind === 'positional' ? '站位条件' : '', source.kind === 'once' ? '一次性' : ''].filter(Boolean).join(' · ');
      return `<li><strong>${escape(source.name)}</strong>${hint ? ` <span class="muted">${escape(hint)}</span>` : ''}<div>${source.baseText ? `基础 · ${escape(source.baseText.replace(/^持续叠加/, ''))}` : ''}${source.eliteText ? `<br>精锐 · ${escape(source.eliteText)}` : ''}</div></li>`;
    }).join('')}</ul></details>`;
  }

  function transitionNote(stage, prior, previousStage) {
    if (!prior.length) return '';
    const ids = new Set(stage.squad.map(slot => slot.id));
    const previous = new Set(prior.map(slot => slot.id));
    const incoming = [...ids].filter(id => !previous.has(id)).map(id => byId.get(id).name);
    const optional = [...previous].filter(id => !ids.has(id)).map(id => byId.get(id).name);
    return [incoming.length ? `${previousStage ? '转入' : '待招募'} ${incoming.join('、')}` : '', optional.length && previousStage ? `上阶段可让位 ${optional.join('、')}` : ''].filter(Boolean).join(' · ');
  }

  function roleNotes(roles = []) {
    if (!roles.length) return '';
    return `<dl class="route-roles">${roles.map(role => `<div><dt>${escape(byId.get(role.id)?.name)} <span>${escape(role.label)}</span></dt><dd>${escape(role.text)}</dd></div>`).join('')}</dl>`;
  }

  function routeApplyButton(step, label, index = 0) {
    return button('一键套用', 'apply-route', `data-step="${step}" data-index="${index}" aria-label="一键套用 ${escape(label)}" title="替换当前阵容并打开干员库"`, 'small primary');
  }

  function renderStage(stage, step, key, prior, previousStage = false) {
    if (!stage) return '';
    const ready = stage.squad.length > 0;
    const swap = ready ? transitionNote(stage, prior, previousStage) : '';
    return `<article class="result-card route-stage"><div class="result-header"><div><div class="section-label">阶段 ${step}</div><strong>${escape(stage.label)}</strong></div>${ready ? routeApplyButton(key, stage.label) : '<span class="pill">待解决</span>'}</div><p class="muted">${escape(stage.message)}</p>
      ${ready ? stageMembers(stage.squad, state.coreId) : ''}${swap ? `<p class="route-transition">${escape(swap)}</p>` : ''}${roleNotes(stage.roles)}${ready ? sourceDetails(stage.sources) : ''}</article>`;
  }

  function activeBondBadges(rows, primary) {
    const ordered = rows.slice().sort((a, b) => Number(b.bond.name === primary) - Number(a.bond.name === primary) || Number(b.advanced) - Number(a.advanced));
    return ordered.map(({ bond, count, actual, advanced, advancedActual, harmony }) => {
      const usesHarmony = harmony && actual < bond.need;
      const number = advanced ? advancedActual : usesHarmony ? count : actual;
      return `<span class="pill${bond.name === primary ? ' goal-hit' : ''}" title="${escape(bondEffects(bond, state.strategyId).join('\n'))}">${dot(bond)}${escape(bond.name)} ${number}${bond.needType ? '精锐' : '人'}${advanced ? ' · 进阶' : usesHarmony ? ' · 含调和' : ''}</span>`;
    }).join('');
  }

  function renderComposition(composition, index, primary) {
    const { squad, activeBonds, roles, label } = composition;
    const high = squad.filter(slot => byId.get(slot.id).tierNum >= 5).length;
    const keyRoles = (roles || []).filter(role => !['输出核心', '锁定'].includes(role.label)).slice(0, 3);
    return `<article class="result-card route-composition"><header class="result-header"><div><div class="section-label">方案 ${String(index + 1).padStart(2, '0')}</div><h4>${escape(label)}</h4><div class="result-meta">${squad.length} 位 · ${high} 高阶</div></div>${routeApplyButton('late', label, index)}</header>
      ${stageMembers(squad, state.coreId)}<div class="composition-bonds"><strong>激活盟约</strong><div class="chips">${activeBondBadges(activeBonds, primary)}</div></div>
      ${keyRoles.length ? `<ul class="composition-roles">${keyRoles.map(role => `<li title="${escape(role.text)}"><strong>${escape(byId.get(role.id)?.name)}</strong> <span>${escape(role.label)}</span></li>`).join('')}</ul>` : ''}
      </article>`;
  }

  function renderRoute() {
    const badge = $('route-badge');
    const results = $('route-results');
    if (renderRequest('route', badge, results)) return;
    if (!route) {
      badge.textContent = routeStale ? '条件已更新' : '等待规划';
      results.innerHTML = routeStale ? empty('请重新生成构筑路线', '本局卡池、阵容或构筑条件已有更新。') : empty('从一个输出核心开始', '选定后可查看低阶过渡、主核成型和后期强化。');
      return;
    }
    badge.textContent = route.endgameBlocked ? '后期成型受限' : route.formed?.squad.length ? '路线已生成' : '成型条件不足';
    const fallback = route.fallbacks.length ? `<details class="stack-sources" ${route.formed?.squad.length ? '' : 'open'}><summary>备选主核</summary><div class="chips">${route.fallbacks.map(char => button(`${tierTag(char.tierNum)} ${escape(char.name)} · ${escape(char.suggestedBond)}`, 'fallback-core', `data-id="${escape(char.id)}" data-bond="${escape(char.suggestedBond)}"`, 'small')).join('')}</div></details>` : '';
    if (!route.primary) {
      results.innerHTML = empty(unavailable(state.coreId) || '当前无法规划', route.blocked?.message) + fallback;
      return;
    }
    const { bond, members, stacks, effect } = route.primary;
    const secondary = (route.secondaryGoals || []).map(({ name, need, needType }) => `<span class="pill">${dot(byBond.get(name))}${escape(name)} · ${need}${needType || ' 人'}</span>`).join('');
    const strategy = pool.strategies[state.strategyId];
    const current = state.squad.filter(slot => !unavailable(slot.id));
    const prior = route.early?.squad.length ? route.early.squad : current;
    const middle = route.middle || route.formed;
    const milestones = stacks.milestones.map(item => `<span class="pill${item.reached ? ' goal-hit' : ''}" title="${escape(item.effect)}">${item.repeat ? '每 ' : ''}${item.threshold} 层${item.remaining == null ? '' : item.reached ? ' · 已达' : ` · 差 ${item.remaining} 层`}</span>`).join('');
    const advancedEffects = state.coreGoal === 6 ? bondEffects(bond, state.strategyId).filter(line => /^<在场[69]名/u.test(line)).map(line => `<p class="muted">${line[3]} 人进阶 · ${escape(line.slice(line.indexOf('>') + 1))}</p>`).join('') : '';
    const earlyIds = new Set(prior.map(slot => slot.id));
    const middleAdditions = new Set((route.middle?.squad || []).filter(slot => !earlyIds.has(slot.id)).map(slot => slot.id));
    const keepsMiddle = route.formed?.squad.some(slot => middleAdditions.has(slot.id));
    const swap = route.middle?.squad.length && route.formed?.squad.length ? transitionNote(route.formed, keepsMiddle ? route.middle.squad : prior, true) : '';
    const alternatives = route.formed?.alternatives || [];
    const coreArrival = route.middle && route.formed ? `<p class="muted">${escape(route.formed.message)}</p>${route.formed.squad.length ? `${stageMembers(route.formed.squad, state.coreId)}${routeApplyButton('formed', route.formed.label)}` : ''}${swap ? `<p class="route-transition">${keepsMiddle ? '' : '沿用低阶过渡时 · '}${escape(swap)}</p>` : ''}${sourceDetails(route.formed.sources)}` : '';
    const formed = coreArrival || alternatives.length ? `<details class="stack-sources" ${route.formed?.squad.length ? '' : 'open'}><summary>${coreArrival ? '主核到手时怎么换' : '备选叠层搭档'}</summary>${coreArrival}${alternatives.map((item, index) => `<div class="route-alternative"><div class="result-header"><strong>${escape(item.label)}</strong>${routeApplyButton('alternative', item.label, index)}</div>${item.message ? `<p class="muted">${escape(item.message)}</p>` : ''}${stageMembers(item.squad, state.coreId)}${sourceDetails(item.sources || [])}</div>`).join('')}</details>` : '';
    const late = route.late.length ? `<section class="route-endgame"><header class="route-section-heading"><div class="section-label">阶段 03</div><h3>后期成型阵容</h3><p class="muted">每套保留治疗位，盟约按实际部署显示。</p></header><div class="composition-grid">${route.late.map((item, index) => renderComposition(item, index, bond.name)).join('')}</div></section>` : route.endgameBlocked ? `<div class="notice danger"><strong>后期阵容未达成</strong><p>${escape(route.endgameBlocked)}</p></div>` : '';
    results.innerHTML = `<section class="route-summary"><div class="chips"><span class="pill goal-hit">${dot(bond)}${escape(bond.name)} · ${members.required} 人激活</span>${strategy ? `<span class="pill">策略 · ${escape(strategy.name)}</span>` : ''}${state.coreGoal === 6 ? '<span class="pill">终盘目标 · 6 人进阶</span>' : ''}${members.max < members.required ? `<span class="pill danger">本局最多 ${members.max} 人</span>` : ''}${stacks.current !== null ? `<span class="pill">已记录 ${stacks.current} 层</span>` : ''}${milestones}</div>${secondary ? `<div class="chips"><strong>终盘副盟约</strong>${secondary}</div>` : ''}<details><summary>主盟约效果</summary><p class="muted">${escape(effect)}</p>${advancedEffects}${stacks.milestones.map(item => `<p class="muted">${item.repeat ? '每 ' : ''}${item.threshold} 层 · ${escape(item.effect)}</p>`).join('')}</details></section>` +
      `<div class="route-timeline">${renderStage(route.early, '01', 'early', current)}${renderStage(middle, '02', route.middle ? 'middle' : 'formed', prior, Boolean(route.early?.squad.length))}</div>` + late + formed + fallback + sourceDetails(route.stackSources, '本局可用叠层来源');
  }

  function generateRoute() {
    if (!$('route-size').reportValidity() || !$('core-stacks').reportValidity()) return;
    state.routeSize = bounded($('route-size').value, 1, deploymentLimit(), deploymentLimit());
    state.stackCount = $('core-stacks').value === '' ? null : Number($('core-stacks').value);
    const options = {
      coreId: state.coreId, bondName: state.coreBond, targetNeed: state.coreGoal,
      secondaryBonds: state.routeSecondaryBonds,
      strategyId: state.strategyId, banned: pool.excluded(state), avoided: avoidedIds(),
      locked: state.routeLocks.map(id => ({ id, elite: false })),
      maxSize: state.routeSize, earlyMaxTier: state.routeTier, stackCount: state.stackCount, damage: state.coreDamage,
    };
    solve('route', options, routes?.plan, renderRoute, value => {
      route = value;
      routeStale = false;
      announce('已更新本局构筑路线');
    });
  }

  function navigate(next) {
    if (page === next) return;
    if (page === 'mission') banCapture?.stop();
    page = next;
    document.querySelectorAll('.view').forEach(view => { view.hidden = view.id !== `view-${page}`; });
    document.querySelectorAll('.nav-btn').forEach(tab => {
      if (tab.dataset.nav === page) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
    renderPage();
    window.scrollTo(0, 0);
  }

  function update({ invalidate = true, banGrid = false, lineup = false, targets = true, library = false, dialog = false, poolChanged = false } = {}) {
    if (invalidate) {
      if (result || requests.recommend.controller) stale = true;
      result = null;
      clearRequest('recommend');
    }
    if (banGrid) renderBans();
    if (lineup) {
      renderLineup();
      if (page === 'operators' && !library) renderLibraryLineup();
    }
    if (targets) renderTargets();
    if (invalidate) renderResults();
    if (poolChanged) invalidateRoute();
    else if (lineup && route && page === 'mission' && !library) renderRoute();
    if (poolChanged) {
      renderRunExpansion();
      renderCoreChoices();
      renderRouteLocks();
      renderStrategy();
    }
    if (library) renderPage();
    if (dialog) {
      renderDialog();
      renderBondDialog();
    }
    persist();
  }

  function setBans(names, banned) {
    let changed = 0;
    let selectionChanged = false;
    for (const name of new Set(names)) {
      if (!pool.names.has(name)) continue;
      if (state.banned.has(name) !== banned) {
        if (banned) state.banned.add(name);
        else state.banned.delete(name);
        changed += 1;
      }
      if (banRuleSelected.has(name) !== banned) selectionChanged = true;
      if (banned) {
        banRuleSelected.add(name);
      } else banRuleSelected.delete(name);
    }
    if (changed) update({ banGrid: true, lineup: true, library: true, dialog: true, poolChanged: true });
    else if (selectionChanged) renderBanRule();
    return changed;
  }

  function toggleBan(id) {
    const char = byId.get(id);
    if (!char || pool.isStrategyCard(char) || (!pool.inRun(char, state) && !state.banned.has(char.name))) return;
    const banned = !state.banned.has(char.name);
    setBans([char.name], banned);
    announce(`${char.name}已${banned ? '标记为本局禁用' : '解除禁用'}`);
  }

  function generate() {
    if (!$('max-size').reportValidity()) return;
    state.maxSize = bounded($('max-size').value, 1, deploymentLimit(), deploymentLimit());
    solve('recommend', rosterOptions(), engine?.recommend, renderResults, value => {
      result = value;
      stale = false;
      announce(result.plans.length ? `已生成 ${result.plans.length} 套方案` : '请查看方案区的规划结果');
    });
  }

  function replaceSquad(plan) {
    if (!plan?.squad?.length || plan.squad.some(slot => unavailable(slot.id))) return false;
    if (plan.squad.length > deploymentLimit()) {
      announce(`这套方案需要 ${plan.squad.length} 个部署位，请按当前上限重新生成。`);
      return false;
    }
    const oldSlots = state.squad.slice();
    state.squad = plan.squad.map(slot => {
      const match = oldSlots.findIndex(old => old.id === slot.id && old.elite === Boolean(slot.elite));
      const previous = match < 0 ? undefined : oldSlots.splice(match, 1)[0];
      return readLineupSlot({ ...previous, ...slot });
    });
    state.squadReference = allianceSnapshot(rules.evaluate(plan.squad));
    update({ invalidate: state.keepLineup, lineup: true });
    return true;
  }

  const actions = {
    'open-ban-setup': () => {
      $('ban-rule-import').open = true;
      openMissionSection('ban-title');
    },
    'open-run-pool': () => openMissionSection('run-pool-title'),
    'open-route-setup': () => openMissionSection('core-title'),
    'confirm-setup': () => {
      if (captureBatch) banCapture?.stop();
      if (banImageBatch?.processing || $('ban-image-review').querySelector('[data-action="import-bans"]')) {
        $('ban-import').open = true;
        $('ban-image-status').scrollIntoView({ block: 'center' });
        announce('请先确认录入截图识别结果，或清空识别结果');
        return;
      }
      if (!sameNames(banRuleSelected, state.banned)) actions['apply-ban-rule']();
      $('operator-available').checked = true;
      navigate('operators');
      $('operators-title').focus({ preventScroll: true });
      announce(`已确认本局 ${state.banned.size} 名禁用干员`);
    },
    ban: control => toggleBan(control.dataset.id),
    unban: control => setBans([control.dataset.name], false),
    'toggle-ban-rule': control => {
      const name = control.dataset.bond;
      if (!banRules.bonds.some(bond => bond.name === name)) return;
      if (banRuleDraft.has(name)) banRuleDraft.delete(name);
      else banRuleDraft.add(name);
      state.banPickerBonds = new Set(banRuleDraft);
      renderBanRule();
      persist();
    },
    'reset-ban-rule-draft': () => {
      banRuleSelected.clear();
      renderBanRule();
      announce('已清空全部勾选，点击应用后才更新禁用名单');
    },
    'clear-ban-rule-filters': () => {
      banRuleDraft.clear();
      state.banPickerBonds.clear();
      renderBanRule();
      persist();
    },
    'select-ban-rule-shown': () => {
      for (const char of shownBanRuleCards()) banRuleSelected.add(char.name);
      renderBanRule();
    },
    'unselect-ban-rule-shown': () => {
      for (const char of shownBanRuleCards()) banRuleSelected.delete(char.name);
      renderBanRule();
    },
    'remove-ban-rule-name': control => {
      banRuleSelected.delete(control.dataset.name);
      renderBanRule();
    },
    'select-ban-rule-names': selectBanRuleNames,
    'suggest-ban-rule': () => {
      const inferred = banRules.infer(banRuleDraft);
      let added = 0;
      for (const name of inferred.keys()) {
        if (!banRuleSelected.has(name)) added += 1;
        banRuleSelected.add(name);
      }
      renderBanRule();
      announce(`按交叉规则新预选 ${added} 名，请逐个核对，尚未录入禁用`);
    },
    'revert-ban-rule': () => {
      banRuleSelected.clear();
      for (const name of state.banned) banRuleSelected.add(name);
      renderBanRule();
      announce('勾选已恢复为当前登记的禁用名单');
    },
    'apply-ban-rule': () => {
      state.banned = new Set([...banRuleSelected].filter(name => pool.names.has(name)));
      update({ banGrid: true, lineup: true, library: true, dialog: true, poolChanged: true });
      announce(`已按勾选录入 ${state.banned.size} 名禁用干员`);
    },
    'ban-shown': () => announce(`已批量禁用 ${setBans(shownBanCards().shown.map(char => char.name), true)} 名干员`),
    'unban-shown': () => announce(`已批量解除 ${setBans(shownBanCards().shown.map(char => char.name), false)} 名干员的禁用`),
    'start-ban-capture': startBanCapture,
    'rescan-ban-capture': () => banCapture?.rescan(),
    'stop-ban-capture': () => banCapture?.stop(),
    'clear-ban-images': () => {
      banCapture?.stop();
      clearBanImageReview();
      $('ban-image-status').textContent = '已清空识别结果，可继续粘贴或选择截图。';
    },
    'import-bans': () => {
      if (banImageBatch?.processing) return;
      const review = $('ban-image-review');
      const selected = [
        ...Array.from(review.querySelectorAll('[data-import-id]:checked'), item => item.dataset.importId),
        ...Array.from(review.querySelectorAll('[data-import-choice]'), item => item.value),
      ];
      const names = new Set(selected.map(id => byId.get(id)).filter(char => char && !pool.isStrategyCard(char) && pool.inRun(char, state)).map(char => char.name));
      if (!names.size) {
        $('ban-image-status').textContent = '请至少选中一名本局干员。';
        return;
      }
      banCapture?.stop();
      const count = setBans(names, true);
      clearBanImageReview();
      $('ban-image-status').textContent = `已新增 ${count} 名禁用干员${names.size > count ? `，另有 ${names.size - count} 名已登记` : ''}。`;
      announce($('ban-image-status').textContent);
    },
    'clear-bans': () => {
      state.banned.clear();
      banRuleSelected.clear();
      update({ banGrid: true, lineup: true, library: true, dialog: true, poolChanged: true });
      announce('已清空本局禁用');
    },
    'new-run': () => {
      if ((state.banned.size || banRuleSelected.size || state.squad.length || state.expansionRun.size || state.expansionBlocked.size || state.strategyId || state.coreId || state.routeLocks.length || state.avoided.size || state.deploymentDocument || state.routeSecondaryBonds.length || state.gearReserve.length) && !window.confirm('开始新一局？将清空本局禁用、卡池、九人口、主核与副盟约、锁定避开及阵容配装，保留扩充预设。')) return;
      banCapture?.stop();
      $('ban-capture-status').textContent = '';
      state.banned.clear();
      banRuleSelected.clear();
      state.banPickerBonds.clear();
      banRuleDraft.clear();
      state.avoided.clear();
      setDeploymentDocument(false);
      state.squad = [];
      state.gearReserve = [];
      state.squadReference = null;
      lastAllianceRows = null;
      state.expansionRun.clear();
      state.expansionBlocked.clear();
      state.strategyId = '';
      state.coreId = '';
      state.coreBond = '';
      state.coreGoal = null;
      state.routeLocks = [];
      state.routeSecondaryBonds = [];
      state.stackCount = null;
      clearBanImageReview();
      route = null;
      routeStale = false;
      $('core-stacks').value = '';
      $('core-search').value = '';
      $('route-lock-search').value = '';
      $('ban-search').value = '';
      $('ban-rule-search').value = '';
      $('ban-rule-names').value = '';
      $('ban-rule-names-status').textContent = '';
      update({ banGrid: true, lineup: true, poolChanged: true });
      announce('已开始新一局，扩充预设已保留');
    },
    'preset-toggle': control => {
      const { id } = control.dataset;
      const char = byId.get(id);
      if (!char?.isExpansion) return;
      const tier = char.tierNum;
      const list = state.expansionPreset[tier];
      const index = list.indexOf(id);
      if (index >= 0) {
        list.splice(index, 1);
        state.expansionRun.delete(id);
        state.expansionBlocked.delete(id);
      } else {
        const other = state.expansionPreset[tier === 5 ? 6 : 5];
        if (list.length >= pool.presetLimit || other.some(otherId => byId.get(otherId).name === char.name)) return;
        list.push(id);
      }
      update({ banGrid: true, lineup: true, library: true, dialog: true, poolChanged: true });
      announce(`${char.name}${index >= 0 ? '已移出' : '已编入'}${char.tier}阶预设`);
    },
    'run-toggle': control => {
      const { id } = control.dataset;
      const char = byId.get(id);
      if (!char?.isExpansion) return;
      const entered = state.expansionRun.has(id);
      if (entered) state.expansionRun.delete(id);
      else {
        const used = state.expansionPreset[char.tierNum].filter(candidate => state.expansionRun.has(candidate)).length;
        if (!pool.selectable(id, state) || used >= pool.runLimit) return;
        state.expansionRun.add(id);
      }
      update({ banGrid: true, lineup: true, library: true, poolChanged: true });
      announce(`${char.name}${entered ? '已移出' : '已进入'}本局卡池`);
    },
    'run-block': control => {
      const { id } = control.dataset;
      const char = byId.get(id);
      if (!char?.isExpansion || !state.expansionPreset[char.tierNum].includes(id)) return;
      if (state.expansionBlocked.has(id)) state.expansionBlocked.delete(id);
      else {
        state.expansionBlocked.add(id);
        state.expansionRun.delete(id);
      }
      update({ banGrid: true, lineup: true, library: true, poolChanged: true });
      announce(`${char.name}${state.expansionBlocked.has(id) ? '已标记为本局不可选' : '已解除置灰标记'}`);
    },
    'generate-route': generateRoute,
    'lock-guide': control => {
      const guide = guides.find(item => item.id === control.dataset.guide);
      if (!guide || guideBlocker(guide)) return;
      const ids = guide.required.filter(id => id !== state.coreId && !state.routeLocks.includes(id));
      if (!ids.length || state.routeLocks.length + ids.length > maxRouteLocks()) return;
      state.routeLocks.push(...ids);
      updateRoutePreferences();
      $('route-lock-search').focus();
      announce(`已锁定 ${ids.map(id => byId.get(id).name).join('、')}`);
    },
    'add-route-lock': () => {
      const id = $('route-lock-id').value;
      const char = byId.get(id);
      if (!char || id === state.coreId || unavailable(id) || state.routeLocks.includes(id) || state.avoided.has(char.name) || state.routeLocks.length >= maxRouteLocks()) return;
      state.routeLocks.push(id);
      $('route-lock-search').value = '';
      updateRoutePreferences();
      $('route-lock-search').focus();
      announce(`已锁定${byId.get(id).name}`);
    },
    'remove-route-lock': control => {
      const { id } = control.dataset;
      state.routeLocks = state.routeLocks.filter(other => other !== id);
      updateRoutePreferences();
      $('route-lock-search').focus();
      announce(`已解除${byId.get(id).name}的锁定`);
    },
    'add-route-avoid': () => {
      const id = $('route-lock-id').value;
      const char = byId.get(id);
      if (!char || id === state.coreId || unavailable(id) || state.routeLocks.includes(id) || state.avoided.has(char.name)) return;
      state.avoided.add(char.name);
      $('route-lock-search').value = '';
      updateRoutePreferences(true);
      $('route-lock-search').focus();
      announce(`自动构筑将避开${char.name}`);
    },
    'remove-route-avoid': control => {
      if (!state.avoided.delete(control.dataset.name)) return;
      updateRoutePreferences(true);
      $('route-lock-search').focus();
      announce(`已解除${control.dataset.name}的构筑避开`);
    },
    'apply-route': control => {
      const { step, index } = control.dataset;
      const plan = step === 'late' ? route?.late[Number(index)] : step === 'alternative' ? route?.formed?.alternatives?.[Number(index)] : route?.[step];
      if (!replaceSquad(plan)) return;
      navigate('operators');
      renderLibraryLineup(true);
      $('library-lineup').querySelector('summary')?.focus({ preventScroll: true });
      announce(`已套用${plan.label}，可在干员库调整阵容`);
    },
    'fallback-core': control => {
      $('core-search').value = '';
      setCore(control.dataset.id, control.dataset.bond);
      generateRoute();
    },
    add: control => {
      const { id } = control.dataset;
      if (unavailable(id)) return;
      if (deploymentFull()) {
        announce(`部署位已满（${deploymentLimit()} / ${deploymentLimit()}）`);
        return;
      }
      state.squad.push({ id, elite: false });
      update({ invalidate: state.keepLineup, lineup: true, library: true });
      announce(`${byId.get(id).name}已加入当前阵容`);
    },
    remove: control => {
      state.squad.splice(Number(control.dataset.index), 1);
      update({ invalidate: state.keepLineup, lineup: true });
    },
    elite: control => {
      const slot = state.squad[Number(control.dataset.index)];
      if (!slot) return;
      if ((slot.gear?.length || 0) > rules.gearLimit({ ...slot, elite: !slot.elite })) {
        announce('请先调整佩戴的装备，再切换为普通状态。');
        return;
      }
      slot.elite = !slot.elite;
      update({ invalidate: state.keepLineup, lineup: true });
    },
    'gear-open': control => openGearDialog(Number(control.dataset.index), control),
    'gear-reserve': control => openGearDialog(null, control),
    'gear-close': () => $('gear-dialog').close(),
    'gear-add': control => {
      const { name, advanced } = control.dataset;
      const slot = gearTarget();
      const [item] = rules.readGear([{ name, advanced: advanced === 'true' }], 1, Boolean(slot));
      if (!item || !(slot ? equipGear(slot, item) : storeGear(item))) return;
      refreshGear(Boolean(slot));
    },
    'gear-remove': control => {
      const { index, owner } = control.dataset;
      const gear = owner === 'worn' ? gearTarget()?.gear : state.gearReserve;
      if (!gear?.[index]) return;
      gear.splice(Number(index), 1);
      refreshGear(owner === 'worn');
    },
    'gear-equip': control => {
      const slot = reserveTarget();
      const index = Number(control.dataset.index);
      const item = state.gearReserve[index];
      if (!item || !slot || !equipGear(slot, item)) return;
      state.gearReserve.splice(index, 1);
      refreshGear(true);
    },
    'gear-pair': () => {
      const slot = gearTarget();
      if (!slot) return;
      const missing = gearPairItems(slot, $('gear-pair-choice').value);
      if (!missing.length || (slot.gear?.length || 0) + missing.length > rules.gearLimit(slot)) return;
      slot.gear = [...(slot.gear || []), ...missing.map(name => {
        const index = state.gearReserve.findIndex(item => item.name === name);
        return index < 0 ? { name, advanced: false } : state.gearReserve.splice(index, 1)[0];
      })];
      refreshGear(true);
    },
    'remove-conflicts': () => {
      state.squad = state.squad.filter(slot => !unavailable(slot.id));
      update({ invalidate: state.keepLineup, lineup: true });
    },
    'clear-lineup': () => {
      state.squad = [];
      state.squadReference = null;
      update({ invalidate: state.keepLineup, lineup: true });
    },
    detail: control => openDialog(control.dataset.id),
    'bond-detail': control => openBondDialog(control.dataset.bond),
    'close-dialog': () => $('operator-dialog').close(),
    'close-bond-dialog': () => $('bond-dialog').close(),
    'filter-operator-bond': control => {
      const { category, bond } = control.dataset;
      if (bond && byBond.get(bond)?.category !== category) return;
      if (category === '核心') operatorMainBond = operatorMainBond === bond ? '' : bond;
      else if (category === '附加') operatorExtraBond = operatorExtraBond === bond ? '' : bond;
      else return;
      renderOperators();
    },
    'clear-operator-bonds': () => {
      operatorMainBond = '';
      operatorExtraBond = '';
      renderOperators();
    },
    'expand-operator-details': () => setCatalogDetails('operator', true),
    'collapse-operator-details': () => setCatalogDetails('operator', false),
    'expand-bond-details': () => setCatalogDetails('bond', true),
    'collapse-bond-details': () => setCatalogDetails('bond', false),
    'remove-target': control => {
      delete state.targets[control.dataset.bond];
      renderTargetNeed();
      update();
    },
    'clear-targets': () => {
      state.targets = {};
      renderTargetNeed();
      update();
    },
    generate,
    'apply-plan': control => {
      const plan = result?.plans[Number(control.dataset.index)];
      if (!replaceSquad(plan)) return;
      announce(`已应用阵容，${state.squad.length} 个部署槽位`);
      $('lineup-title').scrollIntoView({ block: 'nearest' });
    },
    'reset-filters': () => {
      for (const id of ['operator-search', 'operator-tier', 'operator-job', 'operator-type']) $(id).value = '';
      $('operator-available').checked = false;
      operatorMainBond = '';
      operatorExtraBond = '';
      renderOperators();
    },
  };

  document.addEventListener('click', event => {
    const control = event.target.closest('button[data-action], button[data-nav]');
    if (!control) return;
    const hadFocus = control === document.activeElement;
    const parent = control.closest('#library-lineup') || control.closest('.operator-bond-filter-group, .ban-rule-group, #ban-rule-selected, .ban-grid, .ban-list, .lineup-list, .target-list, .catalog-grid, .dialog-actions, #run-expansion, #preset-slots');
    if (control.dataset.nav) navigate(control.dataset.nav);
    else actions[control.dataset.action]?.(control);
    if (hadFocus && !control.isConnected && parent?.isConnected) {
      const equivalent = Array.from(parent.querySelectorAll('button')).find(item => ['action', 'id', 'index', 'bond', 'name'].every(key => item.dataset[key] === control.dataset[key]));
      (equivalent || (parent.id === 'library-lineup' ? parent.querySelector('summary') : null))?.focus({ preventScroll: true });
    }
  });

  $('target-form').addEventListener('submit', event => {
    event.preventDefault();
    const name = $('target-bond').value;
    state.targets[name] = Number($('target-need').value);
    update();
    announce(`已设置目标盟约 ${name}`);
  });

  $('target-list').addEventListener('change', event => {
    const name = event.target.dataset.targetNeed;
    if (!name) return;
    state.targets[name] = Number(event.target.value);
    if ($('target-bond').value === name) renderTargetNeed();
    update();
    Array.from($('target-list').querySelectorAll('select')).find(select => select.dataset.targetNeed === name)?.focus();
  });

  $('target-bond').addEventListener('change', renderTargetNeed);
  $('core-search').addEventListener('input', renderCoreChoices);
  $('route-lock-search').addEventListener('input', renderLockChoices);
  $('route-lock-id').addEventListener('change', renderPreferenceButtons);
  $('core-id').addEventListener('change', event => setCore(event.target.value, state.coreBond));
  $('core-bond').addEventListener('change', event => {
    const [name, goal] = event.target.value.split('|');
    setCore(state.coreId, name, Number(goal));
  });
  $('route-secondary-bonds').addEventListener('change', event => {
    const name = event.target.dataset.secondaryBond;
    if (!byBond.has(name) || name === state.coreBond) return;
    state.routeSecondaryBonds = event.target.checked
      ? [...new Set([...state.routeSecondaryBonds, name])]
      : state.routeSecondaryBonds.filter(selected => selected !== name);
    renderSecondaryCount();
    invalidateRoute();
    persist();
  });
  $('preset-search').addEventListener('input', renderPreset);
  $('preset-tier').addEventListener('change', renderPreset);
  $('preset-bond').addEventListener('change', renderPreset);
  $('run-strategy').addEventListener('change', event => {
    state.strategyId = pool.normalizeStrategy(event.target.value);
    update({ banGrid: true, lineup: true, library: true, dialog: true, poolChanged: true });
  });

  for (const [id, field] of [['route-tier', 'routeTier'], ['route-size', 'routeSize'], ['core-stacks', 'stackCount'], ['core-damage', 'coreDamage']]) {
    $(id).addEventListener('change', event => {
      const input = event.target;
      if (!input.validity.valid) return;
      state[field] = field === 'coreDamage' ? input.value : input.value === '' ? null : Number(input.value);
      invalidateRoute();
      if (field === 'coreDamage') renderRunExpansion();
      persist();
    });
  }
  $('ban-search').addEventListener('input', renderBans);
  $('ban-rule-search').addEventListener('input', renderBanRule);
  $('ban-rule-preview').addEventListener('change', event => {
    const name = event.target.dataset.banRuleName;
    if (!pool.names.has(name)) return;
    if (event.target.checked) banRuleSelected.add(name);
    else banRuleSelected.delete(name);
    renderBanRule();
    Array.from($('ban-rule-preview').querySelectorAll('[data-ban-rule-name]')).find(input => input.dataset.banRuleName === name)?.focus({ preventScroll: true });
  });
  $('ban-image').addEventListener('change', recognizeBanImages);
  if (hasBanTemplates) document.addEventListener('paste', pasteBanImages);
  $('ban-capture').hidden = !banCapture;
  $('ban-import').addEventListener('toggle', event => { if (!event.target.open) banCapture?.stop(); });
  window.addEventListener('pagehide', () => banCapture?.stop());
  $('ban-bond').addEventListener('change', event => {
    state.banBond = event.target.value;
    $('ban-search').value = '';
    renderBans();
    persist();
  });

  for (const [id, field] of [['max-size', 'maxSize'], ['max-tier', 'maxTier'], ['plan-limit', 'limit'], ['keep-lineup', 'keepLineup']]) {
    $(id).addEventListener('change', event => {
      const input = event.target;
      if (!input.validity.valid) return;
      state[field] = field === 'keepLineup' ? input.checked : Number(input.value);
      update();
    });
  }

  $('deployment-document').addEventListener('change', event => {
    const enabled = event.target.checked;
    if (!enabled && state.squad.length > deploymentLimit(false)) {
      event.target.checked = true;
      announce('阵容已占用 9 个位置，请先移除一个槽位。');
      return;
    }
    setDeploymentDocument(enabled);
    invalidateRoute();
    renderPreferenceButtons();
    renderStrategy();
    update({ lineup: true });
    announce(`本局部署上限已调整为 ${deploymentLimit()} 人`);
  });

  $('library-lineup').addEventListener('change', event => {
    const control = event.target;
    if (control.dataset.lineupSkill === undefined) return;
    const slot = state.squad[Number(control.dataset.lineupSkill)];
    if (!slot) return;
    const selection = Number(control.value);
    slot.skill = skillOptions(byId.get(slot.id)).some(skill => skill.index === selection) ? selection : 0;
    renderLibraryLineup();
    $('library-lineup').querySelector(`[data-lineup-skill="${control.dataset.lineupSkill}"]`)?.focus({ preventScroll: true });
    persist();
  });

  $('operator-dialog').addEventListener('close', () => { if (!$('operator-dialog').open) dialogId = null; });
  $('operator-dialog').addEventListener('click', event => {
    if (event.target === $('operator-dialog')) $('operator-dialog').close();
  });
  $('bond-dialog').addEventListener('close', () => { if (!$('bond-dialog').open) bondDialogName = null; });
  $('bond-dialog').addEventListener('click', event => {
    if (event.target === $('bond-dialog')) $('bond-dialog').close();
  });
  $('gear-dialog').addEventListener('close', () => {
    if ($('gear-dialog').open || !gearDialogTrigger) return;
    const action = gearDialogIndex === null ? 'gear-reserve' : 'gear-open';
    const region = page === 'operators' ? $('library-lineup') : $('lineup-title').closest('section');
    const trigger = [...region.querySelectorAll(`button[data-action="${action}"]`)].find(button => button.dataset.index === gearDialogTrigger.dataset.index);
    trigger?.focus({ preventScroll: true });
    gearDialogTrigger = null;
  });
  $('gear-dialog').addEventListener('click', event => {
    if (event.target === $('gear-dialog')) $('gear-dialog').close();
  });
  $('gear-dialog').addEventListener('change', event => {
    if (event.target.id === 'gear-bond-choice') renderGearPairChoices();
    if (event.target.id === 'gear-pair-choice') renderGearPairNote();
    if (event.target.id === 'gear-reserve-target') {
      renderGearDialog();
      $('gear-reserve-target')?.focus({ preventScroll: true });
    }
  });
  $('gear-search').addEventListener('input', renderGearResults);

  for (const [kind, target, key] of [['operator', operatorDetailOpen, 'operatorDetail'], ['bond', bondDetailOpen, 'bondDetail']]) {
    $(`${kind}-grid`).addEventListener('toggle', event => {
      const detail = event.target;
      if (!detail.matches('details.catalog-details')) return;
      target.set(detail.dataset[key], detail.open);
      renderCatalogDetailButtons(kind);
    }, true);
  }

  $('ban-bond').innerHTML = bondOptions(true);
  $('ban-bond').value = state.banBond;
  $('target-bond').innerHTML = bondOptions();
  $('target-bond').value = bonds[0].name;
  $('max-tier').innerHTML = tierOptions();
  renderDeploymentOptions();
  $('max-tier').value = state.maxTier;
  $('plan-limit').value = state.limit;
  $('keep-lineup').checked = state.keepLineup;
  $('run-strategy').innerHTML = option('', '未记录 / 其他策略') + Object.values(pool.strategies).map(strategy => option(strategy.id, strategy.name)).join('');
  $('equipment-tier').innerHTML = tierOptions(true);
  $('preset-tier').value = '5';
  $('preset-bond').innerHTML = bondOptions(true).replace('全部干员', '全部盟约');
  $('route-tier').innerHTML = tiers.slice(0, 4).map((tier, index) => option(index + 1, `${tier}阶`)).join('');
  $('route-tier').value = state.routeTier;
  $('core-stacks').value = state.stackCount ?? '';
  $('core-damage').value = state.coreDamage;
  $('operator-filters').innerHTML = `
    <label>搜索干员<input type="search" id="operator-search" placeholder="姓名 / 原型名" autocomplete="off"></label>
    <label>等阶<select id="operator-tier">${tierOptions(true)}</select></label>
    <label>职业<select id="operator-job">${option('', '全部职业')}${Object.keys(jobs).map(job => option(job)).join('')}</select></label>
    <label>特质<select id="operator-type">${option('', '全部特质')}${[...new Set(chars.map(char => char.type).filter(Boolean))].map(type => option(type)).join('')}</select></label>
    <label class="check-control"><input type="checkbox" id="operator-available"> 只看可用</label>${button('清空筛选', 'reset-filters', '', 'small subtle')}`;

  for (const [id, type, render] of [
    ['operator-search', 'input', renderOperators], ['operator-tier', 'change', renderOperators], ['operator-job', 'change', renderOperators], ['operator-type', 'change', renderOperators], ['operator-available', 'change', renderOperators],
    ['bond-search', 'input', renderBondLibrary], ['bond-category', 'change', renderBondLibrary], ['equipment-search', 'input', renderEquipment], ['equipment-tier', 'change', renderEquipment],
  ]) $(id).addEventListener(type, render);

  renderTargetNeed();
  renderBans();
  renderLineup();
  renderTargets();
  renderResults();
  renderRunExpansion();
  renderStrategy();
  renderCoreChoices();
  renderRouteLocks();
  renderRoute();
  persist();
})();

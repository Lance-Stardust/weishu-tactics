(() => {
  'use strict';

  const { equipByName, equippedBonds, gearLimit, GEAR_RESERVE_CAP } = window.SG_RULES;

  function gearSummary(slot, index, char, button, escape, conflict) {
    const gear = slot.gear || [];
    const bonus = equippedBonds(slot).filter(name => !char.bonds.includes(name));
    return `<div class="lineup-loadout">
      ${button(`配装 ${gear.length}/${gearLimit(slot)}`, 'gear-open', `data-index="${index}" aria-label="${escape(char.name)} · 配装 ${gear.length}/${gearLimit(slot)}" ${conflict ? 'disabled' : ''}`, 'small subtle')}
      ${gear.map(({ name, advanced }) => `<span class="loadout-item" title="${escape(name)}${advanced ? '（进阶）' : ''}">${gearIcon(name, escape, advanced)}<span class="loadout-item-name">${escape(name)}${advanced ? '（进阶）' : ''}</span></span>`).join('')}
      ${bonus.map(name => `<span class="pill goal-hit" title="变形同构体增加盟约">+${escape(name)}</span>`).join('')}
    </div>`;
  }

  function gearIcon(name, escape, advanced = false) {
    const source = window.SG_EQUIPMENT_ICONS?.[name];
    if (!source) return '';
    return `<span class="equipment-icon loadout-icon" data-tier="${equipByName.get(name).tier}" data-advanced="${advanced}" aria-hidden="true"><img src="${escape(source)}" alt="" width="24" height="24" loading="lazy" decoding="async"></span>`;
  }

  function reserveButton(reserve, button) {
    return button(`备战装备栏 ${reserve.length}/${GEAR_RESERVE_CAP}`, 'gear-reserve', '', `small ${reserve.length >= GEAR_RESERVE_CAP ? 'danger' : 'subtle'}`);
  }

  function render({ squad, byId, unavailable, evaluate, hasHealer, tierTag, button, escape, avatar, bondIcon, skillEditor, gearReserve = [], deploymentLimit = 8, reference = null, expanded = true }) {
    const slots = squad.map((slot, index) => ({ slot, index, char: byId.get(slot.id), conflict: unavailable(slot.id) }));
    const valid = slots.filter(({ char, conflict }) => char && !conflict).map(({ slot }) => slot);
    const active = evaluate(valid).filter(row => row.active);
    const stats = [
      [`${valid.length} / ${deploymentLimit}`, '有效部署'],
      [new Set(valid.map(slot => slot.id)).size, '不同干员'],
      [valid.filter(slot => slot.elite).length, '精锐干员'],
      [active.length, '激活盟约'],
    ];
    const conflictCount = slots.filter(({ conflict }) => conflict).length;
    const missingHealer = valid.length > 0 && !hasHealer(valid);
    const members = slots.map(({ slot, index, char, conflict }) => {
      if (!char) return '';
      const name = escape(char.name);
      const portrait = avatar?.(char) || '';
      return `<li class="lineup-row" data-conflict="${Boolean(conflict)}">
        <div class="library-lineup-member">${portrait ? `<span class="library-lineup-portrait">${portrait}</span>` : ''}
          <div class="lineup-info">${tierTag(char.tierNum)}<button type="button" class="text-button" data-action="detail" data-id="${escape(char.id)}">${name}</button>
            ${conflict ? `<span class="pill danger">${escape(conflict)}</span>` : ''}</div>
        </div>
        <div class="row-actions">
          ${button(slot.elite ? '★' : '☆', 'elite', `data-index="${index}" aria-label="${name} · 精锐" aria-pressed="${Boolean(slot.elite)}" title="切换精锐" ${conflict ? 'disabled' : ''}`, 'small')}
          ${button('×', 'remove', `data-index="${index}" aria-label="移除 ${name}" title="移除干员"`, 'small subtle')}
        </div>
        ${gearSummary(slot, index, char, button, escape, conflict)}
        ${skillEditor?.(slot, index, char) || ''}
      </li>`;
    }).join('');
    const alliances = active.map(({ bond, count, actual, advanced, advancedActual, advancedNeed, harmony }) => {
      const usesHarmony = harmony && actual < bond.need;
      const progress = advanced ? `${advancedActual}/${advancedNeed} · 进阶` : `${usesHarmony ? count : actual}/${bond.need}${usesHarmony ? ' · 含调和' : ''}`;
      return `<span class="pill goal-hit">${bondIcon(bond)}${escape(bond.name)} <small>${progress}</small></span>`;
    }).join('');
    const changes = reference ? compareAlliances(reference.rows, active) : [];
    const changeCount = changes.reduce((count, group) => count + group.names.length, 0);
    const comparison = reference ? `<section class="library-lineup-comparison" aria-label="盟约变化">
      <div class="library-lineup-comparison-title"><h3>盟约变化</h3><span>对比${escape(reference.label)}</span></div>
      ${changeCount ? changes.map(({ kind, label, names }) => `<div class="library-lineup-change" data-kind="${kind}"><b>${label}</b><span>${names.map(escape).join('、')}</span></div>`).join('') : '<p class="muted">激活和进阶状态均未变化。</p>'}
    </section>` : '';
    return `<details class="library-lineup-details" ${expanded ? 'open' : ''}>
      <summary class="library-lineup-summary">
        <span class="library-lineup-title"><strong>当前阵容</strong>${squad.length > deploymentLimit ? `<span class="pill danger">超出 ${squad.length - deploymentLimit} 个部署位</span>` : ''}${conflictCount ? `<span class="pill danger">${conflictCount} 槽冲突</span>` : ''}${missingHealer ? '<span class="pill danger">缺少治疗位</span>' : ''}${changeCount ? `<span class="pill library-lineup-change-badge">${changeCount} 项盟约变化</span>` : ''}</span>
        <span class="library-lineup-stats">${stats.map(([count, label]) => `<span><b>${count}</b> ${label}</span>`).join('')}</span>
        <span class="library-lineup-chevron" aria-hidden="true"></span>
      </summary>
      <div class="library-lineup-content">
        <div class="controls">${reserveButton(gearReserve, button)}</div>
        ${comparison}
        ${alliances ? `<div class="library-lineup-alliances"><h3>已激活盟约</h3><div class="chips">${alliances}</div></div>` : ''}
        ${members ? `<ul class="lineup-list">${members}</ul>` : '<div class="empty"><strong>当前阵容为空</strong><p>在干员卡片上点「加入阵容」。</p></div>'}
        ${members ? `<div class="controls">${conflictCount ? button(`移除 ${conflictCount} 个冲突槽位`, 'remove-conflicts', '', 'small danger') : ''}${button('清空阵容', 'clear-lineup', '', 'small subtle')}</div>` : ''}
      </div>
    </details>`;
  }

  function compareAlliances(reference, active) {
    const before = new Map(reference.map(({ name, advanced }) => [name, Boolean(advanced)]));
    const current = new Map(active.map(({ bond, advanced }) => [bond.name, Boolean(advanced)]));
    const gained = [], upgraded = [], downgraded = [], lost = [];
    for (const [name, advanced] of current) {
      if (!before.has(name)) gained.push(advanced ? `${name}（进阶）` : name);
      else if (advanced && !before.get(name)) upgraded.push(name);
      else if (!advanced && before.get(name)) downgraded.push(name);
    }
    for (const name of before.keys()) {
      if (!current.has(name)) lost.push(name);
    }
    return [
      { kind: 'gained', label: '新激活', names: gained },
      { kind: 'upgraded', label: '升至进阶', names: upgraded },
      { kind: 'downgraded', label: '降至基础', names: downgraded },
      { kind: 'lost', label: '已失效', names: lost },
    ].filter(group => group.names.length);
  }

  window.SG_ROSTER = { render, gearSummary, gearIcon, reserveButton };
})();

// 可复现样例。只收录案例所需的干员、盟约和少量装备字段。
// 数据依据为 PRTS「卫戍协议·规程」序列Ⅰ 1.0.1，出处见 README。
(() => {
  'use strict';

  const tiers = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ'];
  const chars = [
    ['拜松', 1, '重装', ['炎', '坚守']],
    ['卡达', 1, '术师', ['奥术', '灵巧']],
    ['截云', 2, '狙击', ['炎', '精准']],
    ['风絮', 3, '医疗', ['炎', '聚合']],
    ['仇白', 4, '近卫', ['炎', '灵巧']],
    ['余', 4, '重装', ['炎']],
    ['棘刺', 5, '近卫', ['伊比利亚', '奥术']],
    ['老鲤', 5, '特种', ['投资人', '炎']],
    ['圣聆初雪', 5, '术师', ['谢拉格', '奥术']],
    ['黍', 5, '重装', ['炎', '远见']],
    ['焰尾', 5, '先锋', ['卡西米尔', '迅捷']],
    ['塔露拉', 6, '近卫', ['乌萨斯', '奥术', '协防干员']],
    ['夕', 6, '术师', ['炎', '奥术']],
    ['烛煌', 6, '术师', ['炎', '维多利亚', '迅捷']],
  ].map(([name, tierNum, job, bonds]) => ({
    id: name, name, tierNum, tier: tiers[tierNum - 1], job, bonds, tags: [],
  }));

  const core = ['炎', '萨尔贡', '维多利亚', '谢拉格', '阿戈尔', '叙拉古', '卡西米尔', '乌萨斯', '伊比利亚', '莱塔尼亚'];
  const extra = [
    ['精准', 2, 3], ['迅捷', 2], ['灵巧', 2], ['坚守', 2, 3], ['助力', 2, 3],
    ['远见', 2], ['奇迹', 2], ['投资人', 3], ['突袭', 2], ['不屈', 2, 3],
    ['调和', 1], ['协防干员', 2], ['独行', 1], ['聚合', 2, 3], ['奥术', 2, 3],
  ];
  const bonds = [
    ...core.map(name => ({ name, category: '核心', need: 3, advancedNeed: 6 })),
    ...extra.map(([name, need, advancedNeed]) => ({ name, category: '附加', need, advancedNeed })),
    { name: '绝技', category: '特殊', need: 2, advancedNeed: 5, needType: '精锐' },
  ].map(bond => ({ ...bond, color: bond.category === '核心' ? '#edc475' : '#81cfca', effects: [] }));

  const equips = [
    ['炎国短刀', 3, 2, '可与变形同构体配套，为佩戴者增加炎盟约。'],
    ['迅捷作战粮', 3, 2, '可与变形同构体配套，为佩戴者增加迅捷盟约。'],
    ['奥术法阵', 3, 1, '可与变形同构体配套，为佩戴者增加奥术盟约。'],
    ['聚合急救箱', 2, 2, '可与变形同构体配套，为佩戴者增加聚合盟约。'],
    ['人事部文档', 6, 4, '装备时销毁。使用 1 份可部署 9 人，使用 2 份可部署 10 人。'],
    ['变形同构体', 6, 3, '与对应装备同时佩戴时，增加相应盟约。'],
  ].map(([name, tier, price, base]) => ({ name, tier, price, base }));

  const bondMembers = Object.fromEntries(bonds.map(({ name }) => [name, chars.filter(card => card.bonds.includes(name)).map(card => card.id)]));
  const jobs = Object.fromEntries(['先锋', '近卫', '重装', '狙击', '术师', '医疗', '辅助', '特种'].map(name => [name, '#94aaa7']));
  window.SG_DATA = { chars, bonds, equips, bondMembers, jobs };
  window.SG_EXPANSION_A = [];
  window.SG_EXPANSION_B = [];
  window.SG_STRATEGY_GUIDES = { strategyNotes: {}, guides: [], bondEffects: bond => bond.effects };
})();

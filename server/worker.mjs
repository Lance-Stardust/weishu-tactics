const { SG_DATA, SG_ENGINE, SG_POOL, SG_ROUTES, SG_RULES } = window;
const validIds = new Set(SG_DATA.chars.map(card => card.id));
const validBonds = new Set(SG_DATA.bonds.map(bond => bond.name));
const defaultBans = SG_DATA.chars.filter(card => card.isExpansion).map(card => card.id);
const validDamage = new Set(['unknown', 'physical', 'arts', 'mixed', 'other']);
const maxBodyBytes = 32 * 1024;

class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function integer(value, fallback, low, high) {
  if (value == null) return fallback;
  if (!Number.isInteger(value) || value < low || value > high) throw new RequestError('输入数字超出允许范围。');
  return value;
}

function readBans(value) {
  if (value === undefined) return defaultBans;
  if (!Array.isArray(value) || value.length > validIds.size || value.some(id => !validIds.has(id))) {
    throw new RequestError('禁用名单包含无效干员。');
  }
  const bans = new Set(value);
  const activeExpansions = SG_DATA.chars.filter(card => card.isExpansion && !bans.has(card.id));
  const fifthTier = activeExpansions.filter(card => card.tierNum === 5).length;
  if (fifthTier > 2 || activeExpansions.length - fifthTier > 2 || new Set(activeExpansions.map(card => card.name)).size !== activeExpansions.length) {
    throw new RequestError('本局每个等阶最多带入两名不同的扩充干员。');
  }
  return bans;
}

function readLocked(value = []) {
  if (!Array.isArray(value) || value.length > 100 || value.some(slot => !object(slot) || !validIds.has(slot.id) || typeof slot.elite !== 'boolean')) {
    throw new RequestError('锁定阵容包含无效干员。');
  }
  return value.map(slot => {
    const { id, elite, gear = [], skill } = slot;
    if (!Array.isArray(gear) || gear.length > SG_RULES.gearLimit(slot)) throw new RequestError('锁定干员的装备数量超限。');
    const sanitized = SG_RULES.readGear(gear, SG_RULES.gearLimit(slot), true);
    if (sanitized.length !== gear.length || gear.some((item, index) => item.advanced !== sanitized[index].advanced)) {
      throw new RequestError('锁定干员携带了无效装备。');
    }
    return { id, elite, ...(sanitized.length ? { gear: sanitized } : {}), ...([1, 2, 3].includes(skill) ? { skill } : {}) };
  });
}

function readAvoided(value = []) {
  if (!Array.isArray(value) || value.some(id => !validIds.has(id))) {
    throw new RequestError('构筑避开名单包含无效干员。');
  }
  return new Set(value);
}

async function readJson(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '')) {
    throw new RequestError('请求需使用 JSON。', 415);
  }
  if (Number(request.headers.get('Content-Length')) > maxBodyBytes) throw new RequestError('请求内容过大。', 413);
  if (!request.body) throw new RequestError('请求内容为空。');
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let content = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBodyBytes) {
        await reader.cancel();
        throw new RequestError('请求内容过大。', 413);
      }
      content += decoder.decode(value, { stream: true });
    }
    return JSON.parse(content + decoder.decode());
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError('请求内容不是有效 JSON。');
  } finally {
    reader.releaseLock();
  }
}

function solve(payload) {
  if (!object(payload) || !object(payload.options)) throw new RequestError('缺少配队条件。');
  const { mode, options } = payload;
  const strategyId = options.strategyId ?? '';
  if (strategyId !== '' && !SG_POOL.normalizeStrategy(strategyId)) throw new RequestError('本局策略无效。');
  const shared = {
    banned: readBans(options.banned),
    avoided: readAvoided(options.avoided),
    locked: readLocked(options.locked),
    maxSize: integer(options.maxSize, 8, 1, 24),
    maxTier: integer(options.maxTier, 6, 1, 6),
    strategyId,
  };

  if (mode === 'recommend') {
    if (!object(options.targets)) throw new RequestError('缺少目标盟约。');
    const targets = Object.fromEntries(Object.entries(options.targets).map(([name, value]) => {
      if (!validBonds.has(name) || value == null) throw new RequestError('目标盟约无效。');
      return [name, integer(value, null, 1, 24)];
    }));
    const result = SG_ENGINE.recommend({ ...shared, targets, limit: integer(options.limit, 12, 1, 100), requireHealer: true });
    for (const plan of result.plans) {
      plan.bonds = plan.bonds.filter(row => row.active || Object.hasOwn(targets, row.bond.name));
    }
    return result;
  }

  if (mode === 'route') {
    const { coreId, bondName, damage = 'unknown', supportBonds, secondaryBonds } = options;
    if (!validIds.has(coreId)) throw new RequestError('请选择有效的主核。');
    if (bondName != null && !validBonds.has(bondName)) throw new RequestError('主盟约无效。');
    if (!validDamage.has(damage)) throw new RequestError('伤害类型无效。');
    if (supportBonds !== undefined && (!Array.isArray(supportBonds) || supportBonds.length > validBonds.size || supportBonds.some(name => !validBonds.has(name)))) {
      throw new RequestError('辅助盟约无效。');
    }
    if (secondaryBonds !== undefined && (!Array.isArray(secondaryBonds) || secondaryBonds.length > validBonds.size || secondaryBonds.some(name => !validBonds.has(name)))) {
      throw new RequestError('副盟约目标无效。');
    }
    const result = SG_ROUTES.plan({
      ...shared, coreId, bondName, damage, supportBonds, secondaryBonds,
      targetNeed: integer(options.targetNeed, null, 1, 6),
      earlyMaxTier: integer(options.earlyMaxTier, 3, 1, 4),
      stackCount: integer(options.stackCount, null, 0, 99999),
    });
    if (result.core) {
      const { id, name, tier, tierNum, job, bonds } = result.core;
      result.core = { id, name, tier, tierNum, job, bonds };
    }
    return result;
  }

  throw new RequestError('未知的规划类型。');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/_worker.js' || url.pathname.startsWith('/_worker.js/')) return json({ error: '页面不存在。' }, 404);
    if (url.pathname !== '/api/solve') return env.ASSETS.fetch(request);
    if (request.method !== 'POST') return json({ error: '请使用 POST 提交配队条件。' }, 405, { Allow: 'POST' });
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return json({ error: '请从本站提交配队条件。' }, 403);
    try {
      return json(solve(await readJson(request)));
    } catch (error) {
      if (error instanceof RequestError) return json({ error: error.message }, error.status);
      return json({ error: '配队服务暂时无法完成请求。' }, 500);
    }
  },
};

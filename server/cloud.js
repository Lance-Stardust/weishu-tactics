(() => {
  'use strict';

  window.SG_SOLVE = async (mode, options, signal) => {
    const retry = '配队服务暂时不可用，请稍后重试。';
    let response;
    try {
      response = await fetch('/api/solve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, options: { ...options, banned: [...options.banned] } }),
        signal,
      });
    } catch {
      throw new Error(retry);
    }
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) throw new Error(payload?.error || retry);
    return payload;
  };
})();

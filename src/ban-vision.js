(() => {
  'use strict';

  const tileSize = 18;
  const markerX = 110;
  const markerY = 23;
  const cardSize = 117;
  const columnStep = 136.5;
  const rowStep = 171.5;
  const marksOn = [[104, 0], [102, 1], [101, 3], [104, 3], [103, 4], [103, 8], [105, 8], [100, 9], [97, 12], [97, 15], [107, 12], [108, 14], [106, 20], [111, 21], [113, 20], [108, 24], [110, 24], [114, 25], [107, 26]];
  const marksOff = [[106, -3], [99, 6], [111, 7], [103, 13], [103, 15], [115, 12], [114, 16], [102, 24], [116, 24], [110, 30], [105, 32], [115, 32]];
  const scales = [0.46, 0.51, 0.57, 0.60, 0.63, 0.67, 0.70, 0.76, 0.82, 0.88, 0.94, 1, 1.06, 1.13, 1.20, 1.25, 1.29, 1.39, 1.5, 1.62, 1.75, 1.9];
  const translations = [-0.065, 0, 0.065];
  const verticalOffsets = [-0.085, 0, 0.085];
  const zooms = [1, 0.9, 1.11, 0.8, 1.22];
  const portraitCache = new WeakMap();
  const iconCache = new WeakMap();
  const portraitPixels = [];

  for (let y = 1; y < tileSize - 1; y += 1) {
    for (let x = 2; x < tileSize - 1; x += 1) {
      if ((x > 11 && y < 6) || (x < 7 && y > 11)) continue;
      portraitPixels.push(4 * (y * tileSize + x));
    }
  }

  function canvas(width, height) {
    const target = document.createElement('canvas');
    target.width = width;
    target.height = height;
    return target;
  }

  function brightRed(pixels, width, height) {
    const map = new Uint8Array(width * height);
    const points = [];
    for (let index = 0; index < map.length; index += 1) {
      const [r, g, b] = [pixels[4 * index], pixels[4 * index + 1], pixels[4 * index + 2]];
      if (r <= 145 || r - g <= 45 || r - b <= 42 || Math.abs(g - b) >= 24) continue;
      map[index] = 1;
      points.push(index);
    }
    return { map, points };
  }

  function markerCandidates(pixels, width, height) {
    const { map, points } = brightRed(pixels, width, height);
    if (points.length > width * height / 4) return [];
    const candidates = [];
    for (const scale of scales) {
      const offsets = marks => marks.map(([x, y]) => Math.round((y - markerY) * scale) * width + Math.round((x - markerX) * scale));
      const on = offsets(marksOn);
      const off = offsets(marksOff);
      const pad = Math.ceil(24 * scale);
      for (const index of points) {
        const x = index % width;
        const y = Math.floor(index / width);
        if (x < pad || x >= width - Math.ceil(7 * scale) || y < pad || y >= height - Math.ceil(10 * scale)) continue;
        let hit = 0;
        for (const offset of on) hit += map[index + offset];
        if (hit < 15) continue;
        let clean = 0;
        for (const offset of off) clean += 1 - map[index + offset];
        const score = (hit + clean) / (on.length + off.length);
        if (score >= 0.88 && clean >= 9) candidates.push({ x, y, scale, score });
      }
    }
    return candidates.sort((a, b) => b.score - a.score).slice(0, 5000);
  }

  function locateCards(pixels, width, height) {
    const candidates = markerCandidates(pixels, width, height);
    const markers = [];
    for (const item of candidates) {
      if (markers.some(other => Math.hypot(other.x - item.x, other.y - item.y) < 13 * Math.max(item.scale, other.scale))) continue;
      markers.push(item);
      if (markers.length >= 120) break;
    }

    let best = null;
    // Repeated card spacing determines the common scale and removes isolated red decorations.
    for (const pivot of markers) {
      for (const scale of scales.filter(s => Math.abs(s - pivot.scale) < 0.19)) {
        const cells = new Map();
        for (const item of markers) {
          if (Math.abs(item.scale - scale) > 0.23) continue;
          const col = Math.round((item.x - pivot.x) / (columnStep * scale));
          const row = Math.round((item.y - pivot.y) / (rowStep * scale));
          if (Math.abs(col) > 6 || Math.abs(row) > 12) continue;
          const xMiss = Math.abs(item.x - pivot.x - col * columnStep * scale);
          const yMiss = Math.abs(item.y - pivot.y - row * rowStep * scale);
          if (xMiss > Math.max(4, Math.abs(col) * 5 * scale) || yMiss > Math.max(4, Math.abs(row) * 5 * scale)) continue;
          const key = `${col}/${row}`;
          if (!cells.has(key)) cells.set(key, { ...item, col, row });
        }
        const members = [...cells.values()];
        if (new Set(members.map(item => item.col)).size > 7) continue;
        if (!best || members.length > best.members.length) best = { members, scale };
      }
    }
    if (!best || best.members.length < 2) return [];

    const estimates = [];
    for (const a of best.members) {
      for (const b of best.members) {
        if (a.row === b.row && a.col < b.col) estimates.push((b.x - a.x) / ((b.col - a.col) * columnStep));
        if (a.col === b.col && a.row < b.row) estimates.push((b.y - a.y) / ((b.row - a.row) * rowStep));
      }
    }
    estimates.sort((a, b) => a - b);
    const scale = estimates[Math.floor(estimates.length / 2)] || best.scale;
    const minCol = Math.min(...best.members.map(item => item.col));
    const minRow = Math.min(...best.members.map(item => item.row));
    return best.members.map(item => ({
      x: item.x - markerX * scale, y: item.y - markerY * scale, size: cardSize * scale, scale,
      column: item.col - minCol + 1, row: item.row - minRow + 1,
    })).filter(item => item.x >= -1 && item.y >= -1 && item.x + item.size <= width + 2 && item.y + item.size <= height + 2)
      .sort((a, b) => a.row - b.row || a.column - b.column);
  }

  function normalize(descriptor, offset, count, weight) {
    let mean = 0;
    for (let i = offset; i < offset + count; i += 1) mean += descriptor[i];
    mean /= count;
    let magnitude = 0;
    for (let i = offset; i < offset + count; i += 1) {
      descriptor[i] -= mean;
      magnitude += descriptor[i] ** 2;
    }
    const scale = weight / (Math.sqrt(magnitude) + 5);
    for (let i = offset; i < offset + count; i += 1) descriptor[i] *= scale;
  }

  function describe(pixels, mask) {
    const count = mask ? mask.length : pixels.length / 4;
    const values = new Float32Array(mask ? 3 * count : count);
    for (let i = 0; i < count; i += 1) {
      const pixel = mask ? mask[i] : 4 * i;
      const r = pixels[pixel], g = pixels[pixel + 1], b = pixels[pixel + 2];
      values[i] = 0.299 * r + 0.587 * g + 0.114 * b;
      if (mask) {
        values[i + count] = r - g;
        values[i + 2 * count] = b - g;
      }
    }
    normalize(values, 0, count, 1);
    if (mask) {
      normalize(values, count, count, 0.5);
      normalize(values, 2 * count, count, 0.5);
    }
    return values;
  }

  function similarity(left, right) {
    let result = 0;
    for (let index = 0; index < left.length; index += 1) result += left[index] * right[index];
    return result;
  }

  function averagePixels(pixels, outputSize, factor) {
    if (factor === 1) return pixels;
    const output = new Float32Array(outputSize * outputSize * 4);
    const stride = outputSize * factor;
    for (let y = 0; y < outputSize; y += 1) {
      for (let x = 0; x < outputSize; x += 1) {
        const target = 4 * (y * outputSize + x);
        for (let dy = 0; dy < factor; dy += 1) {
          for (let dx = 0; dx < factor; dx += 1) {
            const pixel = 4 * ((y * factor + dy) * stride + x * factor + dx);
            for (let c = 0; c < 3; c += 1) output[target + c] += pixels[pixel + c] / (factor * factor);
          }
        }
      }
    }
    return output;
  }

  async function loadTemplate(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('本地参考图片无法读取。'));
      image.src = url;
    });
  }

  function createTemplates(assets, icon = false) {
    const cache = icon ? iconCache : portraitCache;
    if (cache.has(assets)) return cache.get(assets);
    const pending = Promise.all(Object.entries(assets).map(async ([name, source]) => {
      const image = await loadTemplate(source).catch(() => null);
      if (!image) return null;
      const size = icon ? 16 : tileSize;
      const factor = icon ? 3 : 1;
      const dimension = size * factor;
      const target = canvas(dimension, dimension);
      const ctx = target.getContext('2d', { willReadFrequently: true });
      const variants = [];
      for (const zoom of zooms) {
        for (const x of icon ? [0] : translations) {
          for (const y of icon ? [0] : verticalOffsets) {
            ctx.fillStyle = icon ? '#000' : '#fff';
            ctx.fillRect(0, 0, dimension, dimension);
            const rendered = dimension / zoom;
            ctx.drawImage(image, (dimension - rendered) / 2 - rendered * x, (dimension - rendered) / 2 - rendered * y, rendered, rendered);
            variants.push(describe(averagePixels(ctx.getImageData(0, 0, dimension, dimension).data, size, factor), icon ? null : portraitPixels));
          }
        }
      }
      return { name, variants };
    })).then(items => items.filter(Boolean));
    cache.set(assets, pending);
    return pending;
  }

  function tileDescriptor(ctx, source, x, y, size, mask, factor = 1) {
    const dimension = ctx.canvas.width;
    ctx.clearRect(0, 0, dimension, dimension);
    ctx.drawImage(source, x, y, size, size, 0, 0, dimension, dimension);
    return describe(averagePixels(ctx.getImageData(0, 0, dimension, dimension).data, dimension / factor, factor), mask);
  }

  function readGroups(source, cards, icons) {
    if (!icons.length) return new Map();
    const ctx = canvas(48, 48).getContext('2d', { willReadFrequently: true });
    const groups = new Map();
    let last = null;
    let lastRow = 0;
    for (const box of cards) {
      if (groups.has(box.row)) continue;
      const { x, y, scale } = box;
      if (box.column !== 1 || x < 150 * scale) {
        groups.set(box.row, null);
        last = null;
        continue;
      }
      const queries = [-2, 0, 2].flatMap(dx => [-2, 0, 2].map(dy => tileDescriptor(ctx, source, x - (147 - dx) * scale, y + (22 + dy) * scale, 46 * scale, null, 3)));
      const candidates = icons.map(({ name, variants }) => ({ name, score: Math.max(...queries.flatMap(query => variants.map(variant => similarity(query, variant)))) })).sort((a, b) => b.score - a.score);
      const [first, second] = candidates;
      if (first.score >= 0.74 && first.score - (second?.score ?? 0) >= 0.065) last = first.name;
      else if (first.score >= 0.43 || lastRow !== box.row - 1) last = null;
      groups.set(box.row, last);
      lastRow = box.row;
    }
    return groups;
  }

  function rankPortraits(query, references, group) {
    const ranked = references.map(reference => {
      let score = -Infinity;
      const possible = group && reference.cards.some(card => card.bonds?.includes(group));
      const coarse = possible ? reference.variants.length : 27;
      for (let index = 0; index < Math.min(coarse, reference.variants.length); index += 1) score = Math.max(score, similarity(query, reference.variants[index]));
      return { reference, score, possible };
    }).sort((a, b) => b.score - a.score);

    // Refine the leading global candidates at both extreme crop sizes.
    for (const item of ranked.slice(0, 12)) {
      if (item.possible) continue;
      for (const variant of item.reference.variants.slice(27)) item.score = Math.max(item.score, similarity(query, variant));
    }
    return ranked.sort((a, b) => b.score - a.score);
  }

  function readTier(pixels, width, box) {
    const votes = Array(7).fill(0);
    for (let y = 93; y <= 110; y += 1) {
      for (let x = 2; x <= 27; x += 1) {
        const offset = 4 * (Math.round(box.y + y * box.scale) * width + Math.round(box.x + x * box.scale));
        const r = pixels[offset], g = pixels[offset + 1], b = pixels[offset + 2];
        if (r > 145 && b < r * 0.31 && g > r * 0.39 && g < r * 1.1) votes[g < r * 0.70 ? 6 : 5] += 1;
        else if (g > 130 && r < g * 0.55 && b > g * 0.56) {
          if (b >= g * 0.96) votes[4] += 1;
          if (b <= g * 0.89) votes[3] += 1;
        } else if (r > 155 && Math.abs(r - g) < 13 && Math.abs(r - b) < 13) votes[r > 218 ? 2 : 1] += 1;
      }
    }
    const dominant = tiers => {
      const [first, second] = tiers.sort((a, b) => votes[b] - votes[a]);
      return votes[first] >= 45 && votes[first] > votes[second] * 1.55 ? first : null;
    };
    return dominant([3, 4, 5, 6]) ?? dominant([1, 2]);
  }

  function toCandidate(item, group, tier) {
    const cards = item.reference.cards.filter(card => group && card.bonds?.includes(group));
    const relevant = cards.length ? cards : item.reference.cards;
    const card = relevant.find(card => card.tierNum === tier) || relevant[0];
    return { id: card.id, name: card.name, confidence: Math.max(0, Math.min(1, item.score / 1.5)) };
  }

  async function recognize(file, { cards = [], portraits = window.SG_PORTRAITS, icons = window.SG_BOND_ICONS, live = false } = {}) {
    const empty = { matches: [], uncertain: [], scanned: 0, width: 0, height: 0, reason: '' };
    if (!file || !portraits || !cards.length) return { ...empty, reason: '缺少截图或可对照的干员头像。' };
    let image;
    try {
      image = await createImageBitmap(file);
    } catch {
      return { ...empty, reason: '无法读取图片，请选择清晰的 PNG、JPEG 或 WebP 截图。' };
    }
    const { width, height } = image;
    const scale = Math.min(1, 2000 / Math.max(width, height));
    const source = canvas(Math.round(width * scale), Math.round(height * scale));
    const ctx = source.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, source.width, source.height);
    image.close?.();
    const pixels = ctx.getImageData(0, 0, source.width, source.height).data;
    const boxes = locateCards(pixels, source.width, source.height);
    if (boxes.length < (live ? 3 : 1)) return { ...empty, width, height, reason: '未找到可确认的禁用卡片网格。请使用有清晰红色禁用角标、未被遮挡的游戏截图。' };

    const [templates, iconTemplates] = await Promise.all([createTemplates(portraits), icons ? createTemplates(icons, true) : []]);
    const cardNames = new Map();
    for (const card of cards) {
      if (!cardNames.has(card.name)) cardNames.set(card.name, []);
      cardNames.get(card.name).push(card);
    }
    const references = templates.filter(template => cardNames.has(template.name)).map(template => ({ ...template, cards: cardNames.get(template.name) }));
    const groups = readGroups(source, boxes, iconTemplates);
    if (live && ![...groups.values()].some(Boolean)) {
      return { ...empty, width, height, reason: '窗口画面缺少可核对的禁用盟约标记。' };
    }
    const tile = canvas(tileSize, tileSize).getContext('2d', { willReadFrequently: true });
    const preview = canvas(74, 74);
    const previewCtx = preview.getContext('2d');
    const matches = new Map();
    const uncertain = [];
    for (const box of boxes) {
      const { x, y, size, row, column } = box;
      const group = groups.get(row);
      const tier = readTier(pixels, source.width, box);
      const query = tileDescriptor(tile, source, x, y, size, portraitPixels);
      const all = rankPortraits(query, references, group);
      const inGroup = group ? all.filter(item => item.possible) : [];
      const [first, second] = all;
      const [factionFirst, factionSecond] = inGroup;
      const globalMatch = first && first.score >= 1.02 && first.score - (second?.score ?? 0) >= 0.13 && (!group || first.possible);
      const groupMatch = factionFirst && factionFirst.score >= 0.91 && factionFirst.score - (factionSecond?.score ?? 0) >= 0.16 && first.score - factionFirst.score <= 0.09;
      const winner = globalMatch ? first : groupMatch ? factionFirst : null;
      // In a window scan, keep matches without a confirmed alliance or with
      // a conflicting colored tier badge for manual review.
      const consistent = !live || (group && winner?.reference.cards.some(card => card.bonds.includes(group) && (!(tier >= 3) || card.tierNum === tier)));
      if (winner && consistent) {
        const candidate = toCandidate(winner, group, tier);
        const existing = matches.get(candidate.name);
        if (!existing || existing.confidence < candidate.confidence) matches.set(candidate.name, { ...candidate, verified: true });
        continue;
      }

      previewCtx.clearRect(0, 0, 74, 74);
      previewCtx.drawImage(source, x, y, size, size, 0, 0, 74, 74);
      const inTier = tier ? (group ? inGroup : all).filter(item => item.reference.cards.some(card => card.tierNum === tier)) : [];
      const guesses = [...new Set([...inTier.slice(0, 2), ...inGroup.slice(0, 2), ...all.slice(0, 3)])].slice(0, 3).map(item => toCandidate(item, group, tier));
      uncertain.push({ row, column, group, tier, reason: '头像近似或匹配度不足，请人工核对。', candidates: guesses, preview: preview.toDataURL() });
    }
    if ((live && matches.size < 2) || (boxes.length < 3 && !matches.size)) {
      return { ...empty, width, height, reason: '未找到足以核对的禁用卡片，请保留完整列表区域。' };
    }
    return { matches: [...matches.values()], uncertain, scanned: boxes.length, width, height, reason: '' };
  }

  window.SG_BAN_VISION = { recognize };
})();

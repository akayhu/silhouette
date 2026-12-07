/** 貼紙與特效的輔助：搜尋、關鍵字對時、節拍特效、淡入淡出、組合、遮擋檢查、提示音。純資料運算 */
import { captionHeightRatio, type SafeCap, type SafeZone } from './captionSafe.ts';
import type { ScreenEffect, ScreenEffectKind, StickerItem } from './types';

export function searchStickers<T extends { id: string; name: string }>(list: T[], query: string, keywords: Record<string, string[]> = {}): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  return list.filter((s) => s.name.toLowerCase().includes(q) || s.id.includes(q) || (keywords[s.id] ?? []).some((k) => k.toLowerCase().includes(q)));
}

export interface Placement {
  stickerId: string;
  word: string;
  time: number;
}

interface SpokenCaption {
  text: string;
  start: number;
  role?: string;
  words?: { text: string; start: number }[];
}

/** 字幕裡說到關鍵字的時間點。有逐字時間就用那個字的時間，沒有就用句子開頭；同一張貼紙 gap 秒內只放一次 */
export function keywordPlacements(captions: SpokenCaption[], keywords: Record<string, string[]>, gap = 6): Placement[] {
  const out: Placement[] = [];
  for (const c of [...captions].filter((x) => !x.role).sort((a, b) => a.start - b.start)) {
    for (const [stickerId, list] of Object.entries(keywords)) {
      const word = list.find((w) => c.text.includes(w));
      if (!word) continue;
      let time = c.start;
      if (c.words?.length) {
        const index = c.words.map((w) => w.text).join('').indexOf(word);
        let at = 0;
        const hit = index < 0 ? undefined : c.words.find((w) => (at += w.text.length) > index);
        if (hit) time = hit.start;
      }
      if (!out.some((p) => p.stickerId === stickerId && Math.abs(p.time - time) < gap)) out.push({ stickerId, word, time });
    }
  }
  return out.sort((a, b) => a.time - b.time);
}

/** 每 every 拍放一個特效 */
export function beatEffects(beats: number[], every: number, kind: ScreenEffectKind, total: number, id: () => string): StickerItem[] {
  const times = [...new Set(beats.map((t) => Math.round(t * 1000) / 1000))].filter((t) => t >= 0 && t < total - 0.1).sort((a, b) => a - b);
  const picked = times.filter((_, i) => i % Math.max(1, every) === 0);
  return picked.map((start, i) => {
    const next = picked[i + 1] ?? total;
    return { id: id(), stickerId: `fx:${kind}`, effect: { kind, strength: 55, auto: 'beat' as const }, start, end: Math.min(total, start + 0.3, next), x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, animation: 'none' as const };
  });
}

/** 淡入淡出後在 local 秒時的強度 */
export function effectStrength(effect: ScreenEffect, local: number, length: number): number {
  const up = effect.fadeIn ? Math.min(1, Math.max(0, local / effect.fadeIn)) : 1;
  const down = effect.fadeOut ? Math.min(1, Math.max(0, (length - local) / effect.fadeOut)) : 1;
  return effect.strength * Math.min(up, down);
}

// ---------- 我的組合 ----------
export interface Combo {
  id: string;
  name: string;
  /** start 是相對組合開頭的秒數，長度用 end - start */
  items: StickerItem[];
}

export function makeCombo(id: string, name: string, items: StickerItem[]): Combo {
  const base = Math.min(...items.map((s) => s.start));
  return { id, name: name.trim().slice(0, 20) || '我的組合', items: items.map(({ track: _track, ...s }) => ({ ...s, start: s.start - base, end: s.end - base })) };
}

export const applyCombo = (combo: Combo, at: number, id: () => string): StickerItem[] => combo.items.map((s) => ({ ...structuredClone(s), id: id(), start: s.start + at, end: s.end + at }));

export function parseCombos(raw: string | null): Combo[] {
  try {
    const list = JSON.parse(raw ?? '[]') as Combo[];
    if (!Array.isArray(list)) return [];
    const ok = (s: StickerItem) => !!s && typeof s.stickerId === 'string' && [s.start, s.end, s.x, s.y, s.scale].every(Number.isFinite);
    return list.filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string' && Array.isArray(c.items) && c.items.length > 0 && c.items.every(ok)).slice(0, 30);
  } catch {
    return [];
  }
}

// ---------- 遮擋檢查 ----------
export interface StickerIssue {
  id: string;
  reason: 'platform' | 'caption';
  x: number;
  y: number;
}

interface TimedCap extends SafeCap {
  start: number;
  end: number;
}

/** 貼紙蓋到字幕，或落在平台按鈕會擋住的範圍：回傳建議移到的位置。圖形、波形、進度條、追蹤中的不檢查 */
export function checkStickers(stickers: StickerItem[], captions: TimedCap[], zone: SafeZone, W: number, H: number): StickerIssue[] {
  const out: StickerIssue[] = [];
  for (const s of stickers) {
    if (s.effect || s.viz || s.meter || s.shape || s.track) continue;
    const size = Math.min(W, H) * 0.3 * s.scale;
    const halfW = size / 2 / W, halfH = size / 2 / H;
    const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
    const minY = zone.top + halfH, maxY = 1 - zone.bottom - halfH;
    const x = clamp(s.x, zone.left + halfW, 1 - zone.right - halfW);
    let y = clamp(s.y, minY, maxY);
    const outside = Math.abs(x - s.x) > 1e-3 || Math.abs(y - s.y) > 1e-3;
    const boxes = captions
      .filter((c) => !c.role && c.start < s.end && c.end > s.start)
      .map((c) => ({ y: c.style.y, half: captionHeightRatio(c, W, H) / 2 }));
    const covers = (at: number) => boxes.find((b) => Math.abs(at - b.y) < b.half + halfH - 1e-3);
    const hit = covers(s.y);
    const blocked = covers(y);
    if (blocked) {
      const above = blocked.y - blocked.half - halfH;
      y = above >= minY ? above : clamp(blocked.y + blocked.half + halfH, minY, maxY);
    }
    if (outside || hit) out.push({ id: s.id, reason: hit ? 'caption' : 'platform', x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 });
  }
  return out;
}

/** 「啵」：短促、音高往下滑 */
export function popSamples(sampleRate = 24000): Float32Array {
  const n = Math.round(0.14 * sampleRate);
  let phase = 0;
  return Float32Array.from({ length: n }, (_, i) => {
    const t = i / sampleRate;
    phase += (2 * Math.PI * (520 * Math.exp(-t * 14) + 130)) / sampleRate;
    return 0.4 * Math.min(1, i / (sampleRate * 0.004), (n - 1 - i) / (sampleRate * 0.01)) * Math.exp(-t * 18) * Math.sin(phase);
  });
}

/** 圖片放進邊長 size 的方框、保持比例 */
export function fitBox(w: number, h: number, size: number): [number, number] {
  if (!(w > 0 && h > 0)) return [size, size];
  return w >= h ? [size, (size * h) / w] : [(size * w) / h, size];
}

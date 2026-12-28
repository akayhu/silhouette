/** 濾鏡分頁的整理（純計算）：多點取樣推薦、場景分段、整支風格統一、過強檢查與安全強度、我的濾鏡管理 */
import { parseLooks, type Look } from './lookTools.ts';
import type { ClipFilter } from './filters.ts';

const r1 = (n: number) => Math.round(n * 10) / 10;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(n) ? n : a));

/* ---------- 畫面統計 ---------- */
export interface FrameStats { luma: number; warmth: number; sat: number; clipHi: number; clipLo: number }
/** RGBA 像素 → 平均亮度(0–255)、冷暖(r−b)、平均飽和度(0–1)、亮部爆掉比例、暗部死黑比例 */
export function frameStats(data: ArrayLike<number>): FrameStats {
  const n = Math.floor(data.length / 4);
  if (!n) return { luma: 0, warmth: 0, sat: 0, clipHi: 0, clipLo: 0 };
  let luma = 0, warmth = 0, sat = 0, hi = 0, lo = 0;
  for (let i = 0; i < n * 4; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    luma += l; warmth += r - b;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    sat += mx ? (mx - mn) / mx : 0;
    if (l >= 245) hi++;
    if (l <= 10) lo++;
  }
  return { luma: r1(luma / n), warmth: r1(warmth / n), sat: r3(sat / n), clipHi: r3(hi / n), clipLo: r3(lo / n) };
}
export const averageStats = (list: FrameStats[]): FrameStats => {
  if (!list.length) return { luma: 0, warmth: 0, sat: 0, clipHi: 0, clipLo: 0 };
  const m = (k: keyof FrameStats) => list.reduce((a, s) => a + s[k], 0) / list.length;
  return { luma: r1(m('luma')), warmth: r1(m('warmth')), sat: r3(m('sat')), clipHi: r3(m('clipHi')), clipLo: r3(m('clipLo')) };
};

/* ---------- 推薦（可多個時間點） ---------- */
export interface PresetLike { id: string; name: string; params: { temperature?: number } }
const DARK = new Set(['night', 'midnight', 'noir']);
const BRIGHT = new Set(['fresh', 'pastel', 'summer', 'cream']);
export interface Recommendation { id: string; name: string; reason: string }
/** 每個時間點各自打分再平均：整段偏暖、偏暗的程度都納入，不是只看一格 */
export function recommendMulti(samples: Pick<FrameStats, 'luma' | 'warmth'>[], presets: PresetLike[], count = 3): Recommendation[] {
  if (!samples.length) return [];
  const scored = presets.filter((p) => p.id !== 'none').map((p) => {
    const temp = p.params.temperature ?? 0;
    let score = 0, warm = 0, dark = 0, bright = 0;
    for (const s of samples) {
      let one = 0;
      if (temp !== 0 && Math.sign(temp) === Math.sign(s.warmth)) { one += Math.min(Math.abs(temp), 50) / 50; warm += s.warmth > 0 ? 1 : -1; }
      if (s.luma < 95 && DARK.has(p.id)) { one += 1; dark++; }
      if (s.luma > 165 && BRIGHT.has(p.id)) { one += 1; bright++; }
      score += one;
    }
    score /= samples.length;
    const tail = samples.length > 1 ? `（看了 ${samples.length} 個時間點）` : '';
    const reason = (dark ? '畫面偏暗' : bright ? '畫面明亮' : warm > 0 ? '畫面偏暖色調' : warm < 0 ? '畫面偏冷色調' : '') + tail;
    return { id: p.id, name: p.name, score, reason };
  });
  return scored.filter((p) => p.score > 0).sort((a, b) => b.score - a.score).slice(0, count).map(({ id, name, reason }) => ({ id, name, reason }));
}

/* ---------- 依畫面或停頓分段 ---------- */
export interface Sample extends Pick<FrameStats, 'luma' | 'warmth'> { t: number }
export interface Segment { start: number; end: number; samples: Sample[] }
export interface SegmentOpts { mode: 'scene' | 'pause'; minLen?: number; maxSegments?: number; lumaJump?: number; warmJump?: number; pauses?: number[] }
/** 取樣點依時間排好；scene：亮度或冷暖突然變化就切一刀；pause：在給定的停頓時間點（字幕空檔）切。太短的段落併進前一段 */
export function segmentSamples(samples: Sample[], from: number, to: number, o: SegmentOpts): Segment[] {
  const list = [...samples].sort((a, b) => a.t - b.t);
  const minLen = o.minLen ?? 3;
  const cuts: number[] = [];
  if (o.mode === 'pause') cuts.push(...(o.pauses ?? []).filter((t) => t > from && t < to));
  else for (let i = 1; i < list.length; i++) {
    const a = list[i - 1], b = list[i];
    if (Math.abs(b.luma - a.luma) >= (o.lumaJump ?? 45) || Math.abs(b.warmth - a.warmth) >= (o.warmJump ?? 40)) cuts.push((a.t + b.t) / 2);
  }
  const bounds = [from];
  for (const c of cuts.sort((a, b) => a - b)) if (c - bounds[bounds.length - 1] >= minLen && to - c >= minLen) bounds.push(c);
  bounds.push(to);
  let segs = bounds.slice(0, -1).map((s, i) => ({ start: r3(s), end: r3(bounds[i + 1]), samples: list.filter((x) => x.t >= s && x.t < bounds[i + 1] || (i === bounds.length - 2 && x.t === to)) }));
  const max = o.maxSegments ?? 8;
  while (segs.length > max) {
    let k = 0, best = Infinity;
    segs.forEach((s, i) => { if (i < segs.length - 1 && s.end - s.start + (segs[i + 1].end - segs[i + 1].start) < best) { best = s.end - s.start + (segs[i + 1].end - segs[i + 1].start); k = i; } });
    segs = [...segs.slice(0, k), { start: segs[k].start, end: segs[k + 1].end, samples: [...segs[k].samples, ...segs[k + 1].samples] }, ...segs.slice(k + 2)];
  }
  return segs;
}
export interface SegmentPlan { start: number; end: number; preset: string; name: string; reason: string }
/** 每段用那段的取樣平均挑最合適的濾鏡；沒有取樣的段落沿用前一段 */
export function planSegments(segs: Segment[], presets: PresetLike[]): SegmentPlan[] {
  const out: SegmentPlan[] = [];
  for (const s of segs) {
    const avg = averageStats(s.samples.map((x) => ({ ...x, sat: 0, clipHi: 0, clipLo: 0 })));
    const pick = s.samples.length ? recommendMulti([avg], presets, 1)[0] : undefined;
    const prev = out[out.length - 1];
    if (pick) out.push({ start: s.start, end: s.end, preset: pick.id, name: pick.name, reason: pick.reason });
    else if (prev) out.push({ ...prev, start: s.start, end: s.end });
  }
  return out;
}

/* ---------- 整支風格統一 ---------- */
export interface ClipStats { id: string; luma: number; warmth: number }
export interface Match { id: string; brightness: number; temperature: number }
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** 以全部片段的中位數為目標，算每段要加多少亮度（%）與色溫；差很小的不動 */
export function matchPlan(list: ClipStats[]): { plan: Match[]; target: { luma: number; warmth: number } } {
  if (list.length < 2) return { plan: [], target: { luma: list[0]?.luma ?? 0, warmth: list[0]?.warmth ?? 0 } };
  const target = { luma: median(list.map((c) => c.luma)), warmth: median(list.map((c) => c.warmth)) };
  const plan = list.map((c) => {
    const b = c.luma > 1 ? (target.luma / c.luma - 1) * 100 : 0;
    const t = (target.warmth - c.warmth) / 4;
    return { id: c.id, brightness: Math.abs(b) < 4 ? 0 : Math.round(clamp(b, -25, 25)), temperature: Math.abs(t) < 3 ? 0 : Math.round(clamp(t, -20, 20)) };
  });
  return { plan, target };
}
/** 把算出的差額加到片段原本的微調上（不超過滑桿範圍） */
export function applyMatch(f: ClipFilter | undefined, m: Match): { brightness: number; temperature: number } {
  return { brightness: clamp((f?.brightness ?? 0) + m.brightness, -50, 50), temperature: clamp((f?.temperature ?? 0) + m.temperature, -50, 50) };
}

/* ---------- 過強檢查 ---------- */
export type StrengthIssue = 'blown' | 'crushed' | 'oversat';
export const STRENGTH_LABEL: Record<StrengthIssue, string> = { blown: '亮部爆掉', crushed: '暗部死黑', oversat: '顏色太濃' };
/** 套濾鏡後和套之前比：只算「濾鏡造成」的變糟，原本就很暗的夜景不會被怪罪 */
export function strengthIssues(before: FrameStats, after: FrameStats): StrengthIssue[] {
  const out: StrengthIssue[] = [];
  if (after.clipHi - before.clipHi > 0.08 && after.clipHi > 0.12) out.push('blown');
  if (after.clipLo - before.clipLo > 0.12 && after.clipLo > 0.2) out.push('crushed');
  if (after.sat > 0.6 && after.sat - before.sat > 0.12) out.push('oversat');
  return out;
}
/** 二分找最大還沒出問題的強度（0–1）。evalAt 回傳那個強度下的統計；0 以下都有問題就回 0。最多 6 次取樣 */
export function safeIntensity(before: FrameStats, evalAt: (k: number) => FrameStats, from = 1): number {
  if (!strengthIssues(before, evalAt(from)).length) return from;
  let lo = 0, hi = from;
  for (let i = 0; i < 6; i++) {
    const mid = (lo + hi) / 2;
    if (strengthIssues(before, evalAt(mid)).length) hi = mid; else lo = mid;
  }
  return r3(Math.floor(lo * 20) / 20);
}

/* ---------- 我的濾鏡管理 ---------- */
export const renameLook = (looks: Look[], id: string, name: string): Look[] => { const n = name.trim().slice(0, 20); return n ? looks.map((l) => (l.id === id ? { ...l, name: n } : l)) : looks; };
export const overwriteLook = (looks: Look[], id: string, filter: ClipFilter): Look[] => looks.map((l) => { if (l.id !== id) return l; const { intensityEnv: _e, ...rest } = filter; return { ...l, filter: structuredClone(rest) }; });
export const moveLook = (looks: Look[], id: string, folder: string): Look[] => looks.map((l) => { if (l.id !== id) return l; const f = folder.trim().slice(0, 12); const { folder: _o, ...rest } = l; return f ? { ...rest, folder: f } : rest; });
export const lookFolders = (looks: Look[]): string[] => [...new Set(looks.map((l) => l.folder).filter((f): f is string => !!f))];
export const exportLooks = (looks: Look[]): string => JSON.stringify({ app: 'silhouette', kind: 'looks', looks }, null, 1);
/** 匯入：壞資料略過；編號重新產生避免撞到現有的；同名就加「（匯入）」；總數上限 40 */
export function importLooks(raw: string, existing: Look[], newId: () => string): { looks: Look[]; added: number } {
  let list: unknown;
  try { const v = JSON.parse(raw); list = Array.isArray(v) ? v : v?.looks; } catch { return { looks: existing, added: 0 }; }
  const parsed = parseLooks(JSON.stringify(list ?? []));
  const names = new Set(existing.map((l) => l.name));
  const fresh = parsed.slice(0, Math.max(0, 40 - existing.length)).map((l) => { let name = l.name; if (names.has(name)) name = `${name.slice(0, 13)}（匯入）`; names.add(name); return { ...l, id: newId(), name }; });
  return { looks: [...fresh, ...existing], added: fresh.length };
}

/** 自動貼貼紙的整理（純計算）：關鍵字規則與同義詞、挑選與限制、智慧擺放、語氣建議、版面檢查與修正、自動結果清單 */
import { captionHeightRatio, type SafeCap, type SafeZone } from './captionSafe.ts';
import { checkStickers } from './stickerTools.ts';
import type { StickerAnimation, StickerItem } from './types.ts';

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(n) ? n : a));

/* ---------- 規則與同義詞 ---------- */
export interface Rule { id: string; words: string[]; stickerId: string; enabled: boolean }
export const RULES_KEY = 'silhouette.stickerRules';
export const RULES_OFF_KEY = 'silhouette.stickerRulesOff';
export const makeRule = (id: string, wordsText: string, stickerId: string): Rule | null => {
  const words = [...new Set(wordsText.split(/[,，、\s]+/).map((w) => w.trim()).filter((w) => w.length >= 1 && w.length <= 12))].slice(0, 8);
  return words.length && stickerId ? { id, words, stickerId, enabled: true } : null;
};
export function parseRules(raw: string | null): Rule[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    if (!Array.isArray(v)) return [];
    return v.filter((r) => r && typeof r.id === 'string' && typeof r.stickerId === 'string' && Array.isArray(r.words) && r.words.length && r.words.every((w: unknown) => typeof w === 'string')).slice(0, 40).map((r) => ({ id: r.id, stickerId: r.stickerId, words: r.words.slice(0, 8), enabled: r.enabled !== false }));
  } catch { return []; }
}
export const parseOff = (raw: string | null): string[] => { try { const v = JSON.parse(raw ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } };
/** 口語說法：貼紙的關鍵字只要有其中一個，整組都算 */
export const SYNONYM_GROUPS: string[][] = [
  ['好吃', '美味', '超香', '好香', '絕品', '銷魂'],
  ['推薦', '大推', '必買', '安利', '強推'],
  ['免費', '不用錢', '免錢', '0 元', '零元'],
  ['特價', '便宜', '折扣', '優惠', '打折', '破盤'],
  ['哈哈', '笑死', '爆笑', '太好笑', '超好笑', 'XD'],
  ['太驚訝', '嚇到', '太誇張', '沒想到', '不敢相信'],
  ['好喜歡', '愛死', '最愛的', '超愛', '太愛了'],
  ['好睏', '想睡', '熬夜'],
  ['生氣', '氣死', '超火大', '火大'],
  ['新上市', '新推出', '新品', '全新', '首發'],
  ['熱門', '爆紅', '超紅', '爆款'],
  ['限時', '快搶', '手刀', '限量'],
];
export function withSynonyms(map: Record<string, string[]>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [id, words] of Object.entries(map)) {
    const extra = SYNONYM_GROUPS.filter((g) => g.some((w) => words.includes(w))).flat();
    out[id] = [...new Set([...words, ...extra])];
  }
  return out;
}
/** 內建關鍵字（扣掉被關掉的、可選同義詞）加上自訂規則 */
export function buildKeywordMap(builtin: Record<string, string[]>, custom: Rule[], off: string[], synonyms: boolean): Record<string, string[]> {
  const base: Record<string, string[]> = {};
  for (const [id, words] of Object.entries(builtin)) if (!off.includes(id)) base[id] = words;
  const expanded = synonyms ? withSynonyms(base) : base;
  for (const r of custom) if (r.enabled) expanded[r.stickerId] = [...new Set([...(expanded[r.stickerId] ?? []), ...r.words])];
  return expanded;
}

/* ---------- 比對、挑選、限制 ---------- */
export interface CaptionLike extends SafeCap { start: number; end: number; words?: { text: string; start: number }[] }
export interface Match { stickerId: string; word: string; time: number; captionId: string; text: string }
/** 字幕裡說到關鍵字的時間點；同一張貼紙 gap 秒內只留一個 */
export function matchCaptions(captions: CaptionLike[], keywords: Record<string, string[]>, gap = 6): Match[] {
  const out: Match[] = [];
  for (const c of [...captions].filter((x) => !x.role).sort((a, b) => a.start - b.start)) {
    for (const [stickerId, list] of Object.entries(keywords)) {
      const word = [...list].sort((a, b) => b.length - a.length).find((w) => c.text.includes(w));
      if (!word) continue;
      let time = c.start;
      if (c.words?.length) {
        const index = c.words.map((w) => w.text).join('').indexOf(word);
        let at = 0;
        const hit = index < 0 ? undefined : c.words.find((w) => (at += w.text.length) > index);
        if (hit) time = hit.start;
      }
      if (!out.some((p) => p.stickerId === stickerId && Math.abs(p.time - time) < gap)) out.push({ stickerId, word, time: r3(time), captionId: c.id, text: c.text });
    }
  }
  return out.sort((a, b) => a.time - b.time);
}
export interface AutoOpts { size: 'S' | 'M' | 'L'; length: number; anim: StickerAnimation; maxPer: number; maxTotal: number; platform: string }
export const AUTO_SIZES = { S: 0.7, M: 1, L: 1.5 } as const;
export const DEFAULT_AUTO_OPTS: AutoOpts = { size: 'M', length: 3, anim: 'pop', maxPer: 3, maxTotal: 20, platform: 'tiktok' };
/** 套上限制：同一張貼紙最多 maxPer 次、整支最多 maxTotal 張（按時間順序先到先得）；專案裡已有同一張同時間的不重複 */
export function planAuto<T extends { stickerId: string; time: number }>(matches: T[], o: AutoOpts, existing: Pick<StickerItem, 'stickerId' | 'start'>[]): T[] {
  const per: Record<string, number> = {};
  const out: T[] = [];
  for (const m of [...matches].sort((a, b) => a.time - b.time)) {
    if (existing.some((s) => s.stickerId === m.stickerId && Math.abs(s.start - m.time) < 0.1)) continue;
    if (o.maxTotal > 0 && out.length >= o.maxTotal) break;
    if (o.maxPer > 0 && (per[m.stickerId] ?? 0) >= o.maxPer) continue;
    per[m.stickerId] = (per[m.stickerId] ?? 0) + 1;
    out.push(m);
  }
  return out;
}
export const autoOver = (o: AutoOpts, start: number) => ({ start: r3(start), end: r3(start + clamp(o.length, 0.5, 15)), scale: AUTO_SIZES[o.size] ?? 1, animation: o.anim });

/* ---------- 智慧擺放 ---------- */
const SLOTS: [number, number][] = [[0.78, 0.3], [0.22, 0.3], [0.78, 0.5], [0.22, 0.5], [0.5, 0.2], [0.78, 0.15], [0.22, 0.15], [0.5, 0.58], [0.78, 0.7], [0.22, 0.7]];
interface Box { x: number; y: number; hw: number; hh: number }
const hit = (a: Box, b: Box) => Math.abs(a.x - b.x) < a.hw + b.hw && Math.abs(a.y - b.y) < a.hh + b.hh;
/** 每個要放的貼紙挑一個位置：在平台安全區內、不蓋到同時間的字幕與已有貼紙；全擠滿就用第一個候選位置 */
export function smartPositions(times: { time: number; length: number; scale: number }[], existing: StickerItem[], captions: CaptionLike[], zone: SafeZone, W: number, H: number): { x: number; y: number }[] {
  const placed: { box: Box; start: number; end: number }[] = existing.filter((s) => !s.effect && !s.viz && !s.meter && !s.shape).map((s) => {
    const size = Math.min(W, H) * 0.3 * s.scale;
    return { box: { x: s.x, y: s.y, hw: size / 2 / W, hh: size / 2 / H }, start: s.start, end: s.end };
  });
  const out: { x: number; y: number }[] = [];
  for (const t of times) {
    const size = Math.min(W, H) * 0.3 * t.scale;
    const hw = size / 2 / W, hh = size / 2 / H;
    const fit = (x: number, y: number) => ({ x: r3(clamp(x, zone.left + hw, Math.max(zone.left + hw, 1 - zone.right - hw))), y: r3(clamp(y, zone.top + hh, Math.max(zone.top + hh, 1 - zone.bottom - hh))) });
    const capBoxes: Box[] = captions.filter((c) => !c.role && c.start < t.time + t.length && c.end > t.time).map((c) => ({ x: 0.5, y: c.style.y, hw: 0.5, hh: captionHeightRatio(c, W, H) / 2 }));
    const busy = placed.filter((p) => p.start < t.time + t.length && p.end > t.time).map((p) => p.box);
    let pick = fit(...SLOTS[0]);
    for (const [sx, sy] of SLOTS) {
      const p = fit(sx, sy);
      const box = { ...p, hw, hh };
      if (!capBoxes.some((b) => hit(box, b)) && !busy.some((b) => hit(box, b))) { pick = p; break; }
    }
    out.push(pick);
    placed.push({ box: { ...pick, hw, hh }, start: t.time, end: t.time + t.length });
  }
  return out;
}

/* ---------- 語氣建議 ---------- */
export interface Hint { captionId: string; time: number; stickerId: string; reason: string; text: string }
const HINT_RULES: { re: RegExp; id: string; reason: string }[] = [
  { re: /哈哈|笑死|XD|www|笑到/i, id: 'face-laugh', reason: '有笑聲詞' },
  { re: /愛|❤|♥/, id: 'face-love', reason: '提到「愛」' },
  { re: /[!！]/, id: 'face-wow', reason: '有驚嘆號' },
  { re: /[?？]\s*$/, id: 'face-thinking', reason: '句尾是問句' },
  { re: /(…|\.{3})\s*$/, id: 'face-speechless', reason: '句尾是刪節號' },
];
/** 每句字幕最多一個建議；同一張貼紙 gap 秒內只留一個；專案裡 2 秒內已有同一張的略過 */
export function emotionHints(captions: CaptionLike[], existing: Pick<StickerItem, 'stickerId' | 'start'>[], gap = 8): Hint[] {
  const out: Hint[] = [];
  for (const c of [...captions].filter((x) => !x.role).sort((a, b) => a.start - b.start)) {
    const rule = HINT_RULES.find((r) => r.re.test(c.text));
    if (!rule) continue;
    if (out.some((h) => h.stickerId === rule.id && Math.abs(h.time - c.start) < gap)) continue;
    if (existing.some((s) => s.stickerId === rule.id && Math.abs(s.start - c.start) < 2)) continue;
    out.push({ captionId: c.id, time: r3(c.start), stickerId: rule.id, reason: rule.reason, text: c.text });
  }
  return out;
}

/* ---------- 版面檢查 ---------- */
export type IssueKind = 'platform' | 'caption' | 'small' | 'short' | 'overlap' | 'crowd';
export interface LayoutIssue { id: string; kind: IssueKind; label: string; fix?: Partial<Pick<StickerItem, 'x' | 'y' | 'scale' | 'end'>> }
export const ISSUE_LABEL: Record<IssueKind, string> = { platform: '被平台按鈕擋住', caption: '蓋到字幕', small: '太小', short: '出現時間太短', overlap: '蓋到另一張貼紙', crowd: '同時太多張' };
const isPlain = (s: StickerItem) => !s.effect && !s.viz && !s.meter && !s.shape && !s.track;
export function layoutIssues(stickers: StickerItem[], captions: CaptionLike[], zone: SafeZone, W: number, H: number): LayoutIssue[] {
  const out: LayoutIssue[] = [];
  const seen = new Set<string>();
  const add = (i: LayoutIssue) => { const k = `${i.id}:${i.kind}`; if (!seen.has(k)) { seen.add(k); out.push(i); } };
  for (const i of checkStickers(stickers, captions, zone, W, H)) add({ id: i.id, kind: i.reason, label: ISSUE_LABEL[i.reason], fix: { x: i.x, y: i.y } });
  const plain = stickers.filter(isPlain);
  for (const s of plain) {
    if (s.scale < 0.25) add({ id: s.id, kind: 'small', label: ISSUE_LABEL.small, fix: { scale: 0.4 } });
    if (s.end - s.start < 0.8) add({ id: s.id, kind: 'short', label: ISSUE_LABEL.short, fix: { end: r3(s.start + 1.5) } });
  }
  const box = (s: StickerItem): Box => { const size = Math.min(W, H) * 0.3 * s.scale; return { x: s.x, y: s.y, hw: size / 2 / W, hh: size / 2 / H }; };
  const sorted = [...plain].sort((a, b) => a.start - b.start);
  for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length; j++) {
    const a = sorted[i], b = sorted[j];
    if (b.start >= a.end) break;
    if (Math.min(a.end, b.end) - b.start < 0.3) continue;
    const A = box(a), B = box(b);
    const ox = Math.min(A.x + A.hw, B.x + B.hw) - Math.max(A.x - A.hw, B.x - B.hw);
    const oy = Math.min(A.y + A.hh, B.y + B.hh) - Math.max(A.y - A.hh, B.y - B.hh);
    if (ox > 0 && oy > 0 && (ox * oy) / Math.min(4 * A.hw * A.hh, 4 * B.hw * B.hh) > 0.4) add({ id: b.id, kind: 'overlap', label: ISSUE_LABEL.overlap });
  }
  // 同時出現第 4 張的那一張標一次，不要整群都標
  sorted.forEach((s, i) => { if (sorted.slice(0, i + 1).filter((o) => o.end > s.start).length === 4) add({ id: s.id, kind: 'crowd', label: ISSUE_LABEL.crowd }); });
  return out;
}
export function fixLayout(stickers: StickerItem[], issues: LayoutIssue[], kinds?: IssueKind[]): { stickers: StickerItem[]; fixed: number } {
  const by = new Map<string, Partial<StickerItem>>();
  for (const i of issues) if (i.fix && (!kinds || kinds.includes(i.kind))) by.set(i.id, { ...(by.get(i.id) ?? {}), ...i.fix });
  let fixed = 0;
  const next = stickers.map((s) => { const f = by.get(s.id); if (!f) return s; fixed++; return { ...s, ...f }; });
  return { stickers: fixed ? next : stickers, fixed };
}

/* ---------- 自動結果清單 ---------- */
export const autoList = (stickers: StickerItem[]): StickerItem[] => stickers.filter((s) => !!s.auto).sort((a, b) => a.start - b.start);
export function replaceAuto(stickers: StickerItem[], ids: Set<string>, stickerId: string): { stickers: StickerItem[]; changed: number } {
  let changed = 0;
  const next = stickers.map((s) => {
    if (!s.auto || !ids.has(s.id) || s.stickerId === stickerId || s.effect || s.shape) return s;
    changed++;
    const { mediaId: _m, ...rest } = s;
    return { ...rest, stickerId };
  });
  return { stickers: changed ? next : stickers, changed };
}
export function removeAuto(stickers: StickerItem[], ids: Set<string>): { stickers: StickerItem[]; removed: number } {
  const next = stickers.filter((s) => !(s.auto && ids.has(s.id)));
  return { stickers: next.length === stickers.length ? stickers : next, removed: stickers.length - next.length };
}

import { uid } from './format';
import { freeOverlayLane, isLocked, layoutMain, mainDuration } from './timeline';
import type { MediaItem, OverlayClip, ProjectData } from './types';

/**
 * 自動 B-roll：口播講話時，把還沒用到的空鏡（其他影片／圖片）全螢幕蓋在畫面上，聲音不中斷。
 * 空鏡放在疊加軌、靜音，主軌的口白照常播放。純規則式，不呼叫任何 AI API。
 */

const HEAD = 2.5; // 開場先看到人，不蓋
const TAIL = 1.5; // 結尾留給主畫面
const LEN = 3; // 每段空鏡秒數
const GAP = 4; // 兩段空鏡之間至少隔幾秒
const MERGE = 0.8; // 字幕間隔小於這個秒數視為同一段連續說話

export const BROLL_TRANSFORM = { x: 0, y: 0, scale: 1, rotation: 0, fit: 'cover' as const };

/** 還沒用到的影片／圖片素材（不在主軌、也不是使用者自己疊的疊加），可以當空鏡 */
export function brollCandidates(d: Pick<ProjectData, 'media' | 'clips' | 'overlays'>): MediaItem[] {
  const used = new Set([...d.clips.map((c) => c.mediaId), ...d.overlays.filter((o) => o.role !== 'broll').map((o) => o.mediaId)]);
  return d.media.filter((m) => (m.kind === 'video' || m.kind === 'image') && !m.sticker && !used.has(m.id) && (m.kind === 'image' || m.duration >= 1));
}

/** 連續說話的時段：依字幕合併，沒有字幕就視為整支都在說話 */
function speechSpans(d: ProjectData, total: number): [number, number][] {
  const lines = d.captions.filter((c) => !c.role).sort((a, b) => a.start - b.start);
  if (!lines.length) return [[0, total]];
  const spans: [number, number][] = [];
  for (const c of lines) {
    const last = spans[spans.length - 1];
    if (last && c.start - last[1] < MERGE) last[1] = Math.max(last[1], c.end);
    else spans.push([c.start, c.end]);
  }
  return spans;
}

export interface BrollResult {
  data: ProjectData;
  placed: number;
}

export type BrollDensity = 'few' | 'normal' | 'many';
/** gap：兩段之間至少隔幾秒；every：平均每幾秒最多一段 */
const DENSITY: Record<BrollDensity, { gap: number; every: number }> = {
  few: { gap: 8, every: 14 },
  normal: { gap: GAP, every: 8 },
  many: { gap: 2, every: 5 },
};

/** 檔名裡拿來比對字幕的詞：中文取連續兩字、英文取三個字母以上的單字；相機自動命名的字樣不算 */
export function nameKeywords(name: string): string[] {
  const base = name.replace(/\.[a-z0-9]{2,4}$/i, '').toLowerCase();
  const latin = (base.match(/[a-z]{3,}/g) ?? []).filter((w) => !/^(img|mov|vid|dsc|video|photo|image|screen|shot|copy|final|clip)$/.test(w));
  const han = (base.match(/\p{Script=Han}{2,}/gu) ?? []).flatMap((run) => {
    const chars = [...run];
    return chars.slice(1).map((ch, i) => chars[i] + ch);
  });
  return [...new Set([...latin, ...han.filter((w) => !/^(影片|圖片|照片|素材|空鏡|螢幕|錄製|副本)$/.test(w))])];
}

export function planBroll(input: ProjectData, opts: { max?: number; len?: number; density?: BrollDensity } = {}): BrollResult {
  // 重新套用：先拿掉上一次自動加的空鏡
  const d: ProjectData = { ...input, overlays: input.overlays.filter((o) => o.role !== 'broll') };
  const unchanged = { data: input, placed: 0 };
  if (isLocked(d, 'overlay')) return unchanged;
  const pool = brollCandidates(d);
  const total = mainDuration(d.clips);
  if (!pool.length || total < HEAD + TAIL + 1) return unchanged;

  const media = new Map(d.media.map((m) => [m.id, m]));
  const placedClips = layoutMain(d.clips);
  // 只蓋在口播（影片）畫面上，主軌是圖片的地方本來就有畫面，不蓋
  const onTalkingHead = (a: number, b: number) =>
    placedClips.filter((c) => c.start < b && c.end > a).every((c) => media.get(c.mediaId)?.kind === 'video');

  const { gap, every } = DENSITY[opts.density ?? 'normal'];
  const want = opts.len ?? LEN;
  const max = opts.max ?? Math.max(1, Math.floor(total / every));
  const added: OverlayClip[] = [];
  const used = new Map<string, number>();
  const lengthOf = (m: MediaItem) => Math.min(want, m.kind === 'video' ? m.duration : want);
  const add = (m: MediaItem, t: number) => {
    const len = lengthOf(m);
    used.set(m.id, (used.get(m.id) ?? 0) + 1);
    added.push({
      id: uid(),
      mediaId: m.id,
      start: t,
      in: 0,
      out: len,
      speed: 1,
      volume: 0,
      lane: freeOverlayLane([...d.overlays, ...added], t, t + len),
      opacity: 1,
      transform: { ...BROLL_TRANSFORM },
      role: 'broll',
    });
  };
  /** 和已經放好的空鏡太近就回傳那一段 */
  const clash = (t: number, len: number) => added.find((o) => t < o.start + o.out + gap && o.start < t + len + gap);

  // 1. 字幕提到素材檔名的地方，先放那個素材
  const keywords = pool.map((m) => ({ m, words: nameKeywords(m.name) }));
  for (const c of d.captions.filter((x) => !x.role).sort((a, b) => a.start - b.start)) {
    if (added.length >= max) break;
    const text = c.text.toLowerCase();
    const hit = keywords
      .filter((k) => k.words.some((w) => text.includes(w)))
      .sort((a, b) => (used.get(a.m.id) ?? 0) - (used.get(b.m.id) ?? 0))[0];
    if (!hit) continue;
    const t = Math.max(c.start, HEAD);
    const len = lengthOf(hit.m);
    if (t >= c.end || t + len > total - TAIL || clash(t, len) || !onTalkingHead(t, t + len)) continue;
    add(hit.m, t);
  }

  // 2. 其餘講話的地方依序補上，用得最少的素材優先
  const nextMedia = () => pool.reduce((best, m) => ((used.get(m.id) ?? 0) < (used.get(best.id) ?? 0) ? m : best), pool[0]);
  for (const [a, b] of speechSpans(d, total)) {
    let t = Math.max(a + 0.5, HEAD);
    while (added.length < max) {
      const m = nextMedia();
      const len = lengthOf(m);
      if (t + len > Math.min(b + 0.5, total - TAIL)) break;
      const near = clash(t, len);
      if (near) {
        t = near.start + near.out + gap;
        continue;
      }
      if (!onTalkingHead(t, t + len)) {
        t += 0.5;
        continue;
      }
      add(m, t);
      t += len + gap;
    }
  }
  added.sort((a, b) => a.start - b.start);
  if (!added.length) return unchanged;
  return { data: { ...d, overlays: [...d.overlays, ...added] }, placed: added.length };
}

/**
 * 曲線變速：把一段影片依素材時間切成幾小段，各用不同倍速。是階梯式的近似，不是連續曲線，
 * 好處是預覽、匯出、聲音、轉場全部沿用原本的機制。
 */
import { uid } from './format';
import { clipLength, isLocked, layoutMain, strip, trackOf } from './timeline';
import { clampFactor } from './curveMath';
import type { ProjectData, VideoClip } from './types';

export { clampFactor, curveFactors, factorToUnit, MAX_FACTOR, MIN_FACTOR, unitToFactor } from './curveMath';

export const SPEED_CURVES = [
  { id: 'accelerate', label: '先慢後快', factors: [0.5, 0.6, 0.75, 0.9, 1.1, 1.4, 1.7, 2] },
  { id: 'decelerate', label: '先快後慢', factors: [2, 1.7, 1.4, 1.1, 0.9, 0.75, 0.6, 0.5] },
  { id: 'highlight', label: '中間慢動作', factors: [1.8, 1.4, 0.8, 0.5, 0.5, 0.8, 1.4, 1.8] },
  { id: 'rush', label: '中間快轉', factors: [0.8, 1.1, 1.8, 2.5, 2.5, 1.8, 1.1, 0.8] },
] as const;

/** 每小段至少這麼長（素材秒數），太短的片段做不出變化 */
const MIN_PIECE = 0.2;
export const canCurve = (c: VideoClip) => c.out - c.in >= MIN_PIECE * 8;

/** 把原本時間軸上的片段換成新的幾段，片段內的字幕等照素材位置跟著移動，之後的整體順延 */
function replace(d: ProjectData, from: number, count: number, pieces: VideoClip[]): ProjectData {
  const placed = layoutMain(d.clips);
  const old = placed.slice(from, from + count);
  const clips = [...d.clips];
  clips.splice(from, count, ...pieces);
  const fresh = layoutMain(clips).slice(from, from + pieces.length);
  const start = old[0].start;
  const oldEnd = old[old.length - 1].end;
  const newEnd = fresh[fresh.length - 1].end;
  // 時間軸時間 → 素材時間 → 新的時間軸時間
  const move = (t: number) => {
    if (t <= start) return t;
    if (t >= oldEnd) return t + (newEnd - oldEnd);
    const a = [...old].reverse().find((c) => t >= c.start)!;
    const source = a.in + (t - a.start) * a.speed;
    const b = fresh.find((c) => source < c.out) ?? fresh[fresh.length - 1];
    return b.start + (source - b.in) / b.speed;
  };
  const locked = (type: 'audio' | 'caption', id: string) => isLocked(d, trackOf({ type, id }, d));
  return {
    ...d,
    clips,
    captions: d.captions.map((c) =>
      locked('caption', c.id) ? c : { ...c, start: move(c.start), end: move(c.end), words: c.words?.map((w) => ({ ...w, start: move(w.start), end: move(w.end) })) },
    ),
    audio: d.audio.map((a) => (locked('audio', a.id) ? a : { ...a, start: move(a.start) })),
    stickers: isLocked(d, 'sticker') ? d.stickers : d.stickers.map((s) => ({ ...s, start: move(s.start), end: move(s.end) })),
    overlays: isLocked(d, 'overlay') ? d.overlays : d.overlays.map((o) => ({ ...o, start: move(o.start) })),
  };
}

/** 還原成套用曲線前的單一片段（同一組、相鄰的小段合併） */
export function removeCurve(d: ProjectData, clipId: string): { data: ProjectData; id: string } {
  const index = d.clips.findIndex((c) => c.id === clipId);
  const curve = d.clips[index]?.curve;
  if (!curve || isLocked(d, 'main')) return { data: d, id: clipId };
  let from = index;
  while (from > 0 && d.clips[from - 1].curve?.id === curve.id) from--;
  let to = index;
  while (to + 1 < d.clips.length && d.clips[to + 1].curve?.id === curve.id) to++;
  const group = d.clips.slice(from, to + 1);
  const { curve: _, ...first } = group[0];
  const merged: VideoClip = { ...first, in: Math.min(...group.map((c) => c.in)), out: Math.max(...group.map((c) => c.out)), speed: curve.speed };
  return { data: replace(d, from, group.length, [merged]), id: merged.id };
}

/** preset 是預設曲線的名稱；傳一串倍數（每小段一個，8 個）就是自己畫的曲線 */
export function applyCurve(d: ProjectData, clipId: string, preset: (typeof SPEED_CURVES)[number]['id'] | number[]): { data: ProjectData; id: string } {
  const base = removeCurve(d, clipId);
  const index = base.data.clips.findIndex((c) => c.id === base.id);
  const clip = base.data.clips[index];
  const custom = Array.isArray(preset) ? preset : null;
  const curve = custom ? { factors: Array.from({ length: 8 }, (_, i) => clampFactor(custom[i] ?? 1)) } : SPEED_CURVES.find((c) => c.id === preset)!;
  if (!clip || !canCurve(clip) || isLocked(d, 'main')) return { data: d, id: clipId };
  const group = uid();
  const step = (clip.out - clip.in) / curve.factors.length;
  const placed = layoutMain(base.data.clips)[index];
  const pieces: VideoClip[] = curve.factors.map((factor, i) => ({
    ...strip(placed),
    id: i === 0 ? clip.id : uid(),
    in: clip.in + i * step,
    out: i === curve.factors.length - 1 ? clip.out : clip.in + (i + 1) * step,
    speed: clip.speed * factor,
    transition: i === 0 ? clip.transition : undefined,
    curve: { id: group, speed: clip.speed, preset: custom ? 'custom' : (preset as string) },
  }));
  return { data: replace(base.data, index, 1, pieces), id: clip.id };
}

export const curveLength = (clips: VideoClip[]) => clips.reduce((n, c) => n + clipLength(c), 0);

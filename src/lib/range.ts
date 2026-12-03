/**
 * 入點／出點範圍：在時間軸標出一段時間，可以只循環播放、只匯出，或一鍵剪掉這一段。
 * 範圍只存在這次編輯（不寫進專案）。
 */
import { clipLength, layoutMain, overlayEnd, rippleRemove, totalDuration } from './timeline.ts';
import type { ProjectData } from './types';

export interface TimeRange {
  start: number;
  end: number;
}

export const MIN_RANGE = 0.2;

/** 整理成「前小後大、在影片長度之內、至少 0.2 秒」；整理後不成立回傳 null */
export function normalizeRange(a: number, b: number, duration: number): TimeRange | null {
  const start = Math.max(0, Math.min(a, b));
  const end = Math.min(duration, Math.max(a, b));
  return end - start >= MIN_RANGE ? { start, end } : null;
}

export const rangeLength = (r: TimeRange | null) => (r ? r.end - r.start : 0);

/** 剪掉範圍內的這一段，後面的內容往前補 */
export function removeRange(d: ProjectData, r: TimeRange): ProjectData {
  return rippleRemove(d, [[r.start, r.end]]);
}

const EPS = 1e-6;

/**
 * 只留下範圍內的內容，並把時間平移到從 0 開始（匯出用，不改到專案本身）。
 * 跨過範圍邊界的音訊、疊加會裁到範圍內，字幕和貼紙裁到範圍內；範圍外的整個丟掉。
 */
export function trimToRange(d: ProjectData, r: TimeRange): ProjectData {
  const big = Math.max(d.duration, r.end) + 1;
  const base = rippleRemove(d, [[0, r.start], [r.end, big]]);

  const audio = d.audio.flatMap((a) => {
    const speed = a.speed ?? 1;
    const s = Math.max(a.start, r.start);
    const e = Math.min(a.start + clipLength(a), r.end);
    if (e - s < 0.05) return [];
    const inPoint = a.in + (s - a.start) * speed;
    return [{
      ...a,
      start: s - r.start,
      in: inPoint,
      out: inPoint + (e - s) * speed,
      fadeIn: s <= a.start + EPS ? a.fadeIn : 0,
      fadeOut: e >= a.start + clipLength(a) - EPS ? a.fadeOut : 0,
    }];
  });

  const overlays = (d.overlays ?? []).flatMap((o) => {
    const s = Math.max(o.start, r.start);
    const e = Math.min(overlayEnd(o), r.end);
    if (e - s < 0.05) return [];
    const inPoint = o.in + (s - o.start) * o.speed;
    return [{ ...o, start: s - r.start, in: inPoint, out: inPoint + (e - s) * o.speed }];
  });

  const clampSpan = <T extends { start: number; end: number; words?: { start: number; end: number }[] }>(x: T): T[] => {
    const s = Math.max(x.start, r.start);
    const e = Math.min(x.end, r.end);
    if (e - s < 0.05) return [];
    const shift = (t: number) => Math.min(r.end, Math.max(r.start, t)) - r.start;
    return [{ ...x, start: s - r.start, end: e - r.start, ...(x.words ? { words: x.words.filter((w) => w.end > r.start && w.start < r.end).map((w) => ({ ...w, start: shift(w.start), end: shift(w.end) })) } : {}) }];
  };

  const out: ProjectData = {
    ...base,
    audio,
    overlays,
    captions: d.captions.flatMap(clampSpan),
    stickers: (d.stickers ?? []).flatMap((x) =>
      clampSpan(x).map((c) => {
        // 追蹤的時間是相對貼紙開始，開始被裁掉一段時，追蹤的時間也要跟著往前移
        const cut = Math.max(0, r.start - x.start);
        return x.track && cut > 0 ? { ...c, track: { ...x.track, points: x.track.points.map((p) => ({ ...p, t: p.t - cut })), ...(x.track.lostAt !== undefined ? { lostAt: x.track.lostAt - cut } : {}) } } : c;
      }),
    ),
    markers: d.markers.filter((m) => m.time >= r.start && m.time <= r.end).map((m) => ({ ...m, time: m.time - r.start })),
  };
  return { ...out, duration: totalDuration(out) };
}

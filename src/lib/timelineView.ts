/** 時間軸檢視用的純函式：縮放、音訊軌高度、標記導覽、縮圖導覽列、記住偏好 */

export const MIN_ZOOM = 8;
export const MAX_ZOOM = 400;
export const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/** 滾輪縮放以游標位置為中心：算出縮放後該捲到哪裡，游標下的時間點不會漂走 */
export function anchoredScroll(scrollLeft: number, cursorX: number, oldZoom: number, newZoom: number, pad: number): number {
  const t = (scrollLeft + cursorX - pad) / oldZoom;
  return Math.max(0, pad + t * newZoom - cursorX);
}

/** 讓某個長度（秒）剛好填滿可視寬度的縮放值 */
export function zoomForSpan(viewWidth: number, seconds: number, pad: number): number {
  return clampZoom((viewWidth - pad * 2 - 24) / Math.max(0.5, seconds));
}

export const ZOOM_PRESETS = [
  { id: '10s', label: '10 秒', seconds: 10 },
  { id: '1m', label: '1 分鐘', seconds: 60 },
] as const;

// ---------- 音訊軌高度 ----------
export type TrackSize = 'small' | 'normal' | 'large';
export const TRACK_SIZES: { id: TrackSize; label: string; lane: number }[] = [
  { id: 'small', label: '小', lane: 28 },
  { id: 'normal', label: '中', lane: 40 },
  { id: 'large', label: '大', lane: 64 },
];
export const laneHeight = (s: TrackSize) => TRACK_SIZES.find((t) => t.id === s)?.lane ?? 40;
/** 音訊片段方塊的高度（比整列矮 6 像素，上下各留空） */
export const blockHeight = (lane: number) => lane - 6;

// ---------- 標記導覽 ----------
interface M { id: string; time: number }
const EPS = 0.05;
/** 播放頭前一個／後一個標記；沒有就回傳 null */
export function neighborMarker<T extends M>(markers: T[], time: number, dir: 'prev' | 'next'): T | null {
  const sorted = [...markers].sort((a, b) => a.time - b.time);
  if (dir === 'next') return sorted.find((m) => m.time > time + EPS) ?? null;
  return [...sorted].reverse().find((m) => m.time < time - EPS) ?? null;
}

// ---------- 縮圖導覽列 ----------
/** 目前看到的範圍在整條時間軸裡的位置（0–1） */
export function viewportFrac(scrollLeft: number, clientWidth: number, totalWidth: number): { left: number; width: number } {
  const total = Math.max(1, totalWidth);
  const left = Math.min(1, Math.max(0, scrollLeft / total));
  const width = Math.min(1 - left, Math.max(0.02, clientWidth / total));
  return { left, width };
}
/** 點／拖導覽列的某個位置（0–1），要把可視範圍的中心移到那裡時的 scrollLeft */
export function scrollForFrac(frac: number, clientWidth: number, totalWidth: number): number {
  return Math.min(Math.max(0, totalWidth - clientWidth), Math.max(0, frac * totalWidth - clientWidth / 2));
}

// ---------- 記住偏好 ----------
export interface TimelinePrefs { zoom: number; size: TrackSize; collapsed: string[] }
export const PREFS_KEY = 'pianke:timeline-view';
export const DEFAULT_PREFS: TimelinePrefs = { zoom: 60, size: 'normal', collapsed: [] };

export function parsePrefs(raw: string | null): TimelinePrefs {
  if (!raw) return DEFAULT_PREFS;
  try {
    const v = JSON.parse(raw) as Partial<TimelinePrefs>;
    return {
      zoom: typeof v.zoom === 'number' && Number.isFinite(v.zoom) ? clampZoom(v.zoom) : DEFAULT_PREFS.zoom,
      size: TRACK_SIZES.some((t) => t.id === v.size) ? (v.size as TrackSize) : 'normal',
      collapsed: Array.isArray(v.collapsed) ? v.collapsed.filter((x): x is string => typeof x === 'string') : [],
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

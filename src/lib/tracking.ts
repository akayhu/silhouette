/**
 * 物體追蹤：讓貼紙或圖形跟著畫面裡的一個物體移動。
 * 做法是樣板比對：取物體那一小塊畫面當樣板，在下一格附近找最像的位置（灰階、絕對差總和），
 * 一格一格往後（和往前）找，全部在這台電腦的瀏覽器裡算，影片不會傳出去。
 */

export interface TrackPoint {
  /** 相對貼紙開始時間的秒數 */
  t: number;
  /** 畫布上的位置（0～1） */
  x: number;
  y: number;
}

export interface Track {
  /** 追蹤起點（播放頭那一刻）的畫布位置；貼紙目前位置和它的差就是使用者微調的偏移 */
  origin: { x: number; y: number };
  points: TrackPoint[];
  /** 物體跟丟的時間（相對貼紙開始）；沒有跟丟就沒有這個欄位 */
  lostAt?: number;
}

export const MAX_TRACK_POINTS = 2000;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** 整理（專案檔或舊資料）：格式不對就丟掉，點依時間排序、位置收斂到 0～1 */
export function normalizeTrack(raw: unknown): Track | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const t = raw as Partial<Track>;
  if (!t.origin || !finite(t.origin.x) || !finite(t.origin.y) || !Array.isArray(t.points)) return undefined;
  const points = t.points
    .filter((p): p is TrackPoint => !!p && finite(p.t) && finite(p.x) && finite(p.y))
    .map((p) => ({ t: p.t, x: clamp01(p.x), y: clamp01(p.y) }))
    .sort((a, b) => a.t - b.t)
    .slice(0, MAX_TRACK_POINTS);
  if (points.length < 2) return undefined;
  return { origin: { x: clamp01(t.origin.x), y: clamp01(t.origin.y) }, points, ...(finite(t.lostAt) ? { lostAt: t.lostAt } : {}) };
}

/** 貼紙放了 local 秒（相對開始）時，物體在畫布上的位置；超出追蹤範圍就停在最近的那個點 */
export function trackedAt(track: Track | undefined, local: number): { x: number; y: number } | null {
  const pts = track?.points;
  if (!pts || pts.length < 2) return null;
  if (local <= pts[0].t) return { x: pts[0].x, y: pts[0].y };
  const last = pts[pts.length - 1];
  if (local >= last.t) return { x: last.x, y: last.y };
  let lo = 0;
  let hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].t <= local) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  const k = (local - a.t) / (b.t - a.t || 1);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

// ---------- 畫面座標和畫布座標互換 ----------

/** 影片在畫布上怎麼擺：中心、大小（已含縮放）、旋轉、翻轉、裁切 */
export interface Placement {
  cx: number;
  cy: number;
  dw: number;
  dh: number;
  rotation: number;
  flipX?: boolean;
  flipY?: boolean;
  /** 裁掉的比例（左、上、右、下） */
  crop?: { l: number; t: number; r: number; b: number };
}

/** 畫布上的點（像素）→ 原始畫面上的位置（0～1） */
export function canvasToSource(p: Placement, px: number, py: number): { u: number; v: number } {
  const rad = (-p.rotation * Math.PI) / 180;
  const dx = px - p.cx;
  const dy = py - p.cy;
  const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
  const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
  let u = rx / p.dw + 0.5;
  let v = ry / p.dh + 0.5;
  if (p.flipX) u = 1 - u;
  if (p.flipY) v = 1 - v;
  const c = p.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  return { u: c.l + u * (1 - c.l - c.r), v: c.t + v * (1 - c.t - c.b) };
}

/** 原始畫面上的位置（0～1）→ 畫布上的點（像素） */
export function sourceToCanvas(p: Placement, u: number, v: number): { x: number; y: number } {
  const c = p.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  let nu = (u - c.l) / (1 - c.l - c.r || 1);
  let nv = (v - c.t) / (1 - c.t - c.b || 1);
  if (p.flipX) nu = 1 - nu;
  if (p.flipY) nv = 1 - nv;
  const rx = (nu - 0.5) * p.dw;
  const ry = (nv - 0.5) * p.dh;
  const rad = (p.rotation * Math.PI) / 180;
  return { x: p.cx + rx * Math.cos(rad) - ry * Math.sin(rad), y: p.cy + rx * Math.sin(rad) + ry * Math.cos(rad) };
}

// ---------- 樣板比對 ----------

export interface MatchOptions {
  /** 樣板半邊長（像素） */
  half: number;
  /** 每一格最多往旁邊找幾個像素 */
  radius: number;
  /** 平均每個畫素差多少（0～1）以上就算跟丟 */
  lostScore?: number;
}

export interface MatchResult {
  /** 每一格物體中心在畫面上的位置（像素，小數）；第 0 格就是起點 */
  positions: { x: number; y: number }[];
  /** 每一格的比對分數（0＝完全一樣，1＝完全不同） */
  scores: number[];
  /** 從第幾格開始跟丟（之後的位置都停在最後一個好位置）；沒跟丟就是 null */
  lostAt: number | null;
}

/**
 * 在連續的灰階畫面裡追蹤一個物體。frames[0] 是起點畫面，start 是物體中心（像素）。
 * 樣板會慢慢跟著物體更新（吸收光線和角度的小變化），所以長距離也不太會飄掉。
 */
export function matchTemplate(frames: Uint8Array[], w: number, h: number, start: { x: number; y: number }, opt: MatchOptions): MatchResult {
  const { half, radius } = opt;
  const lostScore = opt.lostScore ?? 0.22;
  const size = half * 2 + 1;
  const area = size * size;
  const clampX = (x: number) => Math.min(w - 1 - half, Math.max(half, x));
  const clampY = (y: number) => Math.min(h - 1 - half, Math.max(half, y));
  const cut = (frame: Uint8Array, cx: number, cy: number, into: Float32Array) => {
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) into[j * size + i] = frame[(cy - half + j) * w + (cx - half + i)];
  };
  const tmpl = new Float32Array(area);
  let px = clampX(Math.round(start.x));
  let py = clampY(Math.round(start.y));
  cut(frames[0], px, py, tmpl);
  const positions = [{ x: px, y: py }];
  const scores = [0];
  let lostAt: number | null = null;
  const patch = new Float32Array(area);
  for (let f = 1; f < frames.length; f++) {
    if (lostAt !== null) {
      positions.push({ ...positions[positions.length - 1] });
      scores.push(1);
      continue;
    }
    const frame = frames[f];
    let best = Infinity;
    let bx = px;
    let by = py;
    for (let cy = clampY(py - radius); cy <= clampY(py + radius); cy++) {
      for (let cx = clampX(px - radius); cx <= clampX(px + radius); cx++) {
        let sad = 0;
        for (let j = 0; j < size && sad < best; j++) {
          const row = (cy - half + j) * w + (cx - half);
          const trow = j * size;
          for (let i = 0; i < size; i++) sad += Math.abs(frame[row + i] - tmpl[trow + i]);
        }
        if (sad < best) {
          best = sad;
          bx = cx;
          by = cy;
        }
      }
    }
    const score = best / (area * 255);
    if (score > lostScore) {
      lostAt = f;
      positions.push({ x: px, y: py });
      scores.push(score);
      continue;
    }
    px = bx;
    py = by;
    cut(frame, px, py, patch);
    for (let i = 0; i < area; i++) tmpl[i] = tmpl[i] * 0.85 + patch[i] * 0.15;
    positions.push({ x: px, y: py });
    scores.push(score);
  }
  return { positions, scores, lostAt };
}

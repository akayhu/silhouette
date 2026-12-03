/** 場景偵測：從一連串「這一格和上一格差多少」的數字，找出畫面真的換了的地方 */

export interface SceneOptions {
  /** 靈敏度 0~1，越高切得越細 */
  sensitivity: number;
  /** 兩個切點至少隔幾秒 */
  minGap: number;
}

export const DEFAULT_SCENE: SceneOptions = { sensitivity: 0.5, minGap: 1.5 };

/**
 * diffs[i]：第 i 格和前一格的差異（0~1），times[i]：第 i 格的秒數。
 * 切點要同時是「附近最大」、並且明顯高於平常的變動。回傳切點的秒數（由小到大）。
 */
export function pickCuts(diffs: number[], times: number[], opts: SceneOptions = DEFAULT_SCENE): number[] {
  const n = Math.min(diffs.length, times.length);
  if (n < 3) return [];
  // 用中位數與 MAD（比平均與標準差不容易被切點本身拉高門檻）
  const body = diffs.slice(1, n);
  const median = (v: number[]) => [...v].sort((x, y) => x - y)[Math.floor(v.length / 2)];
  const mid = median(body);
  const mad = Math.max(0.005, median(body.map((v) => Math.abs(v - mid))));
  const s = Math.min(1, Math.max(0, opts.sensitivity));
  // 靈敏度越高，門檻越低；另外設一個絕對下限，避免整支影片都很平靜時把雜訊當切點
  const k = 6 - s * 4.5;
  const floor = 0.04 + (1 - s) * 0.08;
  const threshold = Math.max(floor, mid + k * mad * 1.4826);
  const cuts: number[] = [];
  for (let i = 1; i < n; i++) {
    if (diffs[i] < threshold) continue;
    if (diffs[i] < (diffs[i - 1] ?? 0) || diffs[i] < (diffs[i + 1] ?? 0)) continue;
    const t = times[i];
    if (cuts.length && t - cuts[cuts.length - 1] < opts.minGap) {
      continue;
    }
    cuts.push(t);
  }
  return cuts;
}

/** 把切點變成片段的 [起, 迄]，太短的尾巴併進前一段 */
export function segmentsFrom(cuts: number[], duration: number, minLen = 0.5): { in: number; out: number }[] {
  const pts = [0, ...cuts.filter((t) => t > minLen && t < duration - minLen), duration];
  const out: { in: number; out: number }[] = [];
  for (let i = 0; i < pts.length - 1; i++) out.push({ in: pts[i], out: pts[i + 1] });
  return out;
}

/** 兩格縮小灰階畫面的平均差異（0~1） */
export function frameDiff(a: Uint8ClampedArray | number[], b: Uint8ClampedArray | number[]): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  let s = 0;
  for (let i = 0; i < n; i++) s += Math.abs(a[i] - b[i]);
  return s / n / 255;
}

export interface SceneClip {
  id: string;
  /** 來源素材 */
  of: string;
  in: number;
  out: number;
  thumb?: string;
}

export const MAX_SCENES = 60;

/** 專案檔來的場景片段：來源素材要存在、時間範圍要合理 */
export function cleanScenes(raw: unknown, mediaIds: Set<string>): SceneClip[] {
  if (!Array.isArray(raw)) return [];
  const out: SceneClip[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const s = r as Record<string, unknown>;
    if (typeof s.id !== 'string' || !/^[\w-]{1,80}$/.test(s.id) || typeof s.of !== 'string' || !mediaIds.has(s.of)) continue;
    if (typeof s.in !== 'number' || typeof s.out !== 'number' || !Number.isFinite(s.in) || !Number.isFinite(s.out) || s.in < 0 || s.out - s.in < 0.1) continue;
    const thumb = typeof s.thumb === 'string' && s.thumb.startsWith('data:image/') ? s.thumb : undefined;
    out.push({ id: s.id, of: s.of, in: s.in, out: s.out, ...(thumb ? { thumb } : {}) });
    if (out.length >= MAX_SCENES * 4) break;
  }
  return out;
}

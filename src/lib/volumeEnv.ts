/**
 * 音量關鍵影格：在片段上畫一條音量曲線。
 * 時間用「素材秒數」，所以裁切、分割、變速之後曲線仍然對在同一段聲音上。
 * 倍數 1 = 照片段本身的音量；0 = 靜音；最大 2。
 */
export interface VolPoint {
  t: number;
  v: number;
}

export const MAX_VOL = 2;
export const MAX_POINTS = 24;

const clampV = (v: number) => Math.min(MAX_VOL, Math.max(0, Number.isFinite(v) ? v : 1));

/** 排序、收斂範圍、去掉太近的點；沒有點回傳 undefined */
export function normalizeEnv(env: unknown): VolPoint[] | undefined {
  if (!Array.isArray(env)) return undefined;
  const pts = env
    .filter((p): p is VolPoint => !!p && typeof p === 'object' && Number.isFinite((p as VolPoint).t) && Number.isFinite((p as VolPoint).v))
    .map((p) => ({ t: Math.max(0, p.t), v: clampV(p.v) }))
    .sort((a, b) => a.t - b.t);
  const out: VolPoint[] = [];
  for (const p of pts) {
    if (out.length && p.t - out[out.length - 1].t < 0.02) out[out.length - 1] = p;
    else out.push(p);
  }
  return out.length ? out.slice(0, MAX_POINTS) : undefined;
}

/** 素材第 t 秒的音量倍數：兩點之間直線變化，頭尾維持第一點／最後一點 */
export function volumeAt(env: VolPoint[] | undefined, t: number): number {
  if (!env?.length) return 1;
  if (t <= env[0].t) return env[0].v;
  const last = env[env.length - 1];
  if (t >= last.t) return last.v;
  for (let i = 1; i < env.length; i++) {
    if (t <= env[i].t) {
      const a = env[i - 1];
      const b = env[i];
      const u = (t - a.t) / (b.t - a.t || 1);
      return a.v * (1 - u) + b.v * u;
    }
  }
  return last.v;
}

/** 新增一個點（沒有曲線時，先在片段頭尾補 1 倍，這樣只動新增的那一段） */
export function addPoint(env: VolPoint[] | undefined, t: number, v: number, from: number, to: number): VolPoint[] {
  const base = env?.length
    ? env
    : [
        { t: from, v: 1 },
        { t: to, v: 1 },
      ];
  return normalizeEnv([...base, { t, v }]) ?? base;
}

/** 移動第 i 個點；x 限制在前後兩點之間，不能交換順序 */
export function movePoint(env: VolPoint[], i: number, t: number, v: number): VolPoint[] {
  const lo = i > 0 ? env[i - 1].t + 0.03 : 0;
  const hi = i < env.length - 1 ? env[i + 1].t - 0.03 : Infinity;
  return env.map((p, k) => (k === i ? { t: Math.min(hi, Math.max(lo, t)), v: clampV(v) } : p));
}

export function removePoint(env: VolPoint[], i: number): VolPoint[] | undefined {
  const next = env.filter((_, k) => k !== i);
  return next.length ? next : undefined;
}

type Param = { setValueAtTime(v: number, t: number): unknown; linearRampToValueAtTime(v: number, t: number): unknown };

/** 匯出用：把任意音量函數取樣成一串直線變化（預覽用同一個函數算，兩邊聽起來一致） */
export function rampSamples(param: Param, start: number, len: number, valueAt: (local: number) => number, step = 0.1) {
  param.setValueAtTime(valueAt(0), start);
  for (let local = step; local < len; local += step) param.linearRampToValueAtTime(valueAt(local), start + local);
  param.linearRampToValueAtTime(valueAt(len), start + len);
}

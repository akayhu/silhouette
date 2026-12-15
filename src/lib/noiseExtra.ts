/** 降噪的幾組純計算：強度曲線、分段掃描、整段健檢、嘶聲量測、去回音、雜音樣本庫。不碰 Web Audio，方便單獨測試 */
import { noiseFloor } from './audioPro.ts';
import { checkAudio, type AudioIssue, type AudioReport } from './noiseTools.ts';
import type { ClipDenoise } from './types';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---------- 強度曲線 ----------

export interface EnvPoint { t: number; v: number }
/** 曲線在素材第 t 秒的倍數（0～1）；沒有曲線 = 1 */
export function denoiseEnv(env: EnvPoint[] | undefined, t: number): number {
  if (!env?.length) return 1;
  const p = [...env].sort((a, b) => a.t - b.t);
  if (t <= p[0].t) return clamp(p[0].v, 0, 1);
  for (let i = 1; i < p.length; i++) {
    if (t <= p[i].t) return clamp(p[i - 1].v + ((p[i].v - p[i - 1].v) * (t - p[i - 1].t)) / Math.max(1e-6, p[i].t - p[i - 1].t), 0, 1);
  }
  return clamp(p[p.length - 1].v, 0, 1);
}

// ---------- 分段掃描 ----------

export interface NoiseRegion { from: number; to: number; floorDb: number }
const db = (x: number) => 20 * Math.log10(Math.max(1e-6, x));

/**
 * 把一段聲音切成每 win 秒一格量底噪，找出明顯比平常吵的連續區段（秒，相對這段聲音的開頭）。
 * 平常的底噪用各格底噪的中位數；比它高 margin dB 以上、而且本身高於 -52 dB 才算。
 */
export function scanNoise(x: ArrayLike<number>, sr: number, win = 1, margin = 6): NoiseRegion[] {
  const n = Math.max(1, Math.floor(sr * win));
  const floors: number[] = [];
  for (let p = 0; p + n <= x.length; p += n) {
    const part = Array.prototype.slice.call(x, p, p + n) as number[];
    // 整格幾乎沒聲音（剪接補的靜音）不算
    floors.push(part.every((v) => Math.abs(v) < 1e-5) ? NaN : db(noiseFloor(part, sr)));
  }
  const real = floors.filter((f) => Number.isFinite(f)).sort((a, b) => a - b);
  if (real.length < 3) return [];
  const base = real[Math.floor(real.length / 2)];
  const out: NoiseRegion[] = [];
  floors.forEach((f, i) => {
    if (!(f > base + margin && f > -52)) return;
    const last = out[out.length - 1];
    if (last && Math.abs(last.to - i * win) < 1e-9) {
      last.to = (i + 1) * win;
      last.floorDb = Math.max(last.floorDb, Math.round(f));
    } else out.push({ from: i * win, to: (i + 1) * win, floorDb: Math.round(f) });
  });
  return out;
}

/** 選到的區段 → 強度曲線：區段內 1、其他地方 0，邊緣用 ramp 秒漸變。時間加上 offset 變成素材秒數 */
export function envFromRegions(regions: { from: number; to: number }[], offset: number, total: number, ramp = 0.3): EnvPoint[] {
  const r = [...regions].sort((a, b) => a.from - b.from);
  if (!r.length) return [];
  const pts: EnvPoint[] = [];
  const push = (t: number, v: number) => {
    const at = Math.round((offset + t) * 1000) / 1000;
    const last = pts[pts.length - 1];
    pts.push({ t: last && at <= last.t ? Math.round((last.t + 0.001) * 1000) / 1000 : at, v });
  };
  push(0, r[0].from <= 0 ? 1 : 0);
  for (const g of r) {
    if (g.from > 0) { push(Math.max(0, g.from - ramp), 0); push(g.from, 1); }
    if (g.to < total) { push(g.to, 1); push(Math.min(total, g.to + ramp), 0); }
  }
  push(total, r[r.length - 1].to >= total ? 1 : 0);
  return pts;
}

// ---------- 整段健檢 ----------

/** 把一長段聲音切成 chunk 秒的小段各自健檢，合併成一份報告：底噪取最吵的一段、問題取聯集 */
export function checkAudioSpread(x: Float32Array, sr: number, volume = 1, chunk = 20): AudioReport {
  const n = Math.max(1, Math.floor(sr * chunk));
  const reports: AudioReport[] = [];
  for (let p = 0; p < x.length; p += n) {
    const part = x.subarray(p, Math.min(x.length, p + n));
    if (part.length >= sr * 2 || !reports.length) reports.push(checkAudio(part, sr, volume));
  }
  const issues = new Set<AudioIssue>();
  reports.forEach((r) => r.issues.forEach((i) => issues.add(i)));
  const loud = reports.filter((r) => r.issues.length || r.levelDb > -60);
  const pool = loud.length ? loud : reports;
  return {
    floorDb: Math.max(...pool.map((r) => r.floorDb)),
    levelDb: Math.round(pool.reduce((s, r) => s + r.levelDb, 0) / pool.length),
    issues: [...issues],
    hum: reports.find((r) => r.hum)?.hum ?? null,
  };
}

// ---------- 嘶聲量測與推薦 ----------

/** 這段（最好是只有雜音的地方）高頻成分有多重：0～100。白噪音約 70、低頻隆隆聲接近 0 */
export function hissAmount(x: ArrayLike<number>): number {
  let a = 0;
  let b = 0;
  for (let i = 1; i < x.length; i++) {
    a += x[i] * x[i];
    const d = x[i] - x[i - 1];
    b += d * d;
  }
  if (a < 1e-9) return 0;
  const ratio = Math.sqrt(b / a); // 白噪音 ≈ 1.41，純低頻 ≈ 0
  return Math.round(clamp((ratio - 0.8) / 0.8, 0, 1) * 100);
}

export interface Suggestion { strength: number; hiss?: number; lowCut?: number; sample: boolean }
/** 依整段報告與安靜處的量測，決定推薦哪些設定：嘶聲重才開壓嘶聲、風聲開低頻切除、很吵（底噪 > -38 dB）才建議取樣扣除 */
export function suggestFor(report: AudioReport, strength: number, hiss: number): Suggestion {
  return {
    strength,
    ...(strength > 0 && hiss >= 45 ? { hiss: Math.round(clamp(hiss * 0.8, 20, 70)) } : {}),
    ...(report.issues.includes('wind') ? { lowCut: 120 } : {}),
    sample: report.floorDb > -38,
  };
}

// ---------- 去回音 ----------

/**
 * 去回音的增益：fast 是目前的音量包絡，peak 是最近的最大值（慢慢衰減）。
 * 目前音量遠低於最近的峰值，代表是講完話後拖長的殘響，往下壓；amount 0～1。降噪鏈裡的 worklet 用同一個公式。
 */
export function dereverbGain(fast: number, peak: number, amount: number): number {
  if (amount <= 0 || peak < 1e-4) return 1;
  const ratio = fast / peak;
  if (ratio >= 0.5) return 1;
  return 1 - amount * 0.85 * (1 - ratio / 0.5);
}

/** 離線版（測試與驗證用）：和 worklet 同樣的算法 */
export function applyDereverb(x: Float32Array, sr: number, amount: number): Float32Array {
  const out = new Float32Array(x.length);
  const up = Math.exp(-1 / (sr * 0.004));
  const dn = Math.exp(-1 / (sr * 0.03));
  const hold = Math.exp(-1 / (sr * 0.45));
  const smooth = Math.exp(-1 / (sr * 0.01));
  let fast = 0, peak = 0, g = 1;
  for (let i = 0; i < x.length; i++) {
    const r = Math.abs(x[i]);
    fast = r > fast ? up * fast + (1 - up) * r : dn * fast + (1 - dn) * r;
    peak = Math.max(fast, peak * hold);
    const target = dereverbGain(fast, peak, amount);
    g = smooth * g + (1 - smooth) * target;
    out[i] = x[i] * g;
  }
  return out;
}

// ---------- 套用與樣本庫 ----------

/** 套到別的片段：雜音樣本是各片段自己的，保留目標的；沒有雜音樣本就把 subtract 也留成目標的 */
export function copyDenoise(from: ClipDenoise, to?: ClipDenoise): ClipDenoise {
  const { noise: _n, subtract: _s, env: _e, ...values } = from;
  return { ...values, ...(to?.noise ? { noise: to.noise } : {}), ...(to?.subtract !== undefined ? { subtract: to.subtract } : {}), ...(to?.env ? { env: to.env } : {}) };
}

export interface NoiseSample { id: string; name: string; noise: { sr: number; mag: number[] } }
export const makeNoiseSample = (id: string, name: string, noise: NoiseSample['noise']): NoiseSample => ({ id, name: name.trim().slice(0, 20) || '我的雜音', noise: { sr: noise.sr, mag: [...noise.mag] } });
export function parseNoiseSamples(raw: string | null): NoiseSample[] {
  try {
    const list = JSON.parse(raw ?? '[]') as NoiseSample[];
    if (!Array.isArray(list)) return [];
    return list.filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string' && s.noise && Number.isFinite(s.noise.sr) && Array.isArray(s.noise.mag) && s.noise.mag.length > 8 && s.noise.mag.every((v) => Number.isFinite(v)));
  } catch {
    return [];
  }
}

/** 降噪的量測與設定：是否開啟、雜訊閘參數、哼聲偵測、雜音取樣、健檢、前後比較。純運算 */
import { declip, noiseFloor, windCut } from './audioPro.ts';
import type { ClipDenoise } from './types';

/** 頻譜扣除用的框長（取樣數），worklet 用同一個值 */
export const FRAME = 512;

export const isDenoiseOn = (d?: ClipDenoise) => !!d && (d.strength > 0 || !!d.deEss || !!d.hum || (d.hiss ?? 0) > 0 || (!!d.noise && (d.subtract ?? 0) > 0) || (d.reduce ?? 0) > 0 || (d.reverb ?? 0) > 0 || (d.lowCut ?? 0) > 0);

/** 雜訊閘的實際參數：門檻（振幅）、壓低深度 0～1、放開時間（秒） */
export function gateSettings(d?: ClipDenoise) {
  const k = Math.min(1, Math.max(0, (d?.strength ?? 0) / 100));
  const depth = d?.reduce !== undefined ? Math.min(1, Math.max(0, d.reduce / 100)) : k;
  // 自訂門檻用對數刻度：0 → 約 -54 dB，100 → 約 -24 dB
  const threshold = depth <= 0 ? 0 : d?.threshold !== undefined ? 0.002 * Math.pow(30, d.threshold / 100) : 0.008 + k * 0.03;
  return { k, depth, threshold, release: Math.min(1, Math.max(0.03, (d?.release ?? 250) / 1000)) };
}

const toDb = (x: number) => 20 * Math.log10(Math.max(1e-6, x));

/** 某個頻率的能量（Goertzel） */
function power(x: ArrayLike<number>, from: number, n: number, sr: number, f: number) {
  const c = 2 * Math.cos((2 * Math.PI * f) / sr);
  let a = 0;
  let b = 0;
  for (let i = 0; i < n; i++) {
    // Hann 窗，避免旁邊頻率漏進來
    const v = x[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)) + c * a - b;
    b = a;
    a = v;
  }
  return a * a + b * b - c * a * b;
}

/** 最安靜的 len 秒從哪裡開始（秒） */
export function quietestWindow(x: ArrayLike<number>, sr: number, len = 0.6): number {
  const n = Math.min(x.length, Math.floor(sr * len));
  const hop = Math.max(1, Math.floor(sr * 0.1));
  let best = Infinity;
  let at = 0;
  for (let p = 0; p + n <= x.length; p += hop) {
    let s = 0;
    for (let i = p; i < p + n; i++) s += x[i] * x[i];
    // 完全沒聲音（剪接補的靜音）不能當雜音樣本
    if (s / n > 1e-9 && s < best) {
      best = s;
      at = p;
    }
  }
  return at / sr;
}

/** 在最安靜的地方找 50／60 Hz 的哼聲：基頻或倍頻明顯高過左右兩邊才算 */
export function detectHum(x: ArrayLike<number>, sr: number): 50 | 60 | null {
  const n = Math.min(x.length, Math.floor(sr * 1));
  if (n < sr * 0.4) return null;
  const from = Math.min(x.length - n, Math.floor(quietestWindow(x, sr, n / sr) * sr));
  const score = (base: number) => {
    let hits = 0;
    for (const f of [base, base * 2, base * 3]) {
      const here = power(x, from, n, sr, f);
      const side = (power(x, from, n, sr, f - 13) + power(x, from, n, sr, f + 13)) / 2;
      // 振幅至少約 -60 dB 才聽得到
      if (here > side * 8 && Math.sqrt(here) / (n / 4) > 0.001) hits++;
    }
    return hits;
  };
  const a = score(60);
  const b = score(50);
  return !a && !b ? null : a >= b ? 60 : 50;
}

/** 一段只有雜音的聲音的平均頻譜 */
export function noiseProfile(x: ArrayLike<number>, sr: number): { sr: number; mag: number[] } | null {
  const bins = FRAME / 2 + 1;
  if (x.length < FRAME * 4) return null;
  const mag = new Array<number>(bins).fill(0);
  const win = Array.from({ length: FRAME }, (_, i) => Math.sin((Math.PI * i) / FRAME));
  const cos = Array.from({ length: FRAME }, (_, i) => Math.cos((2 * Math.PI * i) / FRAME));
  const sin = Array.from({ length: FRAME }, (_, i) => Math.sin((2 * Math.PI * i) / FRAME));
  const frames = Math.min(120, Math.floor((x.length - FRAME) / (FRAME / 2)) + 1);
  for (let f = 0; f < frames; f++) {
    const from = f * (FRAME / 2);
    for (let k = 0; k < bins; k++) {
      let re = 0;
      let im = 0;
      for (let i = 0; i < FRAME; i++) {
        const v = x[from + i] * win[i];
        re += v * cos[(k * i) % FRAME];
        im -= v * sin[(k * i) % FRAME];
      }
      mag[k] += Math.hypot(re, im) / frames;
    }
  }
  return mag.some((v) => v > 1e-4) ? { sr, mag: mag.map((v) => Math.round(v * 1e5) / 1e5) } : null;
}

export type AudioIssue = 'noisy' | 'hum' | 'clip' | 'wind' | 'quiet';
export const AUDIO_ISSUES: Record<AudioIssue, string> = { noisy: '太吵', hum: '哼聲', clip: '爆音', wind: '風聲', quiet: '太小聲' };

export interface AudioReport {
  floorDb: number;
  levelDb: number;
  issues: AudioIssue[];
  hum: 50 | 60 | null;
}

/** 講話部分的音量：最響的兩成取平均 */
function speechLevel(x: ArrayLike<number>, sr: number) {
  const n = Math.max(1, Math.floor(sr * 0.05));
  const vals: number[] = [];
  for (let p = 0; p + n <= x.length; p += n) {
    let s = 0;
    for (let i = p; i < p + n; i++) s += x[i] * x[i];
    vals.push(Math.sqrt(s / n));
  }
  const top = vals.sort((a, b) => b - a).slice(0, Math.max(1, Math.floor(vals.length * 0.2)));
  return top.reduce((a, b) => a + b, 0) / (top.length || 1);
}

export function checkAudio(x: Float32Array, sr: number, volume = 1): AudioReport {
  const floorDb = toDb(noiseFloor(x, sr));
  const levelDb = toDb(speechLevel(x, sr));
  const hum = detectHum(x, sr);
  const issues: AudioIssue[] = [];
  // 幾乎沒聲音的片段不用處理
  if (levelDb > -60) {
    if (floorDb > -45) issues.push('noisy');
    if (hum) issues.push('hum');
    if (declip(x).runs >= 3) issues.push('clip');
    if (windCut(x, sr).windSec >= 0.5) issues.push('wind');
    if (levelDb + toDb(volume) < -30) issues.push('quiet');
  }
  return { floorDb: Math.round(floorDb), levelDb: Math.round(levelDb), issues, hum };
}

/** 底噪越高建議強度越高（-45 dB 以下不用開） */
export const strengthFor = (floorDb: number) => (floorDb <= -45 ? 0 : Math.round(30 + Math.min(1, (floorDb + 45) / 20) * 60));

/** 太小聲時要把音量拉到多少（最多 200%） */
export const boostedVolume = (levelDb: number, volume: number) => Math.round(Math.min(2, Math.max(volume, Math.pow(10, (-20 - levelDb) / 20))) * 100) / 100;

/** 降噪前後的波形（每格取最大振幅），cut 標出被壓低一半以上的格子 */
export function comparePeaks(before: ArrayLike<number>, after: ArrayLike<number>, bins: number) {
  const peaks = (x: ArrayLike<number>) =>
    Array.from({ length: bins }, (_, b) => {
      const to = Math.floor(((b + 1) * x.length) / bins);
      let m = 0;
      for (let i = Math.floor((b * x.length) / bins); i < to; i++) m = Math.max(m, Math.abs(x[i]));
      return m;
    });
  const a = peaks(before);
  const b = peaks(after);
  return { before: a, after: b, cut: a.map((v, i) => v > 0.002 && b[i] < v * 0.5) };
}

export interface DenoiseLook {
  id: string;
  name: string;
  denoise: ClipDenoise;
}

export const makeDenoiseLook = (id: string, name: string, denoise: ClipDenoise): DenoiseLook => {
  const { volumeBefore: _v, ...rest } = denoise as ClipDenoise & { volumeBefore?: number };
  return { id, name: name.trim().slice(0, 20) || '我的降噪', denoise: structuredClone(rest) };
};

export function parseDenoiseLooks(raw: string | null): DenoiseLook[] {
  try {
    const list = JSON.parse(raw ?? '[]') as DenoiseLook[];
    if (!Array.isArray(list)) return [];
    return list.filter((l) => l && typeof l.id === 'string' && typeof l.name === 'string' && Number.isFinite(l.denoise?.strength)).slice(0, 20);
  } catch {
    return [];
  }
}

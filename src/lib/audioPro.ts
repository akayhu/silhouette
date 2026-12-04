import { normalizeEnv, type VolPoint } from './volumeEnv.ts';

/** 音訊處理的純計算：環境音合成、底噪、爆音與風聲修復、錄音對時、前奏尾奏起伏、多首串接 */

export function rngOf(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pink(len: number, rand: () => number): Float32Array {
  const out = new Float32Array(len);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const w = rand() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  return out;
}

export const rmsOf = (x: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return x.length ? Math.sqrt(s / x.length) : 0;
};

const lowpass = (x: Float32Array, sr: number, fc: number) => {
  const a = 1 - Math.exp((-2 * Math.PI * fc) / sr);
  const out = new Float32Array(x.length);
  let y = 0;
  for (let i = 0; i < x.length; i++) out[i] = y += a * (x[i] - y);
  return out;
};

/** 頭尾交叉淡化，讓這段聲音可以無縫循環 */
export function makeLoopable(x: Float32Array, sr: number, fade = 1): Float32Array {
  const n = Math.min(Math.floor(fade * sr), x.length >> 2);
  const out = x.slice(0, x.length - n);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    out[i] = out[i] * t + x[x.length - n + i] * (1 - t);
  }
  return out;
}

export type AmbienceKind = 'rain' | 'wind' | 'cafe' | 'room';
export const AMBIENCES: { id: AmbienceKind; label: string; hint: string }[] = [
  { id: 'rain', label: '雨聲', hint: '細雨落下的沙沙聲，帶一點雨滴' },
  { id: 'wind', label: '風聲', hint: '忽強忽弱的風' },
  { id: 'cafe', label: '咖啡廳', hint: '遠遠的人聲低語和偶爾的杯碟聲（不是真人說話）' },
  { id: 'room', label: '房間底噪', hint: '很輕的室內空氣聲，墊在對白下面' },
];

/** 程式合成的環境音（單聲道，已處理成可循環，沒有版權問題） */
export function ambience(kind: AmbienceKind, seconds: number, sr = 22050, seed = 7): Float32Array {
  const rand = rngOf(seed);
  const len = Math.floor((seconds + 1) * sr);
  let out = new Float32Array(len);
  if (kind === 'rain') {
    const white = Float32Array.from({ length: len }, () => rand() * 2 - 1);
    const lp = lowpass(white, sr, 900);
    for (let i = 0; i < len; i++) out[i] = (white[i] - lp[i]) * 0.22;
    const drops = Math.floor(seconds * 35);
    for (let d = 0; d < drops; d++) {
      const at = Math.floor(rand() * (len - 600));
      const amp = 0.1 + rand() * 0.25;
      const f = 2200 + rand() * 2500;
      for (let k = 0; k < 400; k++) out[at + k] += Math.sin((2 * Math.PI * f * k) / sr) * Math.exp(-k / 70) * amp;
    }
  } else if (kind === 'wind') {
    const p = lowpass(pink(len, rand), sr, 500);
    const f1 = 0.05 + rand() * 0.05;
    const f2 = 0.17 + rand() * 0.1;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const m = 0.45 + 0.3 * Math.sin(2 * Math.PI * f1 * t) + 0.25 * Math.sin(2 * Math.PI * f2 * t + 1.3);
      out[i] = p[i] * Math.max(0.1, m) * 3;
    }
  } else if (kind === 'cafe') {
    const p = pink(len, rand);
    const band = lowpass(p, sr, 1500);
    const low = lowpass(p, sr, 250);
    let amp = 0.5;
    let target = 0.5;
    const step = Math.floor(sr / 5);
    for (let i = 0; i < len; i++) {
      if (i % step === 0) target = 0.25 + rand() * 0.75;
      amp += (target - amp) * 0.0006;
      out[i] = (band[i] - low[i]) * amp * 4.5;
    }
    const clinks = Math.floor(seconds * 0.25);
    for (let d = 0; d < clinks; d++) {
      const at = Math.floor(rand() * (len - sr));
      const f = 2600 + rand() * 1800;
      for (let k = 0; k < sr * 0.25; k++) out[at + k] += Math.sin((2 * Math.PI * f * k) / sr) * Math.exp(-k / (sr * 0.04)) * 0.06;
    }
  } else {
    out = lowpass(pink(len, rand), sr, 2500);
    for (let i = 0; i < len; i++) out[i] *= 2.2;
  }
  const loop = makeLoopable(out, sr, 1);
  const peak = loop.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  const gain = (kind === 'room' ? 0.15 : 0.5) / peak;
  return loop.map((v) => v * gain);
}

/** 錄音裡最安靜的那一成的音量（RMS），當作這支素材的底噪 */
export function noiseFloor(samples: ArrayLike<number>, sr: number): number {
  const n = Math.floor(sr * 0.05);
  const vals: number[] = [];
  for (let p = 0; p + n <= samples.length; p += n) {
    let s = 0;
    for (let i = p; i < p + n; i++) s += samples[i] * samples[i];
    vals.push(Math.sqrt(s / n));
  }
  if (!vals.length) return 0;
  vals.sort((a, b) => a - b);
  return vals[Math.floor(vals.length * 0.1)];
}

/** 粉紅雜訊，調到指定的 RMS（底噪用，頭尾淡入淡出由播放端處理） */
export function noiseAt(seconds: number, sr: number, rms: number, seed = 3): Float32Array {
  const x = pink(Math.floor(seconds * sr), rngOf(seed));
  const r = rmsOf(x) || 1;
  return x.map((v) => (v / r) * rms);
}

/** 修爆音：連續 3 格以上貼著上限的地方，用兩側的斜率重畫；結果超過 ±1 時整體壓低 */
export function declip(samples: Float32Array, threshold = 0.985): { samples: Float32Array; runs: number } {
  const x = samples.slice();
  let runs = 0;
  let i = 0;
  while (i < x.length) {
    if (Math.abs(x[i]) < threshold) { i++; continue; }
    const sign = Math.sign(x[i]);
    let j = i;
    while (j < x.length && Math.sign(x[j]) === sign && Math.abs(x[j]) >= threshold) j++;
    if (j - i >= 3 && i >= 2 && j < x.length - 1) {
      runs++;
      const n = j - i;
      const p0 = x[i - 1];
      const p1 = x[j];
      const m0 = x[i - 1] - x[i - 2];
      const m1 = x[j + 1] - x[j];
      for (let k = 0; k < n; k++) {
        const t = (k + 1) / (n + 1);
        const h00 = 2 * t ** 3 - 3 * t ** 2 + 1;
        const h10 = t ** 3 - 2 * t ** 2 + t;
        const h01 = -2 * t ** 3 + 3 * t ** 2;
        const h11 = t ** 3 - t ** 2;
        x[i + k] = h00 * p0 + h10 * (n + 1) * m0 + h01 * p1 + h11 * (n + 1) * m1;
      }
    }
    i = j;
  }
  const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  if (peak > 0.99) for (let k = 0; k < x.length; k++) x[k] = (x[k] / peak) * 0.97;
  return { samples: x, runs };
}

/** 風切聲：低頻（150Hz 以下）佔了絕大部分的時段，套高通濾波去掉；其他時段不動 */
export function windCut(samples: Float32Array, sr: number, fc = 160): { samples: Float32Array; windSec: number } {
  const lowOnly = lowpass(samples, sr, fc);
  // 兩級高通串起來，60Hz 左右的風噪才壓得夠
  const hp1 = samples.map((v, i) => v - lowOnly[i]);
  const lp2 = lowpass(hp1, sr, fc);
  const hp = hp1.map((v, i) => v - lp2[i]);
  const frame = Math.floor(sr * 0.5);
  const weights = new Float32Array(Math.ceil(samples.length / frame));
  let windSec = 0;
  for (let f = 0; f < weights.length; f++) {
    const a = f * frame;
    const b = Math.min(samples.length, a + frame);
    let tot = 0;
    let low = 0;
    for (let i = a; i < b; i++) {
      tot += samples[i] * samples[i];
      low += lowOnly[i] * lowOnly[i];
    }
    const rms = Math.sqrt(tot / (b - a));
    if (rms > 0.01 && low / (tot || 1) > 0.75) {
      weights[f] = 1;
      windSec += (b - a) / sr;
    }
  }
  if (!windSec) return { samples, windSec: 0 };
  const out = new Float32Array(samples.length);
  const ramp = Math.floor(sr * 0.1);
  let w = 0;
  for (let i = 0; i < samples.length; i++) {
    const target = weights[Math.floor(i / frame)];
    w += Math.max(-1 / ramp, Math.min(1 / ramp, target - w));
    out[i] = samples[i] * (1 - w) + hp[i] * w;
  }
  return { samples: out, windSec };
}

// ---------- 錄音對時 ----------

/** 每 1/rate 秒一格的音量包絡，已減掉平均、除以標準差 */
export function envelopeOf(samples: ArrayLike<number>, sr: number, rate = 100): Float32Array {
  const n = Math.floor(sr / rate);
  const len = Math.floor(samples.length / n);
  const out = new Float32Array(len);
  for (let f = 0; f < len; f++) {
    let s = 0;
    for (let i = f * n; i < (f + 1) * n; i++) s += Math.abs(samples[i]);
    out[f] = s / n;
  }
  const mean = out.reduce((a, b) => a + b, 0) / (len || 1);
  let v = 0;
  for (let i = 0; i < len; i++) v += (out[i] - mean) ** 2;
  const sd = Math.sqrt(v / (len || 1)) || 1;
  return out.map((x) => (x - mean) / sd);
}

/**
 * 外接錄音（other）要放在影片原音（ref）的第幾秒才對得上。回傳 delay 秒（可為負數：
 * 錄音比影片早開始）和相關度 0–1；相關度太低代表對不上（兩邊聽起來不是同一個現場）。
 */
export function findOffset(ref: Float32Array, other: Float32Array, rate = 100, maxLagSec = 30): { delay: number; score: number } | null {
  const minOverlap = Math.min(5 * rate, Math.floor(other.length / 2), Math.floor(ref.length / 2));
  if (minOverlap < 100) return null;
  const L = Math.floor(maxLagSec * rate);
  let best = -Infinity;
  let bestLag = 0;
  for (let lag = -L; lag <= L; lag++) {
    const i0 = Math.max(0, -lag);
    const i1 = Math.min(other.length, ref.length - lag);
    if (i1 - i0 < minOverlap) continue;
    let s = 0;
    for (let i = i0; i < i1; i++) s += other[i] * ref[i + lag];
    const score = s / (i1 - i0);
    if (score > best) {
      best = score;
      bestLag = lag;
    }
  }
  if (best === -Infinity) return null;
  return { delay: bestLag / rate, score: Math.max(0, Math.min(1, best)) };
}

// ---------- 前奏尾奏起伏 ----------

export interface SwellOptions {
  intro?: number;
  outro?: number;
  /** 前奏尾奏、沒人講話時的音量倍數；講話時 = 1（再由閃避壓低） */
  high?: number;
}

/** 音樂片段的音量曲線（片段內的秒數）：片頭和片尾拉大，講話時回到 1 倍，講話中間的長停頓拉大 */
export function swellEnvelope(total: number, speech: [number, number][], opts: SwellOptions = {}): VolPoint[] | undefined {
  const { intro = 4, outro = 5, high = 1.5 } = opts;
  if (total < intro + outro) return undefined;
  const sorted = speech.filter(([a, b]) => b > a && a < total).sort((x, y) => x[0] - y[0]);
  for (let gap = 2.5; gap <= 12; gap += 1.5) {
    const blocks: [number, number][] = [];
    for (const [a, b] of sorted) {
      const last = blocks[blocks.length - 1];
      if (last && a - last[1] < gap) last[1] = Math.max(last[1], b);
      else blocks.push([Math.max(0, a), Math.min(total, b)]);
    }
    const pts: VolPoint[] = [{ t: 0, v: high }];
    let cursor = 0;
    for (const [a, b] of blocks) {
      if (cursor === 0) {
        if (a > 1) pts.push({ t: a - 0.3, v: high });
      } else if (a - cursor >= 3.5) {
        pts.push({ t: cursor + 0.6, v: high }, { t: a - 0.3, v: high });
      }
      pts.push({ t: a, v: 1 }, { t: Math.max(a + 0.1, b), v: 1 });
      cursor = b;
    }
    const tail = total - outro;
    if (cursor > 0 && cursor + 1 < tail) pts.push({ t: cursor + 0.6, v: high });
    pts.push({ t: Math.max(tail, cursor + 0.7), v: high }, { t: total, v: high });
    const env = normalizeEnv(pts);
    if (env && pts.length <= 24) return env;
    if (gap >= 11.5) return normalizeEnv(pts.slice(0, 2).concat(pts.slice(-2)));
  }
  return undefined;
}

// ---------- 多首串接 ----------

export interface SeqTrack {
  id: string;
  duration: number;
  bpm: number | null;
  offset?: number;
}
export interface SeqItem {
  id: string;
  start: number;
  in: number;
  out: number;
  fadeIn: number;
  fadeOut: number;
}

/** 依速度由慢到快串，每次挑跟上一首最接近的；有速度的排前面 */
export function orderBySpeed(tracks: SeqTrack[]): SeqTrack[] {
  const withBpm = tracks.filter((t) => t.bpm);
  const without = tracks.filter((t) => !t.bpm);
  if (!withBpm.length) return tracks;
  const rest = [...withBpm];
  const first = rest.splice(rest.indexOf(rest.reduce((a, b) => (b.bpm! < a.bpm! ? b : a))), 1)[0];
  const out = [first];
  while (rest.length) {
    const last = out[out.length - 1];
    const next = rest.reduce((a, b) => (Math.abs(b.bpm! - last.bpm!) < Math.abs(a.bpm! - last.bpm!) ? b : a));
    rest.splice(rest.indexOf(next), 1);
    out.push(next);
  }
  return [...out, ...without];
}

/**
 * 把幾首音樂接成一條：下一首在上一首快結束時淡入，第一拍落在上一首的拍點上。
 * limit 是整條的上限（影片長度），超過的丟掉，最後一首裁掉並淡出。
 */
export function joinTracks(tracks: SeqTrack[], opts: { start?: number; crossfade?: number; limit?: number } = {}): { items: SeqItem[]; warnings: string[] } {
  const { start = 0, crossfade = 3, limit } = opts;
  const items: SeqItem[] = [];
  const warnings: string[] = [];
  let prev: SeqTrack | null = null;
  let prevStart = start;
  let prevEnd = start;
  for (const t of tracks) {
    let at = start;
    const cf = Math.min(crossfade, t.duration / 3);
    if (prev) {
      at = prevEnd - cf;
      if (prev.bpm && t.bpm) {
        const period = 60 / prev.bpm;
        const k = Math.round((at - prevStart - (prev.offset ?? 0)) / period);
        const beatTime = prevStart + (prev.offset ?? 0) + k * period;
        at = beatTime - (t.offset ?? 0);
        if (Math.abs(prev.bpm - t.bpm) / Math.min(prev.bpm, t.bpm) > 0.12) warnings.push(`「${prev.id}」和「${t.id}」速度差超過一成，接歌處節拍會有落差`);
      }
      const last = items[items.length - 1];
      last.fadeOut = Math.max(0.1, prevEnd - at);
    }
    if (limit !== undefined && at >= start + limit - 1) break;
    const item: SeqItem = { id: t.id, start: at, in: 0, out: t.duration, fadeIn: prev ? Math.max(0.1, prevEnd - at) : 0.5, fadeOut: Math.min(2, t.duration / 4) };
    items.push(item);
    prev = t;
    prevStart = at;
    prevEnd = at + t.duration;
  }
  const end = start + (limit ?? Infinity);
  const last = items[items.length - 1];
  if (last && last.start + (last.out - last.in) > end) {
    last.out = last.in + Math.max(1, end - last.start);
    last.fadeOut = Math.min(2, (last.out - last.in) / 3);
  }
  return { items, warnings };
}

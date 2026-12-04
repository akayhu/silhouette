/** 口白清理與偵測（純運算）：修剪空白、高通、壓縮、標準化、換氣與爆音偵測。 */
const db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
const lin = (d: number) => Math.pow(10, d / 20);

function frameRms(x: ArrayLike<number>, sr: number, frame: number): Float32Array {
  const n = Math.max(1, Math.floor(sr * frame));
  const out = new Float32Array(Math.ceil(x.length / n));
  for (let f = 0; f < out.length; f++) {
    let s = 0; const a = f * n, b = Math.min(x.length, a + n);
    for (let i = a; i < b; i++) s += x[i] * x[i];
    out[f] = Math.sqrt(s / Math.max(1, b - a));
  }
  return out;
}

/** 有聲音的門檻：取響亮部分（前 20%）的平均再低 36 dB，但不低於 -60 dBFS */
export function speechThreshold(rms: ArrayLike<number>): number {
  const v = Array.from(rms).sort((a, b) => b - a);
  const top = v.slice(0, Math.max(1, Math.floor(v.length * 0.2)));
  const mean = top.reduce((a, b) => a + b, 0) / top.length;
  return Math.max(lin(-60), mean * lin(-36 + 0));
}

export interface TrimOptions { maxGap?: number; gap?: number; head?: number; tail?: number }
/** 去掉頭尾空白（各留 head／tail 秒），句中超過 maxGap 的靜音壓成 gap 秒 */
export function trimSilence(x: Float32Array, sr: number, o: TrimOptions = {}): { samples: Float32Array; removed: number } {
  const { maxGap = 0.6, gap = 0.25, head = 0.05, tail = 0.12 } = o;
  const fr = 0.01, n = Math.floor(sr * fr);
  const rms = frameRms(x, sr, fr);
  const th = speechThreshold(rms);
  const voiced = Array.from(rms, (v) => v > th);
  const first = voiced.indexOf(true);
  if (first < 0) return { samples: x, removed: 0 };
  const last = voiced.lastIndexOf(true);
  const pieces: Float32Array[] = [];
  const takeFrames = (a: number, b: number) => pieces.push(x.subarray(a * n, Math.min(x.length, b * n)));
  const hf = Math.round(head / fr), tf = Math.round(tail / fr), gf = Math.round(gap / fr), mf = Math.round(maxGap / fr);
  let i = Math.max(0, first - hf);
  const end = Math.min(rms.length, last + 1 + tf);
  while (i < end) {
    if (voiced[i] || i > last) {
      let j = i; while (j < end && (voiced[j] || j > last)) j++;
      takeFrames(i, j); i = j;
    } else {
      let j = i; while (j < rms.length && !voiced[j]) j++;
      const len = j - i;
      if (len > mf) { const half = Math.floor(gf / 2); takeFrames(i, i + half); takeFrames(j - (gf - half), j); }
      else takeFrames(i, j);
      i = j;
    }
  }
  const total = pieces.reduce((a, p) => a + p.length, 0);
  const out = new Float32Array(total);
  let p = 0;
  for (const piece of pieces) { out.set(piece, p); p += piece.length; }
  return { samples: out, removed: (x.length - total) / sr };
}

/** 二階高通（雙二階濾波器），去掉低頻隆隆聲與爆音下的低頻 */
export function highpass(x: Float32Array, sr: number, fc = 80): Float32Array {
  const w = (2 * Math.PI * fc) / sr, cos = Math.cos(w), alpha = Math.sin(w) / (2 * 0.7071);
  const b0 = (1 + cos) / 2, b1 = -(1 + cos), b2 = (1 + cos) / 2, a0 = 1 + alpha, a1 = -2 * cos, a2 = 1 - alpha;
  const out = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const y = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y; out[i] = y;
  }
  return out;
}

/** 簡單的壓縮器：超過門檻的部分依比例收小，音量比較平均 */
export function compress(x: Float32Array, sr: number, o: { threshDb?: number; ratio?: number; attack?: number; release?: number } = {}): Float32Array {
  const { threshDb = -22, ratio = 3, attack = 0.005, release = 0.1 } = o;
  const ca = Math.exp(-1 / (attack * sr)), cr = Math.exp(-1 / (release * sr));
  const out = new Float32Array(x.length);
  let env = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    env = a > env ? ca * env + (1 - ca) * a : cr * env + (1 - cr) * a;
    const over = db(env) - threshDb;
    const g = over > 0 ? lin(-over * (1 - 1 / ratio)) : 1;
    out[i] = x[i] * g;
  }
  return out;
}

/** 把有聲音部分的平均音量調到 targetDb（RMS），峰值不超過 ceilDb */
export function normalizeVoice(x: Float32Array, sr: number, targetDb = -18, ceilDb = -1): { samples: Float32Array; gainDb: number } {
  const rms = frameRms(x, sr, 0.02);
  const th = speechThreshold(rms);
  let s = 0, c = 0;
  for (const v of rms) if (v > th) { s += v * v; c++; }
  if (!c) return { samples: x, gainDb: 0 };
  const cur = db(Math.sqrt(s / c));
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  let gain = targetDb - cur;
  gain = Math.min(gain, ceilDb - db(peak));
  const g = lin(gain);
  return { samples: Float32Array.from(x, (v) => v * g), gainDb: gain };
}

export interface CleanStats { removed: number; gainDb: number }
/** 一鍵美化：修剪空白 → 高通 → 壓縮 → 標準化 */
export function cleanVoice(x: Float32Array, sr: number, o: TrimOptions = {}): { samples: Float32Array; stats: CleanStats } {
  const t = trimSilence(x, sr, o);
  const n = normalizeVoice(compress(highpass(t.samples, sr, 80), sr), sr);
  return { samples: n.samples, stats: { removed: t.removed, gainDb: n.gainDb } };
}

export interface Span { start: number; end: number }
/**
 * 換氣偵測：夾在說話中間、持續 0.12～0.9 秒、比說話小很多（低 18～42 dB）但不是安靜、而且偏雜訊（過零率高）的段落。
 * 這是規則猜測，會漏掉很輕的換氣，也可能把氣音字誤判。
 */
export function findBreaths(x: Float32Array, sr: number): Span[] {
  const fr = 0.02;
  const rms = frameRms(x, sr, fr);
  if (rms.length < 10) return [];
  const sorted = [...rms].sort((a, b) => b - a);
  const loud = sorted[Math.floor(sorted.length * 0.1)] || sorted[0];
  const speech = loud * lin(-12);
  const hi = loud * lin(-18), lo = loud * lin(-42);
  const n = Math.floor(sr * fr);
  const zcr = (f: number) => { let z = 0; const a = f * n, b = Math.min(x.length, a + n); for (let i = a + 1; i < b; i++) if ((x[i] >= 0) !== (x[i - 1] >= 0)) z++; return z / Math.max(1, b - a); };
  const out: Span[] = [];
  let f = 0;
  while (f < rms.length) {
    if (rms[f] < hi && rms[f] > lo && zcr(f) > 0.12) {
      let g = f; while (g < rms.length && rms[g] < hi && rms[g] > lo && zcr(g) > 0.1) g++;
      const dur = (g - f) * fr;
      const near = (a: number, b: number) => { for (let k = Math.max(0, a); k < Math.min(rms.length, b); k++) if (rms[k] >= speech) return true; return false; };
      if (dur >= 0.12 && dur <= 0.9 && (near(f - 15, f) || near(g, g + 15))) out.push({ start: f * fr, end: g * fr });
      f = g;
    } else f++;
  }
  return out;
}

/** 爆音偵測：短時間內低頻能量突然暴增（噴麥）。回傳每個爆音的時間範圍 */
export function findPops(x: Float32Array, sr: number): Span[] {
  const low = lowpass(x, sr, 150);
  const fr = 0.01;
  const env = frameRms(low, sr, fr);
  const out: Span[] = [];
  const w = 40;
  for (let f = 0; f < env.length; f++) {
    const a = Math.max(0, f - w), b = Math.min(env.length, f + w + 1);
    const nb = [...env.subarray(a, b)].sort((p, q) => p - q);
    const med = nb[Math.floor(nb.length / 2)] || 1e-6;
    if (env[f] > Math.max(0.08, med * 5)) {
      let g = f; while (g < env.length && env[g] > Math.max(0.08, med * 3)) g++;
      if ((g - f) * fr <= 0.12) out.push({ start: Math.max(0, f * fr - 0.01), end: g * fr + 0.02 });
      f = g;
    }
  }
  return out;
}
function lowpass(x: Float32Array, sr: number, fc: number): Float32Array {
  const a = 1 - Math.exp((-2 * Math.PI * fc) / sr);
  const out = new Float32Array(x.length);
  let y = 0, z = 0;
  for (let i = 0; i < x.length; i++) { y += a * (x[i] - y); z += a * (y - z); out[i] = z; }
  return out;
}

/** 把指定範圍的音量壓低 gainDb（兩端各 10 毫秒斜坡）；爆音另外先做高通 */
export function softenSpans(x: Float32Array, sr: number, spans: Span[], gainDb = -14): Float32Array {
  const out = Float32Array.from(x);
  const g = lin(gainDb), ramp = Math.floor(sr * 0.01);
  for (const s of spans) {
    const a = Math.max(0, Math.floor(s.start * sr)), b = Math.min(x.length, Math.ceil(s.end * sr));
    for (let i = Math.max(0, a - ramp); i < Math.min(x.length, b + ramp); i++) {
      const k = i < a ? 1 - (a - i) / ramp : i >= b ? 1 - (i - b + 1) / ramp : 0;
      out[i] = x[i] * (g + (1 - g) * Math.max(0, Math.min(1, k)));
    }
  }
  return out;
}
export function removePops(x: Float32Array, sr: number, spans: Span[]): Float32Array {
  // 爆音落在說話的低頻上：只在那幾段做高通（等於濾掉噴麥的低頻氣流），不整段壓低
  const hp = highpass(x, sr, 220);
  const out = Float32Array.from(x);
  const ramp = Math.floor(sr * 0.008);
  for (const s of spans) {
    const a = Math.max(0, Math.floor(s.start * sr)), b = Math.min(x.length, Math.ceil(s.end * sr));
    for (let i = Math.max(0, a - ramp); i < Math.min(x.length, b + ramp); i++) {
      const k = i < a ? 1 - (a - i) / ramp : i >= b ? 1 - (i - b + 1) / ramp : 1;
      out[i] = x[i] * (1 - k) + hp[i] * k;
    }
  }
  return out;
}

/** 把指定範圍直接剪掉（換氣聲剪掉後前後各留 10 毫秒交叉淡化，避免爆音） */
export function cutSpans(x: Float32Array, sr: number, spans: Span[]): Float32Array {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  const parts: Float32Array[] = [];
  let at = 0;
  for (const s of sorted) {
    const a = Math.max(at, Math.floor(s.start * sr)), b = Math.min(x.length, Math.ceil(s.end * sr));
    if (b <= a) continue;
    parts.push(x.subarray(at, a));
    at = b;
  }
  parts.push(x.subarray(at));
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let k = 0;
  const ramp = Math.floor(sr * 0.01);
  parts.forEach((p, i) => {
    out.set(p, k);
    if (i > 0) for (let j = 0; j < Math.min(ramp, p.length); j++) out[k + j] *= j / ramp; // 接縫後淡入
    if (i < parts.length - 1) for (let j = 0; j < Math.min(ramp, p.length); j++) out[k + p.length - 1 - j] *= j / ramp; // 接縫前淡出
    k += p.length;
  });
  return out;
}

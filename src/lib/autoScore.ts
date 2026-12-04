/** 精彩度評分：每句話用「聲音大小、語速、強調詞、笑聲」四個訊號算分。純統計，不是看得懂內容的 AI */

export interface ScoredSeg {
  start: number;
  end: number;
  text: string;
  /** 0～1，越高越值得留 */
  score: number;
  /** 為什麼高：loud 聲音大、fast 語速快、emphasis 強調詞、laugh 笑聲 */
  tags: ('loud' | 'fast' | 'emphasis' | 'laugh')[];
}

const LAUGH = /哈{2,}|呵呵|嘻嘻|ㄏㄏ|笑死|好笑|haha/i;

export const isLaugh = (text: string) => LAUGH.test(text);

/** 一段取樣（取樣率 sr、從素材 0 秒起算）裡 from～to 秒的均方根音量 */
export function rms(samples: ArrayLike<number>, sr: number, from: number, to: number): number {
  const a = Math.max(0, Math.floor(from * sr));
  const b = Math.min(samples.length, Math.ceil(to * sr));
  if (b <= a) return 0;
  let s = 0;
  for (let i = a; i < b; i++) s += samples[i] * samples[i];
  return Math.sqrt(s / (b - a));
}

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
const sd = (v: number[], m: number) => Math.sqrt(mean(v.map((x) => (x - m) ** 2))) || 1e-9;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** 給每句話評分。energy：那句的音量（rms）；emphasis：判斷是不是強調句的函數（呼叫端傳入，避免這裡依賴別的模組） */
export function scoreSegments(segs: { start: number; end: number; text: string; energy: number }[], emphasis: (t: string) => boolean): ScoredSeg[] {
  if (!segs.length) return [];
  const rate = segs.map((s) => s.text.replace(/\s/g, '').length / Math.max(0.3, s.end - s.start));
  const mE = mean(segs.map((s) => s.energy));
  const sE = sd(segs.map((s) => s.energy), mE);
  const mR = mean(rate);
  const sR = sd(rate, mR);
  return segs.map((s, i) => {
    const zE = (s.energy - mE) / sE;
    const zR = (rate[i] - mR) / sR;
    const emph = emphasis(s.text);
    const laugh = isLaugh(s.text);
    const tags: ScoredSeg['tags'] = [];
    if (zE > 1) tags.push('loud');
    if (zR > 1) tags.push('fast');
    if (emph) tags.push('emphasis');
    if (laugh) tags.push('laugh');
    const score = clamp01(0.35 * clamp01((zE + 1) / 3) + 0.25 * clamp01((zR + 1) / 3) + 0.25 * (emph ? 1 : 0) + 0.15 * (laugh ? 1 : 0) + (laugh ? 0.15 : 0));
    return { start: s.start, end: s.end, text: s.text, score, tags };
  });
}

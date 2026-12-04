/** 逐字時間微調：移動某個字的起點（同時是前一個字的終點），保持順序、每字至少 minLen 秒 */
export interface W { text: string; start: number; end: number }

export function nudgeWord(words: W[], index: number, delta: number, minLen = 0.04): W[] {
  if (index < 0 || index >= words.length) return words;
  const w = words[index];
  const prev = words[index - 1];
  const lo = prev ? prev.start + minLen : w.start - 10;
  const hi = w.end - minLen;
  const start = Math.round(Math.min(hi, Math.max(lo, w.start + delta)) * 1000) / 1000;
  if (Math.abs(start - w.start) < 1e-9) return words;
  return words.map((x, i) => (i === index ? { ...x, start } : i === index - 1 ? { ...x, end: start } : x));
}

/** 整句起訖改了之後，把逐字時間按比例縮放過去 */
export function rescaleWords(words: W[], start: number, end: number): W[] {
  if (!words.length) return words;
  const a = words[0].start, b = words[words.length - 1].end;
  const k = b > a ? (end - start) / (b - a) : 1;
  const m = (t: number) => Math.round((start + (t - a) * k) * 1000) / 1000;
  return words.map((w) => ({ ...w, start: m(w.start), end: m(w.end) }));
}

/** 逐字時間是否有問題：重疊、倒退、太短 */
export function wordProblems(words: W[], minLen = 0.03): number[] {
  const bad: number[] = [];
  words.forEach((w, i) => { if (w.end - w.start < minLen || (i && w.start < words[i - 1].start - 1e-6)) bad.push(i); });
  return bad;
}

/** 文字剪輯的輔助：停頓、搜尋、口頭禪、結巴、反選、語速統計。只處理「有逐字時間」的字，整句字幕（沒有逐字時間）不參與 */
export type Range = [number, number];
export interface Tok { key: string; text: string; start: number; end: number }

export const DEFAULT_PHRASES = ['那個', '就是', '然後呢', '然後', '對對對', '其實', '基本上', '就是說', '你知道', '怎麼說呢'];
const timed = (t: Tok) => !t.key.endsWith('#*');
const punct = /^[\s\p{P}\p{S}]*$/u;

/** 字與字之間超過 min 秒的空白（時間範圍） */
export function findPauses(toks: Tok[], min = 0.6): Range[] {
  const list = toks.filter(timed);
  const out: Range[] = [];
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1].end, b = list[i].start;
    if (b - a >= min) out.push([a, b]);
  }
  return out;
}

/** 不整段剪掉，只把超過 min 秒的停頓壓到 keep 秒：回傳要剪掉的那一截 */
export function shortenPauses(toks: Tok[], min = 0.8, keep = 0.3): Range[] {
  return findPauses(toks, min).map(([a, b]): Range => [Math.round((a + keep) * 1000) / 1000, b]).filter(([a, b]) => b - a >= 0.1);
}

/** 在逐字稿裡找一段文字（可以跨好幾個字），回傳所有命中的字的 key；每個命中另外回傳起點 key 方便跳轉 */
export function matchText(toks: Tok[], query: string): { keys: Set<string>; starts: string[] } {
  const q = query.trim();
  const keys = new Set<string>();
  const starts: string[] = [];
  if (!q) return { keys, starts };
  const list = toks.filter(timed);
  const whole = list.map((t) => t.text).join('');
  const offsets: number[] = [];
  let n = 0;
  for (const t of list) { offsets.push(n); n += t.text.length; }
  const idxOf = (pos: number) => { let lo = 0, hi = offsets.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (offsets[m] <= pos) lo = m; else hi = m - 1; } return lo; };
  let at = whole.indexOf(q);
  while (at >= 0) {
    const a = idxOf(at), b = idxOf(at + q.length - 1);
    starts.push(list[a].key);
    for (let i = a; i <= b; i++) keys.add(list[i].key);
    at = whole.indexOf(q, at + q.length);
  }
  return { keys, starts };
}

/** 口頭禪：每個詞都當搜尋字串，合併結果 */
export function findPhrases(toks: Tok[], phrases: string[] = DEFAULT_PHRASES): Set<string> {
  const out = new Set<string>();
  // 長的詞先比對，「然後呢」不會被「然後」截掉
  for (const p of [...new Set(phrases.map((x) => x.trim()).filter(Boolean))].sort((a, b) => b.length - a.length)) for (const k of matchText(toks, p).keys) out.add(k);
  return out;
}

/** 結巴／連續重複：連續 n 個字（詞）一模一樣地重複，保留最後一組，其餘選起來 */
export function findStutters(toks: Tok[], maxN = 3): Set<string> {
  const list = toks.filter(timed);
  const out = new Set<string>();
  for (let n = 1; n <= maxN; n++) {
    for (let i = 0; i + 2 * n <= list.length; ) {
      const same = (a: number, b: number) => { for (let k = 0; k < n; k++) if (list[a + k].text !== list[b + k].text) return false; return true; };
      const text = list.slice(i, i + n).map((t) => t.text).join('');
      if (punct.test(text) || !same(i, i + n)) { i++; continue; }
      let reps = 1;
      while (i + (reps + 1) * n <= list.length && same(i, i + reps * n)) reps++;
      // 前面 reps-1 組丟掉，留最後一組
      for (let r = 0; r < reps - 1; r++) for (let k = 0; k < n; k++) out.add(list[i + r * n + k].key);
      i += reps * n;
    }
  }
  return out;
}

/** 反選：給「要留下」的範圍，回傳「要剪掉」的範圍（在 0–total 之間）；很短的縫隙（小於 0.04 秒）不剪 */
export function complement(keep: Range[], total: number): Range[] {
  const sorted = [...keep].filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: Range[] = [];
  let t = 0;
  for (const [a, b] of sorted) {
    if (a - t >= 0.04) out.push([t, Math.min(a, total)]);
    t = Math.max(t, b);
  }
  if (total - t >= 0.04) out.push([t, total]);
  return out;
}

/** 合併重疊或相鄰（間隔 0.02 秒內）的範圍 */
export function mergeRanges(ranges: Range[]): Range[] {
  const out: Range[] = [];
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 0.02) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export interface SpeechStats {
  /** 每分鐘字數（只算有聲音的時間） */
  cpm: number;
  /** 超過 0.3 秒的停頓合計秒數 */
  pauseSeconds: number;
  longPauses: number;
  fillers: number;
  chars: number;
}
export function speechStats(toks: Tok[], filler: (text: string) => boolean): SpeechStats {
  const list = toks.filter(timed);
  const chars = list.reduce((n, t) => n + [...t.text.replace(/[\s\p{P}\p{S}]/gu, '')].length, 0);
  let pause = 0, long = 0, speak = 0;
  list.forEach((t, i) => {
    speak += Math.max(0, t.end - t.start);
    if (i) { const g = t.start - list[i - 1].end; if (g >= 0.3) pause += g; if (g >= 0.6) long++; }
  });
  return { cpm: speak > 0 ? Math.round((chars / speak) * 60) : 0, pauseSeconds: Math.round(pause * 10) / 10, longPauses: long, fillers: list.filter((t) => filler(t.text)).length, chars };
}

/** 一句的語速（字／秒）；沒有逐字時間回傳 null。快（≥7）、慢（≤2.5）會標出來 */
export function lineSpeed(toks: Tok[]): { cps: number; level: 'fast' | 'slow' | 'ok' } | null {
  const list = toks.filter(timed);
  if (list.length < 2) return null;
  const chars = list.reduce((n, t) => n + [...t.text.replace(/[\s\p{P}\p{S}]/gu, '')].length, 0);
  const span = list[list.length - 1].end - list[0].start;
  if (span <= 0.3) return null;
  const cps = Math.round((chars / span) * 10) / 10;
  return { cps, level: cps >= 7 ? 'fast' : cps <= 2.5 ? 'slow' : 'ok' };
}

export interface SeamClip { mediaId: string; in: number; out: number; volEnv?: { t: number; v: number }[] }
/**
 * 剪接處補聲音淡化：同一份素材前後兩段、接起來的位置在素材裡不連續，
 * 就在前一段結尾和後一段開頭各補一小段音量斜坡（素材秒數）。已經有音量曲線的片段不動。
 */
export function seamFades<T extends SeamClip>(clips: T[], dur = 0.04): { clips: T[]; seams: number } {
  let seams = 0;
  const out = clips.map((c) => ({ ...c }));
  for (let i = 0; i + 1 < out.length; i++) {
    const a = out[i], b = out[i + 1];
    if (a.mediaId !== b.mediaId || Math.abs(a.out - b.in) < 0.02) continue;
    let did = false;
    if (!a.volEnv && a.out - a.in > dur * 3) { a.volEnv = [{ t: a.out - dur, v: 1 }, { t: a.out, v: 0 }]; did = true; }
    if (!b.volEnv && b.out - b.in > dur * 3) { b.volEnv = [{ t: b.in, v: 0 }, { t: b.in + dur, v: 1 }]; did = true; }
    if (did) seams++;
  }
  return { clips: out, seams };
}

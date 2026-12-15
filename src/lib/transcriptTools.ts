/** 文字剪輯的輔助：停頓、搜尋、口頭禪、結巴、反選、語速統計。只處理「有逐字時間」的字，整句字幕（沒有逐字時間）不參與 */
export type Range = [number, number];
export interface Tok { key: string; text: string; start: number; end: number }

/** 單獨一個語助詞（中文的嗯、啊，英文的 um、uh） */
export const FILLER_WORD = /^(?:[嗯啊呃哦喔噢額欸誒唉恩]|(?:u+m+|u+h+|e+r+m*|a+h+|h+m+|m+h*m+)[,.…]*)[\s，,。.…~～]*$/i;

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
export function matchText(toks: Tok[], query: string, wholeWords = false): { keys: Set<string>; starts: string[] } {
  const q = query.trim();
  const keys = new Set<string>();
  const starts: string[] = [];
  if (!q) return { keys, starts };
  const list = toks.filter(timed);
  // 英文不分大小寫（轉小寫後長度變了的少數文字就照原樣比）
  const raw = list.map((t) => t.text).join('');
  const lower = raw.toLowerCase();
  const fold = lower.length === raw.length && q.toLowerCase().length === q.length;
  const whole = fold ? lower : raw;
  const needle = fold ? q.toLowerCase() : q;
  const offsets: number[] = [];
  const ends: number[] = [];
  let n = 0;
  for (const t of list) { offsets.push(n); n += t.text.length; ends.push(n - (t.text.length - t.text.trimEnd().length)); }
  const idxOf = (pos: number) => { let lo = 0, hi = offsets.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (offsets[m] <= pos) lo = m; else hi = m - 1; } return lo; };
  let at = whole.indexOf(needle);
  while (at >= 0) {
    const a = idxOf(at), b = idxOf(at + needle.length - 1);
    // 整詞比對：英文的 like 不能命中 unlike、likely
    const ok = !wholeWords || (offsets[a] === at && ends[b] === at + needle.length);
    if (ok) {
      starts.push(list[a].key);
      for (let i = a; i <= b; i++) keys.add(list[i].key);
    }
    at = whole.indexOf(needle, at + needle.length);
  }
  return { keys, starts };
}

/** 口頭禪：每個詞都當搜尋字串，合併結果 */
export function findPhrases(toks: Tok[], phrases: string[] = DEFAULT_PHRASES): Set<string> {
  const out = new Set<string>();
  // 長的詞先比對，「然後呢」不會被「然後」截掉
  for (const p of [...new Set(phrases.map((x) => x.trim()).filter(Boolean))].sort((a, b) => b.length - a.length)) for (const k of matchText(toks, p, /^[\x20-\x7e]+$/.test(p)).keys) out.add(k);
  return out;
}

/** 結巴／連續重複：連續 n 個字（詞）一模一樣地重複，保留最後一組，其餘選起來 */
export function findStutters(toks: Tok[], maxN = 3): Set<string> {
  const list = toks.filter(timed);
  const out = new Set<string>();
  for (let n = 1; n <= maxN; n++) {
    for (let i = 0; i + 2 * n <= list.length; ) {
      const norm = (t: string) => t.trim().toLowerCase();
      const same = (a: number, b: number) => { for (let k = 0; k < n; k++) if (norm(list[a + k].text) !== norm(list[b + k].text)) return false; return true; };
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

/** 字幕變了之後，還留得住的選取：字的 key 還在、而且時間沒變才算同一個字 */
export function survivingKeys(prev: Map<string, Range>, toks: Tok[], picked: Set<string>): Set<string> {
  const out = new Set<string>();
  for (const t of toks) {
    const p = prev.get(t.key);
    if (picked.has(t.key) && p && Math.abs(p[0] - t.start) < 1e-6 && Math.abs(p[1] - t.end) < 1e-6) out.add(t.key);
  }
  return out;
}

export interface PreviewLine { id: string; text: string; tokens: Tok[] }
/** 剪掉選取之後，每句字幕剩下什麼；整句都選了就是 ''（整句消失） */
export function cutPreview(lines: PreviewLine[], picked: Set<string>): { id: string; before: string; after: string }[] {
  const out: { id: string; before: string; after: string }[] = [];
  for (const l of lines) {
    if (!l.tokens.some((t) => picked.has(t.key))) continue;
    const timedLine = !l.tokens.some((t) => t.key.endsWith('#*'));
    const after = timedLine ? l.tokens.filter((t) => !picked.has(t.key)).map((t) => t.text).join('').trim() : '';
    out.push({ id: l.id, before: l.text, after });
  }
  return out;
}

const grams = (s: string) => {
  const t = [...s.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')];
  const g = new Map<string, number>();
  if (t.length < 2) { if (t.length) g.set(t[0], 1); return g; }
  for (let i = 0; i + 1 < t.length; i++) g.set(t[i] + t[i + 1], (g.get(t[i] + t[i + 1]) ?? 0) + 1);
  return g;
};
/** 兩句話的相似度 0–1（二字組的 Dice 係數） */
export function similarity(a: string, b: string): number {
  const x = grams(a), y = grams(b);
  let inter = 0, sx = 0, sy = 0;
  for (const [k, n] of x) { sx += n; inter += Math.min(n, y.get(k) ?? 0); }
  for (const n of y.values()) sy += n;
  return sx + sy ? (2 * inter) / (sx + sy) : 0;
}

/**
 * 同一句話講了好幾遍：後面 window 句內有幾乎一樣的（相似度 >= min），前面的選起來、留最後一次。
 * 太短的句子（不到 4 個字）不算，免得「好」「對」被當成重複。
 */
export function findRepeatedLines(lines: PreviewLine[], min = 0.8, window = 4): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    if ([...lines[i].text.replace(/\s/g, '')].length < 4) continue;
    for (let j = i + 1; j <= Math.min(lines.length - 1, i + window); j++) {
      if (similarity(lines[i].text, lines[j].text) >= min) {
        for (const t of lines[i].tokens) out.add(t.key);
        break;
      }
    }
  }
  return out;
}

/** 剪掉清單：每段「時間範圍＋裡面講的話」 */
export function cutListText(ranges: Range[], toks: Tok[], fmt: (t: number) => string): string {
  return ranges
    .map(([a, b]) => {
      const said = toks.filter((t) => (t.start + t.end) / 2 >= a && (t.start + t.end) / 2 <= b).map((t) => t.text).join('').replace(/\s+/g, ' ').trim();
      return `${fmt(a)}–${fmt(b)}（${(b - a).toFixed(1)} 秒）${said ? ' ' + said : ''}`;
    })
    .join('\n');
}

/** 把範圍內的速度改成 factor 倍之後，原本時間軸上的時間 t 會變成多少 */
export function speedMap(t: number, ranges: Range[], factor: number): number {
  let shift = 0;
  for (const [a, b] of ranges) {
    if (t <= a) break;
    const inside = Math.min(t, b) - a;
    shift += inside - inside / factor;
  }
  return t - shift;
}

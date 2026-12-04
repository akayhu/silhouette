/** 智慧斷句重排：長句依標點與語意拆開、過短的相鄰字幕合併，時間依字數分配 */
export interface ReCap { id: string; start: number; end: number; text: string; role?: string; words?: unknown; translation?: string; spans?: unknown }

const BREAK_AFTER = /[，。！？；、,.!?;：:]/;
const SOFT_BREAK = ['但是', '所以', '因為', '而且', '然後', '如果', '可是', '不過', '或是', '還有', '接著', '另外'];
const len = (t: string) => [...t.replace(/\s/g, '')].length;

/** 把文字拆成每段不超過 max 字：優先在標點、其次在轉折詞前、最後平均切 */
export function splitText(text: string, max = 16): string[] {
  const t = text.replace(/\n/g, '');
  if (len(t) <= max) return [t.replace(/[，、,；;]+$/, '')];
  const chars = [...t];
  // 候選切點：標點後面、轉折詞前面
  const cuts: number[] = [];
  chars.forEach((c, i) => { if (BREAK_AFTER.test(c) && i < chars.length - 1) cuts.push(i + 1); });
  for (const w of SOFT_BREAK) { let at = t.indexOf(w); while (at > 0) { cuts.push([...t.slice(0, at)].length); at = t.indexOf(w, at + 1); } }
  cuts.sort((a, b) => a - b);
  const parts: string[] = [];
  let from = 0;
  while (chars.length - from > max) {
    const ok = cuts.filter((c) => c > from + 3 && c - from <= max);
    // 取最靠近 max 的切點，但不要留下太短的尾巴
    let at = ok.length ? ok[ok.length - 1] : -1;
    if (at < 0 || chars.length - at < 2 && chars.length - from > max) at = from + Math.ceil((chars.length - from) / Math.ceil((chars.length - from) / max));
    parts.push(chars.slice(from, at).join(''));
    from = at;
  }
  parts.push(chars.slice(from).join(''));
  return parts.map((p) => p.replace(/^[，、,；;。]+|[，、,；;]+$/g, '')).filter(Boolean);
}

/** 長句拆成多句，時間依字數分配；逐字時間、樣式標記對不上就丟掉（交給原本的規則重算） */
export function reflowLong<T extends ReCap>(captions: T[], max = 16, newId: () => string): { captions: T[]; split: number } {
  let split = 0;
  const out: T[] = [];
  for (const c of captions) {
    if (c.role) { out.push(c); continue; }
    const parts = splitText(c.text, max);
    if (parts.length < 2) { out.push(c); continue; }
    split++;
    const total = parts.reduce((n, p) => n + Math.max(1, len(p)), 0);
    let t = c.start;
    parts.forEach((p, i) => {
      const d = ((c.end - c.start) * Math.max(1, len(p))) / total;
      const end = i === parts.length - 1 ? c.end : Math.round((t + d) * 1000) / 1000;
      out.push({ ...c, id: i === 0 ? c.id : newId(), start: t, end, text: p, words: undefined, spans: undefined, translation: i === 0 ? c.translation : undefined });
      t = end;
    });
  }
  return { captions: out, split };
}

/** 把太短（字少或時間短）的相鄰字幕合併，合併後不超過 max 字、中間空隙不超過 gap 秒 */
export function mergeShort<T extends ReCap>(captions: T[], opts: { max?: number; minChars?: number; minSec?: number; gap?: number } = {}): { captions: T[]; merged: number } {
  const { max = 16, minChars = 4, minSec = 0.8, gap = 0.4 } = opts;
  const list = [...captions].sort((a, b) => a.start - b.start);
  const out: T[] = [];
  let merged = 0;
  for (const c of list) {
    const p = out[out.length - 1];
    const short = (x: T) => len(x.text) < minChars || x.end - x.start < minSec;
    if (p && !p.role && !c.role && (short(p) || short(c)) && c.start - p.end <= gap && len(p.text) + len(c.text) <= max) {
      out[out.length - 1] = { ...p, end: Math.max(p.end, c.end), text: p.text + c.text, words: undefined, spans: undefined, translation: undefined };
      merged++;
    } else out.push(c);
  }
  return { captions: out, merged };
}

/** 段落版文稿：停頓超過 gap 秒就分段 */
export function toParagraphs(captions: { start: number; end: number; text: string; role?: string }[], gap = 1.2): string {
  const list = captions.filter((c) => !c.role && c.text.trim()).sort((a, b) => a.start - b.start);
  const paras: string[] = [];
  let cur = '';
  list.forEach((c, i) => {
    if (i && c.start - list[i - 1].end >= gap && cur) { paras.push(cur); cur = ''; }
    cur += c.text.replace(/\n/g, '');
  });
  if (cur) paras.push(cur);
  return paras.join('\n\n');
}

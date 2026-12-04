/** 敏感詞偵測：髒話、電話、身分證、Email、自訂詞；找出時間範圍，供消音、遮字幕或剪掉 */
export interface CapLike {
  id: string;
  start: number;
  end: number;
  text: string;
  role?: string;
  words?: { text: string; start: number; end: number }[];
}

export type SensitiveKind = 'word' | 'phone' | 'id' | 'email';
export const KIND_LABELS: Record<SensitiveKind, string> = { word: '敏感詞', phone: '電話', id: '身分證字號', email: 'Email' };

export interface Hit {
  captionId: string;
  kind: SensitiveKind;
  /** 命中的原文 */
  text: string;
  /** 在字幕文字裡的位置 */
  from: number;
  to: number;
  /** 時間軸範圍（有逐字時間用逐字，沒有就整句） */
  start: number;
  end: number;
  precise: boolean;
}

/** 常見髒話（保守的小清單，可自己再加詞） */
export const DEFAULT_WORDS = ['幹你', '幹拎', '幹', '靠北', '靠杯', '他媽的', '媽的', '操你', '三小', '白癡', '智障', '去死', '機掰', '屌', '賤人', '王八蛋', '混蛋'];

const PATTERNS: { kind: SensitiveKind; re: RegExp }[] = [
  { kind: 'phone', re: /09\d{2}[-\s]?\d{3}[-\s]?\d{3}|0\d{1,2}[-\s]?\d{3,4}[-\s]?\d{4}/g },
  { kind: 'id', re: /[A-Za-z][12]\d{8}/g },
  { kind: 'email', re: /[\w.+-]+@[\w-]+\.[\w.-]+/g },
];

function timeOf(c: CapLike, from: number, to: number): { start: number; end: number; precise: boolean } {
  const w = c.words;
  if (w?.length && w.map((x) => x.text).join('') === c.text) {
    let pos = 0;
    let s = Infinity;
    let e = -Infinity;
    for (const x of w) {
      const a = pos;
      const b = pos + x.text.length;
      if (a < to && b > from) {
        s = Math.min(s, x.start);
        e = Math.max(e, x.end);
      }
      pos = b;
    }
    if (e > s) return { start: s, end: e, precise: true };
  }
  return { start: c.start, end: c.end, precise: false };
}

export function findSensitive(captions: CapLike[], opts: { words?: string[]; kinds?: SensitiveKind[] } = {}): Hit[] {
  const words = [...new Set([...(opts.words ?? DEFAULT_WORDS)].filter(Boolean))].sort((a, b) => b.length - a.length);
  const kinds = new Set(opts.kinds ?? (['word', 'phone', 'id', 'email'] as SensitiveKind[]));
  const hits: Hit[] = [];
  for (const c of captions) {
    if (c.role) continue;
    const taken: [number, number][] = [];
    const add = (kind: SensitiveKind, from: number, to: number) => {
      if (taken.some(([a, b]) => from < b && to > a)) return;
      taken.push([from, to]);
      hits.push({ captionId: c.id, kind, text: c.text.slice(from, to), from, to, ...timeOf(c, from, to) });
    };
    if (kinds.has('word')) for (const w of words) for (let i = c.text.indexOf(w); i >= 0; i = c.text.indexOf(w, i + w.length)) add('word', i, i + w.length);
    for (const p of PATTERNS) {
      if (!kinds.has(p.kind)) continue;
      for (const m of c.text.matchAll(p.re)) add(p.kind, m.index!, m.index! + m[0].length);
    }
  }
  return hits.sort((a, b) => a.start - b.start);
}

/** 把命中的字換成 ＊（字幕遮字用） */
export function maskText(text: string, hits: Pick<Hit, 'from' | 'to'>[]): string {
  const chars = [...text];
  for (const h of hits) for (let i = h.from; i < Math.min(h.to, chars.length); i++) chars[i] = '＊';
  return chars.join('');
}

/** 消音範圍：前後各留一點，相連的合併 */
export function muteRanges(hits: Pick<Hit, 'start' | 'end'>[], pad = 0.05): [number, number][] {
  const sorted = hits.map((h) => [Math.max(0, h.start - pad), h.end + pad] as [number, number]).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1] + 0.05) last[1] = Math.max(last[1], r[1]);
    else out.push([...r]);
  }
  return out;
}

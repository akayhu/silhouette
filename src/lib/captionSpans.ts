/**
 * 字幕的部分文字樣式：選取字幕裡的幾個字，單獨變色或加粗。
 * 位置用「字（Unicode 字元）」數，從整句字幕開頭算起（換行也算一個字）。
 * 內部用「每個字一個樣式」處理，改文字、套樣式、合併都比較不會出錯，存檔時再壓成一段一段。
 *
 * 老實說：放大單一個字會讓整行重新排版（行寬和換行都會變），所以這裡只做變色和加粗；
 * 加粗是描粗字的邊緣，不會改變字寬，換行位置和原來一樣。
 */
export interface CaptionSpan {
  from: number;
  to: number;
  color?: string;
  bold?: boolean;
}

export interface CharStyle {
  color?: string;
  bold?: boolean;
}

const HEX = /^#[0-9a-f]{6}$/i;
export const MAX_SPANS = 40;

const same = (a: CharStyle | undefined, b: CharStyle | undefined) => (a?.color ?? '') === (b?.color ?? '') && !!a?.bold === !!b?.bold;
const blank = (s: CharStyle | undefined) => !s || (!s.color && !s.bold);

/** 每個字的樣式；超出文字長度的部分丟掉，後面的蓋掉前面的 */
export function charStyles(spans: CaptionSpan[] | undefined, length: number): (CharStyle | undefined)[] {
  const out: (CharStyle | undefined)[] = new Array(length).fill(undefined);
  for (const sp of spans ?? []) {
    const color = typeof sp.color === 'string' && HEX.test(sp.color) ? sp.color.toLowerCase() : undefined;
    const bold = sp.bold === true;
    if (!color && !bold) continue;
    const from = Math.max(0, Math.floor(Number(sp.from)));
    const to = Math.min(length, Math.floor(Number(sp.to)));
    for (let i = from; i < to; i++) out[i] = { ...(out[i] ?? {}), ...(color ? { color } : {}), ...(bold ? { bold: true } : {}) };
  }
  return out;
}

/** 把每個字的樣式壓回一段一段；沒有任何樣式就是 undefined */
export function toSpans(styles: (CharStyle | undefined)[]): CaptionSpan[] | undefined {
  const spans: CaptionSpan[] = [];
  let i = 0;
  while (i < styles.length) {
    if (blank(styles[i])) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < styles.length && same(styles[i], styles[j])) j++;
    const s = styles[i]!;
    spans.push({ from: i, to: j, ...(s.color ? { color: s.color } : {}), ...(s.bold ? { bold: true } : {}) });
    i = j;
  }
  return spans.length ? spans.slice(0, MAX_SPANS) : undefined;
}

export const normalizeSpans = (spans: unknown, length: number): CaptionSpan[] | undefined => (Array.isArray(spans) ? toSpans(charStyles(spans as CaptionSpan[], length)) : undefined);

export type SpanPatch = { color?: string | null; bold?: boolean | null };

/** 把樣式套到 [from, to) 這幾個字；null 代表清掉那一項 */
export function applySpan(spans: CaptionSpan[] | undefined, length: number, from: number, to: number, patch: SpanPatch): CaptionSpan[] | undefined {
  const styles = charStyles(spans, length);
  for (let i = Math.max(0, from); i < Math.min(length, to); i++) {
    const cur = { ...(styles[i] ?? {}) };
    if (patch.color === null) delete cur.color;
    else if (patch.color) cur.color = patch.color;
    if (patch.bold === null || patch.bold === false) delete cur.bold;
    else if (patch.bold) cur.bold = true;
    styles[i] = cur;
  }
  return toSpans(styles);
}

/** 選取範圍裡每個字都已經有這個樣式（用來決定按鈕是「套用」還是「取消」） */
export function allHave(spans: CaptionSpan[] | undefined, length: number, from: number, to: number, key: 'bold'): boolean {
  const styles = charStyles(spans, length);
  const a = Math.max(0, from);
  const b = Math.min(length, to);
  if (b <= a) return false;
  for (let i = a; i < b; i++) if (!styles[i]?.[key]) return false;
  return true;
}

/** 文字改了以後，保留沒被動到的前後段落的樣式（用共同的開頭、結尾對齊），中間改過的部分不帶樣式 */
export function remapSpans(spans: CaptionSpan[] | undefined, oldText: string, newText: string): CaptionSpan[] | undefined {
  if (!spans?.length || oldText === newText) return spans;
  const a = [...oldText];
  const b = [...newText];
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const old = charStyles(spans, a.length);
  const styles: (CharStyle | undefined)[] = [...old.slice(0, p), ...new Array(b.length - p - s).fill(undefined), ...old.slice(a.length - s)];
  return toSpans(styles);
}

/** 每一行第一個字在整句裡的位置（換行符號本身佔一個位置，被換行規則切開的行則沒有） */
export function lineOffsets(text: string, lines: string[]): number[] {
  const chars = [...text];
  const out: number[] = [];
  let ptr = 0;
  for (const line of lines) {
    out.push(ptr);
    ptr += [...line].length;
    if (chars[ptr] === '\n') ptr++;
  }
  return out;
}

/** 這一行（從整句第 start 個字開始、共 length 個字）要特別畫的段落，位置換成行內的 */
export function runsForLine(spans: CaptionSpan[] | undefined, start: number, length: number): { from: number; to: number; color?: string; bold?: boolean }[] {
  const out: { from: number; to: number; color?: string; bold?: boolean }[] = [];
  for (const sp of spans ?? []) {
    const from = Math.max(sp.from, start) - start;
    const to = Math.min(sp.to, start + length) - start;
    if (to > from) out.push({ ...sp, from, to });
  }
  return out;
}

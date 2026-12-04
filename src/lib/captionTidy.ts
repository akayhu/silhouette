/** 字幕文字統一：數字寫法、全形半形標點、中英文間距 */
const DIGIT: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const UNIT: Record<string, number> = { 十: 10, 百: 100, 千: 1000 };

/** 中文數字轉整數（零到九千九百九十九、含「萬」前的整數）；不是純數字寫法回傳 null */
export function cnToNumber(s: string): number | null {
  if (!s || /[^零〇一二兩三四五六七八九十百千萬]/.test(s)) return null;
  const wan = s.indexOf('萬');
  if (wan >= 0) {
    const a = cnToNumber(s.slice(0, wan) || '一');
    const b = s.slice(wan + 1) ? cnToNumber(s.slice(wan + 1)) : 0;
    return a === null || b === null ? null : a * 10000 + b;
  }
  if (!/[十百千]/.test(s)) {
    // 逐位：三五零 → 350
    return [...s].every((c) => c in DIGIT) ? Number([...s].map((c) => DIGIT[c]).join('')) : null;
  }
  let total = 0, cur = 0;
  for (const ch of s) {
    if (ch in DIGIT) cur = DIGIT[ch];
    else if (ch in UNIT) { total += (cur || (ch === '十' ? 1 : 0)) * UNIT[ch]; cur = 0; }
  }
  return total + cur;
}

const CN_NUM = /[零〇一二兩三四五六七八九十百千萬]+(?=[個隻本次年月日號歲塊元分鐘秒小時天週倍成度%％公斤公里公分隻件杯瓶份人位頁章集])/g;
/** 「三百五十元」→「350元」；單獨的「一」「二」不動（避免「一起」「二手」被改） */
export function digitsToArabic(text: string): string {
  return text.replace(CN_NUM, (m) => {
    if (m.length === 1 && !/[十百千萬]/.test(m) && !/[0-9]/.test(m)) return m.length === 1 && /[二兩三四五六七八九]/.test(m) ? String(cnToNumber(m)) : m;
    const n = cnToNumber(m);
    return n === null ? m : String(n);
  });
}
export const widthDigits = (t: string) => t.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

const HALF2FULL: Record<string, string> = { ',': '，', '!': '！', '?': '？', ';': '；', ':': '：' };
/** 中文字旁邊的半形標點換成全形（網址、時間、小數點不動） */
export function fullWidthPunct(text: string): string {
  return text.replace(/([一-鿿])([,:])(?!\d)/g, (_m, a: string, p: string) => a + HALF2FULL[p])
    .replace(/([一-鿿])([!?;])/g, (_m, a: string, p: string) => a + HALF2FULL[p])
    .replace(/([,!?;:])(?=[一-鿿])/g, (p) => HALF2FULL[p] ?? p);
}
/** 中文與英數字之間補一個空白 */
export function cjkSpacing(text: string): string {
  return text.replace(/([一-鿿])([A-Za-z0-9])/g, '$1 $2').replace(/([A-Za-z0-9%])([一-鿿])/g, '$1 $2');
}
export const noCjkSpacing = (text: string) => text.replace(/([一-鿿]) +(?=[A-Za-z0-9])/g, '$1').replace(/([A-Za-z0-9%]) +(?=[一-鿿])/g, '$1');

export interface TidyOptions { digits?: boolean; punct?: boolean; spacing?: 'add' | 'remove' | 'keep' }
export function tidyText(text: string, o: TidyOptions): string {
  let t = text;
  if (o.punct) t = fullWidthPunct(t);
  if (o.digits) t = digitsToArabic(widthDigits(t));
  if (o.spacing === 'add') t = cjkSpacing(t);
  else if (o.spacing === 'remove') t = noCjkSpacing(t);
  return t;
}
export function tidyCaptions<T extends { id: string; text: string; role?: string }>(captions: T[], o: TidyOptions, ids?: Set<string>): { captions: T[]; changed: number } {
  let changed = 0;
  const next = captions.map((c) => {
    if (c.role || (ids && !ids.has(c.id))) return c;
    const text = tidyText(c.text, o);
    if (text === c.text) return c;
    changed++;
    return { ...c, text };
  });
  return { captions: next, changed };
}

/** 自訂文字標籤：用輸入的字、形狀與配色畫成 SVG（純計算）。字寬用字數估算，實際字型不同時最多差一點，邊緣留了餘裕 */
export const LABEL_SHAPES = [{ id: 'pill', label: '膠囊' }, { id: 'burst', label: '爆炸星' }, { id: 'ribbon', label: '緞帶' }, { id: 'box', label: '圓角框' }] as const;
export type LabelShape = (typeof LABEL_SHAPES)[number]['id'];
export const LABEL_THEMES = [
  { id: 'red', label: '紅', fill: '#e53935', fg: '#ffffff' },
  { id: 'yellow', label: '黃', fill: '#ffd54a', fg: '#1f1d2b' },
  { id: 'blue', label: '藍', fill: '#2f7bff', fg: '#ffffff' },
  { id: 'green', label: '綠', fill: '#0f9d58', fg: '#ffffff' },
  { id: 'black', label: '黑', fill: '#1f1d2b', fg: '#ffffff' },
  { id: 'white', label: '白', fill: '#ffffff', fg: '#1f1d2b' },
] as const;
export type LabelTheme = (typeof LABEL_THEMES)[number]['id'];
export const MAX_LABEL = 12;
const INK = '#1f1d2b';
const FONT = `'PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 清理輸入：去頭尾空白、換行變空白、限制長度 */
export const cleanLabel = (t: string): string => [...t.replace(/\s+/g, ' ').trim()].slice(0, MAX_LABEL).join('');
/** 估算文字寬度（以字級為 1）：全形字 1、半形與數字 0.58、空白 0.3 */
export function textUnits(t: string): number {
  let n = 0;
  for (const ch of t) n += /\s/.test(ch) ? 0.3 : /[\x00-\x7f]/.test(ch) ? 0.58 : 1;
  return n;
}
export interface LabelSvg { svg: string; width: number; height: number }
export function labelSvg(raw: string, shape: LabelShape, theme: LabelTheme): LabelSvg | null {
  const t = cleanLabel(raw);
  if (!t) return null;
  const th = LABEL_THEMES.find((x) => x.id === theme) ?? LABEL_THEMES[0];
  const size = 64;
  const tw = Math.ceil(textUnits(t) * size);
  const padX = shape === 'burst' ? 70 : shape === 'ribbon' ? 56 : 44;
  const h = shape === 'burst' ? 200 : 132;
  const w = Math.max(h + 20, tw + padX * 2);
  const cy = h / 2;
  const stroke = `stroke="${INK}" stroke-width="8" stroke-linejoin="round"`;
  let body = '';
  if (shape === 'pill') body = `<rect x="6" y="6" width="${w - 12}" height="${h - 12}" rx="${(h - 12) / 2}" fill="${th.fill}" ${stroke}/>`;
  else if (shape === 'box') body = `<rect x="6" y="6" width="${w - 12}" height="${h - 12}" rx="18" fill="${th.fill}" ${stroke}/><rect x="18" y="18" width="${w - 36}" height="${h - 36}" rx="10" fill="none" stroke="${th.fg}" stroke-width="3" opacity=".7"/>`;
  else if (shape === 'ribbon') { const n = 26; body = `<polygon points="6,6 ${w - 6},6 ${w - 6 - n},${cy} ${w - 6},${h - 6} 6,${h - 6} ${6 + n},${cy}" fill="${th.fill}" ${stroke}/>`; }
  else {
    const pts: string[] = [], n = 16;
    for (let i = 0; i < n * 2; i++) { const k = i % 2 ? 0.82 : 1; const a = (Math.PI * i) / n - Math.PI / 2; pts.push(`${(w / 2 + (w / 2 - 6) * k * Math.cos(a)).toFixed(1)},${(cy + (h / 2 - 6) * k * Math.sin(a)).toFixed(1)}`); }
    body = `<polygon points="${pts.join(' ')}" fill="${th.fill}" ${stroke}/>`;
  }
  const text = `<text x="${w / 2}" y="${cy + size * 0.36}" font-family="${FONT}" font-weight="900" font-size="${size}" text-anchor="middle" fill="${th.fg}" stroke="${th.fg === '#ffffff' ? INK : 'none'}" stroke-width="6" paint-order="stroke" stroke-linejoin="round">${esc(t)}</text>`;
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}${text}</svg>`, width: w, height: h };
}

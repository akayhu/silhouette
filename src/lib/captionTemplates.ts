/** 字幕樣式範本：整組樣式（字型、描邊、動畫、位置…）存起來，跨專案套用 */
export interface StyleLike { font: string; size: number; color: string; stroke: string; background: string | null; bold: boolean; y: number; animation: string; [k: string]: unknown }
export interface CaptionTemplate<S = StyleLike> { id: string; name: string; style: Partial<S>; builtin?: boolean }

export const BUILTIN_TEMPLATES: CaptionTemplate[] = [
  { id: 'b-news', name: '新聞', builtin: true, style: { color: '#ffffff', background: 'rgba(20,40,110,0.92)', stroke: '#14286e', bold: true, size: 44, y: 0.88, animation: 'fade' } },
  { id: 'b-variety', name: '綜藝', builtin: true, style: { color: '#ffe14a', stroke: '#e02b2b', bold: true, size: 64, y: 0.78, animation: 'pop' } },
  { id: 'b-vlog', name: 'Vlog', builtin: true, style: { color: '#ffffff', stroke: '#00000000', background: null, bold: false, size: 42, y: 0.84, animation: 'fade', shadow: { color: '#000000', opacity: 0.5, blur: 18, distance: 4, angle: 90 } } },
  { id: 'b-lesson', name: '教學', builtin: true, style: { color: '#1f1d2b', background: 'rgba(255,255,255,0.94)', stroke: '#ffffff', bold: true, size: 40, y: 0.9, animation: 'none' } },
];

export function pickStyle<S extends object>(style: S): Partial<S> {
  // 位置（x）不存進範本，套用時不要把每句都搬到同一處
  const { x: _x, ...rest } = style as S & { x?: number };
  return rest as Partial<S>;
}

export const makeTemplate = <S extends object>(name: string, style: S, id: string): CaptionTemplate<S> => ({ id, name: name.trim().slice(0, 12) || '我的範本', style: pickStyle(style) });

export function applyTemplate<C extends { id: string; role?: string; style: object }>(captions: C[], ids: Set<string> | null, tpl: { style: object }): { captions: C[]; changed: number } {
  let changed = 0;
  const next = captions.map((c) => {
    if (c.role || (ids && !ids.has(c.id))) return c;
    changed++;
    return { ...c, style: { ...c.style, ...tpl.style } };
  });
  return { captions: next, changed };
}

export function parseTemplates(raw: string | null): CaptionTemplate[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((t) => t && typeof t.id === 'string' && typeof t.name === 'string' && t.style && typeof t.style === 'object').slice(0, 30) : [];
  } catch { return []; }
}

/** 自己存的混剪風格，以及重新整理後恢復上次的設定。只用型別匯入，方便單元測試 */
import type { MixSettings } from './mixPlan.ts';

export interface SavedMixStyle {
  id: string;
  name: string;
  /** 只存風格相關的欄位；目標長度、對拍、換一組不存（每支影片不同） */
  s: Pick<MixSettings, 'order' | 'perClip' | 'pieces' | 'opening' | 'ending' | 'dateCards' | 'dedupe' | 'dropBad' | 'transition' | 'photoSec'>;
}
export const MAX_SAVED = 10;
const ORDERS = ['selected', 'time', 'name'];
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

/** 把讀回來的東西整理成合法的設定；不認得的欄位用 base 的值 */
export function cleanSettings(raw: unknown, base: MixSettings): MixSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pieces = r.pieces === 2 || r.pieces === 3 ? r.pieces : r.pieces === 1 ? 1 : base.pieces;
  return {
    ...base,
    order: ORDERS.includes(r.order as string) ? (r.order as MixSettings['order']) : base.order,
    perClip: num(r.perClip, 2, 15, base.perClip),
    pieces,
    opening: bool(r.opening, base.opening),
    ending: bool(r.ending, base.ending),
    dateCards: bool(r.dateCards, base.dateCards),
    dedupe: bool(r.dedupe, base.dedupe),
    dropBad: bool(r.dropBad, base.dropBad),
    transition: typeof r.transition === 'string' && /^[a-zA-Z0-9]{2,20}$/.test(r.transition) ? (r.transition as MixSettings['transition']) : base.transition,
    photoSec: num(r.photoSec, 0.5, 10, base.photoSec),
    targetSec: base.targetSec,
    beatSec: base.beatSec,
    seed: 0,
  };
}
export const pickStyleFields = (s: MixSettings): SavedMixStyle['s'] => ({ order: s.order, perClip: s.perClip, pieces: s.pieces, opening: s.opening, ending: s.ending, dateCards: s.dateCards, dedupe: s.dedupe, dropBad: s.dropBad, transition: s.transition, photoSec: s.photoSec });

export function cleanSaved(raw: unknown, base: MixSettings): SavedMixStyle[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is { id: string; name: string; s: unknown } => !!x && typeof x.id === 'string' && typeof x.name === 'string' && x.name.trim().length > 0)
    .slice(0, MAX_SAVED)
    .map((x) => ({ id: x.id.slice(0, 40), name: x.name.trim().slice(0, 20), s: pickStyleFields(cleanSettings(x.s, base)) }));
}
/** 同名的取代，不同名的放最前面；超過上限丟掉最舊的 */
export function addSaved(list: SavedMixStyle[], name: string, s: MixSettings, id: string): SavedMixStyle[] {
  const n = name.trim().slice(0, 20) || '我的風格';
  const entry: SavedMixStyle = { id, name: n, s: pickStyleFields(s) };
  return [entry, ...list.filter((x) => x.name !== n)].slice(0, MAX_SAVED);
}
export const removeSaved = (list: SavedMixStyle[], id: string) => list.filter((x) => x.id !== id);
/** 套用存好的風格：保留目前的目標長度與對拍 */
export const applySaved = (current: MixSettings, saved: SavedMixStyle): MixSettings => ({ ...current, ...saved.s, seed: 0 });

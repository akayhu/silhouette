/**
 * 可以自己改的快捷鍵。用「實體按鍵」（KeyQ、Space…）比對，不受輸入法和鍵盤配置影響。
 * 復原、複製貼上、刪除等跟系統習慣綁在一起的按鍵固定不能改。
 */
export interface Combo {
  code: string;
  /** ⌘（Mac）或 Ctrl（Windows） */
  mod?: boolean;
  /** 沒有寫＝有沒有按 Shift 都算；true／false＝要完全一致 */
  shift?: boolean;
}

export type ActionId = 'play' | 'play2' | 'back' | 'forward' | 'split' | 'trimLeft' | 'trimRight' | 'marker' | 'markerPrev' | 'markerNext' | 'setIn' | 'setOut' | 'group' | 'ungroup' | 'duplicate' | 'fit';

export interface ActionDef {
  id: ActionId;
  label: string;
  combo: Combo;
  /** 補充說明，顯示在名稱後面 */
  note?: string;
}

export const ACTIONS: ActionDef[] = [
  { id: 'play', label: '播放／暫停', combo: { code: 'Space' } },
  { id: 'play2', label: '播放／暫停（第二組）', combo: { code: 'KeyK' } },
  { id: 'back', label: '倒退 1 秒', combo: { code: 'KeyJ' }, note: '加按 Shift 倒退 5 秒' },
  { id: 'forward', label: '前進 1 秒', combo: { code: 'KeyL' }, note: '加按 Shift 前進 5 秒' },
  { id: 'split', label: '在播放頭分割', combo: { code: 'KeyB', mod: true } },
  { id: 'trimLeft', label: '向左裁剪', combo: { code: 'KeyQ' }, note: '剪掉播放頭左邊' },
  { id: 'trimRight', label: '向右裁剪', combo: { code: 'KeyW' }, note: '剪掉播放頭右邊' },
  { id: 'marker', label: '加時間軸標記', combo: { code: 'KeyM' } },
  { id: 'markerPrev', label: '跳到上一個標記', combo: { code: 'Comma' } },
  { id: 'markerNext', label: '跳到下一個標記', combo: { code: 'Period' } },
  { id: 'setIn', label: '設入點', combo: { code: 'KeyI' }, note: '標出範圍的開頭' },
  { id: 'setOut', label: '設出點', combo: { code: 'KeyO' }, note: '標出範圍的結尾' },
  { id: 'group', label: '組成複合片段', combo: { code: 'KeyG', mod: true, shift: false } },
  { id: 'ungroup', label: '解散複合片段', combo: { code: 'KeyG', mod: true, shift: true } },
  { id: 'duplicate', label: '重複選取的項目', combo: { code: 'KeyD', mod: true } },
  { id: 'fit', label: '時間軸縮放到整支影片', combo: { code: 'KeyZ', shift: true } },
];

/** 固定不能改、也不能被別的功能佔用的按鍵 */
export const RESERVED: { combo: Combo; label: string }[] = [
  { combo: { code: 'KeyZ', mod: true, shift: false }, label: '復原' },
  { combo: { code: 'KeyZ', mod: true, shift: true }, label: '重做' },
  { combo: { code: 'KeyC', mod: true }, label: '複製' },
  { combo: { code: 'KeyV', mod: true }, label: '貼上' },
  { combo: { code: 'KeyA', mod: true }, label: '全選' },
  { combo: { code: 'Delete' }, label: '刪除' },
  { combo: { code: 'Backspace' }, label: '刪除' },
  { combo: { code: 'Escape' }, label: '取消選取' },
  { combo: { code: 'Slash', shift: true }, label: '快捷鍵說明' },
  { combo: { code: 'BracketLeft' }, label: '設字幕開始' },
  { combo: { code: 'BracketRight' }, label: '設字幕結束' },
  { combo: { code: 'Home' }, label: '跳到開頭' },
  { combo: { code: 'End' }, label: '跳到結尾' },
  { combo: { code: 'ArrowUp' }, label: '上一個剪接點' },
  { combo: { code: 'ArrowDown' }, label: '下一個剪接點' },
  { combo: { code: 'ArrowLeft' }, label: '往前一格' },
  { combo: { code: 'ArrowRight' }, label: '往後一格' },
  { combo: { code: 'Enter' }, label: '確定' },
  { combo: { code: 'Tab' }, label: '切換焦點' },
];

export type Overrides = Partial<Record<ActionId, Combo>>;

const ACTION_IDS = new Set<string>(ACTIONS.map((a) => a.id));
const defaultOf = (id: ActionId) => ACTIONS.find((a) => a.id === id)!.combo;

export const comboOf = (id: ActionId, overrides: Overrides): Combo => overrides[id] ?? defaultOf(id);

type KeyEventLike = { code: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean };

export function matches(e: KeyEventLike, c: Combo): boolean {
  if (e.code !== c.code) return false;
  if (!!c.mod !== (e.metaKey || e.ctrlKey)) return false;
  return c.shift === undefined || c.shift === e.shiftKey;
}

/** 這個按鍵對應哪個功能；先比較「寫明 Shift」的（解散比組成更具體） */
export function actionFor(e: KeyEventLike, overrides: Overrides): ActionId | null {
  const hits = ACTIONS.filter((a) => matches(e, comboOf(a.id, overrides)));
  hits.sort((a, b) => Number(comboOf(b.id, overrides).shift !== undefined) - Number(comboOf(a.id, overrides).shift !== undefined));
  return hits[0]?.id ?? null;
}

const MODIFIER_CODES = /^(Shift|Control|Alt|Meta|OS|CapsLock|Fn)/;

/** 把使用者按下的鍵轉成設定；只按了修飾鍵就回傳 null（還在等） */
export function comboFromEvent(e: KeyEventLike): Combo | null {
  if (MODIFIER_CODES.test(e.code) || !e.code) return null;
  const combo: Combo = { code: e.code };
  if (e.metaKey || e.ctrlKey) combo.mod = true;
  if (e.shiftKey) combo.shift = true;
  return combo;
}

const same = (a: Combo, b: Combo) => a.code === b.code && !!a.mod === !!b.mod && (a.shift === undefined || b.shift === undefined || a.shift === b.shift);

/** 這個按鍵已經被誰用了；沒人用回傳 null */
export function findConflict(id: ActionId, combo: Combo, overrides: Overrides): string | null {
  const reserved = RESERVED.find((r) => same(r.combo, combo));
  if (reserved) return `「${reserved.label}」固定使用這個按鍵`;
  const other = ACTIONS.find((a) => a.id !== id && same(comboOf(a.id, overrides), combo));
  return other ? `「${other.label}」已經在用這個按鍵` : null;
}

const CODE_NAMES: Record<string, string> = { Space: 'Space', Enter: 'Enter', Backquote: '`', Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };

export function codeName(code: string): string {
  if (CODE_NAMES[code]) return CODE_NAMES[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad/.test(code)) return `數字鍵 ${code.slice(6)}`;
  return code;
}

/** 顯示用的按鍵清單，例如 ['⌘', 'Shift', 'G'] */
export function comboKeys(c: Combo, modLabel: string): string[] {
  return [...(c.mod ? [modLabel] : []), ...(c.shift ? ['Shift'] : []), codeName(c.code)];
}

/** 從儲存的資料讀回來：不認得的功能、格式不對的按鍵都丟掉 */
export function sanitizeOverrides(raw: unknown): Overrides {
  if (!raw || typeof raw !== 'object') return {};
  const out: Overrides = {};
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!ACTION_IDS.has(id) || !v || typeof v !== 'object') continue;
    const c = v as Combo;
    if (typeof c.code !== 'string' || !/^[A-Za-z0-9]{1,16}$/.test(c.code) || MODIFIER_CODES.test(c.code)) continue;
    out[id as ActionId] = { code: c.code, ...(c.mod ? { mod: true } : {}), ...(typeof c.shift === 'boolean' ? { shift: c.shift } : {}) };
  }
  // 兩個功能設到同一個鍵：後面那個丟掉，回到預設
  for (const a of ACTIONS) {
    const c = out[a.id];
    if (c && findConflict(a.id, c, out)) delete out[a.id];
  }
  return out;
}

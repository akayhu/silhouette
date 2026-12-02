import { create } from 'zustand';
import { comboOf, sanitizeOverrides, type ActionId, type Combo, type Overrides } from '../lib/shortcuts';

const KEY = 'pianke:shortcuts';

function load(): Overrides {
  try {
    return sanitizeOverrides(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}

function save(o: Overrides) {
  try {
    if (Object.keys(o).length) localStorage.setItem(KEY, JSON.stringify(o));
    else localStorage.removeItem(KEY);
  } catch {
    /* 存不了就只在這次有效 */
  }
}

/** 使用者自訂的快捷鍵（只存跟預設不同的），記在這台瀏覽器 */
export const useShortcuts = create<{ overrides: Overrides; set: (id: ActionId, combo: Combo) => void; reset: (id: ActionId) => void; resetAll: () => void }>((set, get) => ({
  overrides: load(),
  set: (id, combo) => {
    const overrides = { ...get().overrides, [id]: combo };
    save(overrides);
    set({ overrides });
  },
  reset: (id) => {
    const { [id]: _drop, ...overrides } = get().overrides;
    save(overrides);
    set({ overrides });
  },
  resetAll: () => {
    save({});
    set({ overrides: {} });
  },
}));

export const currentCombo = (id: ActionId) => comboOf(id, useShortcuts.getState().overrides);

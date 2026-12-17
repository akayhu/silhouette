/** 軌道靜音：靜音時把各片段原本的音量記在專案裡，取消靜音一定還原成原本的，重新整理也不會丟 */

interface Vol { id: string; volume: number }
export type MuteMemory = Record<string, number>;

/** 這幾個片段是不是全部靜音（沒有片段不算靜音） */
export const allMuted = (items: Vol[]) => items.length > 0 && items.every((i) => i.volume === 0);

/** 把 ids 的片段靜音：音量歸零，並記下原本的音量（本來就是 0 的不覆蓋記憶） */
export function muteItems<T extends Vol>(items: T[], ids: Set<string>, memory: MuteMemory = {}): { items: T[]; memory: MuteMemory } {
  const next = { ...memory };
  const out = items.map((i) => {
    if (!ids.has(i.id)) return i;
    if (i.volume > 0) next[i.id] = i.volume;
    return { ...i, volume: 0 };
  });
  return { items: out, memory: next };
}

/** 取消靜音：音量還原成記下的值，沒有記錄就是 100%；用掉的記憶一併清掉，也順手清掉已經不存在的片段 */
export function unmuteItems<T extends Vol>(items: T[], ids: Set<string>, memory: MuteMemory = {}, alive?: Set<string>): { items: T[]; memory: MuteMemory } {
  const next: MuteMemory = {};
  for (const [id, v] of Object.entries(memory)) if (!ids.has(id) && (!alive || alive.has(id))) next[id] = v;
  const out = items.map((i) => (ids.has(i.id) && i.volume === 0 ? { ...i, volume: clampVol(memory[i.id]) } : i));
  return { items: out, memory: next };
}

const clampVol = (v: number | undefined) => (typeof v === 'number' && v > 0 && v <= 4 ? v : 1);

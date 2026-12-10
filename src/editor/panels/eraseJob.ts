/** 智能全消的偵測、追蹤工作放在元件外面：切分頁不中斷，回來還看得到進度和偵測結果 */
import { create } from 'zustand';
import { parsePresets, type ErasePreset } from '../../lib/eraseTools';
import type { EraseRegion } from '../../lib/types';

interface EraseState {
  job: { kind: 'detect' | 'track'; mediaId: string; regionId?: string; progress: number; controller: AbortController } | null;
  /** 偵測到、還沒決定要不要加的框 */
  found: { mediaId: string; items: EraseRegion[]; checked: Set<string> } | null;
  presets: ErasePreset[];
}

const KEY = 'silhouette:erase-presets';
const read = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

export const useErase = create<EraseState>(() => ({ job: null, found: null, presets: parsePresets(read()) }));

export async function runEraseJob(
  info: { kind: 'detect' | 'track'; mediaId: string; regionId?: string },
  work: (signal: AbortSignal, progress: (p: number) => void) => Promise<void>,
  onError: (message: string) => void,
) {
  if (useErase.getState().job) return;
  const controller = new AbortController();
  useErase.setState({ job: { ...info, progress: 0, controller } });
  const progress = (p: number) => {
    const job = useErase.getState().job;
    if (job?.controller === controller) useErase.setState({ job: { ...job, progress: p } });
  };
  try {
    await work(controller.signal, progress);
  } catch (e) {
    if (!controller.signal.aborted) onError((e as Error).message);
  } finally {
    if (useErase.getState().job?.controller === controller) useErase.setState({ job: null });
  }
}

/** 取消工作並丟掉還沒套用的偵測結果（換專案時也用這個） */
export function cancelEraseJob() {
  useErase.getState().job?.controller.abort();
  useErase.setState({ job: null, found: null });
}

export function toggleFound(id: string) {
  const { found } = useErase.getState();
  if (!found) return;
  const checked = new Set(found.checked);
  checked.has(id) ? checked.delete(id) : checked.add(id);
  useErase.setState({ found: { ...found, checked } });
}

export function savePresets(presets: ErasePreset[]) {
  useErase.setState({ presets });
  try {
    localStorage.setItem(KEY, JSON.stringify(presets));
  } catch {
    /* 存不了就只留在這次 */
  }
}

/**
 * 智能混剪的狀態放在元件外面：切到別的分頁再回來，選的素材、設定、分析結果和計畫都還在，
 * 分析中的工作也會繼續跑、可以取消。換專案時全部清掉。
 */
import { create } from 'zustand';
import { analyzeMixSource } from '../../lib/mixEdit';
import { cleanSaved, cleanSettings, pickStyleFields, type SavedMixStyle } from '../../lib/mixStyles';
import { DEFAULT_MIX, photoSource, type MixSettings, type MixSource, type MixState, type MixStyleId } from '../../lib/mixPlan';
import type { Segment } from '../../lib/asr';
import type { MediaItem, ProjectData } from '../../lib/types';
import { reframeTo } from '../../lib/reframeAll';
import { notify } from '../../components/ui';
import type { MixWhere } from '../../lib/mixEdit';

export type Analyzed = MixSource & { segments?: Segment[] };

export interface MixFields {
  picked: string[];
  styleId: MixStyleId;
  settings: MixSettings;
  withCaptions: boolean;
  analyses: Record<string, Analyzed>;
  planning: boolean;
  ms: MixState;
  musicId: string;
  beat: { bpm: number; offset: number } | null;
  where: MixWhere;
  titleText: string;
  endText: string;
  muteBroll: boolean;
  reframe: boolean;
}

const LAST_KEY = 'pianke.mixLast';
const STYLES_KEY = 'pianke.mixStyles';
/** 上次用的風格與設定（重新整理後還在）；壞掉的資料換回預設 */
function lastUsed(): { styleId: MixStyleId; settings: MixSettings } {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null');
    if (!v) return { styleId: 'custom', settings: DEFAULT_MIX };
    return { styleId: (['custom', 'travel', 'food', 'event', 'unbox'].includes(v.styleId) ? v.styleId : 'custom') as MixStyleId, settings: cleanSettings(v.settings, DEFAULT_MIX) };
  } catch {
    return { styleId: 'custom', settings: DEFAULT_MIX };
  }
}
export const loadSavedStyles = (): SavedMixStyle[] => {
  try {
    return cleanSaved(JSON.parse(localStorage.getItem(STYLES_KEY) ?? '[]'), DEFAULT_MIX);
  } catch {
    return [];
  }
};
export const storeSavedStyles = (list: SavedMixStyle[]): boolean => {
  try {
    localStorage.setItem(STYLES_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
};
const initial = (): MixFields => ({ picked: [], ...lastUsed(), withCaptions: true, analyses: {}, planning: false, ms: {}, musicId: '', beat: null, where: 'end', titleText: '', endText: '', muteBroll: false, reframe: true });

interface MixStore {
  project: string | null;
  f: MixFields;
  running: { i: number; total: number; name: string; stage: string } | null;
  controller: AbortController | null;
}

export const useMix = create<MixStore>(() => ({ project: null, f: initial(), running: null, controller: null }));

type Setter<K extends keyof MixFields> = (v: MixFields[K] | ((p: MixFields[K]) => MixFields[K])) => void;

/** 像 useState 一樣用，但值存在 store，切分頁不會不見 */
export function useMixField<K extends keyof MixFields>(k: K): [MixFields[K], Setter<K>] {
  const value = useMix((s) => s.f[k]);
  const set: Setter<K> = (v) => useMix.setState((s) => ({ f: { ...s.f, [k]: typeof v === 'function' ? (v as (p: MixFields[K]) => MixFields[K])(s.f[k]) : v } }));
  return [value, set];
}

export function openMixProject(project: string | null) {
  const s = useMix.getState();
  if (s.project === project) return;
  s.controller?.abort();
  useMix.setState({ project, f: initial(), running: null, controller: null });
}

/** 素材庫多選後帶過來：影片和照片都收，其他種類略過 */
export function pickForMix(items: MediaItem[]) {
  const ids = items.filter((m) => m.kind === 'video' || m.kind === 'image').map((m) => m.id);
  useMix.setState((s) => ({ f: { ...s.f, picked: ids, planning: false, ms: {} } }));
  return ids.length;
}

export function cancelMix() {
  useMix.getState().controller?.abort();
  useMix.setState({ running: null, controller: null });
}

/** 分析還沒分析過的影片（照片不用分析）；全部完成就進入計畫畫面 */
export async function analyzeMix(medias: MediaItem[]) {
  if (useMix.getState().running) return;
  const photos = medias.filter((m) => m.kind === 'image');
  const todo = medias.filter((m) => m.kind === 'video' && !useMix.getState().f.analyses[m.id]);
  const controller = new AbortController();
  useMix.setState({ controller, running: { i: 0, total: todo.length, name: todo[0]?.name ?? '', stage: '準備中' } });
  const live = () => useMix.getState().controller === controller;
  try {
    const sec = useMix.getState().f.settings.photoSec;
    const photoMap = Object.fromEntries(photos.map((m) => [m.id, photoSource(m, sec) as Analyzed]));
    for (let i = 0; i < todo.length; i++) {
      const r = await analyzeMixSource(todo[i], (stage) => live() && useMix.setState({ running: { i, total: todo.length, name: todo[i].name, stage } }), controller.signal);
      useMix.setState((s) => ({ f: { ...s.f, analyses: { ...s.f.analyses, [todo[i].id]: r } } }));
    }
    useMix.setState((s) => ({ f: { ...s.f, analyses: { ...s.f.analyses, ...photoMap }, ms: {}, planning: true } }));
  } catch (e) {
    if (!controller.signal.aborted) notify((e as Error).message, 'error');
  } finally {
    if (live()) useMix.setState({ running: null, controller: null });
  }
}

/** 只替新接進來的片段構圖：橫的素材放進直式專案（或反過來）時依畫面重點位移，放不滿的用背景補 */
export async function reframeMixed(next: ProjectData, newIds: Set<string>): Promise<ProjectData> {
  const sub = { ...next, clips: next.clips.filter((c) => newIds.has(c.id)) };
  const conv = (await reframeTo(sub, next.aspect))(sub).data;
  const byId = new Map(conv.clips.map((c) => [c.id, c]));
  return { ...next, clips: next.clips.map((c) => byId.get(c.id) ?? c), backdrop: next.backdrop ?? conv.backdrop };
}

// 風格或設定一改就記下來，重新整理後接著用
let lastKey = '';
useMix.subscribe((s) => {
  const key = JSON.stringify([s.f.styleId, pickStyleFields(s.f.settings)]);
  if (key === lastKey) return;
  lastKey = key;
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify({ styleId: s.f.styleId, settings: pickStyleFields(s.f.settings) }));
  } catch {
    /* 存不了就算了 */
  }
});

import { inheritFilter } from '../lib/filterExtra';
import { create } from 'zustand';
import type { ClipFilter } from '../lib/filters';
import type { ProjectData, TrackKey } from '../lib/types';
import { mainDuration, totalDuration, trackOf } from '../lib/timeline';
import type { TimeRange } from '../lib/range';

export type SelItem = { type: 'clip' | 'audio' | 'caption' | 'sticker' | 'overlay' | 'marker'; id: string };
export type Selection = SelItem | null;
export type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

interface EditorState {
  projectId: string | null;
  name: string;
  data: ProjectData;
  /** 單選時的項目（屬性面板用）；多選時為 null */
  selection: Selection;
  /** 所有選取中的項目（框選／Shift 加選） */
  selected: SelItem[];
  time: number;
  /** 打開專案時主軌的長度：文字剪輯面板用它算「這次編輯剪掉了多少」 */
  baseDuration: number;
  playing: boolean;
  zoom: number;
  past: ProjectData[];
  future: ProjectData[];
  save: SaveState;
  /** 正在預覽上框選浮水印的素材 id */
  eraseEdit: string | null;
  setEraseEdit: (id: string | null) => void;
  /** 濾鏡面板的暫時預覽，不會存進專案：滑過試套、原圖比較、白平衡取色 */
  tryLook: { id: string; filter: ClipFilter } | null;
  lookView: 'after' | 'before' | 'split';
  /** 等使用者在畫面上點一下：白平衡、取膚色、點痘痘（r 是半徑，相對畫面寬） */
  pickMode: { kind: 'white' | 'skin' | 'spot'; id: string; r?: number } | null;
  compare: 'filter' | 'beauty' | 'all';
  beautyShow: string | null;
  /** 降噪前後試聽：true 時預覽播原聲 */
  denoiseBypass: boolean;
  setLook: (patch: Partial<Pick<EditorState, 'tryLook' | 'lookView' | 'pickMode' | 'compare' | 'beautyShow' | 'denoiseBypass'>>) => void;
  /** 選中的轉場接點：轉場套用在這個片段（和它前一段之間） */
  junction: string | null;
  setJunction: (clipId: string | null) => void;
  load: (id: string, name: string, data: ProjectData) => void;
  /** 一般編輯：記錄到復原歷史 */
  commit: (fn: (d: ProjectData) => ProjectData) => void;
  /** 拖曳中的連續更新：不記錄歷史，拖曳開始時先呼叫 checkpoint */
  live: (fn: (d: ProjectData) => ProjectData) => void;
  checkpoint: () => void;
  undo: () => void;
  redo: () => void;
  select: (s: Selection) => void;
  setSelected: (items: SelItem[]) => void;
  /** 鎖定／解鎖軌道（不記入復原歷史），鎖定時順便取消選取該軌的項目 */
  toggleLock: (track: TrackKey) => void;
  toggleSelect: (item: SelItem) => void;
  setTime: (t: number) => void;
  /** 入點／出點範圍（只存在這次編輯）與是否循環播放 */
  range: TimeRange | null;
  loop: boolean;
  setRange: (r: TimeRange | null) => void;
  setLoop: (on: boolean) => void;
  setPlaying: (p: boolean) => void;
  setZoom: (z: number) => void;
  /** 預覽播放速度（只影響預覽）與獨奏的軌道（只影響預覽，不存檔） */
  previewRate: number;
  setPreviewRate: (r: number) => void;
  solo: string | null;
  hideCaptions: boolean;
  setHideCaptions: (on: boolean) => void;
  setSolo: (s: string | null) => void;
  /** 要求時間軸縮放到看得到整支影片（時間軸收到變化後執行） */
  fitTick: number;
  requestFit: () => void;
  setName: (n: string) => void;
  setSave: (s: SaveState) => void;
}

const HISTORY = 100;

const withDuration = (d: ProjectData): ProjectData => ({ ...d, duration: totalDuration(d) });

const empty: ProjectData = { aspect: '9:16', media: [], clips: [], audio: [], captions: [], stickers: [], overlays: [], markers: [], duration: 0 };

export const useEditor = create<EditorState>((set, get) => ({
  projectId: null,
  name: '',
  data: empty,
  selection: null,
  selected: [],
  time: 0,
  range: null,
  loop: false,
  baseDuration: 0,
  playing: false,
  zoom: 60,
  previewRate: 1,
  solo: null,
  hideCaptions: false,
  fitTick: 0,
  requestFit: () => set({ fitTick: get().fitTick + 1 }),
  past: [],
  future: [],
  save: 'saved',
  eraseEdit: null,
  setEraseEdit: (eraseEdit) => set({ eraseEdit }),
  tryLook: null,
  lookView: 'after',
  pickMode: null,
  compare: 'filter',
  beautyShow: null,
  denoiseBypass: false,
  setLook: (patch) => set(patch),
  junction: null,
  setJunction: (junction) => set({ junction }),
  load: (projectId, name, data) =>
    set({
      projectId,
      name,
      data: withDuration({ ...empty, ...data, audio: data.audio ?? [], stickers: data.stickers ?? [], overlays: data.overlays ?? [], markers: data.markers ?? [] }),
      past: [],
      future: [],
      selection: null,
      selected: [],
      time: 0,
      range: null,
      loop: false,
      baseDuration: mainDuration(data.clips),
      playing: false,
      eraseEdit: null,
      tryLook: null,
      lookView: 'after',
      pickMode: null,
      beautyShow: null,
      denoiseBypass: false,
      junction: null,
      save: 'saved',
    }),
  commit: (fn) => {
    const { data, past } = get();
    let next = fn(data);
    if (next === data) return;
    // 專案預設濾鏡：新加入、之前沒用過的素材自動套用
    if (next.defaultFilter && (next.clips !== data.clips || next.overlays !== data.overlays)) {
      const clips = inheritFilter(data.clips, next.clips, next.defaultFilter);
      const overlays = inheritFilter(data.overlays, next.overlays, next.defaultFilter);
      if (clips !== next.clips || overlays !== next.overlays) next = { ...next, clips, overlays };
    }
    set({ data: withDuration(next), past: [...past.slice(-HISTORY), data], future: [], save: 'dirty' });
  },
  live: (fn) => set({ data: withDuration(fn(get().data)), save: 'dirty' }),
  checkpoint: () => set({ past: [...get().past.slice(-HISTORY), get().data], future: [] }),
  undo: () => {
    const { past, data, future } = get();
    if (!past.length) return;
    set({ data: past[past.length - 1], past: past.slice(0, -1), future: [data, ...future], save: 'dirty', selection: null, selected: [] });
  },
  redo: () => {
    const { past, data, future } = get();
    if (!future.length) return;
    set({ data: future[0], future: future.slice(1), past: [...past, data], save: 'dirty', selection: null, selected: [] });
  },
  select: (selection) => set({ selection, selected: selection ? [selection] : [] }),
  setSelected: (selected) => set({ selected, selection: selected.length === 1 ? selected[0] : null }),
  toggleLock: (track) => {
    const { data, selected } = get();
    const locked = !data.locks?.[track];
    // 字幕依重疊分到的列各自獨立，要用 trackOf 才知道這句字幕實際落在哪一列
    const keep = locked ? selected.filter((s) => (s.type === 'clip' ? 'main' : s.type === 'caption' ? trackOf(s, data) : s.type) !== track) : selected;
    set({
      data: { ...data, locks: { ...data.locks, [track]: locked } },
      selected: keep,
      selection: keep.length === 1 ? keep[0] : null,
      save: 'dirty',
    });
  },
  toggleSelect: (item) => {
    const cur = get().selected;
    const selected = cur.some((s) => s.id === item.id) ? cur.filter((s) => s.id !== item.id) : [...cur, item];
    set({ selected, selection: selected.length === 1 ? selected[0] : null });
  },
  setTime: (time) => set({ time }),
  setRange: (range) => set({ range, loop: range ? get().loop : false }),
  setLoop: (loop) => set({ loop }),
  setPlaying: (playing) => set({ playing }),
  setZoom: (zoom) => set({ zoom: Math.min(400, Math.max(8, zoom)) }),
  setPreviewRate: (previewRate) => set({ previewRate }),
  setSolo: (solo) => set({ solo }),
  setHideCaptions: (hideCaptions) => set({ hideCaptions }),
  setName: (name) => set({ name, save: 'dirty' }),
  setSave: (save) => set({ save }),
}));

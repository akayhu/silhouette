import { hydrateLocalMedia } from '../lib/localMedia';
import { loadBundle, makeBundle, missingMedia, saveBundle } from '../lib/crossClip';
import { nudgeItems, NUDGE_STEP, NUDGE_BIG } from '../lib/nudge';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Search, SlidersHorizontal, ArrowLeft, ArrowRightLeft, AudioLines, Clapperboard, Download, Eraser, Compass, Film, History, Keyboard, Loader2, Mic, Moon, PanelRight, PanelTop, Music, Palette, Redo2, ScanFace, Smile, Sparkles, Sun, Table, TextCursorInput, Type, Undo2, WandSparkles } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { Engine } from '../lib/engine';
import { aspectSize, isLocked, trimAt, type TrimSide, splitAudioAt, splitCaptionAt, splitMainAt, splitOverlayAt, splitStickerAt, removeItems, trackOf, clipAt, layoutMain, mainDuration } from '../lib/timeline';
import { ensureUnlocked } from './locks';
import { groupSelection, ungroupSelection } from './groupActions';
import { setIn, setOut } from './rangeActions';
import { actionFor } from '../lib/shortcuts';
import { useShortcuts } from './shortcutStore';
import { previewStep } from '../lib/rangePreview';
import { uid } from '../lib/format';
import type { Aspect, MediaItem } from '../lib/types';
import { Button, Logo, notify, useToast } from '../components/ui';
import { useEditor } from './store';
import { Preview } from './Preview';
import { cancelProxies, ensureProxies } from '../lib/proxy';
import { SmallScreenNotice } from './SmallScreenNotice';
import { useToolNav } from './toolNav';
import { ToolTabs } from './ToolTabs';
import { Timeline } from './Timeline';
import { Inspector } from './Inspector';
import { MediaPanel, patchMedia } from './panels/MediaPanel';
import { MusicPanel } from './panels/MusicPanel';
import { TextPanel } from './panels/TextPanel';
import { TranscriptPanel } from './panels/TranscriptPanel';
import { copyItems, duplicateItems, insertFreeze, pasteItems, type Copied } from '../lib/clipboard';
import { onFontsChange } from '../lib/customFonts';
import { nextCut } from '../lib/cuts';
import { captureSourceFrame } from '../lib/frameCapture';
import { saveLocalFile } from '../lib/localMedia';
import { VoicePanel } from './panels/VoicePanel';
import type { RecordPlayback } from './panels/RecordCaption';
import { AIPanel } from './panels/AIPanel';
import { freezeErase } from '../lib/eraseTools';
import { cancelEraseJob } from './panels/eraseJob';
import { cancelAiJob } from './panels/aiJob';
import { ErasePanel } from './panels/ErasePanel';
import { TransitionPanel } from './panels/TransitionPanel';
import { StickerPanel } from './panels/StickerPanel';
import { FilterPanel } from './panels/FilterPanel';
import { BeautyPanel } from './panels/BeautyPanel';
import { DenoisePanel } from './panels/DenoisePanel';
import { SmartEditPanel } from './panels/SmartEditPanel';
import { openSmartProject } from './panels/smartJob';
import { openMixProject } from './panels/mixJob';
import { MixPanel } from './panels/MixPanel';
import { ExportDialog } from './ExportDialog';
import { CommandPalette } from './CommandPalette';
import { neighborMarker } from '../lib/timelineView';
import type { ProjectHit } from '../lib/commands';
import { setCaptionEdge, ShortcutsDialog } from './Shortcuts';
import { LAYOUT_DEFAULT, Splitter, useEditorLayout } from './Splitter';
import { Guide, guideEnabled } from './Guide';
import { CoverDialog } from './CoverDialog';
import { ShotTable } from './ShotTable';
import { HistoryDialog } from './HistoryDialog';
import { importAndPlace } from './panels/MediaPanel';
import { ImportStatus } from './ImportStatus';
import { readDropped } from '../lib/dropFiles';
import { usePreviewQuality } from './previewQuality';
import { getTimeMode, subscribeTimeMode } from '../lib/format';
import { snapshotNow } from './snapshot';
import { setFrameCapture } from './frameCapture';
import { AutoEditDialog } from './AutoEditDialog';
import { useProjectPersistence } from './useProjectPersistence';
import { NavigationWarning, PersistenceLoading, PersistenceNotice, SaveBadge } from './PersistenceUI';


const tabs = [
  { id: 'media', label: '素材', icon: Film },
  { id: 'smart', label: '智能剪輯', icon: WandSparkles },
  { id: 'mix', label: '智能混剪', icon: Clapperboard },
  { id: 'music', label: '音樂', icon: Music },
  { id: 'text', label: '字幕', icon: Type },
  { id: 'transcript', label: '文字剪輯', icon: TextCursorInput },
  { id: 'sticker', label: '貼紙特效', icon: Smile },
  { id: 'filter', label: '濾鏡', icon: Palette },
  { id: 'beauty', label: '美肌', icon: ScanFace },
  { id: 'denoise', label: '降噪', icon: Mic },
  { id: 'transition', label: '轉場', icon: ArrowRightLeft },
  { id: 'voice', label: '配音', icon: AudioLines },
  { id: 'ai', label: 'AI 工具', icon: Sparkles },
  { id: 'erase', label: '智能全消', icon: Eraser },
] as const;
type Tab = (typeof tabs)[number]['id'];

/** 定格預設停幾秒 */
const FREEZE_SECONDS = 2;

export default function Editor() {
  const { id } = useParams<{ id: string }>();
  useEffect(() => cancelAiJob, [id]);
  useEffect(() => cancelEraseJob, [id]);
  useEffect(() => {
    openSmartProject(id ?? null);
    openMixProject(id ?? null);
    return () => {
      openSmartProject(null);
      openMixProject(null);
    };
  }, [id]);
  const { user } = useAuth();
  const tabKey = `pianke:editor-tab:${id}`;
  const [tab, setTab] = useState<Tab>(() => {
    try { const v = localStorage.getItem(tabKey); return tabs.some((t) => t.id === v) ? (v as Tab) : 'media'; } catch { return 'media'; }
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const toolsScroll = useRef<HTMLDivElement>(null);
  const scrolls = useRef<Record<string, number>>({});
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 1023px)').matches);
  useEffect(() => {
    const q = window.matchMedia('(max-width: 1023px)');
    const on = () => setCompact(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  const [exporting, setExporting] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  // 首次使用引導：新專案（主軌還沒有影片）預設打開，其他工具收起來
  const [guide, setGuide] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const [shotTableOpen, setShotTableOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  // 貼上圖片：從別處複製的圖片直接 Ctrl／⌘+V 貼進來，加進素材庫並接在主軌最後
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('[role="dialog"]')) return;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => /^(image|video|audio)\//.test(f.type));
      if (!files.length) return;
      e.preventDefault();
      void importAndPlace(files.map((file) => ({ file: file.name ? file : new File([file], `貼上的圖片.${(file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: file.type }) })));
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);
  // 從桌面拖檔案到編輯器任何地方都能加入（有自己接收區的地方各自處理）；不讓瀏覽器直接打開檔案
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files') || e.defaultPrevented) return;
      e.preventDefault();
      if (document.querySelector('[role="dialog"]')) return;
      void readDropped(e.dataTransfer).then((got) => importAndPlace(got));
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);
  const previewSide = usePreviewQuality((s) => s.side);
  // 時間顯示格式改了，整個編輯器要重畫
  useSyncExternalStore(subscribeTimeMode, getTimeMode);
  // 循環播放：播到出點就跳回入點
  useEffect(
    () =>
      useEditor.subscribe((s, prev) => {
        if (s.loop && s.range && s.playing && s.time !== prev.time && s.time >= s.range.end - 0.02) engineRef.current?.seek(s.range.start);
      }),
    [],
  );
  // 每 10 分鐘自動存一份版本（內容和上一份一樣會自動略過）
  useEffect(() => {
    const timer = window.setInterval(() => void snapshotNow('自動存檔'), 10 * 60_000);
    return () => window.clearInterval(timer);
  }, []);
  // 工具區寬度、預覽寬度、時間軸高度：拖曳分隔線調整，記在這台瀏覽器
  const [layout, setLayout] = useEditorLayout();
  const dragFrom = useRef(layout);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tryLook = useEditor((s) => s.tryLook);
  const lookView = useEditor((s) => s.lookView);
  const compare = useEditor((s) => s.compare);
  const beautyShow = useEditor((s) => s.beautyShow);
  const denoiseBypass = useEditor((s) => s.denoiseBypass);
  const engineRef = useRef<Engine | null>(null);
  const persistence = useProjectPersistence(user?.id, id, () => useEditor.getState().data.cover?.thumb ?? thumbnail(canvasRef.current));
  const projectLoaded = useEditor((s) => s.projectId === id);
  const loaded = projectLoaded && persistence.ready;
  const data = useEditor((s) => s.data);
  const name = useEditor((s) => s.name);
  const junction = useEditor((s) => s.junction);
  useEffect(() => {
    if (junction) setTab('transition');
  }, [junction]);
  const mixRequest = useToolNav((s) => s.mix);
  useEffect(() => {
    if (mixRequest) setTab('mix');
  }, [mixRequest]);
  const backdropRequest = useToolNav((s) => s.backdrop);
  useEffect(() => {
    if (backdropRequest) setTab('filter');
  }, [backdropRequest]);
  // 高解析度影片在背景轉成預覽用的小檔（匯出仍用原檔）
  const mediaList = useEditor((s) => s.data.media);
  useEffect(() => {
    if (!loaded) return;
    ensureProxies(mediaList, (mediaId, proxy) => patchMedia(new Map([[mediaId, { proxy }]])));
  }, [loaded, mediaList]);
  useEffect(() => () => cancelProxies(), []);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);

  // 建立播放引擎（換比例時重建畫布尺寸即可）
  useEffect(() => {
    if (!loaded || !canvasRef.current) return;
    const engine = new Engine(canvasRef.current, { speakers: true, watermark: user?.plan !== 'pro', proxy: true });
    engine.onTime = (t) => useEditor.getState().setTime(t);
    engine.onEnded = () => useEditor.getState().setPlaying(false);
    engine.setData(useEditor.getState().data);
    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
    // 切換版面時預覽的畫布會重建，引擎也要接到新的畫布
  }, [loaded, id, persistence.generation, layout.mode]);

  useEffect(() => {
    engineRef.current?.setWatermark(user?.plan !== 'pro');
  }, [user?.plan]);
  // 預覽播放速度與獨奏：只影響預覽。換專案時回到 1× 和不獨奏
  const previewRate = useEditor((s) => s.previewRate);
  const solo = useEditor((s) => s.solo);
  const hideCaptions = useEditor((s) => s.hideCaptions);
  useEffect(() => {
    useEditor.getState().setPreviewRate(1);
    useEditor.getState().setSolo(null);
    useEditor.getState().setHideCaptions(false);
  }, [id]);
  useEffect(() => {
    engineRef.current?.setPreviewRate(previewRate);
    engineRef.current?.setSolo(solo);
    engineRef.current?.setHideCaptions(hideCaptions);
  }, [previewRate, solo, hideCaptions, loaded, id, persistence.generation, layout.mode]);

  useEffect(() => {
    if (loaded) setGuide(guideEnabled() && useEditor.getState().data.clips.length === 0);
  }, [loaded, id]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { width, height } = aspectSize(data.aspect, previewSide);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    // 滑過濾鏡試套：只換畫面，不改專案內容
    const swap = <T extends { id: string; filter?: unknown }>(list: T[]) => list.map((c) => (c.id === tryLook!.id ? { ...c, filter: tryLook!.filter } : c));
    engineRef.current?.setData(tryLook ? { ...data, clips: swap(data.clips), overlays: swap(data.overlays) } : data);
  }, [data, layout.mode, previewSide, tryLook]);

  useEffect(() => engineRef.current?.setLookView(lookView, compare), [lookView, compare]);
  useEffect(() => engineRef.current?.setBeautyShow(beautyShow), [beautyShow]);
  useEffect(() => {
    if (engineRef.current) engineRef.current.denoiseBypass = denoiseBypass;
  }, [denoiseBypass]);
  const sourcePointAt = useCallback((id: string, x: number, y: number) => engineRef.current?.sourcePointAt(id, x, y) ?? null, []);

  const togglePlay = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.playing) {
      engine.pause();
      useEditor.getState().setPlaying(false);
    } else {
      engine.play();
      useEditor.getState().setPlaying(true);
    }
  }, []);

  useEffect(() => {
    if (exporting) {
      engineRef.current?.pause();
      useEditor.getState().setPlaying(false);
    }
  }, [exporting]);

  const seek = useCallback((t: number) => engineRef.current?.seek(t), []);
  const getLevels = useCallback((): [number, number] => engineRef.current?.getLevels() ?? [0, 0], []);
  // 屬性面板裡的小工具（例如波形放大）請編輯器移動播放頭
  useEffect(() => {
    const onSeek = (e: Event) => {
      const t = (e as CustomEvent<number>).detail;
      if (typeof t === 'number' && Number.isFinite(t)) seek(Math.max(0, t));
    };
    window.addEventListener('silhouette:seek', onSeek);
    return () => window.removeEventListener('silhouette:seek', onSeek);
  }, [seek]);

  // 試聽選取：依序播放幾段時間，播完停下；使用者自己暫停或拖到別處就不再接手
  const previewStop = useRef<(() => void) | null>(null);
  const playRanges = useCallback((ranges: [number, number][]) => {
    previewStop.current?.();
    const engine = engineRef.current;
    if (!engine || !ranges.length) return;
    let index = 0;
    const stop = (pause: boolean) => {
      unsubscribe();
      previewStop.current = null;
      if (pause && engine.playing) {
        engine.pause();
        useEditor.getState().setPlaying(false);
      }
    };
    engine.seek(ranges[0][0]);
    if (!engine.playing) {
      engine.play();
      useEditor.getState().setPlaying(true);
    }
    const unsubscribe = useEditor.subscribe((s) => {
      const step = previewStep(ranges, index, s.time, s.playing);
      if (step.kind === 'next') {
        index = step.index;
        engine.seek(ranges[index][0]);
      } else if (step.kind === 'done') stop(true);
      else if (step.kind === 'cancel') stop(false);
    });
    previewStop.current = () => stop(false);
  }, []);
  useEffect(() => () => previewStop.current?.(), []);

  const split = useCallback(() => {
    const { selection, time, commit, data } = useEditor.getState();
    if (!ensureUnlocked(selection ? trackOf(selection, data) : 'main')) return;
    if (selection?.type === 'audio') commit((d) => splitAudioAt(d, selection.id, time));
    else if (selection?.type === 'caption') commit((d) => splitCaptionAt(d, selection.id, time));
    else if (selection?.type === 'sticker') commit((d) => splitStickerAt(d, selection.id, time));
    else if (selection?.type === 'overlay') commit((d) => splitOverlayAt(d, selection.id, time));
    else commit((d) => splitMainAt(d, time));
  }, []);

  /** 向左／向右裁剪：剪掉選取項目（沒選就是播放頭所在的主軌片段）在播放頭左邊或右邊的部分 */
  const trim = useCallback((side: TrimSide) => {
    const { selected, time, data, commit } = useEditor.getState();
    const result = trimAt(data, selected, time, side);
    if (!result.trimmed) {
      const anyLocked = (selected.length ? selected.map((s) => trackOf(s, data)) : ['main' as const]).some((t) => isLocked(data, t));
      if (anyLocked) return void ensureUnlocked(...(selected.length ? selected.map((s) => trackOf(s, data)) : ['main' as const]));
      return notify(selected.length ? '播放頭要在選取的項目中間，而且兩邊都至少留 0.1 秒' : '播放頭要在主軌片段中間，或先點選要裁剪的項目', 'info');
    }
    commit(() => result.data);
    // 向左裁剪主軌後，後面的內容往前補，播放頭移到接起來的地方
    if (side === 'left' && result.main) seek(result.main[0]);
  }, [seek]);

  const removeSelected = useCallback(() => {
    const { selected, commit, select, data } = useEditor.getState();
    if (!selected.length) return;
    // 標記不屬於任何軌道，不受鎖定影響，跟其他項目分開處理
    const markerIds = new Set(selected.filter((s) => s.type === 'marker').map((s) => s.id));
    const rest = selected.filter((s) => s.type !== 'marker');
    // 刪主軌片段會波紋移動其他軌；主軌鎖定時整個不動
    if (rest.some((s) => s.type === 'clip') && !ensureUnlocked('main')) return;
    if (rest.length && rest.every((s) => isLocked(data, trackOf(s, data)))) return void ensureUnlocked(trackOf(rest[0], data));
    commit((d) => {
      let next = rest.length ? removeItems(d, rest) : d;
      if (markerIds.size) next = { ...next, markers: next.markers.filter((m) => !markerIds.has(m.id)) };
      return next;
    });
    select(null);
  }, []);

  const selectAll = useCallback(() => {
    const { data, setSelected } = useEditor.getState();
    const all = [
      ...data.captions.map((c) => ({ type: 'caption' as const, id: c.id })),
      ...data.stickers.map((st) => ({ type: 'sticker' as const, id: st.id })),
      ...data.overlays.map((o) => ({ type: 'overlay' as const, id: o.id })),
      ...data.clips.map((c) => ({ type: 'clip' as const, id: c.id })),
      ...data.audio.map((a) => ({ type: 'audio' as const, id: a.id })),
    ];
    setSelected(all.filter((i) => !isLocked(data, trackOf(i, data))));
  }, []);

  /** 跳到上一個／下一個標記 */
  const gotoMarker = useCallback((dir: 'prev' | 'next') => {
    const st = useEditor.getState();
    const m = neighborMarker(st.data.markers, st.time, dir);
    if (!m) return;
    engineRef.current?.seek(m.time);
    st.select({ type: 'marker', id: m.id });
  }, []);

  /** 在播放頭加一個時間軸標記 */
  const addMarker = useCallback(() => {
    const { time, commit, select } = useEditor.getState();
    const id = uid();
    commit((d) => ({ ...d, markers: [...d.markers, { id, time }].sort((a, b) => a.time - b.time) }));
    select({ type: 'marker', id });
  }, []);

  // 自訂字型載入好、或之後新增移除時，重畫預覽
  useEffect(() => onFontsChange(() => engineRef.current?.render()), []);
  // 複製的內容只留在這次編輯的記憶體裡
  const clipboard = useRef<Copied | null>(null);
  const [, setClipboardVersion] = useState(0);
  const toast = useToast();
  const apply = useCallback((result: ReturnType<typeof pasteItems>) => {
    if (!result.pasted.length) return false;
    const { commit, setSelected } = useEditor.getState();
    commit(() => result.data);
    setSelected(result.pasted.filter((p) => p.type !== 'marker'));
    return true;
  }, []);
  const copy = useCallback(() => {
    const { data, selected } = useEditor.getState();
    const copied = copyItems(data, selected);
    if (!copied) return false;
    clipboard.current = copied;
    // 同時暫存一份在這台電腦，到別的專案也能貼上
    saveBundle(makeBundle(copied, data.media));
    setClipboardVersion((v) => v + 1);
    return true;
  }, []);
  const paste = useCallback(async () => {
    let { data } = useEditor.getState();
    const { time, projectId } = useEditor.getState();
    const stored = loadBundle();
    const copied = clipboard.current ?? stored?.copied;
    if (!copied) return;
    // 從別的專案複製來的：缺的素材從這台電腦的素材庫補進來
    const missing = stored ? missingMedia(data, stored) : [];
    if (missing.length) {
      const hydrated = (await hydrateLocalMedia({ ...data, media: missing })).media;
      if (useEditor.getState().projectId !== projectId) return;
      data = { ...useEditor.getState().data, media: [...useEditor.getState().data.media, ...hydrated] };
      const lost = hydrated.filter((m) => !m.url).length;
      if (lost) toast(`有 ${lost} 個素材在這台電腦找不到檔案，貼上後請到素材庫重新提供`, 'info');
    }
    if (!apply(pasteItems(data, copied, time))) toast('要貼上的軌道已鎖定', 'info');
  }, [apply, toast]);
  const duplicate = useCallback(() => {
    const { data, selected } = useEditor.getState();
    if (!selected.length) return toast('先點選要重複的片段', 'info');
    if (!apply(duplicateItems(data, selected))) toast('這個項目的軌道已鎖定', 'info');
  }, [apply, toast]);
  const freeze = useCallback(async () => {
    const { data, time, projectId } = useEditor.getState();
    const hit = clipAt(layoutMain(data.clips), Math.min(time, Math.max(0, mainDuration(data.clips) - 0.01)));
    const media = data.media.find((m) => m.id === hit?.mediaId);
    if (!hit || media?.kind !== 'video') return toast('把播放頭移到影片上才能定格', 'info');
    if (!ensureUnlocked('main')) return;
    engineRef.current?.pause();
    useEditor.getState().setPlaying(false);
    try {
      const frame = await captureSourceFrame(media.url, hit.in + (time - hit.start) * hit.speed);
      const id = uid();
      const saved = await saveLocalFile(id, frame.blob, '定格畫面.jpg');
      const state = useEditor.getState();
      if (state.projectId !== projectId) return;
      const image: MediaItem = { id, name: '定格畫面', kind: 'image', url: saved.url, duration: FREEZE_SECONDS, width: frame.width, height: frame.height, thumb: frame.thumb, erase: freezeErase(media.erase, hit.in + (time - hit.start) * hit.speed), origin: 'upload', local: saved.local };
      const result = insertFreeze(state.data, time, id, FREEZE_SECONDS);
      if (!result) return;
      state.commit(() => ({ ...result.data, media: [...result.data.media, image] }));
      state.select({ type: 'clip', id: result.id });
      toast(`已插入 ${FREEZE_SECONDS} 秒定格，拖片段右緣可以調長短`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [toast]);
  const snapshot = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !useEditor.getState().data.clips.length) return toast('先加入影片才有畫面可以存', 'info');
    engineRef.current?.render();
    canvas.toBlob((blob) => {
      if (!blob) return toast('存不了這一格畫面', 'error');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${(useEditor.getState().name || '畫面').replace(/[\\/:*?"<>|]+/g, '_')}-${useEditor.getState().time.toFixed(1)}秒.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      toast('已下載目前畫面', 'success');
    }, 'image/png');
  }, [toast]);

  // 素材面板的「擷取目前畫面」用
  useEffect(() => {
    setFrameCapture(async () => {
      const canvas = canvasRef.current;
      if (!canvas || !useEditor.getState().data.clips.length) return null;
      engineRef.current?.render();
      return new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    });
    return () => setFrameCapture(null);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      // ⌘K / Ctrl+K：命令面板（輸入框裡也可以叫出來）
      if (loaded && (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      if (!loaded || document.querySelector('[role="dialog"]') || el?.closest?.('input, textarea, select, [contenteditable]')) return;
      // Alt＋方向鍵：把選取的字幕、貼紙、疊加在畫面上微調位置（加 Shift 一次移得多）
      if (e.altKey && !e.metaKey && !e.ctrlKey && e.code.startsWith('Arrow')) {
        const step = e.shiftKey ? NUDGE_BIG : NUDGE_STEP;
        const dx = e.code === 'ArrowLeft' ? -step : e.code === 'ArrowRight' ? step : 0;
        const dy = e.code === 'ArrowUp' ? -step : e.code === 'ArrowDown' ? step : 0;
        const st = useEditor.getState();
        const movable = st.selected.filter((s) => s.type === 'caption' || s.type === 'sticker' || s.type === 'overlay');
        if (movable.length) {
          e.preventDefault();
          // 連按時合併成一筆復原紀錄的效果交給 commit 自己處理，這裡每次都記一筆
          st.commit((d) => nudgeItems(d, movable, dx, dy).data);
        }
        return;
      }
      // 可自訂的快捷鍵：依使用者目前的設定比對
      const action = actionFor(e, useShortcuts.getState().overrides);
      if (action) {
        e.preventDefault();
        switch (action) {
          case 'play':
          case 'play2':
            togglePlay();
            break;
          case 'back':
          case 'forward': {
            const step = e.shiftKey ? 5 : 1;
            seek(Math.max(0, useEditor.getState().time + (action === 'back' ? -step : step)));
            break;
          }
          case 'split':
            split();
            break;
          case 'trimLeft':
            trim('left');
            break;
          case 'trimRight':
            trim('right');
            break;
          case 'marker':
            addMarker();
            break;
          case 'markerPrev':
            gotoMarker('prev');
            break;
          case 'markerNext':
            gotoMarker('next');
            break;
          case 'setIn':
            setIn();
            break;
          case 'setOut':
            setOut();
            break;
          case 'group':
            groupSelection(toast);
            break;
          case 'ungroup':
            ungroupSelection(toast);
            break;
          case 'duplicate':
            duplicate();
            break;
          case 'fit':
            useEditor.getState().requestFit();
            break;
        }
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      } else if (mod && e.key.toLowerCase() === 'c') {
        // 沒有選取時間軸項目時，保留瀏覽器原本的複製（例如選取了說明文字）
        if (!window.getSelection()?.toString() && copy()) e.preventDefault();
      } else if (mod && e.key.toLowerCase() === 'v' && (clipboard.current || loadBundle())) {
        e.preventDefault();
        void paste();
      } else if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        selectAll();
      } else if (e.key === 'Escape') {
        useEditor.getState().select(null);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        removeSelected();
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcuts(true);
      } else if (!mod && (e.key === '[' || e.key === ']')) {
        e.preventDefault();
        setCaptionEdge(e.key === '[' ? 'start' : 'end');
      } else if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        seek(e.key === 'Home' ? 0 : useEditor.getState().data.duration);
      } else if (!mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        const { data, time } = useEditor.getState();
        seek(nextCut(data.clips, time, e.key === 'ArrowDown' ? 1 : -1));
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const step = e.shiftKey ? 1 : 1 / 30;
        seek(useEditor.getState().time + (e.key === 'ArrowLeft' ? -step : step));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loaded, togglePlay, split, trim, removeSelected, selectAll, addMarker, gotoMarker, seek, undo, redo, copy, paste, duplicate]);

  const openExport = () => {
    engineRef.current?.pause();
    useEditor.getState().setPlaying(false);
    setExporting(true);
  };
  /** 命令面板選了某個功能 */
  const runCommand = (cid: string) => {
    if (cid.startsWith('tab:')) {
      setGuide(false);
      return changeTab(cid.slice(4) as Tab);
    }
    const st = useEditor.getState();
    switch (cid) {
      case 'split': return split();
      case 'marker': return addMarker();
      case 'markerPrev': return gotoMarker('prev');
      case 'markerNext': return gotoMarker('next');
      case 'export': return st.data.duration ? openExport() : toast('時間軸還沒有內容可以匯出', 'info');
      case 'undo': return st.undo();
      case 'redo': return st.redo();
      case 'play': return togglePlay();
      case 'fit': return st.requestFit();
      case 'theme': return setLayout({ theme: layout.theme === 'dark' ? 'light' : 'dark' });
      case 'layout': return setLayout({ mode: layout.mode === 'top' ? 'side' : 'top' });
      case 'guide': return setGuide((g) => !g);
      case 'history': return setHistoryOpen(true);
      case 'shots': return st.data.clips.length ? setShotTableOpen(true) : toast('主軌上還沒有影片', 'info');
      case 'shortcuts': return setShortcuts(true);
      case 'speed1': return st.setPreviewRate(1);
      case 'speed2': return st.setPreviewRate(2);
      case 'speedHalf': return st.setPreviewRate(0.5);
    }
  };
  const jumpToHit = (hit: ProjectHit) => {
    seek(hit.time);
    if (hit.kind === 'caption' || hit.kind === 'translation') useEditor.getState().select({ type: 'caption', id: hit.id });
    else if (hit.kind === 'marker') useEditor.getState().select({ type: 'marker', id: hit.id });
  };

  if (!loaded) return <PersistenceLoading persistence={persistence} />;

  // 編輯器各區塊；依版面模式（預覽在右側／上方）排列
  const changeTab = (id: Tab) => {
    if (toolsScroll.current) scrolls.current[tab] = toolsScroll.current.scrollTop;
    setTab(id);
    try { localStorage.setItem(tabKey, id); } catch { /* 只記在這次 */ }
    if (id !== 'erase') useEditor.getState().setEraseEdit(null);
  };
  // 錄口白時畫面跟著播放；時間軸是空的或已經到結尾就只錄音
  const playFrom = async (muted: boolean) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.muted = muted;
    if (engine.time >= engine.duration - 0.05) return;
    await engine.play();
    useEditor.getState().setPlaying(true);
  };
  const haltPlayback = () => {
    engineRef.current?.pause();
    useEditor.getState().setPlaying(false);
  };
  const recordPlayback: RecordPlayback = {
    cue: (at) => {
      haltPlayback();
      seek(at);
    },
    start: (at, muted) => {
      seek(at);
      return playFrom(muted);
    },
    pause: haltPlayback,
    resume: playFrom,
    stop: () => {
      haltPlayback();
      if (engineRef.current) engineRef.current.muted = false;
    },
  };
  const toolsContent = (
    <div ref={(el) => { toolsScroll.current = el; if (el && el.dataset.tab !== tab) { el.dataset.tab = tab; requestAnimationFrame(() => { el.scrollTop = scrolls.current[tab] ?? 0; }); } }} onScroll={(e) => { scrolls.current[tab] = e.currentTarget.scrollTop; }} className="min-h-0 flex-1 overflow-y-auto">
      {tab === 'media' && <MediaPanel />}
      {tab === 'smart' && <SmartEditPanel seek={seek} />}
      {tab === 'mix' && <MixPanel />}
      {tab === 'music' && <MusicPanel seek={seek} />}
      {tab === 'text' && <TextPanel seek={seek} onOpenVoice={() => changeTab('voice')} />}
      {tab === 'transcript' && <TranscriptPanel seek={seek} playRanges={playRanges} />}
      {tab === 'voice' && <VoicePanel playback={recordPlayback} />}
      {tab === 'sticker' && <StickerPanel />}
      {tab === 'filter' && <FilterPanel />}
      {tab === 'beauty' && <BeautyPanel />}
      {tab === 'denoise' && <DenoisePanel seek={seek} togglePlay={togglePlay} />}
      {tab === 'transition' && <TransitionPanel seek={seek} togglePlay={togglePlay} />}
      {tab === 'ai' && <AIPanel onOpenTranscript={() => changeTab('transcript')} seek={seek} playRanges={playRanges} />}
      {tab === 'erase' && <ErasePanel onCompare={(on) => engineRef.current?.setBypassErase(on)} />}
    </div>
  );
  const toolsPanel = (
    <section className={`flex flex-col border-r border-line bg-surface ${compact ? 'min-w-0 flex-1' : 'shrink-0'}`} style={compact ? undefined : { width: layout.tools }}>
      {/* 工具列：放在素材區上方，橫向排列 */}
      <ToolTabs tabs={tabs} value={tab} onChange={changeTab} />
      {toolsContent}
    </section>
  );
  const guidePanel = (
    <div className="flex min-w-0 flex-1 justify-center bg-surface">
      <div className="flex w-full max-w-[560px] min-w-0 flex-col border-x border-line">
        <Guide
          onExpandTools={() => setGuide(false)}
          onExport={openExport}
          seek={seek}
          play={() => {
            if (!engineRef.current?.playing) togglePlay();
          }}
        />
      </div>
    </div>
  );
  const toolsSplit = (
    <Splitter
      direction="col"
      label="調整工具區寬度"
      onStart={() => (dragFrom.current = layout)}
      onDrag={(d) => setLayout({ tools: dragFrom.current.tools + d })}
      onKey={(d) => setLayout({ tools: layout.tools + d })}
      onReset={() => setLayout({ tools: LAYOUT_DEFAULT().tools })}
    />
  );
  const inspectorPanel = (
    <aside className="min-w-0 flex-1 overflow-y-auto bg-surface">
      <div className="mx-auto h-full max-w-xl">
        <Inspector seek={seek} />
      </div>
    </aside>
  );
  const previewSplit = (
    <Splitter
      direction="col"
      label="調整預覽區寬度"
      onStart={() => (dragFrom.current = layout)}
      onDrag={(d) => setLayout({ preview: dragFrom.current.preview - d })}
      onKey={(d) => setLayout({ preview: layout.preview - d })}
      onReset={() => setLayout({ preview: LAYOUT_DEFAULT().preview })}
    />
  );
  const previewPanel = <Preview getLevels={getLevels} width={layout.preview} sourcePointAt={sourcePointAt} canvasRef={canvasRef} togglePlay={togglePlay} seek={seek} loading={!loaded} />;
  const timelineSplit = (
    <Splitter
      direction="row"
      label="調整時間軸高度"
      onStart={() => (dragFrom.current = layout)}
      onDrag={(d) => setLayout({ timeline: dragFrom.current.timeline - d })}
      onKey={(d) => setLayout({ timeline: layout.timeline - d })}
      onReset={() => setLayout({ timeline: LAYOUT_DEFAULT().timeline })}
    />
  );
  // 引導中時間軸縮小，讓位給引導步驟（不改使用者設定的高度）
  const timelinePanel = <Timeline height={guide ? Math.min(layout.timeline, 190) : layout.timeline} seek={seek} split={split} trim={trim} remove={removeSelected} togglePlay={togglePlay} onCover={() => setCoverOpen(true)} addMarker={addMarker} duplicate={duplicate} freeze={() => void freeze()} snapshot={snapshot} copy={() => void copy()} paste={clipboard.current || loadBundle() ? () => void paste() : null} />;

  return (
    <div data-theme={layout.theme} className="flex h-screen min-w-[640px] flex-col overflow-hidden bg-canvas">
      <SmallScreenNotice />
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-3">
        <Link to="/dashboard" className="rounded-lg p-2 text-ink-soft hover:bg-sunken hover:text-ink" aria-label="回到我的專案">
          <ArrowLeft className="size-5" />
        </Link>
        <span className="max-[1099px]:hidden"><Logo to="/dashboard" compact /></span>
        <input
          value={name}
          onChange={(e) => useEditor.getState().setName(e.target.value)}
          className="h-9 w-56 max-[1099px]:w-32 rounded-lg border border-transparent bg-transparent px-2 font-bold outline-none hover:border-line focus:border-brand"
          aria-label="專案名稱"
        />
        <SaveBadge status={persistence.status} retry={persistence.retry} />
        <div className="ml-4 flex items-center gap-1">
          <IconBtn label="復原 (⌘Z)" onClick={undo} disabled={!canUndo}>
            <Undo2 className="size-4" />
          </IconBtn>
          <IconBtn label="重做 (⇧⌘Z)" onClick={redo} disabled={!canRedo}>
            <Redo2 className="size-4" />
          </IconBtn>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => setGuide(!guide)}
            aria-pressed={guide}
            className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-bold transition ${guide ? 'bg-brand-soft text-brand' : 'text-ink-soft hover:bg-sunken hover:text-ink'}`}
            title={guide ? '關閉引導，顯示全部工具' : '打開四步引導'}
          >
            <Compass className="size-4" /> <span className="max-[1099px]:hidden">引導</span>
          </button>
          <IconBtn label="搜尋功能 (⌘K)" onClick={() => setPaletteOpen(true)} data-testid="palette-open">
            <Search className="size-4" />
          </IconBtn>
          {compact && !guide && (
            <IconBtn label={inspectorOpen ? '收起屬性' : '展開屬性'} onClick={() => setInspectorOpen((o) => !o)} aria-pressed={inspectorOpen} data-testid="inspector-toggle">
              <SlidersHorizontal className="size-4" />
            </IconBtn>
          )}
          <span className="contents max-[1023px]:hidden">
          <IconBtn
            label={layout.mode === 'top' ? '改成預覽在右側' : '改成預覽在上方（時間軸延伸到右邊）'}
            onClick={() => setLayout({ mode: layout.mode === 'top' ? 'side' : 'top' })}
            aria-pressed={layout.mode === 'top'}
          >
            {layout.mode === 'top' ? <PanelRight className="size-4" /> : <PanelTop className="size-4" />}
          </IconBtn>
          <IconBtn
            label={layout.theme === 'dark' ? '改回淺色介面' : '改成深色介面'}
            onClick={() => setLayout({ theme: layout.theme === 'dark' ? 'light' : 'dark' })}
            aria-pressed={layout.theme === 'dark'}
          >
            {layout.theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </IconBtn>
          <IconBtn label="版本歷史" onClick={() => setHistoryOpen(true)}>
            <History className="size-4" />
          </IconBtn>
          <IconBtn label="鏡頭總覽表" onClick={() => setShotTableOpen(true)} disabled={!data.clips.length}>
            <Table className="size-4" />
          </IconBtn>
          <IconBtn label="快捷鍵 (?)" onClick={() => setShortcuts(true)}>
            <Keyboard className="size-4" />
          </IconBtn>
          </span>
          <AspectPicker value={data.aspect} onChange={(aspect) => useEditor.getState().commit((d) => ({ ...d, aspect }))} />
          <Button onClick={openExport} disabled={!data.duration}>
            <Download className="size-4" /> 匯出
          </Button>
        </div>
      </header>
      <PersistenceNotice persistence={persistence} />

      {layout.mode === 'top' ? (
        // 預覽在上方：上排是工具、屬性、預覽，時間軸橫跨整個寬度
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1">
            {guide ? guidePanel : (
              <>
                {toolsPanel}
                {!compact && toolsSplit}
                {!compact && inspectorPanel}
              </>
            )}
            {previewSplit}
            {previewPanel}
          </div>
          {timelineSplit}
          {timelinePanel}
        </div>
      ) : (
        // 預覽在右側：預覽從上到下，左邊是工具、屬性與時間軸
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1">
              {guide ? guidePanel : (
                <>
                  {toolsPanel}
                  {!compact && toolsSplit}
                  {!compact && inspectorPanel}
                </>
              )}
            </div>
            {timelineSplit}
            {timelinePanel}
          </div>
          {previewSplit}
          {previewPanel}
        </div>
      )}
      <NavigationWarning persistence={persistence} />
      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
      {compact && inspectorOpen && !guide && (
        <div className="fixed top-14 right-0 bottom-0 z-40 flex w-[min(380px,100vw)] flex-col border-l border-line bg-surface shadow-card" data-testid="inspector-drawer">
          <div className="flex shrink-0 items-center justify-between border-b border-line px-3 py-1.5 text-xs font-bold text-ink-soft">
            屬性
            <button type="button" className="rounded p-1 hover:bg-sunken" aria-label="收起屬性" onClick={() => setInspectorOpen(false)}>✕</button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto"><Inspector seek={seek} /></div>
        </div>
      )}
      {paletteOpen && <CommandPalette tabs={tabs} onCommand={runCommand} onHit={jumpToHit} onClose={() => setPaletteOpen(false)} />}
      <ShortcutsDialog open={shortcuts} onClose={() => setShortcuts(false)} />
      {coverOpen && <CoverDialog onClose={() => setCoverOpen(false)} />}
      {shotTableOpen && <ShotTable onClose={() => setShotTableOpen(false)} seek={seek} />}
      {historyOpen && <HistoryDialog onClose={() => setHistoryOpen(false)} />}
      <ImportStatus />
      <AutoEditDialog />
    </div>
  );
}

function thumbnail(canvas: HTMLCanvasElement | null) {
  if (!canvas || !canvas.width) return undefined;
  const c = document.createElement('canvas');
  const scale = 320 / Math.max(canvas.width, canvas.height);
  c.width = Math.round(canvas.width * scale);
  c.height = Math.round(canvas.height * scale);
  c.getContext('2d')!.drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}

export function IconBtn({ label, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button {...rest} title={label} aria-label={label} className="grid size-8 place-items-center rounded-lg text-ink-soft transition hover:bg-sunken hover:text-ink disabled:opacity-35 disabled:hover:bg-transparent">
      {children}
    </button>
  );
}

function AspectPicker({ value, onChange }: { value: Aspect; onChange: (a: Aspect) => void }) {
  return (
    <div className="flex rounded-xl bg-sunken p-0.5">
      {(['9:16', '16:9', '1:1'] as Aspect[]).map((a) => (
        <button
          key={a}
          onClick={() => onChange(a)}
          className={`h-8 min-w-9 rounded-[10px] px-2.5 text-xs font-bold transition ${value === a ? 'bg-surface text-ink shadow-card' : 'text-ink-soft hover:text-ink'}`}
        >
          {a}
        </button>
      ))}
    </div>
  );
}

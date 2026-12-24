import { isCountdownKind, meterName } from '../lib/meter';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent, type ReactNode, useCallback } from 'react';
import { AudioLines, Eye, EyeOff, Film, Flag, Maximize2, ImageIcon, Layers, Lock, LockOpen, Redo2, Smile, SquareSplitHorizontal, Trash2, Type, Undo2, Volume2, VolumeX, X, ZoomIn, ZoomOut, Pause, Play, Camera, Copy, Snowflake, Magnet } from 'lucide-react';
import type { TrimSide } from '../lib/timeline';
import { BeatTicks } from './FadeHandles';
import { projectBeatTimes } from '../lib/beats';
import { screenEffectName } from '../lib/screenFx';
import { shapeName } from '../lib/shapes';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { FadeHandles } from './FadeHandles';
import { fadeFromDrag } from '../lib/fade';
import { AudioWave, VideoWave } from './AudioWave';
import { audioCategoryOf, captionLanes, captionTrackKey, clipLength, compactLanes, layoutMain, MIN_CLIP, moveMainClip, overlayEnd, overlayLaneCount, placeOverlayLane, trackLabel, trackOf } from '../lib/timeline';
import { formatTime } from '../lib/format';
import { getTimeMode, setTimeMode } from '../lib/format';
import { alignItems, type AlignMode } from '../lib/align';
import { getSnapOn, setSnapOn, subscribeSnap } from '../lib/snapPref';
import { copyStyle, pasteStyle, type CopiedStyle } from '../lib/clipStyle';
import { groupRuns, moveGroup, runOf, wholeRun } from '../lib/clipGroup';
import { relinkAfterReorder } from '../lib/relink';
import { clearRange, deleteRange, setIn, setOut } from './rangeActions';
import { importAndPlace, MEDIA_DRAG_TYPE, placeAt } from './panels/MediaPanel';
import { readDropped } from '../lib/dropFiles';
import { rangeLength, type TimeRange } from '../lib/range';
import { groupSelection, ungroupSelection } from './groupActions';
import { useToast } from '../components/ui';
import { ensureUnlocked } from './locks';
import type { AudioClip, Caption, Marker, TrackKey } from '../lib/types';
import { stickerDef, stickerUrl } from '../lib/stickers';
import { useEditor, type SelItem } from './store';
const COLLAPSED_ROW = 18;
import { allMuted, muteItems, unmuteItems } from '../lib/trackMute';
import { anchoredScroll, blockHeight, clampZoom, laneHeight, neighborMarker, parsePrefs, PREFS_KEY, scrollForFrac, TRACK_SIZES, viewportFrac, zoomForSpan, type TrackSize } from '../lib/timelineView';
import { IconBtn } from './Editor';

const PAD = 16;
const GUTTER = 132;
const SNAP_PX = 8;

/** 音訊依類型分成獨立軌道：背景音樂、人聲（朗讀配音）、音效，彼此不會合併，可各自鎖定、靜音 */
type AudioCat = 'music' | 'voice' | 'sfx';
const AUDIO_CATS: { id: AudioCat; label: string }[] = [
  { id: 'music', label: '音樂' },
  { id: 'voice', label: '人聲' },
  { id: 'sfx', label: '音效' },
];
const audioTrackKey = (cat: AudioCat): TrackKey => `audio-${cat}`;

/** 拖曳工具：第一次移動才寫入復原點，單純點擊不會產生歷史紀錄 */
function useDrag() {
  const zoom = useEditor((s) => s.zoom);
  return (e: RPointerEvent, onMove: (dt: number) => void, onEnd?: (moved: boolean) => void) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const x0 = e.clientX;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      if (!moved) {
        useEditor.getState().checkpoint();
        moved = true;
      }
      onMove((ev.clientX - x0) / zoom);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      onEnd?.(moved);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
}

/** 向左／向右裁剪的圖示：中間那條是播放頭，虛線那半邊是會被剪掉的部分 */
function TrimIcon({ side }: { side: TrimSide }) {
  const cut = side === 'left' ? 'M3 6.5h9v11H3z' : 'M12 6.5h9v11h-9z';
  const keep = side === 'left' ? 'M12 6.5h9v11h-9z' : 'M3 6.5h9v11H3z';
  return (
    <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden>
      <path d={cut} strokeDasharray="2 2.2" strokeWidth={1.6} />
      <path d={keep} fill="currentColor" fillOpacity={0.45} />
      <path d="M12 2.5v19" strokeLinecap="round" strokeWidth={2.2} />
    </svg>
  );
}

/** 複製屬性的暫存（換專案也不用清，只在這一頁有效） */
let copiedStyle: CopiedStyle | null = null;

export function Timeline({ height, seek, split, trim, remove, togglePlay, onCover, addMarker, duplicate, freeze, snapshot, copy, paste }: { height: number; seek: (t: number) => void; split: () => void; trim: (side: TrimSide) => void; remove: () => void; togglePlay: () => void; onCover: () => void; addMarker: () => void; duplicate: () => void; freeze: () => void; snapshot: () => void; copy: () => void; paste: (() => void) | null }) {
  const coverThumb = useEditor((s) => s.data.cover?.thumb);
  const data = useEditor((s) => s.data);
  const zoom = useEditor((s) => s.zoom);
  const time = useEditor((s) => s.time);
  const playing = useEditor((s) => s.playing);
  const range = useEditor((s) => s.range);
  const loop = useEditor((s) => s.loop);
  const setLoop = useEditor((s) => s.setLoop);
  const selected = useEditor((s) => s.selected);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const junction = useEditor((s) => s.junction);
  const locks = useEditor((s) => s.data.locks);
  const locked = (t: TrackKey) => !!locks?.[t];
  // 鎖定的軌道：半透明＋斜線底紋，滑鼠顯示禁止符號
  const lockedRow = (t: TrackKey) =>
    locked(t) ? 'bg-[repeating-linear-gradient(135deg,rgb(31_29_43/0.05)_0_6px,transparent_6px_12px)] [&>*]:opacity-55 [&>*]:cursor-not-allowed' : '';
  const { setZoom, select, live, setSelected, toggleSelect } = useEditor.getState();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [prefs0] = useState(() => { try { return parsePrefs(localStorage.getItem(PREFS_KEY)); } catch { return parsePrefs(null); } });
  const [collapsed, setCollapsed] = useState<Set<AudioCat>>(() => new Set(prefs0.collapsed as AudioCat[]));
  const [size, setSize] = useState<TrackSize>(prefs0.size);
  const laneH = laneHeight(size);
  // 縮放到全部：讓整支影片剛好填滿時間軸的寬度（右邊留一點空間）
  const fitTick = useEditor((s) => s.fitTick);
  useEffect(() => {
    const el = scrollRef.current;
    if (!fitTick || !el) return;
    const total = Math.max(1, useEditor.getState().data.duration);
    setZoom((el.clientWidth - PAD * 2 - 24) / total);
    el.scrollLeft = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitTick]);
  // 縮放、音訊軌高度、收合的軌道：記在這台瀏覽器，重新整理後還在
  useEffect(() => { setZoom(prefs0.zoom); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => { try { localStorage.setItem(PREFS_KEY, JSON.stringify({ zoom, size, collapsed: [...collapsed] })); } catch { /* 只記在這次 */ } }, 300);
    return () => window.clearTimeout(t);
  }, [zoom, size, collapsed]);
  const [scrollX, setScrollX] = useState(0);
  const [viewW, setViewW] = useState(0);
  // 縮放後要把捲動位置補到哪裡（以游標或播放頭為中心）
  const pendingScroll = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (pendingScroll.current !== null && scrollRef.current) scrollRef.current.scrollLeft = pendingScroll.current;
    pendingScroll.current = null;
  }, [zoom]);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewW(el.clientWidth));
    ro.observe(el);
    setViewW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const zoomTo = (nz: number, anchorX: number) => {
    const el = scrollRef.current;
    const z = clampZoom(nz);
    if (el) pendingScroll.current = anchoredScroll(el.scrollLeft, anchorX, zoom, z, PAD);
    setZoom(z);
  };
  const zoomSpan = (seconds: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const z = zoomForSpan(el.clientWidth, seconds, PAD);
    pendingScroll.current = Math.max(0, PAD + useEditor.getState().time * z - el.clientWidth / 2);
    setZoom(z);
  };
  const labelsRef = useRef<HTMLDivElement>(null);
  const tracksRef = useRef<HTMLDivElement>(null);
  const drag = useDrag();
  const [reorder, setReorder] = useState<{ ids: string[]; dx: number } | null>(null);
  const [marquee, setMarquee] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const selIds = useMemo(() => new Set(selected.map((s) => s.id)), [selected]);

  const placed = useMemo(() => layoutMain(data.clips), [data.clips]);
  const media = useMemo(() => new Map(data.media.map((m) => [m.id, m])), [data.media]);
  const x = (t: number) => PAD + t * zoom;
  const width = Math.max((data.duration + 20) * zoom + PAD * 2, 1200);

  // 吸附點：播放頭、片段邊界、字幕邊界
  const snapPoints = (exclude: string | Set<string>) => {
    const skip = (id: string) => (typeof exclude === 'string' ? id === exclude : exclude.has(id));
    const pts = [0, time];
    placed.forEach((c) => pts.push(c.start, c.end));
    data.captions.forEach((c) => !skip(c.id) && pts.push(c.start, c.end));
    data.stickers.forEach((st) => !skip(st.id) && pts.push(st.start, st.end));
    data.overlays.forEach((o) => !skip(o.id) && pts.push(o.start, overlayEnd(o)));
    data.audio.forEach((a) => !skip(a.id) && pts.push(a.start, a.start + clipLength(a)));
    data.markers.forEach((m) => pts.push(m.time));
    pts.push(...projectBeatTimes(data));
    return pts;
  };
  const snapOn = useSyncExternalStore(subscribeSnap, getSnapOn);
  const snap = (t: number, pts: number[]) => {
    if (!snapOn) return t;
    const tol = SNAP_PX / zoom;
    let best = t;
    let dist = tol;
    for (const p of pts) if (Math.abs(p - t) < dist) (best = p), (dist = Math.abs(p - t));
    return best;
  };

  // 播放時自動捲動
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !playing) return;
    const px = x(time);
    if (px > el.scrollLeft + el.clientWidth - 60 || px < el.scrollLeft) el.scrollLeft = px - 80;
  }, [time, playing]);

  const scrub = (e: RPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const toTime = (clientX: number) => Math.max(0, (clientX - rect.left - PAD) / zoom);
    seek(toTime(e.clientX));
    const move = (ev: PointerEvent) => seek(toTime(ev.clientX));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // 音訊依類型（背景音樂／人聲／音效）分成獨立軌道，不會因為時間重疊而合併在一起；
  // 同一類型裡真的重疊的片段，才會在那一軌裡再分子列
  const audioCategory = (a: AudioClip): AudioCat => audioCategoryOf(media.get(a.mediaId));
  // 收合的音訊軌只留一條細線（只是顯示，聲音照常播放）
  const audioRows = useMemo(() => {
    const byCat = new Map<AudioCat, AudioClip[]>();
    for (const a of data.audio) {
      const cat = audioCategory(a);
      byCat.set(cat, [...(byCat.get(cat) ?? []), a]);
    }
    let top = 0;
    const rows = AUDIO_CATS.filter((c) => byCat.get(c.id)?.length).map((c) => {
      const clips = audioLanes(byCat.get(c.id)!);
      const laneCount = Math.max(1, ...clips.map((l) => l.lane + 1));
      const isCollapsed = collapsed.has(c.id);
      const row = { ...c, clips, laneCount, top, collapsed: isCollapsed, height: isCollapsed ? COLLAPSED_ROW : laneCount * laneH };
      top += row.height;
      return row;
    });
    return { rows, totalHeight: top || 40 };
  }, [data.audio, media, collapsed, laneH]);
  const audioLabelRows = audioRows.rows.length ? audioRows.rows : [{ id: 'music' as AudioCat, label: '音訊', clips: [], laneCount: 1, top: 0, collapsed: false, height: laneH }];
  // 靜音：記住靜音前各自的音量（存在專案裡），再次點擊精準還原，重新整理也不會丟
  const toggleMute = (kind: 'audio' | 'clips' | 'overlays', items: { id: string; volume: number }[]) => {
    const st = useEditor.getState();
    st.checkpoint();
    const ids = new Set(items.map((i) => i.id));
    const muted = allMuted(items);
    const alive = new Set([...st.data.clips, ...st.data.audio, ...st.data.overlays].map((c) => c.id));
    st.live((d) => {
      const list = d[kind] as { id: string; volume: number }[];
      const r = muted ? unmuteItems(list, ids, d.muteMemory, alive) : muteItems(list, ids, d.muteMemory);
      return { ...d, [kind]: r.items as never, muteMemory: Object.keys(r.memory).length ? r.memory : undefined };
    });
  };
  const toggleAudioMute = (cat: AudioCat) => {
    const clips = audioRows.rows.find((r) => r.id === cat)?.clips.map((l) => l.clip) ?? [];
    if (locked(audioTrackKey(cat)) || !clips.length) return;
    toggleMute('audio', clips);
  };
  // 影片原聲靜音：主軌、疊加各自獨立；只影響真正有畫面的影片片段，圖片沒有聲音不受影響
  const mainVideoClips = () => data.clips.filter((c) => media.get(c.mediaId)?.kind === 'video');
  const mainMuted = allMuted(mainVideoClips());
  const toggleMainMute = () => {
    const vs = mainVideoClips();
    if (locked('main') || !vs.length) return;
    toggleMute('clips', vs);
  };
  const overlayVideoClips = () => data.overlays.filter((o) => media.get(o.mediaId)?.kind === 'video');
  const overlayMuted = allMuted(overlayVideoClips());
  const toggleOverlayMute = () => {
    const vs = overlayVideoClips();
    if (locked('overlay') || !vs.length) return;
    toggleMute('overlays', vs);
  };
  // 獨奏（只影響預覽）與音訊軌收合（只是顯示）
  const solo = useEditor((s) => s.solo);
  const toggleSolo = (key: string) => useEditor.getState().setSolo(useEditor.getState().solo === key ? null : key);
  const toggleCollapse = (cat: AudioCat) => setCollapsed((s) => { const n = new Set(s); n.has(cat) ? n.delete(cat) : n.add(cat); return n; });
  // 重疊的字幕（含花字）分到不同列，不會互相蓋住；沒有重疊時永遠是 1 列，跟原本行為一樣
  const capRows = useMemo(() => captionLanes(data.captions), [data.captions]);
  const capLaneCount = Math.max(1, ...capRows.map((r) => r.lane + 1));
  const CAP_ROW = 40;
  const ovLanes = overlayLaneCount(data.overlays);
  const OV_ROW = 48;
  const OV_TOP = capLaneCount * CAP_ROW + 40; // 字幕（可能多列）＋ 貼紙固定一列
  const MAIN_TOP = OV_TOP + ovLanes * OV_ROW;
  // 疊加軌畫面上最上面一列是最高層
  const ovRowTop = (lane: number) => OV_TOP + (ovLanes - 1 - lane) * OV_ROW;

  /** 每個項目在軌道區內的位置（框選判斷用）：字幕從 0 開始（可能多列）、接著貼紙 40、主軌、音訊從 OV_TOP 之後開始 */
  const itemBoxes = () => [
    ...capRows.map(({ c, lane }) => ({ item: { type: 'caption', id: c.id } as SelItem, x0: x(c.start), x1: x(c.end), y0: 5 + lane * CAP_ROW, y1: 35 + lane * CAP_ROW })),
    ...data.stickers.map((st) => ({ item: { type: 'sticker', id: st.id } as SelItem, x0: x(st.start), x1: x(st.end), y0: capLaneCount * CAP_ROW + 5, y1: capLaneCount * CAP_ROW + 35 })),
    ...data.overlays.map((o) => ({ item: { type: 'overlay', id: o.id } as SelItem, x0: x(o.start), x1: x(overlayEnd(o)), y0: ovRowTop(o.lane) + 5, y1: ovRowTop(o.lane) + 43 })),
    ...placed.map((c) => ({ item: { type: 'clip', id: c.id } as SelItem, x0: x(c.start), x1: x(c.end), y0: MAIN_TOP + 6, y1: MAIN_TOP + 62 })),
    ...audioRows.rows.filter((row) => !row.collapsed).flatMap((row) =>
      row.clips.map(({ clip: a, lane }) => ({
        item: { type: 'audio', id: a.id } as SelItem,
        x0: x(a.start),
        x1: x(a.start + clipLength(a)),
        y0: MAIN_TOP + 72 + row.top + lane * laneH,
        y1: MAIN_TOP + 72 + row.top + lane * laneH + blockHeight(laneH),
      })),
    ),
  ];

  // 在空白處拖曳＝框選（按住 Shift／⌘ 可以加選）；單純點一下＝移動播放頭並取消選取
  const onBackground = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const tracks = tracksRef.current!;
    const r0 = tracks.getBoundingClientRect();
    const p0 = { x: e.clientX - r0.left, y: e.clientY - r0.top };
    const base = e.shiftKey || e.metaKey || e.ctrlKey ? useEditor.getState().selected : [];
    const boxes = itemBoxes();
    let moved = false;
    const move = (ev: PointerEvent) => {
      const sc = scrollRef.current!;
      const sr = sc.getBoundingClientRect();
      if (ev.clientX > sr.right - 30) sc.scrollLeft += 20;
      if (ev.clientX < sr.left + 30) sc.scrollLeft -= 20;
      const r = tracks.getBoundingClientRect();
      const p1 = { x: ev.clientX - r.left, y: ev.clientY - r.top };
      if (!moved && Math.hypot(p1.x - p0.x, p1.y - p0.y) < 4) return;
      moved = true;
      const box = { left: Math.min(p0.x, p1.x), top: Math.min(p0.y, p1.y), width: Math.abs(p1.x - p0.x), height: Math.abs(p1.y - p0.y) };
      setMarquee(box);
      const hits = boxes
        .filter((b) => !locked(trackOf(b.item, data)))
        // 時間軸方向要整段都框到才算選到，框到一半刪除時才不會把沒框到的部分也一起刪掉；
        // 垂直方向（跨軌道）維持碰到就算，方便一次框選好幾軌
        .filter((b) => b.x0 >= box.left && b.x1 <= box.left + box.width && b.y1 > box.top && b.y0 < box.top + box.height)
        .map((b) => b.item);
      setSelected([...base, ...hits.filter((h) => !base.some((s) => s.id === h.id))]);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setMarquee(null);
      if (!moved) {
        if (!base.length) select(null);
        seek(Math.max(0, (p0.x - PAD) / zoom));
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /**
   * 按下項目：Shift／⌘ 點選切換加選；已在多選中的項目直接拖曳＝整組一起移動，
   * 沒拖動就只選這一個。回傳 true 代表要繼續處理單一項目的拖曳。
   */
  const press = (e: RPointerEvent, item: SelItem, mode: 'move' | 'left' | 'right') => {
    if (e.button !== 0) return false;
    if (locked(trackOf(item, data))) return false;
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      e.stopPropagation();
      e.preventDefault();
      toggleSelect(item);
      return false;
    }
    const group = useEditor.getState().selected;
    if (mode === 'move' && item.type !== 'clip' && group.length > 1 && group.some((s) => s.id === item.id)) {
      groupMove(e, item, group);
      return false;
    }
    select(item);
    return true;
  };

  // 整組移動：選取中的字幕、貼紙與音訊一起平移（主軌是磁吸排列，不跟著移動）
  const groupMove = (e: RPointerEvent, anchor: SelItem, group: SelItem[]) => {
    const ids = new Set(group.map((g) => g.id));
    const caps = new Map(data.captions.filter((c) => ids.has(c.id)).map((c) => [c.id, c]));
    const stks = new Map(data.stickers.filter((st) => ids.has(st.id)).map((st) => [st.id, st]));
    const ovs = new Map(data.overlays.filter((o) => ids.has(o.id)).map((o) => [o.id, o]));
    const auds = new Map(data.audio.filter((a) => ids.has(a.id)).map((a) => [a.id, a]));
    const minStart = Math.min(
      ...[...caps.values()].map((c) => c.start),
      ...[...stks.values()].map((st) => st.start),
      ...[...ovs.values()].map((o) => o.start),
      ...[...auds.values()].map((a) => a.start),
    );
    const anchorStart = (caps.get(anchor.id) ?? stks.get(anchor.id) ?? ovs.get(anchor.id) ?? auds.get(anchor.id))!.start;
    const pts = snapPoints(ids);
    drag(
      e,
      (dt) => {
        let delta = Math.max(-minStart, dt);
        const snapped = snap(anchorStart + delta, pts);
        if (snapped !== anchorStart + delta && snapped - anchorStart >= -minStart) delta = snapped - anchorStart;
        live((d) => ({
          ...d,
          captions: d.captions.map((c) => (caps.has(c.id) ? { ...c, start: caps.get(c.id)!.start + delta, end: caps.get(c.id)!.end + delta } : c)),
          stickers: d.stickers.map((st) => (stks.has(st.id) ? { ...st, start: stks.get(st.id)!.start + delta, end: stks.get(st.id)!.end + delta } : st)),
          overlays: d.overlays.map((o) => (ovs.has(o.id) ? { ...o, start: ovs.get(o.id)!.start + delta } : o)),
          audio: d.audio.map((a) => (auds.has(a.id) ? { ...a, start: auds.get(a.id)!.start + delta } : a)),
        }));
      },
      (moved) => !moved && select(anchor),
    );
  };

  // ---------- 主軌 ----------
  const startMain = (e: RPointerEvent, id: string, mode: 'move' | 'left' | 'right') => {
    // 複合片段：點到任一段就選整組，拖曳整組一起換位置（拖兩端的把手仍只調單段）
    const run = mode === 'move' && e.button === 0 && !e.shiftKey && !e.metaKey && !e.ctrlKey && !locked('main') ? runOf(data.clips, id) : null;
    if (run) {
      useEditor.getState().setSelected(run.ids.map((i) => ({ type: 'clip' as const, id: i })));
      const first = placed[run.from];
      const last = placed[run.to];
      let dxNow = 0;
      drag(
        e,
        (dt) => {
          dxNow = dt * zoom;
          setReorder({ ids: run.ids, dx: dxNow });
        },
        (moved) => {
          setReorder(null);
          if (!moved) return;
          const center = (first.start + last.end) / 2 + dxNow / zoom;
          const to = placed.filter((c) => !run.ids.includes(c.id) && (c.start + c.end) / 2 < center).length;
          live((d) => relinkAfterReorder(d, moveGroup(d, run.ids, to)));
        },
      );
      return;
    }
    if (!press(e, { type: 'clip', id }, mode)) return;
    const orig = data.clips.find((c) => c.id === id)!;
    const m = media.get(orig.mediaId);
    const from = placed.find((p) => p.id === id)?.start ?? 0;
    const beats = projectBeatTimes(data);
    if (mode === 'move') {
      let lastDx = 0;
      drag(
        e,
        (dt) => {
          lastDx = dt * zoom;
          setReorder({ ids: [id], dx: lastDx });
        },
        (moved) => {
          setReorder(null);
          if (!moved) return;
          const p = placed.find((c) => c.id === id)!;
          const center = (p.start + p.end) / 2 + lastDx / zoom;
          const to = placed.filter((c) => c.id !== id && (c.start + c.end) / 2 < center).length;
          live((d) => relinkAfterReorder(d, moveMainClip(d, p.index, to)));
        },
      );
      return;
    }
    const isImage = m?.kind === 'image';
    drag(e, (dt) =>
      live((d) => ({
        ...d,
        clips: d.clips.map((c) => {
          if (c.id !== id) return c;
          if (isImage) return { ...c, out: Math.max(0.3, Math.min(600, orig.out + (mode === 'left' ? -dt : dt))) };
          // 有開節拍標記時，讓這段的結尾（下一個剪接點）吸附到拍點
          if (mode === 'left') {
            const inPt = orig.in + dt * orig.speed;
            const end = snap(from + (orig.out - inPt) / orig.speed, beats);
            return { ...c, in: Math.max(0, Math.min(orig.out - MIN_CLIP, orig.out - (end - from) * orig.speed)) };
          }
          const end = snap(from + (orig.out + dt * orig.speed - orig.in) / orig.speed, beats);
          return { ...c, out: Math.min(m?.duration ?? orig.out, Math.max(orig.in + MIN_CLIP, orig.in + (end - from) * orig.speed)) };
        }),
      })),
    );
  };

  // ---------- 疊加軌 ----------
  const startOverlay = (e: RPointerEvent, id: string, mode: 'move' | 'left' | 'right') => {
    if (!press(e, { type: 'overlay', id }, mode)) return;
    const orig = data.overlays.find((o) => o.id === id)!;
    const m = media.get(orig.mediaId);
    const isImage = m?.kind === 'image';
    const max = isImage ? 600 : (m?.duration ?? orig.out);
    const len = clipLength(orig);
    const pts = snapPoints(id);
    if (mode !== 'move') {
      drag(e, (dt) =>
        live((d) => ({
          ...d,
          overlays: d.overlays.map((o) => {
            if (o.id !== id) return o;
            if (mode === 'left') {
              const startT = snap(orig.start + dt, pts);
              const inPt = isImage
                ? orig.in
                : Math.max(0, Math.min(orig.out - MIN_CLIP * orig.speed, orig.in + (startT - orig.start) * orig.speed));
              const start = isImage ? Math.min(orig.start + len - MIN_CLIP, Math.max(0, startT)) : orig.start + (inPt - orig.in) / orig.speed;
              return { ...o, in: inPt, start, out: isImage ? orig.out - (start - orig.start) : o.out };
            }
            const endT = snap(orig.start + len + dt, pts);
            return { ...o, out: Math.min(max, Math.max(orig.in + MIN_CLIP * orig.speed, orig.in + (endT - orig.start) * orig.speed)) };
          }),
        })),
      );
      return;
    }
    // 移動：同時追蹤水平（時間）與垂直（層級）
    e.stopPropagation();
    e.preventDefault();
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
      if (!moved) {
        useEditor.getState().checkpoint();
        moved = true;
      }
      let start = Math.max(0, orig.start + (ev.clientX - x0) / zoom);
      const s1 = snap(start, pts);
      const s2 = snap(start + len, pts) - len;
      start = Math.max(0, s1 !== start ? s1 : s2 !== start ? s2 : start);
      // 往上拖＝升一層，可以拖到最上面新開一層
      const lane = Math.max(0, Math.min(ovLanes, orig.lane - Math.round((ev.clientY - y0) / OV_ROW)));
      live((d) => ({ ...d, overlays: d.overlays.map((o) => (o.id === id ? { ...o, start, lane } : o)) }));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      // 放開時：撞到同層的片段就插入新的一層，並收掉中間變空的層
      if (moved)
        useEditor.getState().live((d) => {
          const cur = d.overlays.find((o) => o.id === id);
          return { ...d, overlays: cur ? placeOverlayLane(d.overlays, id, cur.lane, orig.lane) : compactLanes(d.overlays) };
        });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // 拖音訊片段上緣的圓點調淡入淡出
  const startFade = (e: RPointerEvent, id: string, side: 'fadeIn' | 'fadeOut') => {
    if (!press(e, { type: 'audio', id }, 'left')) return;
    const orig = data.audio.find((a) => a.id === id)!;
    drag(e, (dt) => live((d) => ({ ...d, audio: d.audio.map((a) => (a.id === id ? { ...a, [side]: fadeFromDrag(orig, side, dt) } : a)) })));
  };

  // ---------- 右鍵選單 ----------
  const [menu, setMenu] = useState<{ x: number; y: number; item: SelItem | null } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const openMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const [type, id] = (e.target as HTMLElement).closest('[data-item]')?.getAttribute('data-item')?.split(':') ?? [];
    const item = type ? ({ type, id } as SelItem) : null;
    // 右鍵點到沒選的項目就改選它；點到已選的保留多選
    if (item && !useEditor.getState().selected.some((s) => s.id === item.id)) select(item);
    setMenu({ x: e.clientX, y: e.clientY, item });
  };
  const toast = useToast();
  const toggleHidden = (key: 'caption' | 'sticker' | 'overlay') => useEditor.getState().commit((d) => ({ ...d, hidden: { ...d.hidden, [key]: !d.hidden?.[key] || undefined } }));
  const selectedClipIds = () => useEditor.getState().selected.filter((s) => s.type === 'clip').map((s) => s.id);
  const copyLook = (item: SelItem) => {
    const style = copyStyle(useEditor.getState().data, item);
    if (!style) return;
    copiedStyle = style;
    toast('已複製屬性：選其他片段按右鍵「貼上屬性」', 'success');
  };
  const pasteLook = () => {
    if (!copiedStyle) return;
    const { data, selected, commit } = useEditor.getState();
    const targets = selected.filter((s) => (s.type === 'clip' || s.type === 'overlay') && ensureUnlocked(trackOf(s, data)));
    if (!targets.length) return toast('請先選取要貼上的片段', 'info');
    const result = pasteStyle(data, copiedStyle, targets);
    if (result.count) commit(() => result.data);
    toast(`已把屬性貼到 ${result.count} 個片段`, 'success');
  };
  const menuItems = (item: SelItem | null): MenuItem[] => {
    const pasteItem = { label: '貼上', hint: '⌘V', disabled: !paste, run: () => paste?.() };
    if (!item) return [pasteItem, { label: '在播放頭加標記', hint: 'M', run: addMarker }];
    return [
      { label: '在播放頭分割', hint: '⌘B', run: split },
      { label: '複製', hint: '⌘C', run: copy },
      pasteItem,
      { label: '重複', hint: '⌘D', run: duplicate },
      ...(item.type === 'clip' ? [{ label: '定格目前畫面', run: freeze }] : []),
      ...(item.type === 'clip' && selectedClipIds().length > 1 && !wholeRun(data.clips, selectedClipIds()) ? [{ label: '組成複合片段', hint: '⌘G', run: () => groupSelection(toast) }] : []),
      ...(item.type === 'clip' && runOf(data.clips, item.id) ? [{ label: '解散複合片段', hint: '⌘⇧G', run: () => ungroupSelection(toast) }] : []),
      ...(item.type === 'clip' || item.type === 'overlay'
        ? [
            { label: '複製屬性（濾鏡、位置、去背…）', run: () => copyLook(item) },
            { label: '貼上屬性到選取的片段', disabled: !copiedStyle, run: pasteLook },
          ]
        : []),
      { label: '刪除', hint: 'Delete', run: remove },
    ];
  };

  // ---------- 音訊 ----------
  const startAudio = (e: RPointerEvent, id: string, mode: 'move' | 'left' | 'right') => {
    if (!press(e, { type: 'audio', id }, mode)) return;
    const orig = data.audio.find((a) => a.id === id)!;
    const max = media.get(orig.mediaId)?.duration ?? orig.out;
    const speed = orig.speed ?? 1;
    const len = clipLength(orig);
    const pts = snapPoints(id);
    drag(e, (dt) =>
      live((d) => ({
        ...d,
        audio: d.audio.map((a) => {
          if (a.id !== id) return a;
          if (mode === 'move') {
            let start = Math.max(0, orig.start + dt);
            const sEnd = snap(start + len, pts);
            start = snap(start, pts) !== start ? snap(start, pts) : sEnd !== start + len ? sEnd - len : start;
            return { ...a, start: Math.max(0, start) };
          }
          if (mode === 'left') {
            const startT = snap(orig.start + dt, pts);
            const inPt = Math.max(0, Math.min(orig.out - MIN_CLIP * speed, orig.in + (startT - orig.start) * speed));
            return { ...a, in: inPt, start: orig.start + (inPt - orig.in) / speed };
          }
          const endT = snap(orig.start + len + dt, pts);
          return { ...a, out: Math.min(max, Math.max(orig.in + MIN_CLIP * speed, orig.in + (endT - orig.start) * speed)) };
        }),
      })),
    );
  };

  // ---------- 字幕與貼紙（都是有開始、結束時間的區段） ----------
  const startSpan = (e: RPointerEvent, kind: 'caption' | 'sticker', id: string, mode: 'move' | 'left' | 'right') => {
    if (!press(e, { type: kind, id }, mode)) return;
    const key = kind === 'caption' ? 'captions' : 'stickers';
    const orig = (data[key] as { id: string; start: number; end: number }[]).find((c) => c.id === id)!;
    const len = orig.end - orig.start;
    const pts = snapPoints(id);
    drag(e, (dt) =>
      live((d) => ({
        ...d,
        [key]: (d[key] as { id: string; start: number; end: number }[]).map((c) => {
          if (c.id !== id) return c;
          if (mode === 'move') {
            let start = Math.max(0, orig.start + dt);
            const s1 = snap(start, pts);
            const s2 = snap(start + len, pts) - len;
            start = s1 !== start ? s1 : s2 !== start ? s2 : start;
            return { ...c, start: Math.max(0, start), end: Math.max(0, start) + len };
          }
          if (mode === 'left') return { ...c, start: Math.max(0, Math.min(orig.end - MIN_CLIP, snap(orig.start + dt, pts))) };
          return { ...c, end: Math.max(orig.start + MIN_CLIP, snap(orig.end + dt, pts)) };
        }),
      })),
    );
  };

  return (
    <section className="flex shrink-0 flex-col border-t border-line bg-surface select-none" style={{ height }}>
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line px-3">
        <IconBtn label={playing ? '暫停（空白鍵）' : '播放（空白鍵）'} onClick={togglePlay}>
          {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
        </IconBtn>
        <button type="button" onClick={() => setTimeMode(getTimeMode() === 'seconds' ? 'timecode' : 'seconds')} title="點一下切換時間顯示：秒（00:12.50）／時間碼（時:分:秒:格）" className="mr-1 flex shrink-0 items-baseline gap-1 rounded-md px-1 font-mono tabular-nums hover:bg-sunken" aria-label="目前時間／總長度（點一下切換時間碼）" data-testid="timeline-clock">
          <span className="text-[17px] leading-none font-extrabold text-brand">{formatTime(time, true)}</span>
          <span className="text-xs text-ink-mute">/ {formatTime(data.duration, true)}</span>
        </button>
        <span className="mx-1 h-5 w-px bg-line" />
        <IconBtn label="復原上一步（⌘Z）" onClick={undo} disabled={!canUndo}>
          <Undo2 className="size-4" />
        </IconBtn>
        <IconBtn label="重做（⇧⌘Z）" onClick={redo} disabled={!canRedo}>
          <Redo2 className="size-4" />
        </IconBtn>
        <span className="mx-1 h-5 w-px bg-line" />
        <IconBtn label="分割（⌘B）" onClick={split}>
          <SquareSplitHorizontal className="size-4" />
        </IconBtn>
        <IconBtn label="重複選取的項目（⌘D）" onClick={duplicate}>
          <Copy className="size-4" />
        </IconBtn>
        <IconBtn label="定格：把目前畫面停住幾秒" onClick={freeze}>
          <Snowflake className="size-4" />
        </IconBtn>
        <IconBtn label={snapOn ? '吸附：開（拖曳時靠近邊界會自動貼齊，按一下關閉）' : '吸附：關（拖曳時不會自動貼齊，按一下開啟）'} onClick={() => setSnapOn(!snapOn)}>
          <Magnet data-testid="snap-toggle" data-on={snapOn} className={`size-4 ${snapOn ? 'text-brand' : 'text-ink-mute'}`} />
        </IconBtn>
        <IconBtn label="把目前畫面存成圖片" onClick={snapshot}>
          <Camera className="size-4" />
        </IconBtn>
        <IconBtn label="向左裁剪：剪掉播放頭左邊（Q）" onClick={() => trim('left')}>
          <TrimIcon side="left" />
        </IconBtn>
        <IconBtn label="向右裁剪：剪掉播放頭右邊（W）" onClick={() => trim('right')}>
          <TrimIcon side="right" />
        </IconBtn>
        <IconBtn label="刪除（Delete）" onClick={remove} disabled={!selected.length}>
          <Trash2 className="size-4" />
        </IconBtn>
        <span className="mx-1 h-5 w-px bg-line" />
        <IconBtn label="在播放頭加標記（M）" onClick={addMarker}>
          <Flag className="size-4" />
        </IconBtn>
        <IconBtn label="設入點：範圍從播放頭開始（I）" onClick={setIn}>
          <span className="text-[11px] font-black">入</span>
        </IconBtn>
        <IconBtn label="設出點：範圍到播放頭結束（O）" onClick={setOut}>
          <span className="text-[11px] font-black">出</span>
        </IconBtn>
        {range && (
          <span className="ml-1 flex items-center gap-1.5 rounded-lg bg-brand-soft/60 px-2 py-1 text-[11px] font-bold text-brand" data-testid="range-chip">
            範圍 {formatTime(range.start)}–{formatTime(range.end)}（{rangeLength(range).toFixed(1)} 秒）
            <button type="button" aria-pressed={loop} onClick={() => setLoop(!loop)} className={`rounded px-1.5 py-0.5 ${loop ? 'bg-brand text-white' : 'hover:bg-white/60'}`} title="只在這個範圍裡循環播放">循環</button>
            <button type="button" onClick={() => deleteRange(toast)} className="rounded px-1.5 py-0.5 hover:bg-white/60" title="剪掉這一段，後面的內容往前補">剪掉範圍</button>
            <button type="button" onClick={clearRange} className="rounded px-1.5 py-0.5 text-ink-mute hover:bg-white/60" aria-label="清除範圍">✕</button>
          </span>
        )}
        {selected.length > 1 ? (
          <span className="ml-3 flex items-center gap-2 text-xs font-bold text-brand">
            已選取 {selected.length} 個項目
            {([['start', '對齊開頭', '把選取項目的開始時間貼齊最早的那個'], ['end', '對齊結尾', '把選取項目的結束時間貼齊最晚的那個'], ['distribute', '等距', '頭尾不動，中間的項目平均分配空隙（至少選 3 個）']] as [AlignMode, string, string][]).map(([mode, label, tip]) => (
              <button
                key={mode}
                type="button"
                title={tip}
                data-testid={`align-${mode}`}
                className="rounded-md px-1.5 py-0.5 font-semibold text-ink-soft hover:bg-sunken hover:text-ink"
                onClick={() => {
                  const r = alignItems(useEditor.getState().data, selected, mode);
                  if (!r.count) return toast(mode === 'distribute' ? '要選 3 個以上的字幕、貼紙、疊加或音訊才能等距' : '要選 2 個以上的字幕、貼紙、疊加或音訊，而且位置本來就不一樣', 'info');
                  useEditor.getState().commit(() => r.data);
                }}
              >
                {label}
              </button>
            ))}
            <button className="rounded-md px-1.5 py-0.5 font-semibold text-ink-mute hover:bg-sunken hover:text-ink" onClick={() => select(null)}>
              取消選取
            </button>
          </span>
        ) : (
          <span className="ml-3 hidden truncate text-xs text-ink-mute 2xl:inline">在空白處拖曳可框選多個項目，按住 Shift 點選可加選</span>
        )}
        <div className="ml-auto flex items-center gap-2">
          <IconBtn label="縮小" onClick={() => zoomSpan(Math.max(1, (viewW - PAD * 2) / (zoom / 1.4)))}>
            <ZoomOut className="size-4" />
          </IconBtn>
          <input type="range" min={8} max={400} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="w-28" aria-label="時間軸縮放" />
          <IconBtn label="放大" onClick={() => zoomSpan(Math.max(1, (viewW - PAD * 2) / (zoom * 1.4)))}>
            <ZoomIn className="size-4" />
          </IconBtn>
          <button type="button" onClick={() => zoomSpan(10)} className="rounded-md px-1.5 py-1 text-[11px] font-bold text-ink-soft hover:bg-sunken" title="縮放到約 10 秒（以播放頭為中心）" data-testid="zoom-10s">10秒</button>
          <button type="button" onClick={() => zoomSpan(60)} className="rounded-md px-1.5 py-1 text-[11px] font-bold text-ink-soft hover:bg-sunken" title="縮放到約 1 分鐘（以播放頭為中心）" data-testid="zoom-1m">1分</button>
          <button
            type="button"
            onClick={() => setSize(TRACK_SIZES[(TRACK_SIZES.findIndex((t) => t.id === size) + 1) % TRACK_SIZES.length].id)}
            className="rounded-md px-1.5 py-1 text-[11px] font-bold text-ink-soft hover:bg-sunken"
            title="音訊軌高度：小／中／大（波形跟著變高）"
            data-testid="track-size"
          >
            軌高{TRACK_SIZES.find((t) => t.id === size)!.label}
          </button>
          <MarkerNav seek={seek} />
          <IconBtn label="縮放到看得到整支影片（Shift+Z）" onClick={() => useEditor.getState().requestFit()}>
            <Maximize2 className="size-4" />
          </IconBtn>
        </div>
      </div>
      {width > viewW * 1.3 && viewW > 0 && (
        <Minimap
          zoom={zoom}
          total={width}
          view={viewportFrac(scrollX, viewW, width)}
          clips={placed.map((c) => ({ start: c.start, end: c.end }))}
          markers={data.markers}
          onFrac={(frac) => { if (scrollRef.current) scrollRef.current.scrollLeft = scrollForFrac(frac, scrollRef.current.clientWidth, width); }}
        />
      )}
      <div className="flex min-h-0 flex-1">
        {/* 軌道名稱：上方留時間尺的高度（時間尺固定不捲動），下面跟著軌道一起上下捲動 */}
        <div className="flex shrink-0 flex-col border-r border-line bg-canvas text-[11px] font-bold text-ink-soft" style={{ width: GUTTER }}>
          <div className="h-7 shrink-0 border-b border-line bg-surface" />
          <div ref={labelsRef} className="min-h-0 flex-1 overflow-hidden">
          {Array.from({ length: capLaneCount }, (_, i) => i).map((lane) => (
            <TrackLabel
              key={lane}
              track={captionTrackKey(lane)}
              locked={locked(captionTrackKey(lane))}
              icon={<Type className="size-3.5" />}
              label={`字幕${capLaneCount > 1 ? lane + 1 : ''}`}
              hidden={lane === 0 ? !!data.hidden?.caption : undefined}
              onToggleHidden={lane === 0 ? () => toggleHidden('caption') : undefined}
              h="h-10"
            />
          ))}
          <TrackLabel track="sticker" locked={locked('sticker')} icon={<Smile className="size-3.5" />} label="貼紙" h="h-10" hidden={!!data.hidden?.sticker} onToggleHidden={() => toggleHidden('sticker')} />
          {Array.from({ length: ovLanes }, (_, i) => ovLanes - i).map((n) => (
            <TrackLabel
              key={n}
              track="overlay"
              locked={locked('overlay')}
              icon={<Layers className="size-3.5" />}
              label={`疊加${ovLanes > 1 ? n : ''}`}
              hidden={n === 1 ? !!data.hidden?.overlay : undefined}
              onToggleHidden={n === 1 ? () => toggleHidden('overlay') : undefined}
              h="h-12"
              muted={overlayMuted}
              onToggleMute={overlayVideoClips().length ? toggleOverlayMute : undefined}
            />
          ))}
          <div className="relative">
            <TrackLabel
              track="main"
              locked={locked('main')}
              icon={<Film className="size-3.5" />}
              label="主軌"
              h="h-[68px]"
              style={{ alignItems: 'flex-start', paddingTop: 8 }}
              muted={mainMuted}
              onToggleMute={mainVideoClips().length ? toggleMainMute : undefined}
              solo={solo === 'main'}
              onToggleSolo={mainVideoClips().length ? () => toggleSolo('main') : undefined}
            />
            {/* 封面（仿剪映：放在主軌最前面） */}
            <button
              onClick={onCover}
              className="absolute bottom-1.5 left-2 flex h-8 items-center gap-1 overflow-hidden rounded-md border border-line bg-surface pr-1.5 text-[11px] font-bold text-ink-soft hover:border-brand hover:text-brand"
              title={coverThumb ? '編輯封面' : '設定封面'}
            >
              {coverThumb ? <img src={coverThumb} alt="" className="h-full w-5 object-cover" /> : <ImageIcon className="ml-1.5 size-3.5" />}
              {coverThumb ? '封面' : '設定封面'}
            </button>
          </div>
          {audioLabelRows.map((row, i) => (
            <TrackLabel
              key={row.id}
              track={audioTrackKey(row.id)}
              locked={locked(audioTrackKey(row.id))}
              icon={<AudioLines className="size-3.5" />}
              label={row.label}
              h=""
              style={{ height: row.height + (i === audioLabelRows.length - 1 ? 8 : 0) }}
              muted={row.clips.length > 0 && row.clips.every((l) => l.clip.volume === 0)}
              onToggleMute={row.clips.length ? () => toggleAudioMute(row.id) : undefined}
              solo={solo === row.id}
              onToggleSolo={row.clips.length ? () => toggleSolo(row.id) : undefined}
              collapsed={row.collapsed}
              onToggleCollapse={row.clips.length ? () => toggleCollapse(row.id) : undefined}
            />
          ))}
            {/* 右邊有水平捲軸佔掉高度，這裡多留一點，捲到最底時名稱仍然對齊 */}
            <div className="h-5" aria-hidden />
          </div>
        </div>
        <div
          ref={scrollRef}
          className="relative min-w-0 flex-1 overflow-auto"
          onScroll={(e) => {
            if (labelsRef.current) labelsRef.current.scrollTop = e.currentTarget.scrollTop;
            setScrollX(e.currentTarget.scrollLeft);
          }}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              zoomTo(zoom * (e.deltaY < 0 ? 1.1 : 0.9), e.clientX - e.currentTarget.getBoundingClientRect().left);
            }
          }}
        >
          <div className="relative" style={{ width }}>
            <Ruler
              width={width}
              zoom={zoom}
              onPointerDown={scrub}
              markers={data.markers}
              selIds={selIds}
              range={range}
              onMarkerClick={(m, e) => {
                e.stopPropagation();
                seek(m.time);
                select({ type: 'marker', id: m.id });
              }}
              onMarkerDelete={(m, e) => {
                e.stopPropagation();
                useEditor.getState().commit((d) => ({ ...d, markers: d.markers.filter((x) => x.id !== m.id) }));
                select(null);
              }}
            />
            <div
              ref={tracksRef}
              className="relative"
              onPointerDown={onBackground}
              onContextMenu={openMenu}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes(MEDIA_DRAG_TYPE) && !e.dataTransfer.types.includes('Files')) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
              }}
              onDrop={(e) => {
                const ids = e.dataTransfer.getData(MEDIA_DRAG_TYPE).split(',');
                const items = ids.flatMap((id) => data.media.find((x) => x.id === id) ?? []);
                const files = e.dataTransfer.types.includes('Files') && !items.length;
                if (!items.length && !files) return;
                e.preventDefault();
                const time = Math.max(0, (e.clientX - e.currentTarget.getBoundingClientRect().left - PAD) / zoom);
                const overlay = (e.target as HTMLElement).closest('[data-drop]')?.getAttribute('data-drop') === 'overlay';
                if (files) void readDropped(e.dataTransfer).then((got) => importAndPlace(got, { time, overlay }));
                else placeAt(items, time, overlay ? 'overlay' : 'drop');
              }}
            >
              {range && <div className="pointer-events-none absolute inset-y-0 z-[5] border-x border-brand/50 bg-brand/5" style={{ left: x(range.start), width: (range.end - range.start) * zoom }} />}
              {/* 字幕軌：重疊的字幕（含花字）會自動分到不同列，每一列可以各自鎖定 */}
              {Array.from({ length: capLaneCount }, (_, lane) => (
                <div key={lane} className={`relative h-10 border-b border-line/60 ${lockedRow(captionTrackKey(lane))}`}>
                  {capRows
                    .filter((r) => r.lane === lane)
                    .map(({ c }) => (
                      <CaptionBlock
                        key={c.id}
                        item={`caption:${c.id}`}
                        c={c}
                        left={x(c.start)}
                        width={(c.end - c.start) * zoom}
                        top={5}
                        selected={selIds.has(c.id)}
                        onDown={(e, mode) => startSpan(e, 'caption', c.id, mode)}
                      />
                    ))}
                </div>
              ))}
              {/* 貼紙軌 */}
              <div className={`relative h-10 border-b border-line/60 ${lockedRow('sticker')}`}>
                {data.stickers.map((st) => {
                  const def = stickerDef(st.stickerId);
                  return (
                    <Block
                      key={st.id}
                      item={`sticker:${st.id}`}
                      left={x(st.start)}
                      width={(st.end - st.start) * zoom}
                      top={5}
                      height={30}
                      selected={selIds.has(st.id)}
                      className="border-track-sticker-edge bg-track-sticker"
                      onDown={(e, mode) => startSpan(e, 'sticker', st.id, mode)}
                    >
                      {def && <img src={stickerUrl(def)} alt="" className="mr-1 size-5 shrink-0" draggable={false} />}
                      <span className="truncate text-[11px] font-bold text-[#8a6100]">{st.effect ? `✦ ${screenEffectName(st.effect.kind)}` : st.viz ? '♪ 音樂波形' : st.meter ? `${isCountdownKind(st.meter.kind) ? '⏱' : '▬'} ${meterName(st.meter.kind)}` : st.shape ? shapeName(st.shape.kind) : (def?.name ?? '貼紙')}</span>
                    </Block>
                  );
                })}
              </div>
              {/* 疊加軌：最上面一列是最高層 */}
              <div data-drop="overlay" className={`relative border-b border-line/60 ${lockedRow('overlay')}`} style={{ height: ovLanes * OV_ROW }}>
                {data.overlays.length === 0 && (
                  <div className="absolute inset-y-1.5 left-4 grid w-80 place-items-center rounded-xl border-2 border-dashed border-line text-xs font-semibold text-ink-mute">
                    在素材按「疊加」，影片就會疊在主軌上方
                  </div>
                )}
                {Array.from({ length: ovLanes - 1 }, (_, i) => (
                  <div key={i} className="pointer-events-none absolute inset-x-0 border-b border-dashed border-line/60" style={{ top: (i + 1) * OV_ROW }} />
                ))}
                {data.overlays.map((o) => {
                  const m = media.get(o.mediaId);
                  return (
                    <Block
                      key={o.id}
                      item={`overlay:${o.id}`}
                      left={x(o.start)}
                      width={clipLength(o) * zoom}
                      top={ovRowTop(o.lane) - OV_TOP + 5}
                      height={38}
                      selected={selIds.has(o.id)}
                      className="border-track-overlay-edge bg-track-overlay"
                      style={m?.thumb ? { backgroundImage: `url(${m.thumb})`, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x' } : undefined}
                      onDown={(e, mode) => startOverlay(e, o.id, mode)}
                    >
                      <span className="truncate rounded bg-white/85 px-1.5 py-0.5 text-[10px] font-bold text-[#16171b]">
                        {o.speed !== 1 && `${o.speed}x · `}
                        {formatTime(clipLength(o))} {m?.name}
                      </span>
                    </Block>
                  );
                })}
              </div>
              {/* 主軌 */}
              <div className={`relative h-[68px] border-b border-line/60 bg-canvas/50 ${lockedRow('main')}`}>
                {placed.length === 0 && <div className="absolute inset-y-2 left-4 grid w-72 place-items-center rounded-xl border-2 border-dashed border-line text-xs font-semibold text-ink-mute">把素材加進來開始剪輯</div>}
                {placed.map((c) => {
                  const m = media.get(c.mediaId);
                  const dx = reorder?.ids.includes(c.id) ? reorder.dx : 0;
                  return (
                    <Block
                      key={c.id}
                      item={`clip:${c.id}`}
                      left={x(c.start) + dx}
                      width={(c.end - c.start) * zoom}
                      top={6}
                      height={56}
                      selected={selIds.has(c.id)}
                      className={`border-track-video-edge bg-track-video ${dx ? 'z-20 opacity-80 shadow-pop' : ''}`}
                      style={m?.thumb ? { backgroundImage: `url(${m.thumb})`, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x' } : undefined}
                      onDown={(e, mode) => startMain(e, c.id, mode)}
                    >
                      {m?.kind === 'video' && <VideoWave media={m} clip={c} width={(c.end - c.start) * zoom} />}
                      <span className="relative truncate rounded bg-white/85 px-1.5 py-0.5 text-[10px] font-bold text-[#16171b]">
                        {c.speed !== 1 && `${c.speed}x · `}
                        {formatTime(c.end - c.start)} {m?.name}
                      </span>
                    </Block>
                  );
                })}
                {/* 複合片段：虛線框住整組，名稱在左下角 */}
                {groupRuns(data.clips).map((run) => {
                  const first = placed[run.from];
                  const last = placed[run.to];
                  if (!first || !last) return null;
                  const dx = reorder?.ids.includes(first.id) ? reorder.dx : 0;
                  return (
                    <div key={`g-${run.id}`} className="pointer-events-none absolute z-[25] rounded-lg border-2 border-dashed border-brand/80" style={{ left: x(first.start) - 2 + dx, top: 3, width: (last.end - first.start) * zoom + 4, height: 62 }} data-testid="group-frame">
                      <span className="absolute bottom-0 left-1 max-w-[90%] truncate rounded-t bg-brand px-1.5 text-[10px] font-bold text-white">{data.groupNames?.[run.id] ?? '複合片段'}</span>
                    </div>
                  );
                })}
                {/* 轉場接點：兩段之間的 ◇，點了到「轉場」分頁設定 */}
                {placed.slice(1).map((c) => {
                  const mid = c.start + c.overlap / 2;
                  const on = !!c.transition;
                  const active = junction === c.id;
                  return (
                    <div key={`j-${c.id}`}>
                      {c.overlap > 0 && (
                        <div
                          className="pointer-events-none absolute top-[6px] z-[15] h-[56px] rounded-md bg-brand/20 ring-1 ring-brand/40"
                          style={{ left: x(c.start), width: c.overlap * zoom }}
                        />
                      )}
                      <button
                        title={on ? '轉場（點擊編輯）' : '加入轉場'}
                        aria-label={on ? '編輯轉場' : '加入轉場'}
                        onPointerDown={(e) => e.stopPropagation()}
                        disabled={locked('main')}
                        onClick={() => useEditor.getState().setJunction(c.id)}
                        className={`absolute top-[22px] z-30 grid size-6 -translate-x-1/2 rotate-45 place-items-center rounded-md border-2 shadow-card transition hover:scale-110 ${
                          active ? 'border-brand bg-brand text-white ring-2 ring-brand/40' : on ? 'border-brand bg-brand text-white' : 'border-ink-mute/40 bg-surface text-ink-soft'
                        }`}
                        style={{ left: x(mid) }}
                      >
                        <span className="-rotate-45 text-[11px] leading-none font-black">{on ? '⇄' : '+'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
              {/* 音訊軌：背景音樂、人聲、音效各自獨立一軌，不會因為時間重疊而合併 */}
              {audioLabelRows.map((row, i) => (
                <div
                  key={row.id}
                  className={`relative border-b border-line/60 ${lockedRow(audioTrackKey(row.id))}`}
                  style={{ height: row.height + (i === audioLabelRows.length - 1 ? 8 : 0) }}
                >
                  {row.collapsed && <div className="pointer-events-none absolute inset-x-0 top-1 text-[10px] font-bold text-ink-mute" style={{ left: 8 }}>已收合・{row.clips.length} 段</div>}
                  {!row.collapsed && row.clips.map(({ clip: a, lane }) => {
                    const m = media.get(a.mediaId);
                    return (
                      <Block
                        key={a.id}
                        item={`audio:${a.id}`}
                        left={x(a.start)}
                        width={clipLength(a) * zoom}
                        top={4 + lane * laneH}
                        height={blockHeight(laneH)}
                        selected={selIds.has(a.id)}
                        className="border-track-audio-edge bg-track-audio"
                        onDown={(e, mode) => startAudio(e, a.id, mode)}
                      >
                        <AudioWave media={m} clip={a} width={clipLength(a) * zoom} />
                        {a.beats && m?.beat && <BeatTicks clip={a} beat={m.beat} zoom={zoom} />}
                        <FadeHandles clip={a} zoom={zoom} selected={selIds.has(a.id)} onDown={(e, side) => startFade(e, a.id, side)} />
                        <span className="relative truncate rounded bg-track-audio/85 px-1 text-[10px] font-bold text-[#0d6b52]">{m?.origin === 'tts' ? '🗣 ' : '♪ '}{m?.name}</span>
                      </Block>
                    );
                  })}
                </div>
              ))}
              {marquee && <div className="pointer-events-none absolute z-40 rounded-md border border-brand bg-brand/10" style={marquee} />}
              {/* 標記的輔助對齊線，貫穿所有軌道方便對齊剪輯點 */}
              {data.markers.map((m) => (
                <div key={m.id} className="pointer-events-none absolute top-0 bottom-0 z-10 w-px bg-sun/50" style={{ left: x(m.time) }} />
              ))}
            </div>
            {/* 播放頭 */}
            <div className="pointer-events-none absolute top-0 bottom-0 z-30 w-px bg-coral" style={{ left: x(time) }}>
              <div className="absolute -top-0 -left-[6px] h-3 w-[13px] rounded-b-[5px] bg-coral" />
            </div>
          </div>
        </div>
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.item)} onClose={closeMenu} />}
    </section>
  );

}

function CaptionBlock({
  c,
  left,
  width,
  top,
  selected,
  onDown,
  item,
}: {
  item: string;
  c: Caption;
  left: number;
  width: number;
  top: number;
  selected: boolean;
  onDown: (e: RPointerEvent, mode: 'move' | 'left' | 'right') => void;
}) {
  return (
    <Block item={item} left={left} width={width} top={top} height={30} selected={selected} className="border-track-caption-edge bg-track-caption" onDown={onDown}>
      <span className="truncate text-[11px] font-bold text-[#b2432a]">{c.text || '（空白字幕）'}</span>
    </Block>
  );
}

function TrackLabel({
  track,
  locked,
  icon,
  label,
  h,
  style,
  muted,
  onToggleMute,
  hidden,
  onToggleHidden,
  solo,
  onToggleSolo,
  collapsed,
  onToggleCollapse,
}: {
  solo?: boolean;
  onToggleSolo?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  hidden?: boolean;
  onToggleHidden?: () => void;
  track: TrackKey;
  locked: boolean;
  icon: ReactNode;
  label: string;
  h: string;
  style?: React.CSSProperties;
  muted?: boolean;
  onToggleMute?: () => void;
}) {
  const name = trackLabel(track);
  return (
    <div
      className={`group/track flex items-center gap-1 border-b border-line/60 pr-1 pl-2 ${h} ${locked ? 'text-ink-mute' : ''}`} style={style}>
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {onToggleHidden && (
        <button
          onClick={onToggleHidden}
          title={hidden ? `顯示：${name}（預覽和匯出都會出現）` : `隱藏：${name}（預覽和匯出都不會出現）`}
          aria-label={hidden ? `顯示：${name}` : `隱藏：${name}`}
          aria-pressed={!!hidden}
          data-testid={`hide-${track}`}
          className={`grid size-5 shrink-0 place-items-center rounded-md transition ${hidden ? 'bg-brand-soft text-brand' : 'text-ink-mute hover:bg-sunken hover:text-ink'}`}
        >
          {hidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
        </button>
      )}
      {onToggleCollapse && (
        <button
          onClick={onToggleCollapse}
          title={collapsed ? `展開：${name}` : `收合：${name}（只是不顯示，聲音照常播放）`}
          aria-label={collapsed ? `展開：${name}` : `收合：${name}`}
          aria-pressed={!!collapsed}
          data-testid={`collapse-${track}`}
          className="grid size-5 shrink-0 place-items-center rounded-md text-[11px] font-black text-ink-mute transition hover:bg-sunken hover:text-ink"
        >
          {collapsed ? '▸' : '▾'}
        </button>
      )}
      {onToggleSolo && (
        <button
          onClick={onToggleSolo}
          title={solo ? `取消獨奏：${name}` : `獨奏：只聽${name}（預覽用，不影響匯出）`}
          aria-label={solo ? `取消獨奏：${name}` : `獨奏：${name}`}
          aria-pressed={!!solo}
          data-testid={`solo-${track}`}
          className={`grid size-5 shrink-0 place-items-center rounded-md text-[11px] font-black transition ${solo ? 'bg-brand text-white' : 'text-ink-mute hover:bg-sunken hover:text-ink'}`}
        >
          獨
        </button>
      )}
      {onToggleMute && (
        <button
          onClick={onToggleMute}
          disabled={locked}
          title={muted ? `取消靜音：${name}` : `靜音：${name}`}
          aria-label={muted ? `取消靜音：${name}` : `靜音：${name}`}
          aria-pressed={!!muted}
          className={`grid size-5 shrink-0 place-items-center rounded-md transition ${
            muted ? 'bg-brand-soft text-brand' : 'text-ink-mute hover:bg-sunken hover:text-ink'
          } ${locked ? 'pointer-events-none' : ''}`}
        >
          {muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
        </button>
      )}
      <button
        onClick={() => useEditor.getState().toggleLock(track)}
        title={locked ? `解鎖${name}` : `鎖定${name}`}
        aria-label={locked ? `解鎖${name}` : `鎖定${name}`}
        aria-pressed={locked}
        className={`grid size-5 shrink-0 place-items-center rounded-md transition ${
          locked ? 'bg-brand-soft text-brand' : 'text-ink-mute hover:bg-sunken hover:text-ink'
        }`}
      >
        {locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
      </button>
    </div>
  );
}

function Block({
  left,
  width,
  top,
  height,
  selected,
  className,
  style,
  children,
  onDown,
  item,
}: {
  item: string;
  left: number;
  width: number;
  top: number;
  height: number;
  selected: boolean;
  className: string;
  style?: React.CSSProperties;
  children: ReactNode;
  onDown: (e: RPointerEvent, mode: 'move' | 'left' | 'right') => void;
}) {
  return (
    <div
      data-item={item}
      className={`group absolute flex cursor-grab items-center overflow-hidden rounded-lg border-2 px-2 active:cursor-grabbing ${className} ${selected ? 'z-10 ring-2 ring-brand ring-offset-1' : ''}`}
      style={{ left, width: Math.max(4, width), top, height, ...style }}
      onPointerDown={(e) => onDown(e, 'move')}
    >
      <span className="absolute inset-y-0 left-0 z-10 w-2 cursor-ew-resize bg-white/0 hover:bg-white/60" onPointerDown={(e) => onDown(e, 'left')} />
      {children}
      <span className="absolute inset-y-0 right-0 z-10 w-2 cursor-ew-resize bg-white/0 hover:bg-white/60" onPointerDown={(e) => onDown(e, 'right')} />
    </div>
  );
}


function Ruler({
  width,
  zoom,
  onPointerDown,
  markers,
  selIds,
  range,
  onMarkerClick,
  onMarkerDelete,
}: {
  range: TimeRange | null;
  width: number;
  zoom: number;
  onPointerDown: (e: RPointerEvent<HTMLDivElement>) => void;
  markers: Marker[];
  selIds: Set<string>;
  onMarkerClick: (m: Marker, e: RMouseEvent<HTMLButtonElement>) => void;
  onMarkerDelete: (m: Marker, e: RMouseEvent<HTMLButtonElement>) => void;
}) {
  const steps = [0.5, 1, 2, 5, 10, 15, 30, 60];
  const major = steps.find((s) => s * zoom >= 70) ?? 120;
  const ticks: number[] = [];
  for (let t = 0; PAD + t * zoom < width; t += major) ticks.push(t);
  return (
    <div className="sticky top-0 z-20 h-7 cursor-pointer border-b border-line bg-surface" onPointerDown={onPointerDown}>
      {ticks.map((t) => (
        <div key={t} className="absolute top-0 h-full" style={{ left: PAD + t * zoom }}>
          <div className="h-2 w-px bg-ink-mute/50" />
          <span className="absolute top-2 -translate-x-1/2 font-mono text-[10px] text-ink-mute">{formatTime(t)}</span>
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="absolute top-0 h-1 w-px bg-line" style={{ left: (major * zoom * i) / 5 }} />
          ))}
        </div>
      ))}
      {range && <div className="pointer-events-none absolute inset-y-0 border-x-2 border-brand bg-brand/20" style={{ left: PAD + range.start * zoom, width: (range.end - range.start) * zoom }} data-testid="range-band" />}
      {markers.map((m) => {
        const active = selIds.has(m.id);
        return (
          <div key={m.id} className="group/marker absolute bottom-0 z-10 -translate-x-1/2" style={{ left: PAD + m.time * zoom }}>
            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => onMarkerDelete(m, e)}
              title="刪除標記"
              aria-label={`刪除標記 ${formatTime(m.time)}`}
              className="absolute -top-4 left-1/2 grid size-3.5 -translate-x-1/2 place-items-center rounded-full bg-ink text-white opacity-0 transition group-hover/marker:opacity-100 hover:bg-brand"
            >
              <X className="size-2.5" strokeWidth={3} />
            </button>
            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => onMarkerClick(m, e)}
              title={`${m.chapter ? '章節：' : ''}${m.label ? m.label + ' ' : ''}${formatTime(m.time)}${m.note ? `\n${m.note}` : ''}`}
              aria-label={`${m.chapter ? '章節' : '標記'} ${m.label ?? ''} ${formatTime(m.time)}`}
              className="block cursor-pointer"
            >
              <svg viewBox="0 0 12 14" className={`h-3.5 w-3 drop-shadow-sm transition ${active ? 'text-brand' : m.color ? '' : m.chapter ? 'text-ink' : 'text-sun group-hover/marker:text-brand'}`} style={!active && m.color ? { color: m.color } : undefined} fill="currentColor" aria-hidden>
                <path d="M1 0h9.3a1 1 0 0 1 .8 1.6L8 6l3.1 4.4a1 1 0 0 1-.8 1.6H1z" />
              </svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** 重疊的音訊片段分到不同列 */
function audioLanes(audio: AudioClip[]) {
  const ends: number[] = [];
  return [...audio]
    .sort((a, b) => a.start - b.start)
    .map((clip) => {
      let lane = ends.findIndex((e) => e <= clip.start + 0.001);
      if (lane < 0) lane = ends.length;
      ends[lane] = clip.start + clipLength(clip);
      return { clip, lane };
    });
}


/** 標記：上一個／下一個、清單（點一下跳過去） */
function MarkerNav({ seek }: { seek: (t: number) => void }) {
  const markers = useEditor((s) => s.data.markers);
  const [open, setOpen] = useState(false);
  const go = (dir: 'prev' | 'next') => {
    const m = neighborMarker(markers, useEditor.getState().time, dir);
    if (!m) return;
    seek(m.time);
    useEditor.getState().select({ type: 'marker', id: m.id });
  };
  const sorted = [...markers].sort((a, b) => a.time - b.time);
  return (
    <span className="relative flex items-center">
      <button type="button" onClick={() => go('prev')} disabled={!markers.length} title="上一個標記（,）" aria-label="上一個標記" data-testid="marker-prev" className="rounded-md px-1 py-1 text-[11px] font-bold text-ink-soft hover:bg-sunken disabled:opacity-40">◂</button>
      <button type="button" onClick={() => setOpen((o) => !o)} title="標記清單" aria-expanded={open} data-testid="marker-list-toggle" className="flex items-center gap-0.5 rounded-md px-1 py-1 text-[11px] font-bold text-ink-soft hover:bg-sunken">
        <Flag className="size-3.5" />
        {markers.length}
      </button>
      <button type="button" onClick={() => go('next')} disabled={!markers.length} title="下一個標記（.）" aria-label="下一個標記" data-testid="marker-next" className="rounded-md px-1 py-1 text-[11px] font-bold text-ink-soft hover:bg-sunken disabled:opacity-40">▸</button>
      {open && (
        <div className="absolute right-0 bottom-full z-[60] mb-1 max-h-60 w-60 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-card" data-testid="marker-list">
          {sorted.length === 0 && <p className="px-2 py-3 text-center text-xs text-ink-mute">還沒有標記，按 M 在播放頭加一個</p>}
          {sorted.map((m) => (
            <div key={m.id} className="flex items-center gap-1 rounded-lg hover:bg-sunken">
              <button
                type="button"
                onClick={() => { seek(m.time); useEditor.getState().select({ type: 'marker', id: m.id }); setOpen(false); }}
                className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-xs"
              >
                <span className="size-2 shrink-0 rounded-full" style={{ background: m.color ?? 'var(--color-brand)' }} />
                <span className="font-mono text-ink-mute tabular-nums">{formatTime(m.time, true)}</span>
                <span className="min-w-0 flex-1 truncate font-semibold text-ink">{m.label || '標記'}</span>
              </button>
              <button
                type="button"
                aria-label={`刪除標記 ${m.label || ''}`}
                title="刪除這個標記"
                onClick={() => useEditor.getState().commit((d) => ({ ...d, markers: d.markers.filter((x) => x.id !== m.id) }))}
                className="grid size-6 shrink-0 place-items-center rounded-md text-ink-mute hover:text-brand"
              >
                <X className="size-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </span>
  );
}

/** 時間軸縮圖導覽列：整支影片的縮影，框起來的是目前看到的範圍；點或拖可以平移 */
function Minimap({ zoom: zoomNow, total, view, clips, markers, onFrac }: { zoom: number; total: number; view: { left: number; width: number }; clips: { start: number; end: number }[]; markers: { id: string; time: number }[]; onFrac: (frac: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const frac = (e: { clientX: number }) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  };
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    onFrac(frac(e));
    const move = (ev: PointerEvent) => onFrac(frac(ev));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  // 縮圖的橫軸是整條時間軸；時間 t 在 PAD + t*zoom 處
  const at = (t: number) => `${((PAD + t * zoomNow) / total) * 100}%`;
  return (
    <div ref={ref} onPointerDown={down} data-testid="minimap" className="relative h-4 shrink-0 cursor-pointer border-b border-line bg-sunken" title="整支影片縮圖：點一下或拖曳可以快速移動">
      {clips.map((c, i) => (
        <div key={i} className="absolute top-1 h-2 rounded-sm bg-brand/40" style={{ left: at(c.start), width: `${((c.end - c.start) * zoomNow / total) * 100}%` }} />
      ))}
      {markers.map((m) => (
        <div key={m.id} className="absolute top-0 h-full w-px bg-amber-500" style={{ left: at(m.time) }} />
      ))}
      <div data-testid="minimap-view" className="pointer-events-none absolute inset-y-0 rounded-sm border border-brand bg-brand/10" style={{ left: `${view.left * 100}%`, width: `${view.width * 100}%` }} />
    </div>
  );
}

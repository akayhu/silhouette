import { useEffect, useRef, useState, type RefObject } from 'react';
import { BarChart3, Grid3x3, Loader2, Maximize2, Pause, Play, SeparatorHorizontal, SeparatorVertical, SkipBack, StepBack, StepForward, ZoomIn, ZoomOut } from 'lucide-react';
import { formatTime } from '../lib/format';
import { captionLocked, clipAt, layoutMain, overlayEnd, overlayTransform, transformOf } from '../lib/timeline';
import { CenterLine, GuidesOverlay, usePreviewGuides } from './PreviewGuides';
import { EraseOverlay } from './EraseOverlay';
import { MaskOverlay } from './MaskOverlay';
import { BrushOverlay } from './BrushOverlay';
import { basePose, poseAt, setKeyframe } from '../lib/pose';
import { captionBox, drawnRect, stickerPose } from '../lib/engine';
import { snapSticker } from '../lib/stickerExtra';
import { useEditor } from './store';

const RATES = [0.5, 1, 1.5, 2];
import { DEFAULT_CLIP_FILTER, type ClipFilter } from '../lib/filters';
import { whiteBalance } from '../lib/lookTools';
import { useToast } from '../components/ui';
import { MAX_SPOTS, skinChroma } from '../lib/beautyTools';
import { uid } from '../lib/format';
import type { ClipBeauty } from '../lib/types';
import { IconBtn } from './Editor';
import { nextSide, PREVIEW_SIDES, usePreviewQuality } from './previewQuality';
import { ScopesPanel } from './ScopesPanel';
import { LevelMeter, ProgressBar, ViewMenu } from './PreviewExtras';
import { bgColor, PREVIEW_PREFS_KEY, parsePreviewPrefs, screenshotName, stepFrame, zoneRects, type PreviewPrefs } from '../lib/previewView';

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;
const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));

export function Preview({
  width,
  canvasRef,
  togglePlay,
  seek,
  loading,
  sourcePointAt,
  getLevels,
}: {
  getLevels: () => [number, number];
  width: number;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  togglePlay: () => void;
  seek: (t: number) => void;
  loading: boolean;
  sourcePointAt: (id: string, x: number, y: number) => { u: number; v: number } | null;
}) {
  const toast = useToast();
  const picking = useEditor((x) => !!x.pickMode);
  const time = useEditor((s) => s.time);
  const playing = useEditor((s) => s.playing);
  const previewRate = useEditor((s) => s.previewRate);
  const duration = useEditor((s) => s.data.duration);
  const aspect = useEditor((s) => s.data.aspect);
  const empty = useEditor((s) => s.data.clips.length === 0 && s.data.captions.length === 0);
  const stageRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  // 預覽縮放：只放大／縮小畫面方便檢視，不影響實際匯出
  const [zoom, setZoom] = useState(1);
  // 檢視偏好（安全區平台、背景、音量表）記在這台瀏覽器
  const [prefs, setPrefs] = useState<PreviewPrefs>(() => { try { return parsePreviewPrefs(localStorage.getItem(PREVIEW_PREFS_KEY)); } catch { return parsePreviewPrefs(null); } });
  useEffect(() => { try { localStorage.setItem(PREVIEW_PREFS_KEY, JSON.stringify(prefs)); } catch { /* 只記在這次 */ } }, [prefs]);
  const hideCaptions = useEditor((s) => s.hideCaptions);
  const projectName = useEditor((s) => s.name);
  // 全螢幕：放大的是整個預覽區（含進度條和播放鍵），不只是畫布
  const [fs, setFs] = useState(false);
  useEffect(() => {
    const on = () => { setFs(document.fullscreenElement === stageRef.current); setZoom(1); };
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggleFs = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void stageRef.current?.requestFullscreen?.(); };
  const shot = (then: (blob: Blob) => void) => {
    const c = canvasRef.current;
    if (!c) return;
    c.toBlob((b) => (b ? then(b) : toast('截圖失敗', 'error')), 'image/png');
  };
  const saveShot = () => shot((b) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b);
    a.download = screenshotName(projectName, useEditor.getState().time);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('已存成圖片', 'success');
  });
  const copyShot = () => shot((b) => {
    navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]).then(() => toast('已複製畫面，可以直接貼上', 'success'), () => toast('這個瀏覽器不讓複製圖片，請改用「存成圖片」', 'error'));
  });
  const zones = zoneRects(prefs.platform, aspect);
  const quality = usePreviewQuality((q) => q.side);
  const setQuality = usePreviewQuality((q) => q.set);
  const onStageWheel = (e: React.WheelEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    setZoom((z) => clampZoom(z * (e.deltaY < 0 ? 1.08 : 1 / 1.08)));
  };
  const { showGuides, setShowGuides, showVertical, setShowVertical, showHorizontal, setShowHorizontal, showScopes, setShowScopes } = usePreviewGuides();

  // 讓畫布在可用空間內等比例縮放
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setBox({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 點到字幕就選取並拖曳到想要的位置；靠近水平中央會自動吸附置中。回傳 false 代表沒點到字幕
  const dragCaption = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const st = useEditor.getState();
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const py = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const hit = [...st.data.captions].reverse().find((c) => {
      if (st.time < c.start || st.time >= c.end) return false;
      const b = captionBox(c, canvas.width, canvas.height);
      return Math.abs(px - b.cx) < b.w / 2 && Math.abs(py - b.cy) < b.h / 2;
    });
    if (!hit || captionLocked(st.data, hit.id)) return false;
    st.select({ type: 'caption', id: hit.id });
    const box = captionBox(hit, canvas.width, canvas.height);
    // 從目前畫出來的位置開始拖（原本的值可能超出可移動範圍）
    const startX = box.cx / canvas.width;
    const startY = box.cy / canvas.height;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
      if (!moved) {
        st.checkpoint();
        moved = true;
      }
      let x = Math.min(box.maxX, Math.max(box.minX, startX + (ev.clientX - x0) / rect.width));
      const y = Math.min(box.maxY, Math.max(box.minY, startY + (ev.clientY - y0) / rect.height));
      if (Math.abs(x - 0.5) < 0.02) x = 0.5;
      useEditor.getState().live((d) => ({ ...d, captions: d.captions.map((c) => (c.id === hit.id ? { ...c, style: { ...c.style, x, y } } : c)) }));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return true;
  };

  // 點到貼紙就選取並拖曳它（最上層的優先）；回傳 false 代表沒點到貼紙
  const dragSticker = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (useEditor.getState().data.locks?.sticker) return false;
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const st = useEditor.getState();
    const px = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const py = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const hit = [...st.data.stickers].reverse().find((s) => {
      if (s.effect || st.time < s.start || st.time >= s.end) return false;
      const pose = stickerPose(s, st.time, canvas.width, canvas.height, false);
      return Math.abs(px - pose.cx) < pose.size / 2 && Math.abs(py - pose.cy) < pose.size / 2;
    });
    if (!hit) return false;
    st.select({ type: 'sticker', id: hit.id });
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
      if (!moved) {
        st.checkpoint();
        moved = true;
      }
      const rx = Math.min(1, Math.max(0, hit.x + (ev.clientX - x0) / rect.width));
      const ry = Math.min(1, Math.max(0, hit.y + (ev.clientY - y0) / rect.height));
      // 靠近中線、三分線或同時間其他貼紙的中心線就吸過去；按住 Alt 暫時不吸附
      const others = useEditor.getState().data.stickers.filter((s) => s.id !== hit.id && !s.effect && st.time >= s.start && st.time < s.end);
      const snapped = ev.altKey ? { x: rx, y: ry } : snapSticker(rx, ry, others);
      const { x, y } = snapped;
      useEditor.getState().live((d) => ({ ...d, stickers: d.stickers.map((s) => (s.id === hit.id ? { ...s, x, y } : s)) }));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return true;
  };

  const dragOverlay = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const st = useEditor.getState();
    if (st.data.locks?.overlay) return false;
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const py = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const hit = [...st.data.overlays]
      .filter((o) => st.time >= o.start && st.time < overlayEnd(o))
      .sort((a, b) => b.lane - a.lane)
      .find((o) => {
        const m = st.data.media.find((x) => x.id === o.mediaId);
        if (!m?.width || !m.height) return false;
        const r = drawnRect({ ...overlayTransform(o), ...poseAt(o.keyframes, o.in + (st.time - o.start) * o.speed) }, m.width, m.height, canvas.width, canvas.height);
        return Math.abs(px - r.cx) < r.dw / 2 && Math.abs(py - r.cy) < r.dh / 2;
      });
    if (!hit) return false;
    st.select({ type: 'overlay', id: hit.id });
    // 有關鍵影格的片段，拖曳是改播放頭這個時間點的關鍵影格
    const source = hit.in + (st.time - hit.start) * hit.speed;
    const start = { ...overlayTransform(hit), ...poseAt(hit.keyframes, source) };
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
      if (!moved) {
        st.checkpoint();
        moved = true;
      }
      const x = start.x + (ev.clientX - x0) / rect.width;
      const y = start.y + (ev.clientY - y0) / rect.height;
      useEditor.getState().live((d) => ({
        ...d,
        overlays: d.overlays.map((o) =>
          o.id !== hit.id
            ? o
            : o.keyframes?.length
              ? { ...o, keyframes: setKeyframe(o.keyframes, source, { x, y }, basePose(overlayTransform(o), o.opacity)) }
              : { ...o, transform: { ...overlayTransform(o), x, y } },
        ),
      }));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return true;
  };

  // 在預覽上拖曳：移動播放頭所在片段的畫面位置；沒有移動就當作點擊播放／暫停
  // 在畫面上點一下：白平衡和取膚色讀像素（此時顯示原圖），點痘痘換算成素材上的位置
  const pickColor = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { pickMode, setLook, commit } = useEditor.getState();
    if (!pickMode) return false;
    const target = pickMode.id;
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * canvas.width);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * canvas.height);
    if (pickMode.kind === 'spot') {
      const at = sourcePointAt(target, x, y);
      if (!at) return toast('請點在目前這個片段的畫面上', 'info'), true;
      const { data, time } = useEditor.getState();
      const item = layoutMain(data.clips).find((c) => c.id === target) ?? data.overlays.find((o) => o.id === target);
      if (!item) return true;
      const spot = { id: uid(), u: at.u, v: at.v, r: pickMode.r ?? 0.018, at: item.in + (time - item.start) * item.speed };
      const add = <T extends { id: string; beauty?: ClipBeauty }>(list: T[]) =>
        list.map((c) => (c.id === target ? { ...c, beauty: { smooth: 0, whiten: 0, rosy: 0, ...c.beauty, spots: [...(c.beauty?.spots ?? []), spot].slice(-MAX_SPOTS) } } : c));
      commit((data) => ({ ...data, clips: add(data.clips), overlays: add(data.overlays) }));
      return true;
    }
    // 取 5×5 平均，避免剛好點到雜點
    const d = canvas.getContext('2d')!.getImageData(Math.max(0, x - 2), Math.max(0, y - 2), 5, 5).data;
    const rgb = [0, 1, 2].map((k) => d.reduce((n, v, i) => (i % 4 === k ? n + v : n), 0) / (d.length / 4)) as [number, number, number];
    setLook({ pickMode: null, lookView: 'after' });
    if (pickMode.kind === 'skin') {
      const skinAt = skinChroma(rgb);
      if (!skinAt) return toast('這個點不像皮膚，換臉頰或額頭試試', 'info'), true;
      const take = <T extends { id: string; beauty?: ClipBeauty }>(list: T[]) =>
        list.map((c) => (c.id === target ? { ...c, beauty: { smooth: 0, whiten: 0, rosy: 0, ...c.beauty, skinAt } } : c));
      commit((data) => ({ ...data, clips: take(data.clips), overlays: take(data.overlays) }));
      setLook({ beautyShow: target });
      toast('已用這個膚色判斷範圍，綠色就是會處理的地方', 'success');
      return true;
    }
    const apply = <T extends { id: string; filter?: ClipFilter }>(list: T[]) =>
      list.map((c) => {
        if (c.id !== target) return c;
        const curves = whiteBalance(rgb, c.filter?.curves);
        return curves ? { ...c, filter: { ...DEFAULT_CLIP_FILTER, ...c.filter, curves } } : c;
      });
    if (!whiteBalance(rgb)) return toast('這個點太暗或太亮，換一個灰白色的地方', 'info'), true;
    commit((data) => ({ ...data, clips: apply(data.clips), overlays: apply(data.overlays) }));
    toast('已校正白平衡；在「曲線」分頁可以微調或重設', 'success');
    return true;
  };

  const dragFrame = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    if (pickColor(e)) return;
    if (dragCaption(e)) return;
    if (dragSticker(e)) return;
    if (dragOverlay(e)) return;
    const st = useEditor.getState();
    // 主軌鎖定時不移動畫面，只保留點一下播放／暫停
    const clip = st.data.locks?.main ? null : clipAt(layoutMain(st.data.clips), st.time);
    const rect = e.currentTarget.getBoundingClientRect();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const source = clip ? clip.in + (st.time - clip.start) * clip.speed : 0;
    const start = clip ? { ...transformOf(clip), ...poseAt(clip.keyframes, source) } : null;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!clip || !start) return;
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      if (!moved) {
        st.checkpoint();
        st.select({ type: 'clip', id: clip.id });
        moved = true;
      }
      const snap = (v: number) => (Math.abs(v) < 0.02 ? 0 : v);
      const x = snap(start.x + (ev.clientX - x0) / rect.width);
      const y = snap(start.y + (ev.clientY - y0) / rect.height);
      useEditor.getState().live((d) => ({
        ...d,
        clips: d.clips.map((c) =>
          c.id !== clip.id
            ? c
            : c.keyframes?.length
              ? { ...c, keyframes: setKeyframe(c.keyframes, source, { x, y }, basePose(transformOf(c))) }
              : { ...c, transform: { ...transformOf(c), x, y } },
        ),
      }));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!moved) togglePlay();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const [aw, ah] = aspect === '9:16' ? [9, 16] : aspect === '16:9' ? [16, 9] : [1, 1];
  const fit = Math.min(box.w / aw, box.h / ah);
  const size = { width: Math.floor(aw * fit * zoom), height: Math.floor(ah * fit * zoom) };

  return (
    <section className="flex shrink-0 flex-col border-l border-line" style={{ width }}>
      <div className="flex items-center justify-between gap-1 px-3 pt-3">
        <div className="flex items-center gap-0.5" role="group" aria-label="預覽縮放">
          <IconBtn label="縮小預覽" onClick={() => setZoom((z) => clampZoom(z / 1.2))}>
            <ZoomOut className="size-4" />
          </IconBtn>
          <button
            type="button"
            onClick={() => setZoom(1)}
            title="還原成符合畫面"
            className="h-8 w-11 rounded-lg text-center text-[11px] font-bold text-ink-soft tabular-nums hover:bg-sunken hover:text-ink"
          >
            {Math.round(zoom * 100)}%
          </button>
          <IconBtn label="放大預覽" onClick={() => setZoom((z) => clampZoom(z * 1.2))}>
            <ZoomIn className="size-4" />
          </IconBtn>
          <button
            type="button"
            onClick={() => setQuality(nextSide(quality))}
            title={`預覽畫質：${PREVIEW_SIDES.find((q) => q.side === quality)?.hint}。電腦比較慢時調低會更順，匯出不受影響。`}
            aria-label={`預覽畫質 ${PREVIEW_SIDES.find((q) => q.side === quality)?.label}`}
            data-testid="preview-quality"
            className="h-8 shrink-0 rounded-lg px-2 text-[11px] font-bold whitespace-nowrap text-ink-soft hover:bg-sunken hover:text-ink"
          >
            畫質 {PREVIEW_SIDES.find((q) => q.side === quality)?.label}
          </button>
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="預覽輔助線">
          <ViewMenu platform={prefs.platform} onPlatform={(platform) => setPrefs((p) => ({ ...p, platform }))} bg={prefs.bg} onBg={(bg) => setPrefs((p) => ({ ...p, bg }))} meter={prefs.meter} onMeter={(meter) => setPrefs((p) => ({ ...p, meter }))} hideCaptions={hideCaptions} onHideCaptions={(on) => useEditor.getState().setHideCaptions(on)} onSave={saveShot} onCopy={copyShot} />
          {[
            { on: showGuides, set: setShowGuides, label: '參考線', title: '顯示短影音安全框', Icon: Grid3x3 },
            { on: showVertical, set: setShowVertical, label: '垂直線', title: '顯示畫面正中央的垂直線', Icon: SeparatorVertical },
            { on: showHorizontal, set: setShowHorizontal, label: '水平線', title: '顯示畫面正中央的水平線', Icon: SeparatorHorizontal },
            { on: showScopes, set: setShowScopes, label: '分析', title: '顯示直方圖和亮度波形（調色時看過曝、死黑）', Icon: BarChart3 },
          ].map(({ on, set, label, title, Icon }) => (
            <button
              key={label}
              type="button"
              onClick={() => set(!on)}
              aria-pressed={on}
              aria-label={label}
              title={title}
              className={`flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-bold whitespace-nowrap transition ${on ? 'bg-ink text-white' : 'text-ink-soft hover:bg-surface hover:text-ink'}`}
            >
              <Icon className="size-3.5" /> {width >= 440 && label}
            </button>
          ))}
        </div>
      </div>
      <div ref={stageRef} className={`relative flex-1 overflow-auto ${fs ? 'm-0' : 'm-4 mt-2 mb-2'}`} style={{ background: fs ? bgColor(prefs.bg) ?? '#000' : bgColor(prefs.bg) }} onWheel={onStageWheel} data-testid="preview-stage">
        {showScopes && <ScopesPanel canvasRef={canvasRef} />}
        {fs && (
          <div className="fixed inset-x-0 bottom-0 z-50 flex items-center gap-3 bg-black/70 px-4 py-2 text-white" data-testid="fs-controls">
            <button onClick={togglePlay} className="grid size-9 shrink-0 place-items-center rounded-full bg-white/20 hover:bg-white/30" aria-label={playing ? '暫停' : '播放'}>
              {playing ? <Pause className="size-4" fill="currentColor" /> : <Play className="ml-0.5 size-4" fill="currentColor" />}
            </button>
            <span className="font-mono text-xs tabular-nums">{formatTime(time, true)}</span>
            <input type="range" min={0} max={Math.max(0.01, duration)} step={0.01} value={Math.min(time, duration)} onChange={(e) => seek(Number(e.target.value))} aria-label="全螢幕進度" className="min-w-0 flex-1 cursor-pointer" />
            <span className="font-mono text-xs tabular-nums opacity-70">{formatTime(duration, true)}</span>
            <button onClick={toggleFs} className="shrink-0 rounded-md bg-white/20 px-2 py-1 text-xs font-bold hover:bg-white/30" data-testid="fs-exit">離開全螢幕</button>
          </div>
        )}
        <div
          className="flex items-center justify-center"
          // 縮放超過容器時，這層要跟著畫面一樣大，置中才不會把超出的部分卡住、滾不到
          style={{ width: Math.max(box.w, size.width), height: Math.max(box.h, size.height) }}
        >
          <div
            className="relative shrink-0 overflow-hidden rounded-2xl shadow-pop ring-1 ring-line"
            style={size}
            onDoubleClick={() => setZoom(1)}
            title={zoom !== 1 ? '按住 ⌘／Ctrl 滾動可縮放；雙擊還原' : '按住 ⌘／Ctrl 滾動可縮放預覽'}
          >
            <canvas ref={canvasRef} data-main-preview className={`block h-full w-full touch-none ${picking ? 'cursor-crosshair' : 'cursor-move'}`} onPointerDown={dragFrame} />
            {showGuides && <GuidesOverlay zones={zones} />}
            {showVertical && <CenterLine axis="vertical" />}
            {showHorizontal && <CenterLine axis="horizontal" />}
            <EraseOverlay canvasW={canvasRef.current?.width ?? 0} canvasH={canvasRef.current?.height ?? 0} cssW={size.width} />
            <MaskOverlay canvasW={canvasRef.current?.width ?? 0} canvasH={canvasRef.current?.height ?? 0} cssW={size.width} />
            <BrushOverlay canvasW={canvasRef.current?.width ?? 0} canvasH={canvasRef.current?.height ?? 0} cssW={size.width} />
            {empty && !loading && (
              <div className="pointer-events-none absolute inset-0 grid place-items-center p-6 text-center">
                <div className="rounded-2xl bg-surface/90 px-4 py-3 text-sm font-semibold text-ink-soft shadow-card">
                  加入影片後，
                  <br />
                  剪好的畫面會出現在這裡
                </div>
              </div>
            )}
            {loading && (
              <div className="absolute inset-0 grid place-items-center bg-sunken">
                <Loader2 className="size-6 animate-spin text-ink-mute" />
              </div>
            )}
          </div>
        </div>
      </div>
      <ProgressBar time={time} duration={duration} seek={seek} />
      {prefs.meter && <LevelMeter getLevels={getLevels} active={playing} />}
      <div className="flex items-center justify-center gap-3 pb-3">
        <span className="w-20 text-right font-mono text-xs font-semibold text-ink tabular-nums">{formatTime(time, true)}</span>
        <button onClick={() => seek(0)} className="grid size-8 place-items-center rounded-full text-ink-soft hover:bg-surface" aria-label="回到開頭">
          <SkipBack className="size-4" />
        </button>
        <button onClick={() => seek(stepFrame(useEditor.getState().time, -1, 30, duration))} className="grid size-8 place-items-center rounded-full text-ink-soft hover:bg-surface" aria-label="上一格" title="往前一格（1/30 秒）" data-testid="frame-prev">
          <StepBack className="size-4" />
        </button>
        <button onClick={togglePlay} className="grid size-11 place-items-center rounded-full bg-brand text-white transition hover:bg-brand-hover active:scale-95" aria-label={playing ? '暫停' : '播放'}>
          {playing ? <Pause className="size-5" fill="currentColor" /> : <Play className="ml-0.5 size-5" fill="currentColor" />}
        </button>
        <button onClick={() => seek(stepFrame(useEditor.getState().time, 1, 30, duration))} className="grid size-8 place-items-center rounded-full text-ink-soft hover:bg-surface" aria-label="下一格" title="往後一格（1/30 秒）" data-testid="frame-next">
          <StepForward className="size-4" />
        </button>
        <button
          onPointerDown={() => useEditor.getState().setLook({ lookView: 'before', compare: 'all' })}
          onPointerUp={() => useEditor.getState().setLook({ lookView: 'after' })}
          onPointerLeave={() => useEditor.getState().lookView === 'before' && useEditor.getState().setLook({ lookView: 'after' })}
          className="h-8 rounded-full px-2 text-[11px] font-bold text-ink-soft select-none hover:bg-surface active:bg-brand-soft active:text-brand"
          title="按住：看沒有濾鏡、美肌、特效的原始畫面；放開回到成品"
          aria-label="按住看原始畫面"
          data-testid="hold-compare"
        >
          按住看原始
        </button>
        <button
          onClick={toggleFs}
          className="grid size-8 place-items-center rounded-full text-ink-soft hover:bg-surface"
          aria-label="全螢幕"
        >
          <Maximize2 className="size-4" />
        </button>
        <button
          onClick={() => {
            const st = useEditor.getState();
            const i = RATES.indexOf(st.previewRate);
            st.setPreviewRate(RATES[(i + 1) % RATES.length]);
          }}
          data-testid="preview-rate"
          title="預覽播放速度（只影響預覽，匯出一律正常速度）"
          aria-label={`預覽播放速度 ${previewRate} 倍，點一下切換`}
          className={`h-8 min-w-11 rounded-full px-2 text-xs font-bold tabular-nums ${previewRate === 1 ? 'text-ink-soft hover:bg-surface' : 'bg-brand-soft text-brand'}`}
        >
          {previewRate}×
        </button>
        <span className="w-20 font-mono text-xs font-semibold text-ink-mute tabular-nums">{formatTime(duration, true)}</span>
      </div>
    </section>
  );
}

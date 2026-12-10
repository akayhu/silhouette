import { Diamond, Loader2, Palette, Trash2, X } from 'lucide-react';
import { reverseErase } from '../lib/eraseTools';
import { useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { Button, useToast } from '../components/ui';
import { importMediaFile } from './panels/MediaPanel';
import { editFix, useBrush } from './BrushOverlay';
import { BRUSH_MAX, BRUSH_MIN, dropLastStroke, normalizeFix } from '../lib/cutoutFix';
import { replaceClipMedia } from '../lib/replaceMedia';
import { canStabilize, stabilizeRange } from '../lib/stabilize';
import { STAB_LEVELS, type StabLevel } from '../lib/stabilizeCore';
import { BLEND_MODES, blendOf, type BlendMode } from '../lib/blend';
import { DEFAULT_CHROMA } from '../lib/chroma';
import { DEFAULT_MASK, MASK_SHAPES, normalizeMask, withShape, type ClipMask } from '../lib/clipMask';
import { formatTime, uid } from '../lib/format';
import { DEFAULT_FRAME, normalizeFrame, type OverlayFrame } from '../lib/overlayFrame';
import { saveLocalFile } from '../lib/localMedia';
import { basePose, cropToRatio, easeValue, KEYFRAME_EASES, keyframeNear, MAX_CROP, NO_CROP, poseAt, setKeyframe, type Pose } from '../lib/pose';
import { MAX_REVERSE_SECONDS, reverseVideo } from '../lib/reverse';
import { fromReversed, toReversed } from '../lib/reverseClip';
import { applyCurve, canCurve, curveFactors, factorToUnit, removeCurve, SPEED_CURVES, unitToFactor } from '../lib/speedCurve';
import { DEFAULT_OVERLAY_TRANSFORM, DEFAULT_TRANSFORM, layoutMain } from '../lib/timeline';
import type { ClipStab } from '../lib/stabilizeCore';
import type { ClipChroma, ClipCrop, KeyframeEase, MediaItem, OverlayClip, ProjectData, VideoClip } from '../lib/types';
import { Chips, Section, Slider } from './Inspector';
import { ensureUnlocked } from './locks';
import { useEditor } from './store';
import { openBackdrop } from './toolNav';

type Kind = 'clip' | 'overlay';
type Item = VideoClip | OverlayClip;

const patchItem = (kind: Kind, id: string, fn: (item: Item) => Item) => (d: ProjectData): ProjectData =>
  kind === 'overlay' ? { ...d, overlays: d.overlays.map((o) => (o.id === id ? (fn(o) as OverlayClip) : o)) } : { ...d, clips: d.clips.map((c) => (c.id === id ? fn(c) : c)) };

const transformFor = (kind: Kind, item: Item) => ({ ...(kind === 'overlay' ? DEFAULT_OVERLAY_TRANSFORM : DEFAULT_TRANSFORM), ...item.transform });

function useItem(kind: Kind, id: string) {
  const item = useEditor((s) => (kind === 'overlay' ? s.data.overlays.find((o) => o.id === id) : s.data.clips.find((c) => c.id === id)));
  const media = useEditor((s) => s.data.media.find((m) => m.id === item?.mediaId));
  return { item, media };
}

const RATIOS = [
  { id: 0, label: '原始' },
  { id: 1, label: '1:1' },
  { id: 4 / 5, label: '4:5' },
  { id: 9 / 16, label: '9:16' },
  { id: 16 / 9, label: '16:9' },
];
const SIDES: { key: keyof ClipCrop; label: string }[] = [
  { key: 'l', label: '左' },
  { key: 'r', label: '右' },
  { key: 't', label: '上' },
  { key: 'b', label: '下' },
];
const percent = (v: number) => `${Math.round(v * 100)}%`;

/** 裁切：保留原始畫面的哪一塊 */
export function CropSection({ kind, id }: { kind: Kind; id: string }) {
  const { item, media } = useItem(kind, id);
  const { commit, live, checkpoint } = useEditor.getState();
  if (!item || !media) return null;
  const crop = transformFor(kind, item).crop ?? NO_CROP;
  const set = (next: ClipCrop | undefined, record = false) => (record ? commit : live)(patchItem(kind, id, (c) => ({ ...c, transform: { ...transformFor(kind, c), crop: next } })));
  const current = SIDES.some(({ key }) => crop[key]) ? undefined : 0;

  return (
    <Section title="裁切">
      {media.width && media.height ? (
        <div className="mb-3">
          <Chips options={RATIOS} value={current as number} onChange={(ratio) => set(ratio ? cropToRatio(media.width!, media.height!, ratio) : undefined, true)} />
        </div>
      ) : null}
      <div className="space-y-2">
        {SIDES.map(({ key, label }) => (
          <Slider key={key} label={`${label}邊裁掉`} value={Math.round(crop[key] * 100)} min={0} max={MAX_CROP * 100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ ...crop, [key]: v / 100 })} />
        ))}
      </div>
    </Section>
  );
}

/** 外框：圓角、邊框、陰影（只有疊加片段） */
export function OverlayFrameSection({ id }: { id: string }) {
  const { item } = useItem('overlay', id);
  const { commit, live, checkpoint } = useEditor.getState();
  if (!item) return null;
  const frame = normalizeFrame('frame' in item ? item.frame : undefined);
  const cur = frame ?? { ...DEFAULT_FRAME, radius: 0 };
  const set = (next: OverlayFrame | undefined, record = false) => (record ? commit : live)(patchItem('overlay', id, (c) => ({ ...c, frame: next })));
  const change = (patch: Partial<OverlayFrame>) => set(normalizeFrame({ ...cur, ...patch }) ?? { ...cur, ...patch, radius: 0, border: 0, shadow: 0 });
  return (
    <Section title="外框">
      <div className="space-y-2" data-testid="overlay-frame">
        <Slider label="圓角" value={Math.round(cur.radius * 100)} min={0} max={50} format={(v) => (v >= 50 ? '圓形' : `${v}%`)} onStart={checkpoint} onChange={(v) => change({ radius: v / 100 })} />
        <Slider label="邊框" value={Math.round(cur.border * 1000)} min={0} max={80} format={(v) => (v === 0 ? '無' : `${v / 10}%`)} onStart={checkpoint} onChange={(v) => change({ border: v / 1000 })} />
        {cur.border > 0 && (
          <label className="flex items-center gap-2 text-xs font-bold">
            邊框顏色
            <input type="color" aria-label="邊框顏色" value={cur.borderColor} onChange={(e) => change({ borderColor: e.target.value })} className="h-7 w-9 cursor-pointer rounded border border-line" />
          </label>
        )}
        <Slider label="陰影" value={Math.round(cur.shadow * 100)} min={0} max={100} format={(v) => (v === 0 ? '無' : `${v}%`)} onStart={checkpoint} onChange={(v) => change({ shadow: v / 100 })} />
        {frame && (
          <button type="button" className="text-xs font-semibold text-ink-mute hover:text-ink" onClick={() => set(undefined, true)}>
            清除外框
          </button>
        )}
      </div>
    </Section>
  );
}

/** 遮罩：只露出畫面的一塊（圓形、矩形、漸層），可羽化、反向 */
export function MaskSection({ kind, id }: { kind: Kind; id: string }) {
  const { item } = useItem(kind, id);
  const { commit, live, checkpoint } = useEditor.getState();
  if (!item) return null;
  const mask = normalizeMask(item.mask);
  const set = (next: ClipMask | undefined, record = false) => (record ? commit : live)(patchItem(kind, id, (c) => ({ ...c, mask: next })));
  const shapeHint = MASK_SHAPES.find((s) => s.id === mask?.shape)?.hint;
  const change = (patch: Partial<ClipMask>) => set({ ...mask!, ...patch });
  return (
    <Section title="遮罩">
      <Chips
        options={[{ id: 'none', label: '無' }, ...MASK_SHAPES.map((s) => ({ id: s.id, label: s.label }))]}
        value={mask?.shape ?? 'none'}
        onChange={(id) => set(id === 'none' ? undefined : withShape(mask, id as ClipMask['shape']), true)}
      />
      {mask ? (
        <div className="mt-3 space-y-2">
          <p className="text-[11px] leading-relaxed text-ink-mute">{shapeHint}</p>
          <Slider label="水平位置" value={Math.round(mask.x * 100)} min={-50} max={50} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => change({ x: v / 100 })} />
          <Slider label="垂直位置" value={Math.round(mask.y * 100)} min={-50} max={50} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => change({ y: v / 100 })} />
          {mask.shape !== 'linear' && (
            <>
              <Slider label="寬度" value={Math.round(mask.w * 100)} min={5} max={200} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => change({ w: v / 100 })} />
              <Slider label="高度" value={Math.round(mask.h * 100)} min={5} max={200} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => change({ h: v / 100 })} />
            </>
          )}
          <Slider label="角度" value={Math.round(mask.rotation)} min={-180} max={180} format={(v) => `${v}°`} onStart={checkpoint} onChange={(v) => change({ rotation: v })} />
          <Slider label="邊緣柔化" value={Math.round(mask.feather)} min={0} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => change({ feather: v })} />
          {mask.shape === 'rect' && <Slider label="圓角" value={Math.round(mask.round)} min={0} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => change({ round: v })} />}
          <label className="flex items-center gap-2 pt-1 text-xs font-bold">
            <input type="checkbox" className="accent-brand" checked={mask.invert} onChange={(e) => set({ ...mask, invert: e.target.checked }, true)} />
            反向（露出遮罩以外的部分）
          </label>
          <label className="flex items-center gap-2 pt-1 text-xs font-bold">
            <input
              type="checkbox"
              className="accent-brand"
              checked={!!mask.to}
              onChange={(e) => set({ ...mask, to: e.target.checked ? { x: mask.x, y: mask.y, w: mask.w, h: mask.h, rotation: mask.rotation } : undefined }, true)}
            />
            讓遮罩移動到另一個位置（動態遮罩）
          </label>
          {mask.to && (
            <div className="space-y-2 rounded-xl bg-sunken/60 p-2.5">
              <p className="text-[11px] leading-relaxed text-ink-mute">上面是起點：片段開始時的遮罩。下面是終點：片段結束時的遮罩，中間平順移動，可做聚光燈、揭示效果。</p>
              <Slider label="終點水平位置" value={Math.round(mask.to.x * 100)} min={-50} max={50} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => change({ to: { ...mask.to!, x: v / 100 } })} />
              <Slider label="終點垂直位置" value={Math.round(mask.to.y * 100)} min={-50} max={50} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => change({ to: { ...mask.to!, y: v / 100 } })} />
              {mask.shape !== 'linear' && (
                <>
                  <Slider label="終點寬度" value={Math.round(mask.to.w * 100)} min={5} max={200} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => change({ to: { ...mask.to!, w: v / 100 } })} />
                  <Slider label="終點高度" value={Math.round(mask.to.h * 100)} min={5} max={200} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => change({ to: { ...mask.to!, h: v / 100 } })} />
                </>
              )}
              <Slider label="終點角度" value={Math.round(mask.to.rotation)} min={-180} max={180} format={(v) => `${v}°`} onStart={checkpoint} onChange={(v) => change({ to: { ...mask.to!, rotation: v } })} />
              <p className="text-[11px] text-ink-mute">預覽畫面上拖曳圓點調的是起點。</p>
            </div>
          )}
        </div>
      ) : (
        <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">只露出畫面的一塊，其他地方變透明。{kind === 'overlay' ? '露出下面的主軌畫面。' : '露出背景。'}</p>
      )}
    </Section>
  );
}

/** 替換素材：換掉片段的畫面來源，位置、濾鏡、遮罩、動畫都保留 */
export function ReplaceSection({ kind, id }: { kind: Kind; id: string }) {
  const { item } = useItem(kind, id);
  const media = useEditor((s) => s.data.media);
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  if (!item) return null;
  const candidates = media.filter((m) => m.kind !== 'audio' && m.origin !== 'stem' && m.id !== item.mediaId && m.url);
  const apply = (next: MediaItem) => {
    if (!ensureUnlocked(kind === 'overlay' ? 'overlay' : 'main')) return;
    const { data, commit } = useEditor.getState();
    const result = replaceClipMedia(data, kind, id, next);
    if (!result) return toast('這個素材不能用來替換', 'error');
    commit(() => result);
    setOpen(false);
    toast(`已換成「${next.name}」，位置和效果都保留`, 'success');
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      apply(await importMediaFile(file));
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="替換素材">
      <div className="grid grid-cols-2 gap-1.5">
        <Button variant="secondary" size="sm" disabled={busy || !candidates.length} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          從素材庫選
        </Button>
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? '加入中…' : '上傳新檔案'}
        </Button>
      </div>
      <input ref={input} type="file" accept="video/*,image/*" className="hidden" aria-label="上傳要替換的素材" onChange={(e) => (void upload(e.target.files?.[0]), (e.target.value = ''))} />
      {open && (
        <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto">
          {candidates.map((m) => (
            <button key={m.id} className="flex w-full items-center gap-2 rounded-xl border border-line p-1.5 text-left hover:border-brand/50" onClick={() => apply(m)}>
              <span className="grid h-9 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-sunken">{m.thumb ? <img src={m.thumb} alt="" className="h-full w-full object-cover" /> : null}</span>
              <span className="min-w-0 flex-1 truncate text-xs font-bold">{m.name}</span>
              <span className="shrink-0 text-[10px] text-ink-mute">{m.kind === 'image' ? '圖片' : '影片'}</span>
            </button>
          ))}
        </div>
      )}
      <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">位置、大小、濾鏡、遮罩、動畫和轉場都保留，片段長度盡量維持。倒放、曲線變速、去背景音樂、防手震、關鍵影格是依原素材做的，換掉後會清除。</p>
    </Section>
  );
}

/** 防手震：分析這段畫面的抖動，播放和匯出時往回補，並放大一點蓋住邊緣 */
export function StabilizeSection({ kind, id }: { kind: Kind; id: string }) {
  const { item, media } = useItem(kind, id);
  const toast = useToast();
  const [progress, setProgress] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  if (!item || media?.kind !== 'video') return null;
  const seconds = item.out - item.in;
  const stab = item.stab && item.stab.mediaId === item.mediaId ? item.stab : undefined;
  const set = (next: ClipStab | undefined) => useEditor.getState().commit(patchItem(kind, id, (c) => ({ ...c, stab: next })));
  const run = async (level: StabLevel) => {
    abort.current?.abort();
    const controller = (abort.current = new AbortController());
    setProgress(0);
    try {
      set(await stabilizeRange(media, item.in, item.out, level, setProgress, controller.signal));
    } catch (error) {
      if (!controller.signal.aborted) toast(`穩定失敗：${(error as Error).message}`, 'error');
    } finally {
      if (abort.current === controller) (abort.current = null), setProgress(null);
    }
  };
  const busy = progress !== null;
  const allowed = canStabilize(media, seconds);
  const hint = STAB_LEVELS.find((l) => l.id === stab?.level)?.hint;
  return (
    <Section title="防手震">
      {!allowed ? (
        <p className="text-[11px] leading-relaxed text-ink-mute">{seconds > 300 ? '片段太長（超過 5 分鐘），請先分割成較短的段落再穩定。' : '這支影片目前無法分析（素材不在這台電腦，或瀏覽器不支援）。'}</p>
      ) : (
        <>
          <Chips options={[{ id: 0, label: '關' }, ...STAB_LEVELS.map((l) => ({ id: l.id as number, label: l.label }))]} value={stab?.level ?? 0} onChange={(v) => (v === 0 ? (abort.current?.abort(), set(undefined)) : void run(v as StabLevel))} />
          {busy ? (
            <div className="mt-3 flex items-center gap-2 text-xs font-semibold text-ink-soft">
              <Loader2 className="size-3.5 animate-spin" /> 分析畫面抖動 {Math.round((progress ?? 0) * 100)}%
              <button className="ml-auto text-ink-mute underline" onClick={() => abort.current?.abort()}>取消</button>
            </div>
          ) : stab ? (
            <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">{hint}畫面放大了約 {Math.round((stab.zoom - 1) * 100)}% 來蓋住邊緣。</p>
          ) : (
            <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">手持拍攝、走路時的畫面抖動可以壓平。只修上下左右的晃動，不處理旋轉；分析在你的電腦裡進行，不會上傳。</p>
          )}
          {stab && !busy && <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">剪掉或延長片段範圍之後，超出原本分析範圍的地方不會補償；要的話重選一次強度。</p>}
        </>
      )}
    </Section>
  );
}

/** 疊加片段的混合模式：光暈、紋理、粒子素材疊上去的合成方式 */
export function BlendSection({ id }: { id: string }) {
  const { item } = useItem('overlay', id);
  const { commit } = useEditor.getState();
  if (!item) return null;
  const blend = blendOf((item as OverlayClip).blend);
  const set = (next: BlendMode | undefined) => commit(patchItem('overlay', id, (c) => ({ ...c, blend: next }) as OverlayClip));
  return (
    <Section title="混合模式">
      <Chips options={[{ id: 'normal', label: '正常' }, ...BLEND_MODES.map((b) => ({ id: b.id, label: b.label }))]} value={blend ?? 'normal'} onChange={(v) => set(v === 'normal' ? undefined : (v as BlendMode))} />
      <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">{blend ? BLEND_MODES.find((b) => b.id === blend)?.hint : '直接蓋在下面的畫面上。換成「濾色」之類的模式，素材的黑色或白色會融進畫面。'}</p>
    </Section>
  );
}

/** 主軌去背後的底色在「濾鏡 → 背景」，給一個直接過去的按鈕 */
function BackdropLink() {
  return (
    <Button variant="secondary" size="sm" className="mt-3 w-full" onClick={openBackdrop}>
      <Palette className="size-3.5" /> 挑背景顏色
    </Button>
  );
}

/** AI 人物去背：不需要布幕 */
export function CutoutSection({ kind, id }: { kind: Kind; id: string }) {
  const { item } = useItem(kind, id);
  if (!item) return null;
  return (
    <Section title="人物去背">
      <label className="flex items-center gap-2 text-xs font-bold">
        <input type="checkbox" className="accent-brand" checked={!!item.cutout} onChange={(e) => useEditor.getState().commit(patchItem(kind, id, (c) => ({ ...c, cutout: e.target.checked || undefined })))} />
        只留下人，去掉背景
      </label>
      <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">
        {kind === 'overlay' ? '背景會露出下面的主軌畫面。' : '背景換成「濾鏡 → 背景」選的底色；沒選就是黑色。'}
        AI 在你的瀏覽器裡逐格處理，不需要綠幕。頭髮邊緣較粗，角落偶爾有殘影（可用「裁切」去掉）；播放時邊緣可能慢一格。
      </p>
      {kind === 'clip' && item.cutout && <BackdropLink />}
      {kind === 'clip' && item.cutout && (
        <div className="mt-3">
          <Slider
            label="背景虛化（人像模式）"
            value={(item as { cutoutBlur?: number }).cutoutBlur ?? 0}
            min={0}
            max={100}
            format={(v) => (v ? `${v}%` : '關')}
            onStart={() => useEditor.getState().checkpoint()}
            onChange={(v) => useEditor.getState().live(patchItem(kind, id, (c) => ({ ...c, cutoutBlur: v || undefined })))}
          />
          <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">不是換底色，而是把原本的背景模糊掉、人留清楚，像相機的人像模式。開了之後會取代上面選的背景。</p>
        </div>
      )}
      {item.cutout && <CutoutBrush kind={kind} id={id} />}
    </Section>
  );
}

/** 去背邊緣修飾：用畫筆塗「保留」或「擦掉」，固定機位的殘影、被誤切的地方可以手動補 */
function CutoutBrush({ kind, id }: { kind: Kind; id: string }) {
  const { item } = useItem(kind, id);
  const { target, tool, size } = useBrush();
  const active = target?.id === id;
  if (!item) return null;
  const fix = normalizeFix(item.cutoutFix);
  const count = (fix?.keep.length ?? 0) + (fix?.erase.length ?? 0);
  const toggle = () => useBrush.setState({ target: active ? null : { kind, id } });
  const undoStroke = () => editFix(kind, id, dropLastStroke);
  return (
    <div className="mt-3 rounded-xl border border-line p-2.5">
      <Button variant={active ? 'primary' : 'secondary'} size="sm" className="w-full" onClick={toggle}>
        {active ? '完成修飾' : '修飾邊緣（畫筆）'}
      </Button>
      {active && (
        <div className="mt-2.5 space-y-2.5">
          <Chips options={[{ id: 'erase', label: '擦掉' }, { id: 'keep', label: '保留' }]} value={tool} onChange={(v) => useBrush.setState({ tool: v })} />
          <Slider label="筆刷粗細" value={Math.round(size * 100)} min={Math.round(BRUSH_MIN * 100)} max={Math.round(BRUSH_MAX * 100)} format={(v) => `${v}%`} onStart={() => {}} onChange={(v) => useBrush.setState({ size: v / 100 })} />
          <p className="text-[11px] leading-relaxed text-ink-mute">在預覽畫面上直接塗：「擦掉」把殘影去掉，「保留」把被誤切的地方補回來。</p>
        </div>
      )}
      {count > 0 && (
        <div className="mt-2 flex items-center gap-3 text-[11px] font-bold">
          <span className="text-ink-mute">已畫 {count} 筆</span>
          <button className="text-brand hover:underline" onClick={undoStroke}>收掉一筆</button>
          <button className="text-ink-mute hover:text-red-600" onClick={() => editFix(kind, id, () => ({ keep: [], erase: [] }))}>全部清除</button>
        </div>
      )}
      <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">筆劃固定在畫面上的位置，不會跟著人移動，適合固定機位；人一直在動的影片只能修不動的地方。</p>
    </div>
  );
}

/** 綠幕摳像 */
export function ChromaSection({ kind, id }: { kind: Kind; id: string }) {
  const { item } = useItem(kind, id);
  const { commit, live, checkpoint } = useEditor.getState();
  if (!item) return null;
  const chroma = item.chroma;
  const set = (next: ClipChroma | undefined, record = false) => (record ? commit : live)(patchItem(kind, id, (c) => ({ ...c, chroma: next })));

  return (
    <Section title="綠幕摳像">
      <label className="flex items-center gap-2 text-xs font-bold">
        <input type="checkbox" className="accent-brand" checked={!!chroma} onChange={(e) => set(e.target.checked ? DEFAULT_CHROMA : undefined, true)} />
        去掉背景色
      </label>
      {chroma && (
        <div className="mt-3 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink-soft">
            <span>要去掉的顏色</span>
            <input type="color" aria-label="要去掉的顏色" className="h-8 w-12 cursor-pointer rounded border border-line bg-surface" value={chroma.color} onChange={(e) => set({ ...chroma, color: e.target.value }, true)} />
            <button className="rounded-lg border border-line px-2 py-1 font-bold" onClick={() => set({ ...chroma, color: '#00ff00' }, true)}>綠</button>
            <button className="rounded-lg border border-line px-2 py-1 font-bold" onClick={() => set({ ...chroma, color: '#0000ff' }, true)}>藍</button>
          </div>
          <Slider label="範圍" value={chroma.similarity} min={0} max={100} onStart={checkpoint} onChange={(v) => set({ ...chroma, similarity: v })} />
          <Slider label="邊緣柔化" value={chroma.smooth} min={0} max={100} onStart={checkpoint} onChange={(v) => set({ ...chroma, smooth: v })} />
        </div>
      )}
      <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">
        {kind === 'overlay' ? '去掉的地方會露出下面的主軌畫面。' : '去掉的地方露出「濾鏡 → 背景」選的底色；沒選就是黑色。'}適合在單色布幕前拍的素材，不是人物去背。
      </p>
      {kind === 'clip' && chroma && <BackdropLink />}
    </Section>
  );
}

/** 關鍵影格：在不同時間點設定位置、大小、角度、不透明度，中間自動補間 */
export function KeyframeSection({ kind, id, seek }: { kind: Kind; id: string; seek: (t: number) => void }) {
  const { item } = useItem(kind, id);
  const time = useEditor((s) => s.time);
  const clips = useEditor((s) => s.data.clips);
  const { commit, live, checkpoint } = useEditor.getState();
  if (!item) return null;
  const start = kind === 'overlay' ? (item as OverlayClip).start : (layoutMain(clips).find((c) => c.id === id)?.start ?? 0);
  const length = (item.out - item.in) / item.speed;
  const inside = time >= start - 0.001 && time <= start + length + 0.001;
  // 關鍵影格記素材時間，之後裁剪、分割都還對得上畫面
  const source = Math.min(item.out, Math.max(item.in, item.in + (time - start) * item.speed));
  const base = basePose(transformFor(kind, item), kind === 'overlay' ? (item as OverlayClip).opacity : 1);
  const now = poseAt(item.keyframes, source) ?? base;
  const here = keyframeNear(item.keyframes, source);
  const set = (patch: Partial<Pose>, record = false) => (record ? commit : live)(patchItem(kind, id, (c) => ({ ...c, keyframes: setKeyframe(c.keyframes, source, patch, base) })));
  const save = (keyframes: Item['keyframes']) => commit(patchItem(kind, id, (c) => ({ ...c, keyframes: keyframes?.length ? keyframes : undefined })));
  const keys = item.keyframes ?? [];

  return (
    <Section title="關鍵影格">
      {!inside ? (
        <p className="text-[11px] text-ink-mute">把播放頭移到這個片段上，才能設定關鍵影格。</p>
      ) : (
        <>
          <Button variant="secondary" size="sm" className="w-full" onClick={() => (here ? save(keys.filter((k) => k !== here)) : set({}, true))}>
            <Diamond className="size-3.5" /> {here ? '刪除這裡的關鍵影格' : '在這裡加關鍵影格'}
          </Button>
          {here && <EaseControl ease={here.ease} last={keys.indexOf(here) === keys.length - 1} onChange={(ease) => set({ ease }, true)} />}
          {keys.length > 0 && (
            <div className="mt-3 space-y-2">
              <Slider label="水平位置" value={Math.round(now.x * 100)} min={-100} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ x: v / 100 })} />
              <Slider label="垂直位置" value={Math.round(now.y * 100)} min={-100} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ y: v / 100 })} />
              <Slider label="大小" value={Math.round(now.scale * 100)} min={10} max={400} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ scale: v / 100 })} />
              <Slider label="寬度拉伸" value={Math.round((now.sx ?? 1) * 100)} min={20} max={300} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ sx: v / 100 })} />
              <Slider label="高度拉伸" value={Math.round((now.sy ?? 1) * 100)} min={20} max={300} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ sy: v / 100 })} />
              <Slider label="角度" value={Math.round(now.rotation)} min={-180} max={180} format={(v) => `${v}°`} onStart={checkpoint} onChange={(v) => set({ rotation: v })} />
              <Slider label="不透明度" value={Math.round(now.opacity * 100)} min={0} max={100} format={() => percent(now.opacity)} onStart={checkpoint} onChange={(v) => set({ opacity: v / 100 })} />
            </div>
          )}
        </>
      )}
      {keys.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {keys.map((k) => {
            const at = start + (k.t - item.in) / item.speed;
            const visible = k.t >= item.in - 0.05 && k.t <= item.out + 0.05;
            return (
              <button key={k.t} disabled={!visible} className={`rounded-lg border px-2 py-1 text-[11px] font-bold tabular-nums disabled:opacity-40 ${k === here ? 'border-brand text-brand' : 'border-line text-ink-soft'}`} onClick={() => seek(at)}>
                ◆ {visible ? formatTime(at, true) : '已裁掉'}
              </button>
            );
          })}
          <button className="flex items-center gap-1 text-[11px] font-bold text-ink-mute hover:text-red-600" onClick={() => save(undefined)}>
            <Trash2 className="size-3" /> 全部清除
          </button>
        </div>
      )}
      <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">
        {keys.length ? '移到別的時間點調整滑桿，就會多一個關鍵影格。有關鍵影格時，「畫面」分頁的位置、大小、角度不作用。' : '例如開頭放小、結尾放大：兩個時間點各加一個，中間會平順地變化。'}
      </p>
    </Section>
  );
}

/** 這個關鍵影格到下一個之間的變化方式，附一條小曲線預覽 */
function EaseControl({ ease, last, onChange }: { ease: KeyframeEase | undefined; last: boolean; onChange: (e: KeyframeEase) => void }) {
  const current = ease ?? 'inOut';
  const hint = KEYFRAME_EASES.find((e) => e.id === current)?.hint;
  // 曲線預覽：橫軸時間、縱軸進度；彈性會衝出 0～1，所以上下留白
  const points = Array.from({ length: 41 }, (_, i) => `${(i / 40) * 100},${64 - (easeValue(current, i / 40) * 48 + 8)}`).join(' ');
  return (
    <div className="mt-3">
      <div className="mb-1.5 text-xs font-semibold text-ink-soft">到下一個關鍵影格的變化</div>
      <div className="flex gap-3">
        <svg viewBox="0 0 100 64" className="h-16 w-24 shrink-0 rounded-lg bg-sunken" role="img" aria-label="變化曲線">
          <line x1="0" y1="56" x2="100" y2="56" stroke="currentColor" strokeOpacity="0.15" />
          <line x1="0" y1="8" x2="100" y2="8" stroke="currentColor" strokeOpacity="0.15" />
          <polyline points={points} fill="none" stroke="var(--color-brand, #ff6a55)" strokeWidth="2.5" strokeLinejoin="round" />
        </svg>
        <div className="flex flex-wrap content-start gap-1">
          {KEYFRAME_EASES.map((e) => (
            <button key={e.id} aria-pressed={current === e.id} disabled={last} className={`rounded-lg px-2 py-1 text-[11px] font-bold transition disabled:opacity-40 ${current === e.id ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`} onClick={() => onChange(e.id)}>
              {e.label}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-ink-mute">{last ? '這是最後一個關鍵影格，後面沒有變化可以調。' : hint}</p>
    </div>
  );
}

/** 自己畫速度曲線：8 個小段各一個點，上下拖就是調那一段的快慢；放開才套用 */
function CurveEditor({ clipId, onChange }: { clipId: string; onChange: (factors: number[]) => void }) {
  // 選取函式不能每次回傳新陣列（會造成無限重畫），先取片段清單再用 useMemo 算
  const clips = useEditor((s) => s.data.clips);
  const factors = useMemo(() => curveFactors(clips, clipId), [clips, clipId]);
  const [draft, setDraft] = useState<number[] | null>(null);
  if (!factors) return null;
  const values = draft ?? factors;
  const W = 240;
  const H = 110;
  const pad = 14;
  const x = (i: number) => pad + ((W - pad * 2) * (i + 0.5)) / values.length;
  const y = (f: number) => H - pad - (H - pad * 2) * factorToUnit(f);
  const drag = (index: number) => (e: React.PointerEvent<SVGCircleElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    let current = [...factors];
    const move = (ev: PointerEvent) => {
      const unit = 1 - ((ev.clientY - box.top) / box.height * H - pad) / (H - pad * 2);
      let f = unitToFactor(unit);
      if (Math.abs(Math.log(f)) < 0.08) f = 1; // 靠近 1 倍就吸附
      current = current.map((v, i) => (i === index ? Math.round(f * 100) / 100 : v));
      setDraft(current);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDraft(null);
      onChange(current);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const line = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return (
    <div className="mt-3">
      <div className="mb-1 text-xs font-semibold text-ink-soft">自己調整每一小段的快慢</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-xl bg-sunken" role="img" aria-label="速度曲線">
        {[0.5, 1, 2].map((g) => (
          <g key={g}>
            <line x1={pad} x2={W - pad} y1={y(g)} y2={y(g)} stroke="currentColor" strokeOpacity={g === 1 ? 0.35 : 0.12} strokeDasharray={g === 1 ? '' : '3 3'} />
            <text x={2} y={y(g) - 2} fontSize={8} fill="currentColor" opacity={0.6}>{g}x</text>
          </g>
        ))}
        <polyline points={line} fill="none" stroke="var(--color-brand, #d42c22)" strokeWidth={2} strokeLinejoin="round" />
        {values.map((v, i) => (
          <g key={i}>
            <circle cx={x(i)} cy={y(v)} r={6} fill="#fff" stroke="var(--color-brand, #d42c22)" strokeWidth={2.5} style={{ cursor: 'ns-resize', touchAction: 'none' }} onPointerDown={drag(i)} data-testid={`curve-point-${i}`} />
            <text x={x(i)} y={y(v) < 24 ? y(v) + 16 : y(v) - 10} fontSize={8} textAnchor="middle" fill="currentColor" opacity={0.8}>{v}x</text>
          </g>
        ))}
      </svg>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">上下拖圓點：往上變快（最快 4 倍）、往下變慢（最慢 0.25 倍），靠近 1 倍會吸附。曲線是 8 小段的階梯式近似。</p>
    </div>
  );
}

/** 曲線變速：一段裡有快有慢 */
export function CurveControls({ clip }: { clip: VideoClip }) {
  const toast = useToast();
  const select = (result: { data: ProjectData; id: string }) => {
    const { commit, select } = useEditor.getState();
    commit(() => result.data);
    select({ type: 'clip', id: result.id });
  };
  const apply = (preset: (typeof SPEED_CURVES)[number]['id'] | 'none') => {
    if (!ensureUnlocked('main')) return;
    const { data } = useEditor.getState();
    if (preset === 'none') return clip.curve && select(removeCurve(data, clip.id));
    if (!clip.curve && !canCurve(clip)) return toast('片段太短，至少要 1.6 秒才能做曲線變速', 'info');
    select(applyCurve(data, clip.id, preset));
  };

  return (
    <div className="mt-3">
      <div className="mb-1.5 text-xs font-semibold text-ink-soft">曲線變速</div>
      <div className="grid grid-cols-2 gap-1.5">
        {SPEED_CURVES.map((c) => (
          <button key={c.id} aria-pressed={clip.curve?.preset === c.id} className={`rounded-xl border-2 py-2 text-xs font-bold ${clip.curve?.preset === c.id ? 'border-brand bg-brand-soft text-brand' : 'border-line text-ink-soft hover:border-brand/40'}`} onClick={() => apply(c.id)}>
            {c.label}
          </button>
        ))}
      </div>
      {clip.curve && <CurveEditor clipId={clip.id} onChange={(factors) => select(applyCurve(useEditor.getState().data, clip.id, factors))} />}
      {clip.curve && (
        <button className="mt-2 text-[11px] font-bold text-brand hover:underline" onClick={() => apply('none')}>
          移除曲線變速
        </button>
      )}
      <p className="mt-1.5 text-[11px] leading-relaxed text-ink-mute">會把這段切成 8 小段、各用不同倍速（階梯式變化），後面的內容自動順延。</p>
    </div>
  );
}

/** 倒放要重新編碼，工作放在元件外，換選別的片段不會中斷 */
const useReverse = create<{ job: { clipId: string; progress: number; controller: AbortController } | null }>(() => ({ job: null }));

async function runReverse(clip: VideoClip, media: MediaItem, toast: ReturnType<typeof useToast>) {
  const controller = new AbortController();
  const projectId = useEditor.getState().projectId;
  const progress = (value: number) => !controller.signal.aborted && useReverse.setState({ job: { clipId: clip.id, progress: value, controller } });
  progress(0);
  try {
    const result = await reverseVideo(media.url, clip.in, clip.out, progress, controller.signal);
    const id = uid();
    const name = `${media.name}（倒放）`;
    const saved = await saveLocalFile(id, result.blob, `${name}.mp4`);
    const state = useEditor.getState();
    const now = state.data.clips.find((c) => c.id === clip.id);
    if (state.projectId !== projectId || !now) return;
    if (now.in !== clip.in || now.out !== clip.out || now.mediaId !== clip.mediaId) return toast('片段剛剛有改過，請再按一次倒放', 'info');
    const item: MediaItem = { id, name, kind: 'video', url: saved.url, duration: result.duration, width: result.width, height: result.height, thumb: result.thumb, erase: reverseErase(media.erase, clip.in, clip.out), origin: 'upload', local: saved.local };
    state.commit((d) => ({ ...d, media: [...d.media, item], clips: d.clips.map((c) => (c.id === clip.id ? toReversed(c, id, result.duration) : c)) }));
    toast('已倒放；不要的話可以按「取消倒放」', 'success');
  } catch (e) {
    if (!controller.signal.aborted) toast((e as Error).message || '倒放失敗', 'error');
  } finally {
    if (useReverse.getState().job?.controller === controller) useReverse.setState({ job: null });
  }
}

export function ReverseButton({ clip, media }: { clip: VideoClip; media: MediaItem }) {
  const toast = useToast();
  const job = useReverse((s) => s.job);
  const original = useEditor((s) => s.data.media.find((m) => m.id === clip.reversed?.mediaId));
  const mine = job?.clipId === clip.id ? job : null;
  const tooLong = clip.out - clip.in > MAX_REVERSE_SECONDS;

  if (mine)
    return (
      <div className="mt-3 flex items-center gap-2 text-xs font-bold">
        <Loader2 className="size-3.5 animate-spin" />
        <span className="flex-1" aria-live="polite">倒放處理中 {Math.round(mine.progress)}%</span>
        <Button variant="secondary" size="sm" onClick={() => (mine.controller.abort(), useReverse.setState({ job: null }))}>
          <X className="size-3.5" /> 取消
        </Button>
      </div>
    );
  if (clip.reversed)
    return (
      <Button
        variant="secondary"
        size="sm"
        className="mt-3 w-full"
        disabled={!original?.url}
        onClick={() => ensureUnlocked('main') && useEditor.getState().commit((d) => ({ ...d, clips: d.clips.map((c) => (c.id === clip.id ? fromReversed(c) : c)) }))}
      >
        {original?.url ? '取消倒放' : '這台裝置沒有原素材，無法取消倒放'}
      </Button>
    );
  return (
    <>
      <Button variant="secondary" size="sm" className="mt-3 w-full" disabled={!!job || tooLong} onClick={() => ensureUnlocked('main') && void runReverse(clip, media, toast)}>
        倒放
      </Button>
      {tooLong && <p className="mt-1.5 text-[11px] text-ink-mute">倒放一次最多 {MAX_REVERSE_SECONDS} 秒，請先把片段分割短一點。</p>}
    </>
  );
}

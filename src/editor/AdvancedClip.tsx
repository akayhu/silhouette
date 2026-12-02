import { Diamond, Loader2, Palette, Trash2, X } from 'lucide-react';
import { create } from 'zustand';
import { Button, useToast } from '../components/ui';
import { BLEND_MODES, blendOf, type BlendMode } from '../lib/blend';
import { DEFAULT_CHROMA } from '../lib/chroma';
import { DEFAULT_MASK, MASK_SHAPES, normalizeMask, withShape, type ClipMask } from '../lib/clipMask';
import { formatTime, uid } from '../lib/format';
import { saveLocalFile } from '../lib/localMedia';
import { basePose, cropToRatio, keyframeNear, MAX_CROP, NO_CROP, poseAt, setKeyframe, type Pose } from '../lib/pose';
import { MAX_REVERSE_SECONDS, reverseVideo } from '../lib/reverse';
import { fromReversed, toReversed } from '../lib/reverseClip';
import { applyCurve, canCurve, removeCurve, SPEED_CURVES } from '../lib/speedCurve';
import { DEFAULT_OVERLAY_TRANSFORM, DEFAULT_TRANSFORM, layoutMain } from '../lib/timeline';
import type { ClipChroma, ClipCrop, MediaItem, OverlayClip, ProjectData, VideoClip } from '../lib/types';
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
        </div>
      ) : (
        <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">只露出畫面的一塊，其他地方變透明。{kind === 'overlay' ? '露出下面的主軌畫面。' : '露出背景。'}</p>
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
    </Section>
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
          {keys.length > 0 && (
            <div className="mt-3 space-y-2">
              <Slider label="水平位置" value={Math.round(now.x * 100)} min={-100} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ x: v / 100 })} />
              <Slider label="垂直位置" value={Math.round(now.y * 100)} min={-100} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ y: v / 100 })} />
              <Slider label="大小" value={Math.round(now.scale * 100)} min={10} max={400} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ scale: v / 100 })} />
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
    const item: MediaItem = { id, name, kind: 'video', url: saved.url, duration: result.duration, width: result.width, height: result.height, thumb: result.thumb, erase: media.erase, origin: 'upload', local: saved.local };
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

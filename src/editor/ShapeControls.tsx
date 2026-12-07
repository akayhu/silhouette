import { useEffect, useRef, useState } from 'react';
import { uid } from '../lib/format';
import { DEFAULT_VIZ, VIZ_STYLES, type VizStyle } from '../lib/visualizer';
import { DEFAULT_METERS, type MeterKind } from '../lib/meter';
import { drawScreenEffect, SCREEN_EFFECTS, screenEffectName } from '../lib/screenFx';
import { canToggleFill, isFilled, newShape, SHAPES } from '../lib/shapes';
import type { ScreenEffectKind, ShapeKind, StickerItem, StickerShape } from '../lib/types';
import { ensureUnlocked } from './locks';
import { useEditor } from './store';
import { Button, useToast } from '../components/ui';
import { applyBeatEffects, clearBeatEffects } from './panels/stickerActions';


/** 貼紙面板上方：加圖形到畫面 */
export function ShapeButtons() {
  const add = (kind: ShapeKind) => {
    if (!ensureUnlocked('sticker')) return;
    const { time, commit, select } = useEditor.getState();
    const item: StickerItem = { id: uid(), stickerId: `shape:${kind}`, shape: newShape(kind), start: time, end: time + 3, x: 0.5, y: 0.45, scale: 1.4, rotation: 0, opacity: kind === 'block' ? 0.85 : 1, animation: 'none' };
    commit((d) => ({ ...d, stickers: [...d.stickers, item] }));
    select({ type: 'sticker', id: item.id });
  };
  return (
    <div className="mt-3">
      <div className="grid grid-cols-3 gap-1.5">
        {SHAPES.map((s) => (
          <button key={s.kind} className="flex flex-col items-center gap-0.5 rounded-xl border border-line py-2 text-[11px] font-bold text-ink-soft hover:border-brand/40 hover:text-brand" onClick={() => add(s.kind)}>
            <span className="text-lg leading-none" style={{ color: s.color }} aria-hidden>{s.icon}</span>
            {s.name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** 圖形的顏色、粗細、高度 */
export function ShapeFields({ shape, onChange, onStart }: { shape: StickerShape; onChange: (next: StickerShape, record?: boolean) => void; onStart: () => void }) {
  const range = (label: string, value: number, min: number, max: number, apply: (v: number) => void) => (
    <label className="block text-xs font-semibold text-ink-soft">
      <span className="flex justify-between"><span>{label}</span><span className="tabular-nums text-ink">{value}</span></span>
      <input type="range" aria-label={label} className="mt-1 w-full accent-brand" min={min} max={max} value={value} onPointerDown={onStart} onKeyDown={onStart} onChange={(e) => apply(Number(e.target.value))} />
    </label>
  );
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-xs font-semibold text-ink-soft">
        顏色
        <input type="color" aria-label="圖形顏色" className="h-8 w-12 cursor-pointer rounded border border-line bg-surface" value={shape.color} onChange={(e) => onChange({ ...shape, color: e.target.value }, true)} />
      </label>
      {canToggleFill(shape.kind) && (
        <label className="flex items-center gap-2 text-xs font-semibold text-ink-soft">
          <input type="checkbox" className="accent-brand" checked={isFilled(shape)} onChange={(e) => onChange({ ...shape, filled: e.target.checked }, true)} />
          填滿
        </label>
      )}
      <div className="space-y-2">
        <label className="flex items-center gap-2 text-xs font-semibold text-ink-soft">
          <input type="checkbox" className="accent-brand" checked={!!shape.color2} onChange={(e) => onChange({ ...shape, color2: e.target.checked ? '#ffffff' : undefined }, true)} />
          漸層色
        </label>
        {shape.color2 && (
          <>
            <label className="flex items-center gap-2 text-xs font-semibold text-ink-soft">
              第二個顏色
              <input type="color" aria-label="漸層第二個顏色" className="h-8 w-12 cursor-pointer rounded border border-line bg-surface" value={shape.color2} onChange={(e) => onChange({ ...shape, color2: e.target.value }, true)} />
            </label>
            {range('漸層方向', shape.angle ?? 90, 0, 360, (v) => onChange({ ...shape, angle: v }))}
          </>
        )}
      </div>
      <label className="flex items-center gap-2 text-xs font-semibold text-ink-soft">
        <input type="checkbox" className="accent-brand" checked={!!shape.shadow} onChange={(e) => onChange({ ...shape, shadow: e.target.checked }, true)} />
        陰影
      </label>
      {shape.kind !== 'block' && !(isFilled(shape) && canToggleFill(shape.kind)) && range('線條粗細', shape.thickness, 2, 25, (v) => onChange({ ...shape, thickness: v }))}
      {shape.kind !== 'underline' && range('高度', Math.round(shape.ratio * 100), 10, 150, (v) => onChange({ ...shape, ratio: v / 100 }))}
    </div>
  );
}

/** 畫面特效：放在貼紙軌上，可以拖曳調整出現的時間和長度 */
/** 進度條與倒數計時：依貼紙的時間長度走完 */
function MeterButtons() {
  const add = (kind: MeterKind) => {
    if (!ensureUnlocked('sticker')) return;
    const { time, data, commit, select } = useEditor.getState();
    // 進度條預設走到影片結尾；倒數預設 5 秒
    const end = kind === 'progress' ? Math.max(time + 2, data.duration || time + 10) : time + 5;
    const item: StickerItem = { id: uid(), stickerId: `meter:${kind}`, meter: { ...DEFAULT_METERS[kind] }, start: time, end, x: 0.5, y: kind === 'progress' ? 0.05 : 0.14, scale: kind === 'progress' ? 0.9 : 0.5, rotation: 0, opacity: 1, animation: 'none' };
    commit((d) => ({ ...d, stickers: [...d.stickers, item] }));
    select({ type: 'sticker', id: item.id });
  };
  return (
    <div className="mt-5">
      <div className="text-xs font-extrabold text-ink-soft">進度條與倒數計時</div>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">進度條會隨影片慢慢走滿（短影音常放在最上方）；倒數計時是一個圈慢慢縮短、中間顯示剩幾秒，適合「限時優惠」「倒數 5 秒」這類畫面。在時間軸拖曳貼紙的長短，就是走完的時間。</p>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <button className="rounded-xl border border-line py-2 text-[11px] font-bold text-ink-soft hover:border-brand/40 hover:text-brand" onClick={() => add('progress')}>
          進度條
        </button>
        <button className="rounded-xl border border-line py-2 text-[11px] font-bold text-ink-soft hover:border-brand/40 hover:text-brand" onClick={() => add('countdown')}>
          倒數計時
        </button>
      </div>
    </div>
  );
}

/** 音樂波形：跟著聲音跳動的長條（用目前專案裡的音樂、人聲和影片原聲） */
function VisualizerButtons() {
  const add = (style: VizStyle) => {
    if (!ensureUnlocked('sticker')) return;
    const { time, data, commit, select } = useEditor.getState();
    const end = Math.max(time + 1, Math.min(time + 8, data.duration || time + 8));
    const item: StickerItem = { id: uid(), stickerId: `viz:${style}`, viz: { ...DEFAULT_VIZ, style }, start: time, end, x: 0.5, y: 0.82, scale: 0.7, rotation: 0, opacity: 1, animation: 'none' };
    commit((d) => ({ ...d, stickers: [...d.stickers, item] }));
    select({ type: 'sticker', id: item.id });
  };
  return (
    <div className="mt-5">
      <div className="text-xs font-extrabold text-ink-soft">音樂波形</div>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">在畫面上放一排跟著聲音跳動的長條，適合音樂短片、Podcast 影片。會依目前的音樂、人聲和影片原聲跳動。</p>
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        {VIZ_STYLES.map((v) => (
          <button key={v.id} className="rounded-xl border border-line py-2 text-[11px] font-bold text-ink-soft hover:border-brand/40 hover:text-brand" onClick={() => add(v.id)}>
            {v.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** 用一張示意畫面播放特效，滑到哪個按鈕就看哪個 */
function EffectPreview({ kind }: { kind: ScreenEffectKind | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const { width: W, height: H } = canvas;
    const scratch = document.createElement('canvas');
    scratch.width = W;
    scratch.height = H;
    let frame = 0;
    const started = performance.now();
    const draw = () => {
      const t = ((performance.now() - started) / 1000) % 2;
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#7db7ff');
      sky.addColorStop(1, '#ffd9a0');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#2f8f5b';
      ctx.fillRect(0, H * 0.68, W, H * 0.32);
      ctx.fillStyle = '#ff6b52';
      ctx.beginPath();
      ctx.arc(W * 0.5, H * 0.45, H * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${Math.round(H * 0.14)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('預覽', W * 0.5, H * 0.5);
      if (kind) drawScreenEffect(ctx, { kind, strength: 70 }, t, W, H, () => scratch);
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [kind]);
  return (
    <div className="sticky -top-4 z-10 bg-surface pb-1 pt-2">
      <canvas ref={ref} width={320} height={180} data-testid="fx-preview" className="mx-auto h-28 w-auto rounded-xl" aria-hidden />
      <div className="mt-1 text-center text-[11px] text-ink-mute">{kind ? screenEffectName(kind) : '滑到下面的按鈕看效果'}</div>
    </div>
  );
}

/** 跟著配樂的拍子加特效 */
function BeatEffects() {
  const toast = useToast();
  const [kind, setKind] = useState<ScreenEffectKind>('flash');
  const [every, setEvery] = useState(4);
  const [busy, setBusy] = useState(false);
  const count = useEditor((s) => s.data.stickers.filter((x) => x.effect?.auto === 'beat').length);
  const run = async () => {
    setBusy(true);
    try {
      const n = await applyBeatEffects(kind, every);
      if (n === null) toast('找不到節拍：先到「音樂」加一首節奏清楚的配樂', 'info');
      else if (n) toast(`已依節拍加上 ${n} 個特效`, 'success');
    } catch {
      toast('讀不到配樂檔案', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-4 rounded-xl border border-line p-2.5">
      <div className="text-xs font-extrabold">跟著節拍加特效</div>
      <div className="mt-2 flex gap-1.5">
        <select aria-label="節拍特效種類" className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-1.5 text-xs" value={kind} onChange={(e) => setKind(e.target.value as ScreenEffectKind)}>
          <option value="flash">閃光</option>
          <option value="pulse">鼓動</option>
          <option value="shake">震動</option>
          <option value="rgbflash">RGB 閃光</option>
        </select>
        <select aria-label="每幾拍一次" data-testid="beat-every" className="h-8 rounded-lg border border-line bg-surface px-1.5 text-xs" value={every} onChange={(e) => setEvery(Number(e.target.value))}>
          {[1, 2, 4, 8].map((n) => <option key={n} value={n}>每 {n} 拍</option>)}
        </select>
      </div>
      <div className="mt-2 flex gap-1.5">
        <Button size="sm" className="flex-1" data-testid="beat-apply" disabled={busy} onClick={() => void run()}>{busy ? '找節拍中…' : '加上'}</Button>
        {count > 0 && <Button variant="secondary" size="sm" data-testid="beat-clear" onClick={() => ensureUnlocked('sticker') && clearBeatEffects()}>清除（{count}）</Button>}
      </div>
    </div>
  );
}

export function EffectButtons() {
  const [hover, setHover] = useState<ScreenEffectKind | null>(null);
  const add = (kind: ScreenEffectKind) => {
    if (!ensureUnlocked('sticker')) return;
    const { time, commit, select } = useEditor.getState();
    // 閃光類本來就是瞬間的，其他的預設淡入淡出各 0.2 秒
    const fade = ['flash', 'strobe', 'rgbflash'].includes(kind) ? {} : { fadeIn: 0.2, fadeOut: 0.2 };
    const item: StickerItem = { id: uid(), stickerId: `fx:${kind}`, effect: { kind, strength: 60, ...fade }, start: time, end: time + 2, x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, animation: 'none' };
    commit((d) => ({ ...d, stickers: [...d.stickers, item] }));
    select({ type: 'sticker', id: item.id });
  };
  return (
    <div className="mt-3">
      <EffectPreview kind={hover} />
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        {SCREEN_EFFECTS.map((e) => (
          <button key={e.id} data-testid={`fx-${e.id}`} className="rounded-xl border border-line py-2 text-[11px] font-bold text-ink-soft hover:border-brand/40 hover:text-brand" onClick={() => add(e.id)} onPointerEnter={() => setHover(e.id)} onFocus={() => setHover(e.id)}>
            {e.label}
          </button>
        ))}
      </div>
      <BeatEffects />
      <VisualizerButtons />
      <MeterButtons />
    </div>
  );
}

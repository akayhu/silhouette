import { uid } from '../lib/format';
import { DEFAULT_VIZ, VIZ_STYLES, type VizStyle } from '../lib/visualizer';
import { DEFAULT_METERS, type MeterKind } from '../lib/meter';
import { SCREEN_EFFECTS } from '../lib/screenFx';
import { canToggleFill, isFilled, newShape, SHAPES } from '../lib/shapes';
import type { ScreenEffectKind, ShapeKind, StickerItem, StickerShape } from '../lib/types';
import { ensureUnlocked } from './locks';
import { useEditor } from './store';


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

export function EffectButtons() {
  const add = (kind: ScreenEffectKind) => {
    if (!ensureUnlocked('sticker')) return;
    const { time, commit, select } = useEditor.getState();
    const item: StickerItem = { id: uid(), stickerId: `fx:${kind}`, effect: { kind, strength: 60 }, start: time, end: time + 2, x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, animation: 'none' };
    commit((d) => ({ ...d, stickers: [...d.stickers, item] }));
    select({ type: 'sticker', id: item.id });
  };
  return (
    <div className="mt-3">
      <div className="grid grid-cols-2 gap-1.5">
        {SCREEN_EFFECTS.map((e) => (
          <button key={e.id} className="rounded-xl border border-line py-2 text-[11px] font-bold text-ink-soft hover:border-brand/40 hover:text-brand" onClick={() => add(e.id)}>
            {e.label}
          </button>
        ))}
      </div>
      <VisualizerButtons />
      <MeterButtons />
    </div>
  );
}

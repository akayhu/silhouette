import { uid } from '../lib/format';
import { SCREEN_EFFECTS } from '../lib/screenFx';
import { newShape, SHAPES } from '../lib/shapes';
import type { ScreenEffectKind, ShapeKind, StickerItem, StickerShape } from '../lib/types';
import { ensureUnlocked } from './locks';
import { useEditor } from './store';

const ICONS: Record<ShapeKind, string> = { arrow: '➜', circle: '◯', rect: '▭', block: '▮', underline: '▁' };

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
      <div className="mb-2 text-xs font-extrabold text-ink-soft">圖形（圈重點用）</div>
      <div className="grid grid-cols-5 gap-1.5">
        {SHAPES.map((s) => (
          <button key={s.kind} className="flex flex-col items-center gap-0.5 rounded-xl border border-line py-2 text-[11px] font-bold text-ink-soft hover:border-brand/40 hover:text-brand" onClick={() => add(s.kind)}>
            <span className="text-lg leading-none" style={{ color: s.color }} aria-hidden>{ICONS[s.kind]}</span>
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
      {shape.kind !== 'block' && range('線條粗細', shape.thickness, 2, 25, (v) => onChange({ ...shape, thickness: v }))}
      {shape.kind !== 'underline' && range('高度', Math.round(shape.ratio * 100), 10, 150, (v) => onChange({ ...shape, ratio: v / 100 }))}
    </div>
  );
}

/** 畫面特效：放在貼紙軌上，可以拖曳調整出現的時間和長度 */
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
      <div className="mb-2 text-xs font-extrabold text-ink-soft">畫面特效（作用在整個影像）</div>
      <div className="grid grid-cols-3 gap-1.5">
        {SCREEN_EFFECTS.map((e) => (
          <button key={e.id} className="rounded-xl border border-line py-2 text-[11px] font-bold text-ink-soft hover:border-brand/40 hover:text-brand" onClick={() => add(e.id)}>
            {e.label}
          </button>
        ))}
      </div>
    </div>
  );
}

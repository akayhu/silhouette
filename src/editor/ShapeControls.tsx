import { useEffect, useRef } from 'react';
import { drawScreenEffect, screenEffectName } from '../lib/screenFx';
import { canToggleFill, isFilled } from '../lib/shapes';
import type { ScreenEffectKind, StickerShape } from '../lib/types';
import { FxStudio } from './panels/FxStudio';
import { BeatStudio, LiveList, MeterStudio, VizStudio } from './panels/LiveStudio';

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

/** 用一張示意畫面播放特效，滑到哪個按鈕就看哪個 */
export function EffectPreview({ kind, strength = 70 }: { kind: ScreenEffectKind | null; strength?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const { width: W, height: H } = canvas;
    const scratch = document.createElement('canvas');
    const off = document.createElement('canvas');
    const sc = document.createElement('canvas');
    scratch.width = W;
    scratch.height = H;
    let frame = 0;
    const started = performance.now();
    const draw = () => {
      const t = ((performance.now() - started) / 1000) % 2;
      const live = document.querySelector<HTMLCanvasElement>('canvas[data-main-preview]');
      if (live && live.width > 0 && live.height > 0) {
        // 用編輯畫面目前這一格當底圖：先縮成預覽大小的離屏畫布，特效畫在上面，再等比例置中
        const s = Math.min(W / live.width, H / live.height);
        const w = Math.max(1, Math.round(live.width * s)), h = Math.max(1, Math.round(live.height * s));
        if (off.width !== w || off.height !== h) { off.width = w; off.height = h; sc.width = w; sc.height = h; }
        const og = off.getContext('2d')!;
        og.clearRect(0, 0, w, h);
        og.drawImage(live, 0, 0, w, h);
        if (kind) drawScreenEffect(og, { kind, strength }, t, w, h, () => sc);
        ctx.fillStyle = '#111';
        ctx.fillRect(0, 0, W, H);
        ctx.drawImage(off, Math.round((W - w) / 2), Math.round((H - h) / 2));
        frame = requestAnimationFrame(draw);
        return;
      }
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
      if (kind) drawScreenEffect(ctx, { kind, strength }, t, W, H, () => scratch);
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [kind, strength]);
  return (
    <div className="sticky -top-4 z-10 bg-surface pb-1 pt-2">
      <canvas ref={ref} width={320} height={180} data-testid="fx-preview" className="mx-auto h-28 w-auto rounded-xl" aria-hidden />
      <div className="mt-1 text-center text-[11px] text-ink-mute">{kind ? screenEffectName(kind) : '滑到下面的按鈕看效果'}</div>
    </div>
  );
}

export function EffectButtons() {
  return (
    <div className="mt-3">
      <FxStudio />
      <BeatStudio />
      <VizStudio />
      <MeterStudio />
      <LiveList />
    </div>
  );
}

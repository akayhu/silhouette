import { useRef } from 'react';
import { normalizeWheels, WHEELS, type ColorWheels, type Wheel, type WheelId } from '../../lib/colorWheels';
import type { ClipFilter } from '../../lib/filters';
import { Slider } from '../Inspector';

const SIZE = 112;
const NONE: Wheel = { hue: 0, amount: 0, lum: 0 };

/** 色輪：圓裡的點往哪個顏色拖就偏哪個顏色，離圓心越遠推越多；雙擊回到中心 */
function WheelPad({ wheel, onStart, onChange, label }: { wheel: Wheel; onStart: () => void; onChange: (w: Wheel) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const r = SIZE / 2;
  const rad = (wheel.hue * Math.PI) / 180;
  const dist = (wheel.amount / 100) * (r - 8);
  const x = r + Math.sin(rad) * dist;
  const y = r - Math.cos(rad) * dist;

  const move = (clientX: number, clientY: number) => {
    const box = ref.current!.getBoundingClientRect();
    const dx = clientX - (box.left + box.width / 2);
    const dy = clientY - (box.top + box.height / 2);
    const hue = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    const amount = Math.min(100, (Math.hypot(dx, dy) / (box.width / 2 - 8)) * 100);
    onChange({ ...wheel, hue: Math.round(hue), amount: Math.round(amount) });
  };
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    onStart();
    e.currentTarget.setPointerCapture(e.pointerId);
    move(e.clientX, e.clientY);
  };
  return (
    <div
      ref={ref}
      role="slider"
      aria-label={`${label}色輪`}
      aria-valuetext={wheel.amount ? `色相 ${wheel.hue} 度，強度 ${wheel.amount}` : '沒有偏色'}
      data-testid={`wheel-${label}`}
      className="relative mx-auto shrink-0 cursor-crosshair touch-none rounded-full ring-1 ring-line"
      style={{ width: SIZE, height: SIZE, background: 'radial-gradient(circle, #8a8a8a 0%, rgba(138,138,138,0.0) 72%), conic-gradient(#ff3b3b, #ffd23b, #3bff6b, #3bf0ff, #3b5bff, #ff3bf0, #ff3b3b)' }}
      onPointerDown={down}
      onPointerMove={(e) => e.buttons === 1 && e.currentTarget.hasPointerCapture(e.pointerId) && move(e.clientX, e.clientY)}
      onDoubleClick={() => onChange({ ...wheel, hue: 0, amount: 0 })}
    >
      <span className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-black/40 shadow" style={{ left: x, top: y }} />
    </div>
  );
}

/** 三向色輪：陰影、中間調、亮部各自推顏色、調明暗（調色師常用的方式） */
export function ColorWheelsSection({ filter, set, checkpoint }: { filter: ClipFilter; set: (patch: Partial<ClipFilter>, record?: boolean) => void; checkpoint: () => void }) {
  const wheels: ColorWheels = filter.wheels ?? {};
  const write = (id: WheelId, next: Wheel) => set({ wheels: normalizeWheels({ ...wheels, [id]: next }) }, false);
  return (
    <div className="mt-4 space-y-5">
      {WHEELS.map(({ id, label, hint }) => {
        const wheel = wheels[id] ?? NONE;
        return (
          <div key={id}>
            <div className="mb-2 flex items-baseline justify-between">
              <span className="text-xs font-extrabold">{label}</span>
              <span className="text-[11px] text-ink-mute">{hint}</span>
            </div>
            <WheelPad wheel={wheel} label={label} onStart={checkpoint} onChange={(w) => write(id, w)} />
            <div className="mt-3">
              <Slider label={`${label}明暗`} value={wheel.lum} min={-100} max={100} format={(v) => (v > 0 ? `+${v}` : `${v}`)} onStart={checkpoint} onChange={(lum) => write(id, { ...wheel, lum })} />
            </div>
          </div>
        );
      })}
      <p className="text-[11px] leading-relaxed text-ink-mute">圓裡的點往哪個顏色拖，就把那個亮度範圍推向那個顏色，離圓心越遠推越多；雙擊圓回到中間。例如陰影推青、亮部推橘，就是常見的「青橘」電影色調。</p>
      <button type="button" disabled={!filter.wheels} onClick={() => (checkpoint(), set({ wheels: undefined }, false))} className="w-full rounded-xl border-2 border-line py-1.5 text-xs font-bold text-ink-soft disabled:opacity-40">
        全部色輪重設
      </button>
    </div>
  );
}

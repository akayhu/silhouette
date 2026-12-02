import { useState } from 'react';
import { addCurvePoint, CURVE_CHANNELS, curveAt, hasCurves, identityCurve, MAX_CURVE_POINTS, moveCurvePoint, removeCurvePoint, type ColorCurves, type CurveChannel, type CurvePt } from '../../lib/colorCurves';
import type { ClipFilter } from '../../lib/filters';

const SIZE = 240;
const PAD = 12;

/** 常用的亮度曲線，點一下套到「亮度」 */
const QUICK: { label: string; points: CurvePt[] }[] = [
  { label: '增加對比', points: [{ x: 0, y: 0 }, { x: 0.25, y: 0.18 }, { x: 0.75, y: 0.83 }, { x: 1, y: 1 }] },
  { label: '提亮暗部', points: [{ x: 0, y: 0 }, { x: 0.25, y: 0.36 }, { x: 1, y: 1 }] },
  { label: '壓暗亮部', points: [{ x: 0, y: 0 }, { x: 0.75, y: 0.64 }, { x: 1, y: 1 }] },
  { label: '褪色底片', points: [{ x: 0, y: 0.1 }, { x: 0.5, y: 0.5 }, { x: 1, y: 0.92 }] },
];

/** 色彩曲線：橫軸是原本的明暗，縱軸是調整後的明暗。點空白處加點、拖圓點、連點兩下刪除 */
export function ColorCurvesSection({ filter, set, checkpoint }: { filter: ClipFilter; set: (patch: Partial<ClipFilter>, record?: boolean) => void; checkpoint: () => void }) {
  const [channel, setChannel] = useState<CurveChannel>('master');
  const info = CURVE_CHANNELS.find((c) => c.id === channel)!;
  const curves: ColorCurves = filter.curves ?? {};
  const pts = curves[channel] ?? identityCurve();
  const px = (x: number) => PAD + x * (SIZE - PAD * 2);
  const py = (y: number) => SIZE - PAD - y * (SIZE - PAD * 2);
  const toX = (cx: number, box: DOMRect) => Math.min(1, Math.max(0, ((cx - box.left) / box.width) * SIZE - PAD) / (SIZE - PAD * 2));
  const toY = (cy: number, box: DOMRect) => Math.min(1, Math.max(0, (SIZE - PAD - ((cy - box.top) / box.height) * SIZE) / (SIZE - PAD * 2)));

  const write = (next: CurvePt[] | undefined, record: boolean) => {
    const merged: ColorCurves = { ...curves, [channel]: next };
    if (!next) delete merged[channel];
    set({ curves: Object.keys(merged).length ? merged : undefined }, record);
  };

  const add = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).tagName !== 'rect' || pts.length >= MAX_CURVE_POINTS) return;
    const box = e.currentTarget.getBoundingClientRect();
    write(addCurvePoint(pts, toX(e.clientX, box), toY(e.clientY, box)), true);
  };

  const drag = (i: number) => (e: React.PointerEvent<SVGCircleElement>) => {
    e.preventDefault();
    e.stopPropagation();
    checkpoint();
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    let current = pts;
    const move = (ev: PointerEvent) => {
      current = moveCurvePoint(pts, i, toX(ev.clientX, box), toY(ev.clientY, box));
      write(current, false);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const path = Array.from({ length: 65 }, (_, k) => {
    const x = k / 64;
    return `${k ? 'L' : 'M'}${px(x).toFixed(1)},${py(curveAt(pts, x)).toFixed(1)}`;
  }).join(' ');

  return (
    <div className="mt-4">
      <div className="flex gap-1.5" role="tablist" aria-label="曲線通道">
        {CURVE_CHANNELS.map((c) => {
          const edited = !!curves[c.id];
          return (
            <button
              key={c.id}
              role="tab"
              aria-selected={channel === c.id}
              onClick={() => setChannel(c.id)}
              className={`flex-1 rounded-xl border-2 py-1.5 text-xs font-bold transition ${channel === c.id ? 'border-brand bg-brand/10 text-brand' : 'border-line text-ink-soft hover:border-brand/40'}`}
            >
              <span className="mr-1 inline-block size-2 rounded-full align-middle" style={{ background: c.color, opacity: edited ? 1 : 0.35 }} />
              {c.label}
            </button>
          );
        })}
      </div>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="mt-3 w-full touch-none select-none rounded-xl bg-sunken" role="img" aria-label={`${info.label}曲線`} onPointerDown={add} data-testid="color-curve">
        <rect x={0} y={0} width={SIZE} height={SIZE} fill="transparent" />
        {[0.25, 0.5, 0.75].map((g) => (
          <g key={g} pointerEvents="none" stroke="currentColor" strokeOpacity={0.1}>
            <line x1={px(g)} x2={px(g)} y1={py(0)} y2={py(1)} />
            <line x1={px(0)} x2={px(1)} y1={py(g)} y2={py(g)} />
          </g>
        ))}
        <line x1={px(0)} y1={py(0)} x2={px(1)} y2={py(1)} stroke="currentColor" strokeOpacity={0.3} strokeDasharray="3 3" pointerEvents="none" />
        <path d={path} fill="none" stroke={info.color} strokeWidth={2.5} strokeLinejoin="round" pointerEvents="none" />
        {pts.map((p, i) => (
          <circle
            key={i}
            cx={px(p.x)}
            cy={py(p.y)}
            r={6}
            fill="#fff"
            stroke={info.color}
            strokeWidth={2.5}
            style={{ cursor: 'grab', touchAction: 'none' }}
            onPointerDown={drag(i)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (i > 0 && i < pts.length - 1) {
                checkpoint();
                write(removeCurvePoint(pts, i), false);
              }
            }}
            data-testid={`curve-pt-${i}`}
          />
        ))}
      </svg>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">點空白處加點，拖圓點調整，連點兩下刪除（頭尾兩點只能上下移）。往上＝變亮，往下＝變暗。紅、綠、藍曲線可以調偏色。</p>

      <div className="mt-3 text-xs font-semibold text-ink-soft">亮度快速套用</div>
      <div className="mt-1.5 grid grid-cols-2 gap-1.5">
        {QUICK.map((q) => (
          <button
            key={q.label}
            type="button"
            onClick={() => {
              checkpoint();
              set({ curves: { ...curves, master: q.points } }, false);
              setChannel('master');
            }}
            className="rounded-xl border-2 border-line py-1.5 text-xs font-bold text-ink-soft transition hover:border-brand/40 hover:text-brand"
          >
            {q.label}
          </button>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-1.5">
        <button type="button" disabled={!curves[channel]} onClick={() => (checkpoint(), write(undefined, false))} className="rounded-xl border-2 border-line py-1.5 text-xs font-bold text-ink-soft disabled:opacity-40">
          重設{info.label}
        </button>
        <button type="button" disabled={!hasCurves(filter.curves)} onClick={() => (checkpoint(), set({ curves: undefined }, false))} className="rounded-xl border-2 border-line py-1.5 text-xs font-bold text-ink-soft disabled:opacity-40">
          全部曲線重設
        </button>
      </div>
    </div>
  );
}

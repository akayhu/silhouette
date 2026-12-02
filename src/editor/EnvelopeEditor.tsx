import { useState } from 'react';
import { addPoint, MAX_POINTS, movePoint, removePoint, volumeAt, type VolPoint } from '../lib/volumeEnv';
import { formatTime } from '../lib/format';

const W = 240;
const H = 100;
const PAD = 14;

/**
 * 通用的「隨時間變化的曲線」編輯器：點空白處加點、拖圓點改數值和時間、連點兩下刪除。
 * 時間是素材秒數（from～to），數值 0～max（1 = 100%）。音量曲線和濾鏡強度曲線共用。
 */
export function EnvelopeEditor({
  env,
  from,
  to,
  max,
  onSave,
  label,
  testId,
}: {
  env: VolPoint[] | undefined;
  from: number;
  to: number;
  max: number;
  onSave: (next: VolPoint[] | undefined) => void;
  label: string;
  testId: string;
}) {
  const [draft, setDraft] = useState<VolPoint[] | null>(null);
  const span = Math.max(0.01, to - from);
  const shown = draft ?? env;
  const x = (t: number) => PAD + ((W - PAD * 2) * (Math.min(to, Math.max(from, t)) - from)) / span;
  const y = (v: number) => H - PAD - ((H - PAD * 2) * v) / max;
  const toT = (px: number, box: DOMRect) => from + Math.min(1, Math.max(0, ((px - box.left) / box.width) * W - PAD) / (W - PAD * 2)) * span;
  const toV = (py: number, box: DOMRect) => max * Math.min(1, Math.max(0, 1 - (((py - box.top) / box.height) * H - PAD) / (H - PAD * 2)));

  const add = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).tagName !== 'rect' || (env?.length ?? 0) >= MAX_POINTS) return;
    const box = e.currentTarget.getBoundingClientRect();
    onSave(addPoint(env, toT(e.clientX, box), Math.round(toV(e.clientY, box) * 20) / 20, from, to).map((p) => ({ ...p, v: Math.min(max, p.v) })));
  };

  const drag = (index: number) => (e: React.PointerEvent<SVGCircleElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    let current = env!;
    const move = (ev: PointerEvent) => {
      let v = toV(ev.clientY, box);
      if (Math.abs(v - 1) < 0.06 * max) v = 1;
      current = movePoint(env!, index, toT(ev.clientX, box), Math.round(Math.min(max, v) * 100) / 100);
      setDraft(current);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDraft(null);
      if (current !== env) onSave(current);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const line = shown?.length ? [{ t: from, v: shown[0].v }, ...shown, { t: to, v: shown[shown.length - 1].v }].map((p) => `${x(p.t)},${y(p.v)}`).join(' ') : `${x(from)},${y(1)} ${x(to)},${y(1)}`;
  const grid = max > 1 ? [0, 1, 2] : [0, 0.5, 1];

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-none select-none rounded-xl bg-sunken" role="img" aria-label={label} onPointerDown={add} data-testid={testId}>
        <rect x={0} y={0} width={W} height={H} fill="transparent" />
        {grid.map((g) => (
          <g key={g} pointerEvents="none">
            <line x1={PAD} x2={W - PAD} y1={y(g)} y2={y(g)} stroke="currentColor" strokeOpacity={g === 1 ? 0.35 : 0.12} strokeDasharray={g === 1 ? '' : '3 3'} />
            <text x={2} y={y(g) - 2} fontSize={8} fill="currentColor" opacity={0.6}>{Math.round(g * 100)}%</text>
          </g>
        ))}
        <polyline points={line} fill="none" stroke="var(--color-brand, #d42c22)" strokeWidth={2} strokeLinejoin="round" pointerEvents="none" />
        {shown?.map((p, i) => (
          <g key={i}>
            <circle
              cx={x(p.t)}
              cy={y(p.v)}
              r={6}
              fill="#fff"
              stroke="var(--color-brand, #d42c22)"
              strokeWidth={2.5}
              style={{ cursor: 'grab', touchAction: 'none' }}
              onPointerDown={drag(i)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onSave(removePoint(env!, i));
              }}
              data-testid={`${testId}-point-${i}`}
            />
            <text x={x(p.t)} y={y(p.v) < 24 ? y(p.v) + 16 : y(p.v) - 10} fontSize={8} textAnchor="middle" fill="currentColor" opacity={0.8} pointerEvents="none">
              {Math.round(p.v * 100)}%
            </text>
          </g>
        ))}
      </svg>
      <div className="mt-1 flex items-center justify-between text-[11px] text-ink-mute">
        <span>{formatTime(from, true)}</span>
        <span>{shown?.length ? `${shown.length} 個點・開頭 ${Math.round(volumeAt(shown, from) * 100)}%` : '尚未設定'}</span>
        <span>{formatTime(to, true)}</span>
      </div>
      {env && (
        <button type="button" onClick={() => onSave(undefined)} className="mt-2 text-xs font-bold text-brand hover:underline">
          清除變化
        </button>
      )}
    </div>
  );
}

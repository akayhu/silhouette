import { useState } from 'react';
import { addPoint, MAX_POINTS, MAX_VOL, movePoint, removePoint, volumeAt, type VolPoint } from '../lib/volumeEnv';
import { formatTime } from '../lib/format';
import { trackOf } from '../lib/timeline';
import { Section } from './Inspector';
import { ensureUnlocked } from './locks';
import { useEditor } from './store';

const W = 240;
const H = 100;
const PAD = 14;

/** 音量關鍵影格：點空白處加點、拖圓點改音量和時間、連點兩下刪除 */
export function VolumeEnvelope({ kind, id }: { kind: 'clip' | 'audio'; id: string }) {
  const clip = useEditor((s) => (kind === 'clip' ? s.data.clips : s.data.audio).find((c) => c.id === id)) as { in: number; out: number; volEnv?: VolPoint[] } | undefined;
  const [draft, setDraft] = useState<VolPoint[] | null>(null);
  if (!clip) return null;
  const from = clip.in;
  const to = clip.out;
  const span = Math.max(0.01, to - from);
  const env = draft ?? clip.volEnv;
  const x = (t: number) => PAD + ((W - PAD * 2) * (Math.min(to, Math.max(from, t)) - from)) / span;
  const y = (v: number) => H - PAD - ((H - PAD * 2) * v) / MAX_VOL;
  const toT = (px: number, box: DOMRect) => from + Math.min(1, Math.max(0, ((px - box.left) / box.width) * W - PAD) / (W - PAD * 2)) * span;
  const toV = (py: number, box: DOMRect) => MAX_VOL * Math.min(1, Math.max(0, 1 - (((py - box.top) / box.height) * H - PAD) / (H - PAD * 2)));

  const save = (next: VolPoint[] | undefined) => {
    const { data } = useEditor.getState();
    if (!ensureUnlocked(trackOf({ type: kind, id }, data))) return;
    const key = kind === 'clip' ? 'clips' : 'audio';
    useEditor.getState().commit((d) => ({ ...d, [key]: (d[key] as { id: string }[]).map((c) => (c.id === id ? { ...c, volEnv: next } : c)) }));
  };

  const add = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.target !== e.currentTarget && (e.target as Element).tagName !== 'rect') return;
    if ((clip.volEnv?.length ?? 0) >= MAX_POINTS) return;
    const box = e.currentTarget.getBoundingClientRect();
    const t = toT(e.clientX, box);
    save(addPoint(clip.volEnv, t, Math.round(toV(e.clientY, box) * 20) / 20, from, to));
  };

  const drag = (index: number) => (e: React.PointerEvent<SVGCircleElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    let current = clip.volEnv!;
    const move = (ev: PointerEvent) => {
      let v = toV(ev.clientY, box);
      if (Math.abs(v - 1) < 0.06) v = 1; // 靠近原音量就吸附
      current = movePoint(clip.volEnv!, index, toT(ev.clientX, box), Math.round(v * 100) / 100);
      setDraft(current);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDraft(null);
      if (current !== clip.volEnv) save(current);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const line = env?.length
    ? [{ t: from, v: env[0].v }, ...env, { t: to, v: env[env.length - 1].v }].map((p) => `${x(p.t)},${y(p.v)}`).join(' ')
    : `${x(from)},${y(1)} ${x(to)},${y(1)}`;

  return (
    <Section title="音量變化（關鍵影格）">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-none select-none rounded-xl bg-sunken" role="img" aria-label="音量曲線" onPointerDown={add} data-testid="vol-env">
        <rect x={0} y={0} width={W} height={H} fill="transparent" />
        {[0, 1, 2].map((g) => (
          <g key={g} pointerEvents="none">
            <line x1={PAD} x2={W - PAD} y1={y(g)} y2={y(g)} stroke="currentColor" strokeOpacity={g === 1 ? 0.35 : 0.12} strokeDasharray={g === 1 ? '' : '3 3'} />
            <text x={2} y={y(g) - 2} fontSize={8} fill="currentColor" opacity={0.6}>{g * 100}%</text>
          </g>
        ))}
        <polyline points={line} fill="none" stroke="var(--color-brand, #d42c22)" strokeWidth={2} strokeLinejoin="round" pointerEvents="none" />
        {env?.map((p, i) => (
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
                save(removePoint(clip.volEnv!, i));
              }}
              data-testid={`vol-point-${i}`}
            />
            <text x={x(p.t)} y={y(p.v) < 24 ? y(p.v) + 16 : y(p.v) - 10} fontSize={8} textAnchor="middle" fill="currentColor" opacity={0.8} pointerEvents="none">
              {Math.round(p.v * 100)}%
            </text>
          </g>
        ))}
      </svg>
      <div className="mt-1 flex items-center justify-between text-[11px] text-ink-mute">
        <span>{formatTime(from, true)}</span>
        <span>{env?.length ? `${env.length} 個點・開頭 ${Math.round(volumeAt(env, from) * 100)}%` : '尚未設定'}</span>
        <span>{formatTime(to, true)}</span>
      </div>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">點空白處加一個點，拖圓點調音量和位置，連點兩下刪掉，靠近 100% 會吸附。可做「這段把配樂壓低、之後拉回來」。裁切、分割、變速後曲線仍對在同一段聲音上。</p>
      {env && (
        <button type="button" onClick={() => save(undefined)} className="mt-2 text-xs font-bold text-brand hover:underline">
          清除音量變化
        </button>
      )}
    </Section>
  );
}

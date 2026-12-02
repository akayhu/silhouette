import { useState } from 'react';
import { create } from 'zustand';
import { drawnRect } from '../lib/engine';
import { addPoint, BRUSH_DEFAULT, normalizeFix, type CutoutFix, type Stroke } from '../lib/cutoutFix';
import { poseAt } from '../lib/pose';
import { layoutMain, overlayTransform, transformOf } from '../lib/timeline';
import type { ProjectData } from '../lib/types';
import { useEditor } from './store';

/** 去背邊緣修飾的畫筆狀態：正在修哪個片段、用保留還是擦掉、多粗 */
export const useBrush = create<{ target: { kind: 'clip' | 'overlay'; id: string } | null; tool: 'keep' | 'erase'; size: number }>(() => ({ target: null, tool: 'erase', size: BRUSH_DEFAULT }));

const rad = (deg: number) => (deg * Math.PI) / 180;

/** 更新片段上的筆劃：fn 收到目前的筆劃，回傳新的 */
export function editFix(kind: 'clip' | 'overlay', id: string, fn: (fix: CutoutFix) => CutoutFix, record = true) {
  const apply = (d: ProjectData): ProjectData => {
    const next = (item: { cutoutFix?: CutoutFix }) => ({ ...item, cutoutFix: normalizeFix(fn(normalizeFix(item.cutoutFix) ?? { keep: [], erase: [] })) });
    return kind === 'overlay' ? { ...d, overlays: d.overlays.map((o) => (o.id === id ? { ...o, ...next(o) } : o)) } : { ...d, clips: d.clips.map((c) => (c.id === id ? { ...c, ...next(c) } : c)) };
  };
  record ? useEditor.getState().commit(apply) : useEditor.getState().live(apply);
}

/**
 * 預覽畫面上的畫筆：在去背的片段上塗「保留」或「擦掉」，放開滑鼠才記錄一筆（復原一次收掉一筆）。
 * 筆劃畫在原始畫面的位置，片段縮放、旋轉、翻轉時筆劃跟著走。
 */
export function BrushOverlay({ canvasW, canvasH, cssW }: { canvasW: number; canvasH: number; cssW: number }) {
  const { target, tool, size } = useBrush();
  const data = useEditor((s) => s.data);
  const time = useEditor((s) => s.time);
  const selection = useEditor((s) => s.selection);
  const playing = useEditor((s) => s.playing);
  const [draft, setDraft] = useState<Stroke | null>(null);
  if (!target || playing || !canvasW || selection?.id !== target.id) return null;

  const placed = layoutMain(data.clips);
  const clip = target.kind === 'clip' ? placed.find((c) => c.id === target.id) : undefined;
  const overlay = target.kind === 'overlay' ? data.overlays.find((o) => o.id === target.id) : undefined;
  const item = clip ?? overlay;
  const media = item && data.media.find((m) => m.id === item.mediaId);
  if (!item || !media?.width || !media.height || !item.cutout) return null;
  const start = clip ? clip.start : overlay!.start;
  const pose = poseAt(item.keyframes, item.in + (time - start) * item.speed);
  const tf = { ...(clip ? transformOf(clip) : overlayTransform(overlay!)), ...pose };
  const { cx, cy, dw, dh } = drawnRect(tf, media.width, media.height, canvasW, canvasH);
  const crop = tf.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  const cw = 1 - crop.l - crop.r;
  const ch = 1 - crop.t - crop.b;
  const fullW = dw / cw;
  const fullH = dh / ch;
  const fx = tf.flipX ? -1 : 1;
  const fy = tf.flipY ? -1 : 1;
  const fix = normalizeFix(item.cutoutFix);

  // 畫布座標 → 原始畫面 0～1 的位置
  const toImage = (px: number, py: number): [number, number] => {
    const r = rad(-tf.rotation);
    const vx = px - cx;
    const vy = py - cy;
    const lx = (vx * Math.cos(r) - vy * Math.sin(r)) * fx;
    const ly = (vx * Math.sin(r) + vy * Math.cos(r)) * fy;
    return [crop.l + (lx / dw + 0.5) * cw, crop.t + (ly / dh + 0.5) * ch];
  };
  // 原始畫面位置 → 預覽圖層（以片段畫面中心為原點）的座標
  const toLayer = ([u, v]: [number, number]) => [((u - crop.l) / cw - 0.5) * dw, ((v - crop.t) / ch - 0.5) * dh] as const;
  const path = (s: Stroke) => s.pts.map((p) => toLayer(p)).map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}${s.pts.length === 1 ? ` L${x + 0.01},${y}` : ''}`).join(' ');

  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    const at = (ev: { clientX: number; clientY: number }) => toImage(((ev.clientX - box.left) / box.width) * canvasW, ((ev.clientY - box.top) / box.height) * canvasH);
    const stroke: Stroke = { size, pts: [at(e)] };
    setDraft({ ...stroke, pts: [...stroke.pts] });
    const move = (ev: PointerEvent) => {
      if (addPoint(stroke.pts, at(ev))) setDraft({ ...stroke, pts: [...stroke.pts] });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDraft(null);
      editFix(target.kind, target.id, (f) => ({ ...f, [tool]: [...f[tool], { ...stroke, at: Date.now() }] }));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const k = cssW / canvasW;
  const colors = { keep: '#19b38a', erase: '#ff3b30' } as const;
  return (
    <svg className="absolute inset-0 h-full w-full cursor-crosshair touch-none" viewBox={`0 0 ${canvasW} ${canvasH}`} onPointerDown={down} aria-label="去背修飾畫筆">
      <g transform={`translate(${cx} ${cy}) rotate(${tf.rotation}) scale(${fx} ${fy})`} fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={0.55}>
        {(['keep', 'erase'] as const).flatMap((t) => (fix?.[t] ?? []).map((s, i) => <path key={`${t}${i}`} d={path(s)} stroke={colors[t]} strokeWidth={Math.max(2 / k, s.size * fullW)} />))}
        {draft && <path d={path(draft)} stroke={colors[tool]} strokeWidth={Math.max(2 / k, draft.size * fullW)} />}
      </g>
    </svg>
  );
}

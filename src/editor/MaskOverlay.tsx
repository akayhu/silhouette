import { drawnRect } from '../lib/engine';
import { normalizeMask, type ClipMask } from '../lib/clipMask';
import { poseAt } from '../lib/pose';
import { layoutMain, overlayEnd, overlayTransform, transformOf } from '../lib/timeline';
import type { ProjectData } from '../lib/types';
import { useEditor } from './store';

const rad = (deg: number) => (deg * Math.PI) / 180;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * 預覽畫面上的遮罩調整：選中有遮罩的片段時，畫出遮罩的範圍，
 * 拖中間的圓點移動位置，拖角落的圓點調大小（漸層遮罩是拖圓點轉方向）。
 * 位置、大小都存在片段的 mask 上，和右側的滑桿是同一份資料。
 */
export function MaskOverlay({ canvasW, canvasH, cssW }: { canvasW: number; canvasH: number; cssW: number }) {
  const selection = useEditor((s) => s.selection);
  const data = useEditor((s) => s.data);
  const time = useEditor((s) => s.time);
  const playing = useEditor((s) => s.playing);
  if (playing || !canvasW || (selection?.type !== 'clip' && selection?.type !== 'overlay')) return null;

  const isOverlay = selection.type === 'overlay';
  const placed = layoutMain(data.clips);
  const clip = isOverlay ? undefined : placed.find((c) => c.id === selection.id);
  const overlay = isOverlay ? data.overlays.find((o) => o.id === selection.id) : undefined;
  const item = clip ?? overlay;
  const mask = normalizeMask(item?.mask);
  if (!item || !mask) return null;
  const start = clip ? clip.start : overlay!.start;
  const end = clip ? clip.start + (clip.out - clip.in) / clip.speed : overlayEnd(overlay!);
  if (time < start - 0.001 || time >= end) return null;
  const locked = isOverlay ? data.locks?.overlay : data.locks?.main;
  const media = data.media.find((m) => m.id === item.mediaId);
  if (!media?.width || !media.height) return null;

  const pose = poseAt(item.keyframes, item.in + (time - start) * item.speed);
  const tf = { ...(clip ? transformOf(clip) : overlayTransform(overlay!)), ...pose };
  const { cx, cy, dw, dh } = drawnRect(tf, media.width, media.height, canvasW, canvasH);
  const k = cssW / canvasW;
  const fx = tf.flipX ? -1 : 1;
  const fy = tf.flipY ? -1 : 1;

  // 畫布座標 → 片段畫面座標（反轉旋轉和翻轉），以及相反方向
  const toLocal = (px: number, py: number) => {
    const vx = px - cx;
    const vy = py - cy;
    const r = rad(-tf.rotation);
    return { x: (vx * Math.cos(r) - vy * Math.sin(r)) * fx, y: (vx * Math.sin(r) + vy * Math.cos(r)) * fy };
  };
  const patch = (next: ClipMask, record = false) => {
    const fn = (d: ProjectData): ProjectData =>
      isOverlay ? { ...d, overlays: d.overlays.map((o) => (o.id === item.id ? { ...o, mask: next } : o)) } : { ...d, clips: d.clips.map((c) => (c.id === item.id ? { ...c, mask: next } : c)) };
    record ? useEditor.getState().commit(fn) : useEditor.getState().live(fn);
  };

  /** 開始拖曳：edit 收到目前指標在畫布上的位置，回傳新的遮罩 */
  const drag = (edit: (canvasX: number, canvasY: number) => ClipMask) => (e: React.PointerEvent) => {
    if (e.button !== 0 || locked) return;
    e.preventDefault();
    e.stopPropagation();
    const svg = (e.currentTarget as SVGElement).ownerSVGElement!;
    const box = svg.getBoundingClientRect();
    useEditor.getState().checkpoint();
    const move = (ev: PointerEvent) => patch(edit(((ev.clientX - box.left) / box.width) * canvasW, ((ev.clientY - box.top) / box.height) * canvasH));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // 遮罩中心在畫布上的位置
  const mc = (() => {
    const r = rad(tf.rotation);
    const lx = mask.x * dw * fx;
    const ly = mask.y * dh * fy;
    return { x: cx + lx * Math.cos(r) - ly * Math.sin(r), y: cy + lx * Math.sin(r) + ly * Math.cos(r) };
  })();
  const moveCenter = drag((px, py) => {
    // 指標位置換成片段畫面座標，直接當作新的中心，限制在畫面範圍內
    const l = toLocal(px, py);
    return { ...mask, x: clamp(l.x / dw, -0.5, 0.5), y: clamp(l.y / dh, -0.5, 0.5) };
  });
  // 拖曳時：指標位置換成「遮罩自己的座標」（以遮罩中心為原點、順著遮罩的角度）
  const inMask = (px: number, py: number) => {
    const l = toLocal(px, py);
    const cxl = mask.x * dw;
    const cyl = mask.y * dh;
    const r = rad(-mask.rotation);
    const vx = l.x - cxl;
    const vy = l.y - cyl;
    return { x: vx * Math.cos(r) - vy * Math.sin(r), y: vx * Math.sin(r) + vy * Math.cos(r) };
  };
  const resize = drag((px, py) => {
    const p = inMask(px, py);
    return { ...mask, w: clamp((2 * Math.abs(p.x)) / dw, 0.05, 2), h: clamp((2 * Math.abs(p.y)) / dh, 0.05, 2) };
  });
  const turn = drag((px, py) => {
    const l = toLocal(px, py);
    const deg = (Math.atan2(l.y - mask.y * dh, l.x - mask.x * dw) * 180) / Math.PI;
    return { ...mask, rotation: Math.round(clamp(deg, -180, 180)) };
  });

  const handle = 7 / k;
  const stroke = (extra: object) => ({ fill: 'none', vectorEffect: 'non-scaling-stroke' as const, ...extra });
  const mw = mask.w * dw;
  const mh = mask.h * dh;
  const reach = Math.max(dw, dh);
  const dot = (x: number, y: number, props: React.SVGProps<SVGCircleElement>) => (
    <circle cx={x} cy={y} r={handle} fill="#fff" stroke="#ff3b30" strokeWidth={2.5} vectorEffect="non-scaling-stroke" style={{ pointerEvents: locked ? 'none' : 'auto', touchAction: 'none' }} {...props} />
  );

  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${canvasW} ${canvasH}`} aria-label="遮罩範圍">
      <g transform={`translate(${cx} ${cy}) rotate(${tf.rotation}) scale(${fx} ${fy}) translate(${mask.x * dw} ${mask.y * dh}) rotate(${mask.rotation})`}>
        {([['#000', 4.5, 0.45], ['#fff', 2, 1]] as const).map(([color, width, opacity]) => (
          <g key={color} {...stroke({ stroke: color, strokeWidth: width, opacity })}>
            {mask.shape === 'ellipse' && <ellipse cx={0} cy={0} rx={mw / 2} ry={mh / 2} />}
            {mask.shape === 'rect' && <rect x={-mw / 2} y={-mh / 2} width={mw} height={mh} rx={(mask.round / 100) * Math.min(mw, mh) * 0.5} />}
            {mask.shape === 'linear' && <line x1={0} y1={-reach} x2={0} y2={reach} />}
          </g>
        ))}
        {mask.shape === 'linear' ? dot(Math.max(dw, dh) * 0.18, 0, { onPointerDown: turn, cursor: 'grab' } as React.SVGProps<SVGCircleElement>) : dot(mw / 2, mh / 2, { onPointerDown: resize, cursor: 'nwse-resize' } as React.SVGProps<SVGCircleElement>)}
      </g>
      {dot(mc.x, mc.y, { onPointerDown: moveCenter, cursor: 'move' } as React.SVGProps<SVGCircleElement>)}
    </svg>
  );
}

import { useState, type PointerEvent as RPointerEvent } from 'react';
import { Check, X } from 'lucide-react';
import { drawnRect } from '../lib/engine';
import { uid } from '../lib/format';
import { clipAt, layoutMain, overlayTransform, transformOf } from '../lib/timeline';
import { moveRegion, nudgeRegion, regionAt, regionName } from '../lib/eraseTools';
import { poseAt } from '../lib/pose';
import { toggleFound, useErase } from './panels/eraseJob';
import type { EraseRegion, ProjectData } from '../lib/types';
import { useEditor } from './store';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function updateErase(mediaId: string, fn: (r: EraseRegion[]) => EraseRegion[], record = true) {
  const { commit, live } = useEditor.getState();
  const apply = (d: ProjectData) => ({ ...d, media: d.media.map((m) => (m.id === mediaId ? { ...m, erase: fn(m.erase ?? []) } : m)) });
  record ? commit(apply) : live(apply);
}

/**
 * 智能全消作用在哪個片段（主軌或疊加）。指定 mediaId 時找用到這支素材的片段；
 * 沒指定時是選取中的片段，否則播放頭所在的片段。
 */
export function eraseTarget(data: ProjectData, selection: { type: string; id: string } | null, time: number, mediaId?: string) {
  const main = layoutMain(data.clips);
  const over = data.overlays.map((o) => ({ ...o, end: o.start + (o.out - o.in) / o.speed }));
  const mine = (c: { mediaId: string }) => !mediaId || c.mediaId === mediaId;
  const picked = selection?.type === 'clip' ? main.find((c) => c.id === selection.id) : undefined;
  const pickedOver = selection?.type === 'overlay' ? over.find((o) => o.id === selection.id) : undefined;
  const head = clipAt(main, time);
  const headOver = over.find((o) => time >= o.start && time < o.end && mine(o));
  const clip = (picked && mine(picked) ? picked : undefined) ?? (pickedOver && mine(pickedOver) ? undefined : head && mine(head) ? head : undefined);
  const overlay = clip ? undefined : (pickedOver && mine(pickedOver) ? pickedOver : headOver);
  const item = clip ?? overlay ?? (mediaId ? main.find(mine) ?? over.find(mine) : undefined);
  if (!item) return null;
  const kind = main.some((c) => c.id === item.id) ? ('clip' as const) : ('overlay' as const);
  const source = item.in + clamp(time - item.start, 0, item.end - item.start) * item.speed;
  const transform = kind === 'clip' ? transformOf(item as (typeof main)[number]) : overlayTransform(item as (typeof over)[number]);
  return { kind, item, mediaId: item.mediaId, source, transform: { ...transform, ...poseAt(item.keyframes, source) } };
}

/** 預覽畫面上的框選圖層：拖曳空白處新增框，拖曳框移動，右下角縮放 */
export function EraseOverlay({ canvasW, canvasH, cssW }: { canvasW: number; canvasH: number; cssW: number }) {
  const mediaId = useEditor((s) => s.eraseEdit);
  const data = useEditor((s) => s.data);
  const time = useEditor((s) => s.time);
  const selection = useEditor((s) => s.selection);
  const found = useErase((s) => s.found);
  const [draft, setDraft] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  if (!mediaId) return null;
  const media = data.media.find((m) => m.id === mediaId);
  const target = eraseTarget(data, selection, time, mediaId);
  if (!media?.width || !media.height || !target || !canvasW) return null;

  const tf = target.transform;
  const { cx, cy, dw, dh } = drawnRect(tf, media.width, media.height, canvasW, canvasH);
  // 框存的是原始畫面座標；畫面翻轉時，螢幕上的位置要鏡射（鏡射兩次回到原值）
  const mirror = <T extends { x: number; y: number; w: number; h: number }>(r: T): T => ({ ...r, x: tf.flipX ? 1 - r.x - r.w : r.x, y: tf.flipY ? 1 - r.y - r.h : r.y });
  const k = cssW / canvasW;
  // 框是相對整張原始畫面的，裁切過要推回裁切前的範圍（翻轉時左右對調）
  const crop = tf.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  const fullW = dw / (1 - crop.l - crop.r);
  const fullH = dh / (1 - crop.t - crop.b);
  const left = cx - dw / 2 - (tf.flipX ? crop.r : crop.l) * fullW;
  const top = cy - dh / 2 - (tf.flipY ? crop.b : crop.t) * fullH;
  const frame = { left: left * k, top: top * k, width: fullW * k, height: fullH * k };
  const regions = media.erase ?? [];

  const toUV = (e: { clientX: number; clientY: number }, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return { u: clamp((e.clientX - r.left) / r.width, 0, 1), v: clamp((e.clientY - r.top) / r.height, 0, 1) };
  };

  const track = (onMove: (ev: PointerEvent) => void, onUp?: () => void) => {
    const up = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', up);
      onUp?.();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', up);
  };

  const startDraw = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const el = e.currentTarget;
    const a = toUV(e, el);
    let box = { x: a.u, y: a.v, w: 0, h: 0 };
    track(
      (ev) => {
        const b = toUV(ev, el);
        box = { x: Math.min(a.u, b.u), y: Math.min(a.v, b.v), w: Math.abs(b.u - a.u), h: Math.abs(b.v - a.v) };
        setDraft(box);
      },
      () => {
        setDraft(null);
        if (box.w > 0.01 && box.h > 0.01) updateErase(mediaId, (rs) => [...rs, mirror({ id: uid(), ...box, mode: 'blur' as const })]);
      },
    );
  };

  const startEdit = (e: RPointerEvent, r: EraseRegion, mode: 'move' | 'resize') => {
    e.stopPropagation();
    const el = (e.currentTarget as HTMLElement).closest('[data-frame]') as HTMLElement;
    const a = toUV(e, el);
    const now = regionAt(r, target.source) ?? r;
    const shown = mirror(now);
    let moved = false;
    track((ev) => {
      const b = toUV(ev, el);
      if (!moved) {
        useEditor.getState().checkpoint();
        moved = true;
      }
      const du = b.u - a.u;
      const dv = b.v - a.v;
      updateErase(
        mediaId,
        (rs) =>
          rs.map((x) => {
            if (x.id !== r.id) return x;
            // 追蹤中的框：整條路徑跟著平移
            if (mode === 'move') return moveRegion(r, tf.flipX ? -du : du, tf.flipY ? -dv : dv);
            const next = mirror({ ...now, x: shown.x, y: shown.y, w: clamp(shown.w + du, 0.01, 1 - shown.x), h: clamp(shown.h + dv, 0.01, 1 - shown.y) });
            return moveRegion({ ...r, w: next.w, h: next.h }, next.x - now.x, next.y - now.y);
          }),
        false,
      );
    });
  };

  const box = (r: { x: number; y: number; w: number; h: number }) => ({
    left: r.x * frame.width,
    top: r.y * frame.height,
    width: r.w * frame.width,
    height: r.h * frame.height,
  });

  return (
    <div className="absolute inset-0 z-20 bg-ink/25">
      <div data-frame className="absolute cursor-crosshair outline-2 outline-dashed outline-white/80" style={frame} onPointerDown={startDraw}>
        {regions.map((r, i) => (
          <div
            key={r.id}
            data-testid="erase-box"
            // 這一刻沒出現的框畫成淡虛線
            tabIndex={0}
            aria-label={`框 ${i + 1}：${regionName(r)}，方向鍵微調，Shift 加大幅度，Alt 改大小`}
            className={`group absolute cursor-move border-2 border-coral outline-none focus-visible:ring-2 focus-visible:ring-white ${r.shape === 'ellipse' ? 'rounded-[50%]' : 'rounded-sm'} ${regionAt(r, target.source) && !r.off ? 'bg-coral/15' : 'border-dashed opacity-50'}`}
            style={box(mirror(regionAt(r, target.source) ?? r))}
            onPointerDown={(e) => startEdit(e, r, 'move')}
            onKeyDown={(e) => {
              const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
              if (!d) return;
              e.preventDefault();
              e.stopPropagation();
              const flip = !e.altKey;
              updateErase(mediaId, (rs) => rs.map((x) => (x.id === r.id ? nudgeRegion(x, flip && tf.flipX ? -d[0] : d[0], flip && tf.flipY ? -d[1] : d[1], e.shiftKey ? 0.01 : 0.002, e.altKey) : x)));
            }}
          >
            <span className="absolute -top-5 left-0 whitespace-nowrap rounded bg-coral px-1 text-[10px] font-bold text-white">{i + 1}{r.label ? `・${r.label}` : ''}{r.off ? '（關閉）' : ''}</span>
            <button
              className="absolute -top-2.5 -right-2.5 grid size-5 place-items-center rounded-full bg-white text-ink shadow-card hover:bg-red-50 hover:text-red-600"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => updateErase(mediaId, (rs) => rs.filter((x) => x.id !== r.id))}
              aria-label="刪除這個框"
            >
              <X className="size-3" />
            </button>
            <span className="absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize rounded-sm border-2 border-coral bg-white" onPointerDown={(e) => startEdit(e, r, 'resize')} />
          </div>
        ))}
        {found?.mediaId === mediaId &&
          found.items.map((r, i) => (
            <button
              key={r.id}
              type="button"
              data-testid="erase-candidate"
              aria-pressed={found.checked.has(r.id)}
              aria-label={`偵測結果 ${i + 1}`}
              className={`absolute rounded-sm border-2 border-dashed ${found.checked.has(r.id) ? 'border-sun bg-sun/25' : 'border-white/70'}`}
              style={box(mirror(r))}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => toggleFound(r.id)}
            >
              <span className="absolute -top-5 left-0 rounded bg-sun px-1 text-[10px] font-bold text-ink">偵測 {i + 1}</span>
            </button>
          ))}
        {draft && <div className="pointer-events-none absolute border-2 border-dashed border-white bg-white/20" style={box(draft)} />}
      </div>
      <div className="absolute inset-x-2 top-2 flex items-center gap-2 rounded-xl bg-surface/95 px-3 py-2 text-[11px] font-semibold text-ink shadow-card">
        <span className="flex-1">在畫面上拖曳框出浮水印，框可以拖曳移動、拉右下角調整大小</span>
        <button className="flex items-center gap-1 rounded-lg bg-brand px-2 py-1 font-bold text-white" onClick={() => useEditor.getState().setEraseEdit(null)}>
          <Check className="size-3" /> 完成
        </button>
      </div>
    </div>
  );
}

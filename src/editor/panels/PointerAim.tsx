import { useState } from 'react';
import { faceOver, type FaceOpts } from '../../lib/stickerFace';
import { isArrowId, pointerPlacement } from '../../lib/stickerPointer';
import { stickerDef } from '../../lib/stickers';
import { aspectSize } from '../../lib/timeline';
import { useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';
import { addSounds, putStickers, stickerAt, type StickerSound } from './stickerActions';

/** 點畫面指向：點下方的畫面框，把剛選（滑過）的指示放到那個位置；箭頭會自動挑方向，尖端貼著目標 */
export function PointerAim({ opts, previewId, sound }: { opts: FaceOpts; previewId: string | null; sound: StickerSound }) {
  const toast = useToast();
  const aspect = useEditor((s) => s.data.aspect);
  const { width, height } = aspectSize(aspect, 1080);
  const [dot, setDot] = useState<{ x: number; y: number } | null>(null);
  const def = previewId ? stickerDef(previewId) : undefined;

  const aim = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const tx = (e.clientX - r.left) / r.width, ty = (e.clientY - r.top) / r.height;
    setDot({ x: tx, y: ty });
    if (!def) return toast('先把滑鼠移到（或點一下）要用的指示，再點這個框', 'info');
    if (!ensureUnlocked('sticker')) return;
    const st = useEditor.getState();
    const o = faceOver(opts, st.time);
    const p = pointerPlacement(def.id, tx, ty, o.scale ?? 1, width, height);
    const item = stickerAt(p.stickerId, st.time, { ...o, x: p.x, y: p.y });
    if (!putStickers([item])) return;
    void addSounds([item.start], sound);
    toast(isArrowId(def.id) && p.stickerId !== def.id ? `已放上「${stickerDef(p.stickerId)?.name}」（自動選了不會超出畫面的方向）` : `已放上「${def.name}」`, 'success');
  };

  return (
    <div className="mt-3 rounded-xl border border-line p-2.5 text-[11px]" data-testid="pointer-aim">
      <p className="font-extrabold text-ink-soft">點畫面指向</p>
      <p className="mt-0.5 text-ink-mute">先滑到要用的指示，再點下面框裡想指的位置。箭頭會自動選方向、尖端貼著那一點；圈、框、驚嘆號等直接放在那一點。框是示意的版面，不是影片畫面。</p>
      <div className="relative mt-2 w-full cursor-crosshair overflow-hidden rounded-lg bg-[#2b2d33]" style={{ aspectRatio: `${width} / ${height}`, backgroundImage: 'linear-gradient(rgba(255,255,255,.08) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.08) 1px,transparent 1px)', backgroundSize: '25% 25%' }} data-testid="pointer-frame" onClick={aim}>
        {dot && <span className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-300 ring-2 ring-white" style={{ left: `${dot.x * 100}%`, top: `${dot.y * 100}%` }} />}
        {!def && <span className="absolute inset-0 grid place-items-center text-[10px] text-white/60">先選一個指示</span>}
      </div>
    </div>
  );
}

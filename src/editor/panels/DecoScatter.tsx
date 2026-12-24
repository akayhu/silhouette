import { useState } from 'react';
import { faceOver, type FaceOpts } from '../../lib/stickerFace';
import { scatter, SCATTER_REGIONS, type ScatterRegion } from '../../lib/stickerScatter';
import { stickerDef } from '../../lib/stickers';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';
import { addSounds, putStickers, stickerAt, type StickerSound } from './stickerActions';

const sel = 'h-7 rounded-lg border border-line bg-surface px-1.5 text-[11px]';

/** 撒滿畫面：選一款裝飾，一次撒好幾個（隨機大小與角度，固定種子，可重抽） */
export function DecoScatter({ opts, previewId, sound }: { opts: FaceOpts; previewId: string | null; sound: StickerSound }) {
  const toast = useToast();
  const [count, setCount] = useState(8);
  const [region, setRegion] = useState<ScatterRegion>('all');
  const [stagger, setStagger] = useState(0.1);
  const [seed, setSeed] = useState(1);
  const def = previewId ? stickerDef(previewId) : undefined;

  const add = () => {
    if (!def) return toast('先把滑鼠移到（或點一下）要撒的裝飾', 'info');
    if (!ensureUnlocked('sticker')) return;
    const st = useEditor.getState();
    const o = faceOver(opts, st.time);
    const items = scatter(count, region, seed, { baseScale: (o.scale ?? 1) * 0.7, stagger }).map((p) => {
      const start = st.time + p.delay;
      const base = faceOver(opts, start);
      return stickerAt(def.id, start, { ...base, x: p.x, y: p.y, scale: p.scale, rotation: p.rotation });
    });
    if (!putStickers(items)) return;
    void addSounds([items[0].start], sound);
    setSeed(seed + 1);
    toast(`已撒上 ${items.length} 個「${def.name}」；再按一次會換一組位置`, 'success');
  };

  return (
    <div className="mt-3 rounded-xl border border-line p-2.5 text-[11px]" data-testid="deco-scatter">
      <p className="font-extrabold text-ink-soft">撒滿畫面</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1">個數<input type="number" min={3} max={20} aria-label="撒幾個" data-testid="scatter-count" className="h-7 w-12 rounded-lg border border-line bg-surface px-1" value={count} onChange={(e) => setCount(Math.min(20, Math.max(3, Number(e.target.value) || 3)))} /></label>
        <label className="flex items-center gap-1">範圍<select aria-label="撒的範圍" data-testid="scatter-region" className={sel} value={region} onChange={(e) => setRegion(e.target.value as ScatterRegion)}>{SCATTER_REGIONS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></label>
        <label className="flex items-center gap-1">依序出現<select aria-label="出現間隔" data-testid="scatter-stagger" className={sel} value={stagger} onChange={(e) => setStagger(Number(e.target.value))}><option value={0}>同時</option><option value={0.1}>0.1 秒</option><option value={0.3}>0.3 秒</option></select></label>
        <Button size="sm" variant="secondary" data-testid="scatter-add" onClick={add}>{def ? `撒「${def.name}」` : '撒滿'}</Button>
      </div>
      <p className="mt-1 text-ink-mute">大小在上面設定的 0.7 倍上下浮動、角度 ±25 度；每次按會換一組位置。</p>
    </div>
  );
}

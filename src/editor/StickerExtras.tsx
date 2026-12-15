import { useState } from 'react';
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceBetween, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceBetween, ArrowDown, ArrowUp, ArrowUpToLine, ArrowDownToLine, FlipHorizontal2, ScanFace } from 'lucide-react';
import { alignStickers, besideFace, fitToCaptions, moveLayer, sameLength, type AlignMode, type LayerMove } from '../lib/stickerExtra';
import { faceBoxesAt, faceDetectionSupported } from '../lib/faceReframe';
import { layoutMain } from '../lib/timeline';
import type { StickerItem } from '../lib/types';
import { Button, useToast } from '../components/ui';
import { ensureUnlocked } from './locks';
import { useEditor } from './store';
import { Section, Slider } from './Inspector';

const small = 'inline-flex items-center gap-1 rounded-lg bg-sunken px-2 py-1.5 text-[11px] font-bold text-ink-soft hover:text-ink disabled:opacity-40';

/** 單一貼紙：翻轉、換色、陰影、白邊、疊放順序、貼到臉旁 */
export function StickerLook({ st, set }: { st: StickerItem; set: (patch: Partial<StickerItem>, record?: boolean) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const { checkpoint, commit } = useEditor.getState();
  const layer = (move: LayerMove) => {
    if (!ensureUnlocked('sticker')) return;
    commit((d) => ({ ...d, stickers: moveLayer(d.stickers, st.id, move) }));
  };
  const toFace = async () => {
    if (!faceDetectionSupported()) return toast('這個瀏覽器沒有開臉部偵測（Chrome 要在 chrome://flags 開啟「Experimental Web Platform features」）', 'info');
    if (!ensureUnlocked('sticker')) return;
    setBusy(true);
    try {
      const d = useEditor.getState().data;
      const clip = layoutMain(d.clips).find((c) => st.start >= c.start && st.start < c.end);
      const media = clip && d.media.find((m) => m.id === clip.mediaId);
      if (!clip || !media) return toast('這個時間點主軌沒有影片', 'error');
      const faces = await faceBoxesAt(media, clip.in + (st.start - clip.start) * clip.speed);
      if (!faces?.length) return toast('這個時間點沒有偵測到臉', 'info');
      const pos = besideFace(faces[0], 0.16 * st.scale);
      set(pos, true);
      toast('已把貼紙放到臉的旁邊（位置依整個畫面比例估算）', 'success');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Section title="外觀進階">
        <div className="space-y-3" data-testid="sticker-look">
          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-ink-soft">
            <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-brand" data-testid="sticker-flip" checked={!!st.flipX} onChange={(e) => set({ flipX: e.target.checked }, true)} /><FlipHorizontal2 className="size-3.5" /> 水平翻轉</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-brand" data-testid="sticker-shadow" checked={!!st.shadow} onChange={(e) => set({ shadow: e.target.checked }, true)} /> 陰影</label>
          </div>
          <Slider label="換色（色相）" value={st.hue ?? 0} min={-180} max={180} format={(v) => (v ? `${v}°` : '原色')} onStart={checkpoint} onChange={(v) => set({ hue: v })} />
          <Slider label="白色外框" value={st.outline ?? 0} min={0} max={8} format={(v) => (v ? `${v}` : '無')} onStart={checkpoint} onChange={(v) => set({ outline: v })} />
          <p className="text-[11px] text-ink-mute">換色、陰影、外框用瀏覽器的畫布濾鏡，Safari 預覽可能看不到（匯出以 Chrome 為準）。</p>
        </div>
      </Section>
      <Section title="疊放順序與位置">
        <div className="flex flex-wrap gap-1.5">
          <button className={small} data-testid="layer-front" onClick={() => layer('front')}><ArrowUpToLine className="size-3.5" /> 最上層</button>
          <button className={small} data-testid="layer-up" onClick={() => layer('up')}><ArrowUp className="size-3.5" /> 上一層</button>
          <button className={small} data-testid="layer-down" onClick={() => layer('down')}><ArrowDown className="size-3.5" /> 下一層</button>
          <button className={small} data-testid="layer-back" onClick={() => layer('back')}><ArrowDownToLine className="size-3.5" /> 最下層</button>
        </div>
        {!st.effect && (
          <Button variant="secondary" size="sm" className="mt-2" data-testid="sticker-to-face" disabled={busy} onClick={() => void toFace()}><ScanFace className="size-3.5" /> 貼到臉旁邊</Button>
        )}
      </Section>
    </>
  );
}

const ALIGNS: { mode: AlignMode; label: string; icon: typeof AlignStartHorizontal }[] = [
  { mode: 'left', label: '靠左', icon: AlignStartVertical },
  { mode: 'cx', label: '水平置中', icon: AlignCenterVertical },
  { mode: 'right', label: '靠右', icon: AlignEndVertical },
  { mode: 'top', label: '靠上', icon: AlignStartHorizontal },
  { mode: 'cy', label: '垂直置中', icon: AlignCenterHorizontal },
  { mode: 'bottom', label: '靠下', icon: AlignEndHorizontal },
  { mode: 'distH', label: '水平等距', icon: AlignHorizontalSpaceBetween },
  { mode: 'distV', label: '垂直等距', icon: AlignVerticalSpaceBetween },
];

/** 多選貼紙：對齊、等距、同樣長度、對齊字幕 */
export function StickerMulti({ ids }: { ids: Set<string> }) {
  const toast = useToast();
  const [len, setLen] = useState('3');
  const run = (label: string, fn: (list: StickerItem[]) => StickerItem[] | null) => {
    if (!ensureUnlocked('sticker')) return;
    const d = useEditor.getState().data;
    const next = fn(d.stickers);
    if (!next || next === d.stickers) return toast('沒有可以調整的貼紙（至少選 2 個，等距要 3 個）', 'info');
    useEditor.getState().commit((x) => ({ ...x, stickers: next }));
    toast(label, 'success');
  };
  const normal = new Set([...ids].filter((id) => !useEditor.getState().data.stickers.find((s) => s.id === id)?.effect));
  return (
    <Section title="對齊與時間">
      <div className="flex flex-wrap gap-1.5" data-testid="sticker-align">
        {ALIGNS.map((a) => (
          <button key={a.mode} className={small} title={a.label} aria-label={a.label} data-testid={`align-${a.mode}`} onClick={() => run(`已${a.label}`, (l) => alignStickers(l, normal, a.mode))}>
            <a.icon className="size-3.5" />
          </button>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2 text-xs">
        <label className="flex items-center gap-1 text-ink-soft">同樣長度<input type="number" min={0.2} step={0.5} aria-label="貼紙長度秒數" data-testid="same-len" className="w-16 rounded-lg border border-line bg-surface px-1.5 py-1" value={len} onChange={(e) => setLen(e.target.value)} />秒</label>
        <Button variant="secondary" size="sm" data-testid="same-len-apply" onClick={() => run(`已改成 ${len} 秒`, (l) => sameLength(l, ids, Number(len) || 3))}>套用</Button>
      </div>
      <Button variant="secondary" size="sm" className="mt-2" data-testid="fit-captions" onClick={() => {
        const caps = useEditor.getState().data.captions.filter((c) => !c.role);
        let fitted = 0;
        run('', (l) => { const r = fitToCaptions(l, ids, caps); fitted = r.fitted; return r.fitted ? r.list : null; });
        if (fitted) toast(`已把 ${fitted} 個貼紙的開始和結束對齊字幕`, 'success');
      }}>開始與結束對齊字幕</Button>
    </Section>
  );
}

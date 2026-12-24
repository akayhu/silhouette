import { useMemo, useState } from 'react';
import { cleanLabel, labelSvg, LABEL_SHAPES, LABEL_THEMES, MAX_LABEL, type LabelShape, type LabelTheme } from '../../lib/stickerBadge';
import { faceOver, type FaceOpts } from '../../lib/stickerFace';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';
import { addSounds, stickerAt, type StickerSound } from './stickerActions';
import { addOwnBlob, listOwn, MAX_OWN, ownMedia } from './stickerLibrary';
import { withMedia } from './transcriptActions';

const chip = (on: boolean) => `rounded-lg px-2 py-1 text-[11px] font-bold ${on ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`;

/** SVG 轉成 PNG（長邊 640，保留透明背景） */
async function rasterize(svg: string, w: number, h: number): Promise<Blob> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const k = 640 / Math.max(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('轉檔失敗'))), 'image/png'));
}

/** 自訂文字標籤：輸入字、選形狀與配色，畫成圖片貼紙，存進「我的」並可直接加到影片 */
export function LabelMaker({ opts, sound }: { opts: FaceOpts; sound: StickerSound }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [shape, setShape] = useState<LabelShape>('pill');
  const [theme, setTheme] = useState<LabelTheme>('red');
  const [busy, setBusy] = useState(false);
  const made = useMemo(() => labelSvg(text, shape, theme), [text, shape, theme]);
  const url = made ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(made.svg)}` : null;

  const make = async (toVideo: boolean) => {
    if (!made) return toast('先輸入標籤文字', 'info');
    if (toVideo && !ensureUnlocked('sticker')) return;
    setBusy(true);
    try {
      if ((await listOwn()).length >= MAX_OWN) return toast(`我的貼紙最多 ${MAX_OWN} 張，先到「我的」刪掉不用的`, 'info');
      const own = await addOwnBlob(await rasterize(made.svg, made.width, made.height), cleanLabel(text), Math.round(made.width * (640 / Math.max(made.width, made.height))), Math.round(made.height * (640 / Math.max(made.width, made.height))));
      if (!toVideo) return toast(`已存成「${own.name}」，到「我的」可以隨時加入`, 'success');
      const media = await ownMedia(own);
      const st = useEditor.getState();
      const item = stickerAt(`my:${own.id}`, st.time, { mediaId: media.id, y: 0.38, ...faceOver(opts, st.time) });
      st.commit((d) => withMedia({ ...d, stickers: [...d.stickers, item] }, media));
      st.select({ type: 'sticker', id: item.id });
      void addSounds([item.start], sound);
      toast(`已加入「${own.name}」，也存在「我的」`, 'success');
    } catch { toast('做不出這張標籤，換個字再試', 'error'); } finally { setBusy(false); }
  };

  return (
    <div className="mt-3 space-y-2 rounded-xl border border-line p-2.5 text-[11px]" data-testid="label-maker">
      <p className="font-extrabold text-ink-soft">自訂文字標籤</p>
      <input aria-label="標籤文字" data-testid="label-text" maxLength={MAX_LABEL} placeholder={`輸入文字（最多 ${MAX_LABEL} 字），例如：今晚開賣`} className="w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      <div className="flex flex-wrap items-center gap-1"><span className="font-bold text-ink-soft">形狀</span>{LABEL_SHAPES.map((s) => <button key={s.id} type="button" className={chip(shape === s.id)} data-testid={`label-shape-${s.id}`} onClick={() => setShape(s.id)}>{s.label}</button>)}</div>
      <div className="flex flex-wrap items-center gap-1"><span className="font-bold text-ink-soft">配色</span>{LABEL_THEMES.map((t) => <button key={t.id} type="button" className={chip(theme === t.id)} data-testid={`label-theme-${t.id}`} onClick={() => setTheme(t.id)}>{t.label}</button>)}</div>
      <div className="grid h-24 place-items-center rounded-lg bg-[#2b2d33]" data-testid="label-preview">
        {url ? <img src={url} alt="標籤預覽" className="max-h-20 max-w-full object-contain" /> : <span className="text-[10px] text-white/60">輸入文字就會在這裡預覽</span>}
      </div>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || !made} data-testid="label-add" onClick={() => void make(true)}>加到影片</Button>
        <Button size="sm" variant="secondary" disabled={busy || !made} data-testid="label-save" onClick={() => void make(false)}>只存到我的</Button>
      </div>
      <p className="text-ink-mute">字寬用字數估算，換字型時邊緣最多差一點。加入時沿用上面的大小、時長、位置與動畫設定。</p>
    </div>
  );
}

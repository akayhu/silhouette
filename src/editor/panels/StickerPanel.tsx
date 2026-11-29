import { useMemo, useState } from 'react';
import { uid } from '../../lib/format';
import { STICKER_CATEGORIES, STICKERS, stickerUrl, type StickerCategory, type StickerDef } from '../../lib/stickers';
import { recommendStickers } from '../../lib/stickerRecommend';
import type { StickerItem } from '../../lib/types';
import { useToast } from '../../components/ui';
import { useEditor } from '../store';
import { ensureUnlocked } from '../locks';
import { EffectButtons, ShapeButtons } from '../ShapeControls';
import { PanelNav, panelContentClass, PanelShell } from '../PanelNav';

const DEFAULT_SECONDS = 3;

/** 從播放頭加入貼紙：放在畫面中間偏上，帶彈出動畫 */
function addSticker(def: StickerDef) {
  if (!ensureUnlocked('sticker')) return false;
  const { time, commit, select, data } = useEditor.getState();
  // 同一時間已有貼紙時稍微錯開位置，避免完全疊在一起
  const overlapping = data.stickers.filter((s) => time >= s.start && time < s.end).length;
  const item: StickerItem = {
    id: uid(),
    stickerId: def.id,
    start: time,
    end: time + DEFAULT_SECONDS,
    x: 0.5 + ((overlapping % 3) - 1) * 0.18 * Math.min(1, overlapping),
    y: 0.38 + Math.floor(overlapping / 3) * 0.12,
    scale: 1,
    rotation: 0,
    opacity: 1,
    animation: 'pop',
  };
  commit((d) => ({ ...d, stickers: [...d.stickers, item] }));
  select({ type: 'sticker', id: item.id });
  return true;
}

const SECTIONS: { id: StickerCategory | 'shape' | 'effect'; label: string }[] = [...STICKER_CATEGORIES, { id: 'shape', label: '圖形' }, { id: 'effect', label: '特效' }];

export function StickerPanel() {
  const toast = useToast();
  const [cat, setCat] = useState<(typeof SECTIONS)[number]['id']>('face');
  const captions = useEditor((s) => s.data.captions);
  const list = STICKERS.filter((s) => s.category === cat);
  // 為你推薦：規則式比對字幕內容，不呼叫任何 AI API
  const recommended = useMemo(() => recommendStickers(captions), [captions]);

  const add = (s: StickerDef) => {
    if (addSticker(s)) toast(`已加入「${s.name}」`, 'success');
  };

  return (
    <PanelShell>
      <PanelNav sections={SECTIONS} value={cat} onChange={setCat} />
      <div className={panelContentClass}>
      {cat === 'shape' || cat === 'effect' ? (
        <>
          <h2 className="text-sm font-extrabold">{cat === 'shape' ? '圖形' : '畫面特效'}</h2>
          <p className="mt-1 text-xs text-ink-mute">{cat === 'shape' ? '圈重點用。加到畫面後可拖曳、旋轉，在右側改顏色和粗細。' : '作用在整個影像，字幕和貼紙不受影響。加上後在時間軸拖曳調整時間。'}</p>
          {cat === 'shape' ? <ShapeButtons /> : <EffectButtons />}
        </>
      ) : (
      <>
      <h2 className="text-sm font-extrabold">貼紙</h2>
      <p className="mt-1 text-xs text-ink-mute">原創設計，無版權問題，可用於個人與商業影片。點一下加入，會從播放頭開始顯示 3 秒。</p>

      {recommended.length > 0 && (
        <div className="mt-3">
          <div className="mb-2 text-xs font-extrabold text-ink-soft">為你推薦</div>
          <div className="grid grid-cols-3 gap-2">
            {recommended.map(({ sticker, reason }) => (
              <button
                key={sticker.id}
                onClick={() => add(sticker)}
                className="group flex flex-col items-center rounded-2xl border border-line bg-surface p-2 transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-card"
                title={reason}
              >
                <img src={stickerUrl(sticker)} alt={sticker.name} className="size-14 transition group-hover:scale-110" draggable={false} />
                <span className="mt-1 truncate text-[11px] font-semibold text-ink-soft">{sticker.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mt-4 grid grid-cols-3 gap-2">
        {list.map((s) => (
          <button
            key={s.id}
            onClick={() => add(s)}
            className="group flex flex-col items-center rounded-2xl border border-line bg-surface p-2 transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-card"
            title={s.name}
          >
            <img src={stickerUrl(s)} alt={s.name} className="size-16 transition group-hover:scale-110" draggable={false} />
            <span className="mt-1 truncate text-[11px] font-semibold text-ink-soft">{s.name}</span>
          </button>
        ))}
      </div>
      <p className="mt-4 text-[11px] leading-relaxed text-ink-mute">加入後可以在右側預覽畫面直接拖曳位置，或在中間的屬性區調整大小、角度和動畫。</p>
      </>
      )}
      </div>
    </PanelShell>
  );
}

import { useState } from 'react';
import { BANDS, normalizeHsl, type BandAdjust, type BandId, type HslBands } from '../../lib/colorBands';
import type { ClipFilter } from '../../lib/filters';
import { Slider } from '../Inspector';

const ZERO: BandAdjust = { h: 0, s: 0, l: 0 };

/** 選色調整：挑一個顏色，只調這個顏色的色相、飽和度、明度 */
export function ColorBandsSection({ filter, set, checkpoint }: { filter: ClipFilter; set: (patch: Partial<ClipFilter>, record?: boolean) => void; checkpoint: () => void }) {
  const [band, setBand] = useState<BandId>('green');
  const info = BANDS.find((b) => b.id === band)!;
  const bands: HslBands = filter.hsl ?? {};
  const cur = bands[band] ?? ZERO;
  const write = (patch: Partial<BandAdjust>, record: boolean) => {
    const next: HslBands = { ...bands, [band]: { ...cur, ...patch } };
    set({ hsl: normalizeHsl(next) ?? undefined }, record);
  };
  const fmt = (v: number) => (v > 0 ? `+${v}` : `${v}`);
  return (
    <div className="mt-4">
      <div className="grid grid-cols-4 gap-1.5" role="tablist" aria-label="選擇要調整的顏色">
        {BANDS.map((b) => {
          const edited = !!bands[b.id];
          return (
            <button
              key={b.id}
              role="tab"
              aria-selected={band === b.id}
              onClick={() => setBand(b.id)}
              className={`rounded-xl border-2 py-1.5 text-xs font-bold transition ${band === b.id ? 'border-brand bg-brand/10 text-brand' : 'border-line text-ink-soft hover:border-brand/40'}`}
            >
              <span className="mr-1 inline-block size-2.5 rounded-full align-middle" style={{ background: b.color, opacity: edited ? 1 : 0.4 }} />
              {b.label}
            </button>
          );
        })}
      </div>
      <div className="mt-4 space-y-3">
        <Slider label={`${info.label}色色相`} value={cur.h} min={-100} max={100} format={fmt} onStart={checkpoint} onChange={(h) => write({ h }, false)} />
        <Slider label={`${info.label}色飽和度`} value={cur.s} min={-100} max={100} format={fmt} onStart={checkpoint} onChange={(s) => write({ s }, false)} />
        <Slider label={`${info.label}色明度`} value={cur.l} min={-100} max={100} format={fmt} onStart={checkpoint} onChange={(l) => write({ l }, false)} />
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">只動畫面裡接近這個顏色的部分，灰色和黑白不受影響。例如：綠色飽和度拉高讓草地更鮮，藍色色相往青偏讓天空更透。</p>
      <div className="mt-3 grid grid-cols-2 gap-1.5">
        <button type="button" disabled={!bands[band]} onClick={() => (checkpoint(), set({ hsl: normalizeHsl({ ...bands, [band]: ZERO }) }, false))} className="rounded-xl border-2 border-line py-1.5 text-xs font-bold text-ink-soft disabled:opacity-40">
          重設{info.label}色
        </button>
        <button type="button" disabled={!filter.hsl} onClick={() => (checkpoint(), set({ hsl: undefined }, false))} className="rounded-xl border-2 border-line py-1.5 text-xs font-bold text-ink-soft disabled:opacity-40">
          全部重設
        </button>
      </div>
    </div>
  );
}

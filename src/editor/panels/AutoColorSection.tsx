import { useState } from 'react';
import { Loader2, Wand2 } from 'lucide-react';
import { autoCurves, matchCurves } from '../../lib/colorAuto';
import { sampleHistogram } from '../../lib/colorSample';
import type { ClipFilter } from '../../lib/filters';
import type { MediaItem } from '../../lib/types';
import { Button, useToast } from '../../components/ui';

export interface ColorSource {
  id: string;
  label: string;
  media: MediaItem;
  /** 取樣的素材秒數：片段的正中間 */
  at: number;
}

/** 自動調色與色彩匹配：算出一組曲線，之後還能在下面的曲線上微調 */
export function AutoColorSection({ current, others, set }: { current: ColorSource; others: ColorSource[]; set: (patch: Partial<ClipFilter>, record?: boolean) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [ref, setRef] = useState('');

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const auto = (mode: 'contrast' | 'color') =>
    run(async () => {
      const h = await sampleHistogram(current.media, current.at);
      set({ curves: autoCurves(h, mode) }, true);
      toast(mode === 'contrast' ? '已自動調整對比，可以在下面的曲線微調' : '已自動調整色彩，可以在下面的曲線微調', 'success');
    });
  const match = () =>
    run(async () => {
      const other = others.find((o) => o.id === ref);
      if (!other) return;
      const [a, b] = await Promise.all([sampleHistogram(current.media, current.at), sampleHistogram(other.media, other.at)]);
      set({ curves: matchCurves(a, b) }, true);
      toast(`已把色調配合「${other.label}」，可以在下面的曲線微調`, 'success');
    });

  return (
    <div className="mt-4 rounded-2xl bg-sunken/70 p-3">
      <div className="flex items-center gap-1.5 text-xs font-extrabold">
        <Wand2 className="size-3.5 text-brand" /> 自動調色
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void auto('contrast')}>
          自動對比
        </Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void auto('color')} title="每個顏色各自拉開，可以修掉偏色">
          自動色彩
        </Button>
      </div>
      {others.length > 0 && (
        <div className="mt-3">
          <label className="block text-[11px] font-semibold text-ink-soft">
            配合另一個片段的色調
            <select aria-label="配合哪個片段" className="mt-1 h-9 w-full rounded-lg border border-line bg-surface px-2 text-xs" value={ref} onChange={(e) => setRef(e.target.value)}>
              <option value="">選一個參考的片段…</option>
              {others.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <Button size="sm" className="mt-2 w-full" disabled={busy || !ref} onClick={() => void match()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} 配合這個片段
          </Button>
        </div>
      )}
      <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">用目前片段中間那一格算出一組曲線取代下面的曲線。畫面太複雜（逆光、多種光源）時效果有限，不滿意可以重設或復原。</p>
    </div>
  );
}

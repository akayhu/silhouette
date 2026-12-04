import { useState } from 'react';
import { Loader2, Plus, ScanEye } from 'lucide-react';
import { motionScoreAt } from '../../lib/mixEdit';
import { profileOf, rankByVisual, targetFor, type Target } from '../../lib/visualRecommend';
import { layoutMain, mainDuration } from '../../lib/timeline';
import type { LibraryTrack } from '../../lib/types';
import { useToast } from '../../components/ui';
import { useEditor } from '../store';

/** 依畫面推薦配樂：看剪接速度、語速和畫面動態，挑速度和能量合適的曲子 */
export function VisualRecommend({ items, add }: { items: LibraryTrack[]; add: (t: LibraryTrack) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ target: Target; tracks: LibraryTrack[]; cuts: number } | null>(null);

  const run = async () => {
    const d = useEditor.getState().data;
    const placed = layoutMain(d.clips);
    const dur = mainDuration(d.clips);
    if (!placed.length || dur < 3) return toast('先在主軌放影片', 'info');
    setBusy(true);
    try {
      // 在影片各處取最多 6 個點量畫面動態
      const scores: number[] = [];
      const step = Math.max(2, dur / 6);
      for (let t = 1; t < dur - 1 && scores.length < 6; t += step) {
        const c = placed.find((p) => t >= p.start && t < p.end);
        const m = c && d.media.find((x) => x.id === c.mediaId);
        if (c && m?.kind === 'video') scores.push(await motionScoreAt(m, c.in + (t - c.start) * c.speed, 1.5).catch(() => 0));
      }
      const motion = scores.length ? Math.min(1, scores.reduce((a, b) => a + b, 0) / scores.length / 20) : null;
      const chars = d.captions.filter((c) => !c.role).reduce((n, c) => n + c.text.replace(/\s/g, '').length, 0);
      const profile = profileOf(dur, placed.length - 1, chars, motion);
      const target = targetFor(profile);
      const tracks = rankByVisual(items.filter((t) => t.category === 'music'), target, 5).map((r) => r.track);
      setRes({ target, tracks, cuts: placed.length - 1 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 rounded-xl bg-sunken p-3" data-testid="visual-recommend">
      <div className="flex items-center gap-2">
        <ScanEye className="size-4 text-brand" />
        <span className="text-xs font-extrabold text-ink-soft">依畫面推薦</span>
        <button type="button" onClick={() => void run()} disabled={busy || !items.length} data-testid="visual-recommend-run" className="ml-auto rounded-lg bg-brand px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">
          {busy ? <span className="inline-flex items-center gap-1"><Loader2 className="size-3 animate-spin" /> 分析中</span> : '分析剪接與畫面'}
        </button>
      </div>
      {res && (
        <div className="mt-2" data-testid="visual-recommend-result">
          <p className="text-[11px] text-ink-soft">建議速度 {res.target.bpmMin}–{res.target.bpmMax} BPM：{res.target.why}（{res.cuts} 個剪接點）</p>
          {res.tracks.length === 0 ? <p className="mt-1 text-[11px] text-ink-mute">配樂庫裡沒有標示速度的曲子可以比。</p> : (
            <ul className="mt-1.5 space-y-1">
              {res.tracks.map((t) => (
                <li key={t.id} className="flex items-center gap-2 rounded-lg bg-surface px-2 py-1.5 text-[11px]">
                  <span className="min-w-0 flex-1 truncate font-bold">{t.title}</span>
                  <span className="text-ink-mute">{t.bpm} BPM</span>
                  <button type="button" aria-label={`把 ${t.title} 加到音訊軌`} onClick={() => add(t)} className="grid size-6 place-items-center rounded-full bg-brand text-white"><Plus className="size-3" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ListChecks, RotateCcw, WandSparkles } from 'lucide-react';
import { Button, ProBadge, useToast, useUpgrade } from '../../components/ui';
import { photoFlashPhotos, pickFlashMusic, planMixedPhotos, planPhotoFlash, type PhotoItem } from '../../lib/photoFlash';
import { MOTION_LABELS, TRANSITION_LABELS, photoCountWarning, planDurations, type FlashTransition, type MotionStyle } from '../../lib/photoTools';
import { newCaption } from '../../lib/timeline';
import type { LibraryTrack } from '../../lib/types';
import { Slider } from '../Inspector';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';

const MOTIONS = Object.keys(MOTION_LABELS).filter((k) => k !== 'keep') as MotionStyle[];
const TRANSITIONS = Object.keys(TRANSITION_LABELS).filter((k) => k !== 'keep') as FlashTransition[];

/** 照片：照片快閃（全是照片）與混合專案（影片加照片）的運鏡、轉場、對拍、逐張調整 */
export function PhotoPanel({ library, isPro }: { library: LibraryTrack[]; isPro: boolean }) {
  const toast = useToast();
  const upgrade = useUpgrade();
  const dMedia = useEditor((s) => s.data.media);
  const dClips = useEditor((s) => s.data.clips);
  const dOverlays = useEditor((s) => s.data.overlays);
  const hasCaptionsOrStickers = useEditor((s) => s.data.captions.length + s.data.stickers.length > 0);
  const photoSource = useMemo(() => photoFlashPhotos({ media: dMedia, clips: dClips, overlays: dOverlays }), [dMedia, dClips, dOverlays]);
  const mixedCount = useMemo(() => (photoSource === 'has-video' ? dClips.filter((c) => dMedia.find((m) => m.id === c.mediaId)?.kind === 'image').length : 0), [photoSource, dClips, dMedia]);

  const [sec, setSec] = useState(1);
  const [soft, setSoft] = useState(true);
  const [music, setMusic] = useState(true);
  const [beatSync, setBeatSync] = useState(false);
  const [motion, setMotion] = useState<MotionStyle>('zoomIn');
  const [transition, setTransition] = useState<FlashTransition>('flash');
  const [endHold, setEndHold] = useState(1);
  const [title, setTitle] = useState('');
  const [items, setItems] = useState<PhotoItem[] | null>(null);
  const [done, setDone] = useState<{ photos: number; duration: number; music: string | null; mixed?: boolean } | null>(null);
  const reset = () => setDone(null);

  // 照片組合變了（加了、刪了照片）就重新來過，不沿用舊的逐張設定
  const sig = photoSource === 'has-video' ? 'v' : photoSource.map((m) => m.id).join(',');
  useEffect(() => setItems(null), [sig]);

  const mediaById = useMemo(() => new Map(dMedia.map((m) => [m.id, m])), [dMedia]);
  const song = music ? pickFlashMusic(library) : null;
  const count = photoSource === 'has-video' ? 0 : (items ? items.filter((i) => !i.skip) : photoSource).length;
  const durs = planDurations(count, sec, { bpm: song?.bpm, beatSync: beatSync && !!song?.bpm, endHold, overrides: items?.filter((i) => !i.skip).map((i) => i.sec) });
  const total = durs.reduce((a, b) => a + b, 0);
  const warning = photoCountWarning(count, total);

  const openEditor = () => {
    if (photoSource === 'has-video') return;
    const byClip = new Map(dClips.map((c) => [c.mediaId, c.id]));
    setItems(photoSource.map((m) => ({ mediaId: m.id, clipId: dClips.length ? byClip.get(m.id) : undefined })));
  };
  const patch = (i: number, p: Partial<PhotoItem>) => setItems((l) => l && l.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const move = (i: number, d: -1 | 1) =>
    setItems((l) => {
      if (!l || i + d < 0 || i + d >= l.length) return l;
      const n = [...l];
      [n[i], n[i + d]] = [n[i + d], n[i]];
      return n;
    });

  const run = () => {
    if (!isPro) return upgrade('照片快閃是專業版功能，照片一鍵排成快閃影片、配上音樂。');
    const base = useEditor.getState().data;
    const result = planPhotoFlash(base, library, { secondsPerPhoto: sec, softFilter: soft, music, motionStyle: motion, transition, beatSync, endHold, items: items ?? undefined });
    if (!result.ok) return toast(result.reason, 'info');
    let data = result.data;
    const text = title.trim();
    if (text && !data.captions.some((c) => c.start === 0 && c.text === text) && ensureUnlocked('caption')) {
      data = { ...data, captions: [newCaption(0, Math.min(2, Math.max(0.8, result.duration)), text), ...data.captions] };
    }
    useEditor.getState().commit(() => data);
    setDone({ photos: result.photos, duration: result.duration, music: result.music });
    toast(`已排成照片快閃：${result.photos} 張，共 ${result.duration.toFixed(1)} 秒`, 'success');
  };
  const runMixed = () => {
    if (!isPro) return upgrade('照片快閃是專業版功能，照片一鍵排成快閃影片、配上音樂。');
    const r = planMixedPhotos(useEditor.getState().data, { motionStyle: motion, transition, softFilter: soft });
    if (!r.ok) return toast(r.reason, 'info');
    useEditor.getState().commit(() => r.data);
    setDone({ photos: r.count, duration: 0, music: null, mixed: true });
    toast(`已處理 ${r.count} 張照片片段，影片和每段長度都沒動`, 'success');
  };

  const pick = <T extends string>(label: string, value: T, options: T[], labels: Record<string, string>, set: (v: T) => void, testid: string, keep = false) => (
    <label className="flex items-center justify-between gap-2 text-xs">
      <span className="font-bold text-ink-soft">{label}</span>
      <select data-testid={testid} value={value} onChange={(e) => (set(e.target.value as T), reset())} className="min-w-0 rounded-lg border border-line bg-surface px-2 py-1 text-xs">
        {options.map((o) => <option key={o} value={o}>{labels[o]}</option>)}
        {keep && <option value="keep">{labels.keep}</option>}
      </select>
    </label>
  );

  return (
    <>
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-extrabold">照片快閃</h2>
        {!isPro && <ProBadge />}
      </div>
      <p className="mt-1 text-xs leading-relaxed text-ink-mute">
        <strong className="font-bold text-ink-soft">用照片做的短影音</strong>（回憶、旅遊、商品照）：每張照片只停一下、有運鏡，換張時加轉場，再配上節奏明快的音樂。主軌有影片時，只處理其中的照片片段。
      </p>
      {photoSource === 'has-video' ? (
        mixedCount > 0 ? (
          <p className="mt-3 rounded-xl bg-sunken p-3 text-xs leading-relaxed text-ink-soft" data-testid="photo-mixed">主軌是影片加照片：下面的運鏡、轉場、柔和色調只會套在其中 {mixedCount} 張照片片段上，影片和每段的長度都不動，字幕時間不會錯位。</p>
        ) : (
          <p className="mt-3 rounded-xl bg-sunken p-3 text-xs leading-relaxed text-ink-soft">主軌上有影片、也沒有照片片段。先把照片放上主軌，或用「智能剪輯」處理影片。</p>
        )
      ) : photoSource.length === 0 ? (
        <p className="mt-3 rounded-xl bg-sunken p-3 text-xs leading-relaxed text-ink-soft">先到「素材」上傳幾張照片（照片不用先放上時間軸），再回來按下面的按鈕。</p>
      ) : (
        <p className="mt-3 rounded-xl bg-sunken p-3 text-xs leading-relaxed text-ink-soft">
          目前有 {photoSource.length} 張照片，會依現在的順序排列，也可以在下面逐張調整。
          {hasCaptionsOrStickers && <span className="mt-1 block text-amber-700">專案裡已經有字幕或貼紙，照片時間改變後它們不會跟著動，套用後請自己對一下。</span>}
        </p>
      )}

      <div className="mt-4 space-y-3">
        {photoSource !== 'has-video' && <Slider label="每張停留" value={sec} min={0.5} max={2} step={0.1} format={(v) => `${v.toFixed(1)} 秒`} onChange={(v) => (setSec(v), reset())} />}
        {pick('運鏡', motion, MOTIONS, MOTION_LABELS, setMotion, 'photo-motion', photoSource === 'has-video' || dClips.length > 0)}
        {pick('換張轉場', transition, TRANSITIONS, TRANSITION_LABELS, setTransition, 'photo-transition', photoSource === 'has-video' || dClips.length > 0)}
        <label className="flex items-start gap-2 text-xs">
          <input type="checkbox" className="mt-0.5 accent-brand" checked={soft} onChange={(e) => (setSoft(e.target.checked), reset())} />
          <span>
            柔和奶油色調
            <span className="block text-[11px] text-ink-mute">每張照片套上淡淡的柔光濾鏡；你自己設過濾鏡的照片不會被蓋掉</span>
          </span>
        </label>
        {photoSource !== 'has-video' && (
          <>
            <label className="flex items-start gap-2 text-xs">
              <input type="checkbox" className="mt-0.5 accent-brand" checked={music} onChange={(e) => (setMusic(e.target.checked), reset())} />
              <span>
                自動配樂
                <span className="block text-[11px] text-ink-mute">挑節奏明快的無版權音樂，放到影片結束並淡出</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-xs">
              <input type="checkbox" className="mt-0.5 accent-brand" data-testid="photo-beat" disabled={!music} checked={beatSync} onChange={(e) => (setBeatSync(e.target.checked), reset())} />
              <span>
                換張對準配樂拍點
                <span className="block text-[11px] text-ink-mute">
                  每張停 1、2 或 4 拍。{music && song && !song.bpm ? '這首配樂沒有節奏資料，會用固定秒數。' : '配樂從頭播，曲子重複時接縫處不保證對準。'}
                </span>
              </span>
            </label>
            <label className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-ink-soft">最後一張</span>
              <select data-testid="photo-endhold" value={endHold} onChange={(e) => (setEndHold(Number(e.target.value)), reset())} className="rounded-lg border border-line bg-surface px-2 py-1 text-xs">
                <option value={1}>跟別張一樣長</option>
                <option value={1.5}>多停 1.5 倍</option>
                <option value={2}>多停 2 倍收尾</option>
              </select>
            </label>
            <label className="block text-xs">
              <span className="font-bold text-ink-soft">開場標題字幕（可留空）</span>
              <input data-testid="photo-title" value={title} maxLength={30} onChange={(e) => (setTitle(e.target.value), reset())} placeholder="例如：2025 夏天的回憶" className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs" />
              <span className="mt-0.5 block text-[11px] text-ink-mute">加在第一張照片上的一句字幕，不是獨立的標題卡。</span>
            </label>
          </>
        )}
      </div>

      {photoSource !== 'has-video' && photoSource.length > 0 && (
        <div className="mt-3" data-testid="photo-plan">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-bold" data-testid="photo-summary">{count} 張，約 {total.toFixed(1)} 秒</span>
            {items ? <button type="button" className="font-bold text-brand" onClick={() => setItems(null)}>全部恢復預設</button> : <button type="button" data-testid="photo-adjust" className="inline-flex items-center gap-1 font-bold text-brand" onClick={openEditor}><ListChecks className="size-3.5" /> 逐張調整</button>}
          </div>
          {warning && <p className="mt-1.5 text-[11px] text-amber-700" data-testid="photo-warning">{warning}</p>}
          {items && (
            <ul className="mt-2 space-y-1.5" data-testid="photo-items">
              {items.map((it, i) => {
                const m = mediaById.get(it.mediaId);
                return (
                  <li key={it.mediaId} data-testid={`photo-item-${i}`} className={`flex items-center gap-1.5 rounded-lg bg-sunken p-1.5 text-[11px] ${it.skip ? 'opacity-50' : ''}`}>
                    <img src={m?.thumb ?? m?.url} alt="" className="size-9 shrink-0 rounded object-cover" />
                    <span className="min-w-0 flex-1 truncate">{m?.name}</span>
                    <input aria-label="這張停幾秒" data-testid={`photo-sec-${i}`} type="number" min={0.4} max={6} step={0.1} placeholder="預設" value={it.sec ?? ''} onChange={(e) => (patch(i, { sec: e.target.value ? Number(e.target.value) : null }), reset())} className="w-14 rounded border border-line bg-surface px-1 py-0.5" />
                    <select aria-label="這張的運鏡" data-testid={`photo-m-${i}`} value={it.motion ?? ''} onChange={(e) => (patch(i, { motion: (e.target.value || null) as MotionStyle | null }), reset())} className="w-20 rounded border border-line bg-surface px-1 py-0.5">
                      <option value="">跟隨整體</option>
                      <option value="zoomIn">放大</option>
                      <option value="none">不運鏡</option>
                    </select>
                    <button type="button" aria-label="上移" data-testid={`photo-up-${i}`} onClick={() => (move(i, -1), reset())} className="p-0.5 text-ink-mute hover:text-ink"><ArrowUp className="size-3.5" /></button>
                    <button type="button" aria-label="下移" onClick={() => (move(i, 1), reset())} className="p-0.5 text-ink-mute hover:text-ink"><ArrowDown className="size-3.5" /></button>
                    <label className="flex items-center gap-0.5"><input type="checkbox" data-testid={`photo-skip-${i}`} className="accent-brand" checked={!!it.skip} onChange={(e) => (patch(i, { skip: e.target.checked }), reset())} />略過</label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {done ? (
        <div className="mt-4 rounded-2xl bg-brand-soft/60 p-3" data-testid="photo-done">
          <div className="text-sm font-extrabold text-brand">{done.mixed ? '已處理照片片段' : '已排成照片快閃'}</div>
          <ul className="mt-1.5 space-y-0.5 text-xs text-ink-soft">
            <li>・{done.photos} 張照片{done.mixed ? '' : `，共 ${done.duration.toFixed(1)} 秒`}</li>
            {done.music && <li>・配樂「{done.music}」</li>}
          </ul>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button variant="secondary" size="sm" onClick={() => (useEditor.getState().undo(), setDone(null))}>
              <RotateCcw className="size-3.5" /> 復原
            </Button>
            <Button size="sm" onClick={() => setDone(null)}>調整重排</Button>
          </div>
        </div>
      ) : photoSource === 'has-video' ? (
        <Button className="mt-4 w-full" onClick={runMixed} disabled={mixedCount === 0} data-testid="photo-run-mixed">
          <WandSparkles className="size-4" /> 處理 {mixedCount} 張照片片段
        </Button>
      ) : (
        <Button className="mt-4 w-full" onClick={run} disabled={photoSource.length === 0} data-testid="photo-run">
          <WandSparkles className="size-4" /> 排成照片快閃
        </Button>
      )}
      <p className="mt-3 text-[11px] leading-relaxed text-ink-mute">再按一次會依新的設定重排，並換掉上一次配的音樂；你自己加的音訊不會被動到。運鏡只有放大、縮小，沒有左右平移。</p>
    </>
  );
}

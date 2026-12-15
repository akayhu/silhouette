import { Film, Loader2, Scissors, X } from 'lucide-react';
import { Button, useToast, useUpgrade } from '../../components/ui';
import { onlyKind, suggestThreshold, timingKey } from '../../lib/aiTools';
import { isFiller } from '../../lib/asr';
import { brollCandidates, planBroll, type BrollDensity } from '../../lib/autoBroll';
import { checkedSpans, mergedSeconds, seamPreview, type CutItem } from '../../lib/cutItems';
import { formatTime, uid } from '../../lib/format';
import { decodeAudio, detectSilence } from '../../lib/media';
import { layoutMain, rippleRemove } from '../../lib/timeline';
import { Chips, Slider } from '../Inspector';
import { ensureUnlocked } from '../locks';
import { snapshotNow } from '../snapshot';
import { useEditor } from '../store';
import { logAi, runAiJob, setCutSettings, useAiJob, useAiState } from './aiJob';

type Range = [number, number];

/** 主軌上的影片片段，附上解好的音軌；沒有聲音的略過 */
async function* videoAudio(signal: AbortSignal) {
  const { data } = useEditor.getState();
  const media = new Map(data.media.map((m) => [m.id, m]));
  for (const clip of layoutMain(data.clips)) {
    const m = media.get(clip.mediaId);
    if (m?.kind !== 'video') continue;
    const buffer = await decodeAudio(m.url).catch(() => null);
    signal.throwIfAborted();
    if (buffer) yield { clip, buffer };
  }
}

export function SmartCut({ isPro, seek, playRanges }: { isPro: boolean; seek: (t: number) => void; playRanges: (ranges: Range[]) => void }) {
  const upgrade = useUpgrade();
  const toast = useToast();
  const hasCaptions = useEditor((s) => s.data.captions.some((c) => !c.role));
  const settings = useAiState((s) => s.cutSettings);
  const found = useAiState((s) => s.found);
  const busy = useAiJob((s) => s.busy);
  // 分析之後時間軸又改過，舊的時間點不能再剪
  const stale = useEditor((s) => !!found && timingKey(s.data, { captions: found.fillerCheck }) !== found.key);

  const setChecked = (checked: Set<string>) => found && useAiState.setState({ found: { ...found, checked } });
  const fail = (message: string) => toast('分析失敗：' + message, 'error');

  const analyze = () => {
    if (!isPro) return upgrade('智能口播是專業版功能，可以自動剪掉影片中的停頓和口誤。');
    if (!ensureUnlocked('main')) return;
    useAiState.setState({ found: null });
    void runAiJob('cut', '分析音訊中…', async (signal) => {
      const { data } = useEditor.getState();
      const fillerCheck = settings.fillers && data.captions.some((c) => !c.role);
      const key = timingKey(data, { captions: fillerCheck });
      const items: CutItem[] = [];
      for await (const { clip, buffer } of videoAudio(signal)) {
        const gaps = await detectSilence(buffer, clip.in, clip.out, { thresholdDb: settings.threshold, minSilence: settings.minSilence, padding: settings.padding });
        signal.throwIfAborted();
        gaps.forEach(([a, b]) => items.push({ id: uid(), kind: 'silence', start: clip.start + (a - clip.in) / clip.speed, end: clip.start + (b - clip.in) / clip.speed }));
      }
      if (fillerCheck) data.captions.filter((c) => !c.role && isFiller(c.text)).forEach((c) => items.push({ id: uid(), kind: 'filler', start: c.start, end: c.end }));
      items.sort((x, y) => x.start - y.start);
      useAiState.setState({ found: { key, fillerCheck, items, checked: new Set(items.map((i) => i.id)) } });
    }, fail);
  };

  const suggest = () => {
    void runAiJob('cut', '估算底噪中…', async (signal) => {
      const estimates: { db: number; seconds: number }[] = [];
      for await (const { clip, buffer } of videoAudio(signal)) {
        await detectSilence(buffer, clip.in, clip.out, { minSilence: 1, padding: 0, onEstimate: (db) => estimates.push({ db, seconds: clip.out - clip.in }) });
        signal.throwIfAborted();
      }
      const db = suggestThreshold(estimates);
      if (db === null) return toast('主軌上沒有可以分析的聲音', 'info');
      setCutSettings({ threshold: db });
      toast(`依這支影片的底噪，靜音判定設成 ${db} dB`, 'success');
    }, fail);
  };

  const apply = () => {
    if (!found || stale || !ensureUnlocked('main')) return;
    const spans = checkedSpans(found.items, found.checked);
    if (!spans.length) return;
    const seconds = mergedSeconds(spans.map(([start, end]) => ({ start, end })));
    void snapshotNow('智能口播前');
    const before = useEditor.getState().data;
    useEditor.getState().commit((d) => rippleRemove(d, spans));
    logAi('智能口播', `剪掉 ${spans.length} 段`, before);
    toast(`已剪掉 ${spans.length} 段，共 ${seconds.toFixed(1)} 秒`, 'success');
    useAiState.setState({ found: null });
  };

  const silences = found?.items.filter((i) => i.kind === 'silence').length ?? 0;
  const fillers = (found?.items.length ?? 0) - silences;

  return (
    <section>
      <div className="flex items-center gap-2">
        <span className="grid size-8 place-items-center rounded-xl bg-mint-soft text-mint">
          <Scissors className="size-4" />
        </span>
        <h2 className="text-sm font-extrabold">智能口播</h2>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-ink-soft">自動找出沒在說話的空檔，一鍵剪掉。字幕和配音會跟著往前移。</p>
      <div className="mt-4 space-y-3">
        <div>
          <Slider label="靜音判定" value={settings.threshold} min={-60} max={-20} format={(v) => `${v} dB${v > -32 ? '（積極）' : v < -46 ? '（保守）' : ''}`} onChange={(threshold) => setCutSettings({ threshold })} />
          <button type="button" className="mt-1 text-[11px] font-bold text-brand hover:underline disabled:text-ink-mute" disabled={!!busy} onClick={suggest} data-testid="cut-suggest">
            依這支影片的底噪建議
          </button>
        </div>
        <Slider label="停頓超過" value={settings.minSilence} min={0.2} max={2} step={0.05} format={(v) => `${v.toFixed(2)} 秒才剪`} onChange={(minSilence) => setCutSettings({ minSilence })} />
        <Slider label="前後保留" value={settings.padding} min={0} max={0.4} step={0.02} format={(v) => `${v.toFixed(2)} 秒`} onChange={(padding) => setCutSettings({ padding })} />
        <label className={`flex items-start gap-2 text-xs ${hasCaptions ? 'text-ink' : 'text-ink-mute'}`}>
          <input type="checkbox" className="mt-0.5 accent-brand" checked={settings.fillers && hasCaptions} disabled={!hasCaptions} onChange={(e) => setCutSettings({ fillers: e.target.checked })} />
          <span>
            一併剪掉只有「嗯、啊、呃」的口誤字幕
            {!hasCaptions && <span className="block text-[11px]">需要先產生字幕</span>}
          </span>
        </label>
      </div>
      {found ? (
        <div className="mt-4 rounded-2xl bg-mint-soft/70 p-3">
          <div className="text-sm font-extrabold text-[#0d6b52]">找到 {silences} 段停頓{fillers ? `、${fillers} 段口誤` : ''}</div>
          <div className="text-xs text-ink-soft" data-testid="cut-summary">
            已勾選 {found.checked.size} 段，共可剪掉 {mergedSeconds(found.items.filter((i) => found.checked.has(i.id))).toFixed(1)} 秒
          </div>
          {stale && (
            <p className="mt-2 rounded-xl bg-surface p-2 text-xs font-semibold text-coral" role="alert" data-testid="cut-stale">
              時間軸在分析之後改過了，這些時間點已經對不上，請重新分析。
            </p>
          )}
          {found.items.length > 0 && !stale && (
            <>
              <div className="mt-2 flex flex-wrap gap-3 text-[11px] font-bold">
                <button type="button" className="text-brand hover:underline" onClick={() => setChecked(new Set(found.items.map((i) => i.id)))}>全選</button>
                <button type="button" className="text-brand hover:underline" onClick={() => setChecked(new Set())}>全不選</button>
                {silences > 0 && fillers > 0 && (
                  <>
                    <button type="button" className="text-brand hover:underline" onClick={() => setChecked(onlyKind(found.items, 'silence'))}>只勾停頓</button>
                    <button type="button" className="text-brand hover:underline" onClick={() => setChecked(onlyKind(found.items, 'filler'))}>只勾口誤</button>
                  </>
                )}
              </div>
              <ul className="mt-2 max-h-64 space-y-1.5 overflow-y-auto pr-1" aria-label="可剪掉的段落">
                {found.items.map((item) => {
                  const on = found.checked.has(item.id);
                  return (
                    <li key={item.id} data-testid="cut-item" className={`flex items-center gap-2 rounded-xl border bg-surface px-2 py-1.5 text-xs ${on ? 'border-brand/40' : 'border-line opacity-70'}`}>
                      <input
                        type="checkbox"
                        className="accent-brand"
                        aria-label={`剪掉 ${formatTime(item.start, true)} 這段`}
                        checked={on}
                        onChange={(e) => {
                          const next = new Set(found.checked);
                          e.target.checked ? next.add(item.id) : next.delete(item.id);
                          setChecked(next);
                        }}
                      />
                      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => seek(item.start)} title="移到這裡">
                        <span className="font-mono">{formatTime(item.start, true)}</span>
                        <span className="ml-1.5 text-ink-mute">{(item.end - item.start).toFixed(1)} 秒</span>
                        <span className={`ml-1.5 rounded px-1 text-[10px] font-bold ${item.kind === 'filler' ? 'bg-brand-soft text-brand' : 'bg-sunken text-ink-soft'}`}>{item.kind === 'filler' ? '口誤' : '停頓'}</span>
                      </button>
                      <button type="button" className="shrink-0 font-bold text-brand hover:underline" title="播放剪掉之前的一小段，接著跳到剪掉之後，聽聽接縫自不自然" onClick={() => playRanges(seamPreview(item, useEditor.getState().data.duration))}>
                        試聽剪後
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button variant="secondary" size="sm" onClick={() => useAiState.setState({ found: null })}>
              取消
            </Button>
            {stale ? (
              <Button size="sm" onClick={analyze} disabled={!!busy}>重新分析</Button>
            ) : (
              <Button size="sm" onClick={apply} disabled={!found.checked.size}>
                剪掉勾選的 {found.checked.size} 段
              </Button>
            )}
          </div>
        </div>
      ) : (
        <Button className="mt-4 w-full" onClick={analyze} disabled={!!busy}>
          {busy === 'cut' ? <Loader2 className="size-4 animate-spin" /> : <Scissors className="size-4" />}
          {busy === 'cut' ? '分析音訊中…' : '分析停頓'}
        </Button>
      )}
    </section>
  );
}

const DENSITIES: { id: BrollDensity; label: string }[] = [
  { id: 'few', label: '少一點' },
  { id: 'normal', label: '標準' },
  { id: 'many', label: '多一點' },
];
const LENGTHS = [2, 3, 5].map((n) => ({ id: String(n), label: `${n} 秒` }));

export function AutoBroll({ isPro, seek }: { isPro: boolean; seek: (t: number) => void }) {
  const toast = useToast();
  const upgrade = useUpgrade();
  const media = useEditor((s) => s.data.media);
  const clips = useEditor((s) => s.data.clips);
  const overlays = useEditor((s) => s.data.overlays);
  const options = useAiState((s) => s.broll);
  const candidates = brollCandidates({ media, clips, overlays });
  const placed = overlays.filter((o) => o.role === 'broll').sort((a, b) => a.start - b.start);
  const names = new Map(media.map((m) => [m.id, m.name]));

  const run = () => {
    if (!isPro) return upgrade('自動 B-roll 是專業版功能。');
    if (!ensureUnlocked('overlay')) return;
    const { data, commit } = useEditor.getState();
    const result = planBroll(data, options);
    if (!result.placed) return toast('找不到適合蓋空鏡的地方：口播要夠長、而且有說話的段落', 'info');
    logAi('自動空鏡', `${result.placed} 段`, useEditor.getState().data);
    commit(() => result.data);
    toast(`已在講話的地方蓋上 ${result.placed} 段空鏡`, 'success');
  };
  const remove = (ids: string[]) => {
    if (!ensureUnlocked('overlay')) return;
    useEditor.getState().commit((d) => ({ ...d, overlays: d.overlays.filter((o) => !ids.includes(o.id)) }));
  };

  return (
    <section>
      <div className="flex items-center gap-2">
        <span className="grid size-8 place-items-center rounded-xl bg-brand-soft text-brand">
          <Film className="size-4" />
        </span>
        <h2 className="text-sm font-extrabold">自動 B-roll</h2>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-ink-soft">
        口播講話的時候，自動把還沒用到的空鏡（其他影片、圖片）蓋在畫面上，口白不會中斷。素材檔名取成內容（例如「咖啡豆.mp4」），字幕講到「咖啡」時會優先放它。
      </p>
      <p className="mt-3 rounded-xl bg-sunken p-3 text-xs text-ink-soft">
        {candidates.length ? `可用空鏡 ${candidates.length} 個（素材庫裡還沒放上時間軸的影片與圖片）` : '素材庫裡沒有多的影片或圖片。先上傳幾段空鏡素材，不要放上時間軸。'}
      </p>
      <div className="mt-3">
        <div className="mb-1.5 text-xs font-semibold text-ink-soft">放多少</div>
        <Chips options={DENSITIES} value={options.density} onChange={(density) => useAiState.setState({ broll: { ...options, density } })} />
      </div>
      <div className="mt-3">
        <div className="mb-1.5 text-xs font-semibold text-ink-soft">每段長度</div>
        <Chips options={LENGTHS} value={String(options.len)} onChange={(len) => useAiState.setState({ broll: { ...options, len: Number(len) } })} />
      </div>
      <Button className="mt-4 w-full" onClick={run} disabled={!candidates.length && !placed.length}>
        <Film className="size-4" />
        {placed.length ? '重新安排空鏡' : '自動蓋上空鏡'}
      </Button>
      {placed.length > 0 && (
        <>
          <ul className="mt-3 max-h-64 space-y-1.5 overflow-y-auto pr-1" aria-label="自動加的空鏡">
            {placed.map((o) => (
              <li key={o.id} data-testid="broll-item" className="flex items-center gap-2 rounded-xl border border-line bg-surface px-2 py-1.5 text-xs">
                <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={() => seek(o.start + 0.05)} title="移到這裡">
                  <span className="font-mono">{formatTime(o.start, true)}</span>
                  <span className="truncate text-ink-soft">{names.get(o.mediaId) ?? '素材'}</span>
                </button>
                <button type="button" className="grid size-5 shrink-0 place-items-center rounded text-ink-mute hover:bg-sunken hover:text-ink" aria-label={`移除 ${formatTime(o.start, true)} 的空鏡`} onClick={() => remove([o.id])}>
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
          <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={() => remove(placed.map((o) => o.id))}>
            移除自動加的 {placed.length} 段空鏡
          </Button>
        </>
      )}
    </section>
  );
}

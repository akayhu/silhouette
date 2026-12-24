import { useEffect, useState, useMemo } from 'react';
import { formatTime } from '../../lib/format';
import { mergeRules, readGlobalRules } from '../../lib/captionDict';
import { Captions, Clapperboard, FileText, Languages, Loader2, Sparkles, Upload, X } from 'lucide-react';
import { TRANSLATE_TARGETS, translateTexts, type TranslateTarget } from '../../lib/translate';
import { useAuth } from '../../lib/auth';
import { ASR_MODELS, getConverter } from '../../lib/asr';
import { ASR_LANGS, fuzzyFix, parseLang, type AsrLang } from '../../lib/captionExtra';
import type { Caption } from '../../lib/types';
import { captionWords, formatCaptionTime, parseEditTime, replaceCaptionsInRanges } from '../../lib/captions';
import { alignScript } from '../../lib/scriptAlign';
import { layoutMain } from '../../lib/timeline';
import { correctCaptions, cutKey, isStaleTranslation, replacedCount, timingKey } from '../../lib/aiTools';
import { importScript } from '../../lib/dubbing';
import { mergedSeconds, seamPreview } from '../../lib/cutItems';
import { transcribeTimeline, type TimeRange } from '../../lib/subtitles';
import { planAutoEffects, type AutoEffectOptions, type AutoEffectRun, type Intensity } from '../../lib/autoEffects';
import { Button, notify, ProBadge, useToast, useUpgrade } from '../../components/ui';
import { Chips } from '../Inspector';
import { useEditor } from '../store';
import { snapshotNow } from '../snapshot';
import { ensureUnlocked } from '../locks';
import { suggestCuts } from '../../lib/cutSuggestions';
import { PanelNav, panelContentClass, PanelShell } from '../PanelNav';
import { AutoBroll, SmartCut } from './AICutPanels';
import { cancelAiJob, logAi, openAiProject, runAiJob, setScript, useAiJob, useAiState } from './aiJob';
import { describeEstimate, EFFECT_PARTS, fitScale, groupForTranslation, isLongTranslation, setTranslation, spreadTranslation, suspiciousCaptions, switchTranslation, translationLangs, withoutParts, type EffectPart } from '../../lib/aiExtra';
import { cachedPieces } from '../../lib/subtitles';

type Range = [number, number];

type Section = 'effects' | 'captions' | 'script' | 'bilingual' | 'cut' | 'broll';
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'effects', label: '剪輯' },
  { id: 'captions', label: '字幕' },
  { id: 'script', label: '講稿' },
  { id: 'bilingual', label: '雙語' },
  { id: 'cut', label: '口播' },
  { id: 'broll', label: '空鏡' },
];

/** 最近套用的 AI 工作：可以把專案還原到套用之前（只在這次開啟期間保留） */
function ActivityLog() {
  const log = useAiState((s) => s.log);
  const toast = useToast();
  if (!log.length) return null;
  return (
    <section className="mt-6 border-t border-line pt-4" data-testid="ai-log">
      <h2 className="text-sm font-extrabold">最近的 AI 工作</h2>
      <ul className="mt-2 space-y-1.5">
        {log.map((e) => (
          <li key={e.id} className="flex items-center gap-2 rounded-xl bg-sunken px-2.5 py-1.5 text-xs">
            <span className="min-w-0 flex-1"><span className="font-bold">{e.label}</span><span className="ml-1.5 text-ink-mute">{e.detail} · {new Date(e.at).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}</span></span>
            <button type="button" data-testid="ai-log-undo" className="shrink-0 font-bold text-brand hover:underline" onClick={() => { if (!window.confirm(`還原到「${e.label}」之前？這之後的修改也會一起回到那時候（可以按 ⌘Z 復原）。`)) return; useEditor.getState().commit(() => e.before); toast('已還原', 'success'); }}>還原到這之前</button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-ink-mute">只保留最近 8 筆，重新整理頁面就清掉。</p>
    </section>
  );
}

export function AIPanel({ onOpenTranscript, seek, playRanges }: { onOpenTranscript: () => void; seek: (t: number) => void; playRanges: (ranges: Range[]) => void }) {
  const [section, setSection] = useState<Section>('effects');
  const { user } = useAuth();
  const upgrade = useUpgrade();
  const isPro = user?.plan === 'pro';
  const projectId = useEditor((s) => s.projectId);
  useEffect(() => openAiProject(projectId), [projectId]);
  const job = useAiJob();
  return (
    <PanelShell>
      <PanelNav sections={SECTIONS} value={section} onChange={setSection} />
      <div className={panelContentClass}>
      {job.busy && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl border border-brand/25 bg-brand-soft/60 p-3 text-xs" role="status" data-testid="ai-job">
          <Loader2 className="size-4 shrink-0 animate-spin text-brand" />
          <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setSection(job.busy!)}>
            <span className="font-bold">{SECTIONS.find((x) => x.id === job.busy)?.label}</span>
            <span className="ml-1.5 text-ink-soft">{job.status}</span>
          </button>
          <button type="button" className="shrink-0 font-bold text-brand hover:underline" onClick={cancelAiJob}>取消</button>
        </div>
      )}
      {!isPro && (
        <button onClick={() => upgrade('AI 工具是專業版功能。')} className="mb-4 w-full rounded-2xl border border-brand/25 bg-brand-soft/60 p-4 text-left">
          <ProBadge />
          <div className="mt-2 text-sm font-extrabold">升級解鎖 AI 工具</div>
          <div className="mt-0.5 text-xs text-ink-soft">自動字幕、智能口播不限次數</div>
        </button>
      )}
      {section === 'effects' && <AutoEffects isPro={isPro} seek={seek} playRanges={playRanges} />}
      {section === 'captions' && <AutoCaptions isPro={isPro} seek={seek} playRanges={playRanges} />}
      {section === 'script' && <ScriptSync isPro={isPro} seek={seek} />}
      {section === 'bilingual' && <Bilingual isPro={isPro} seek={seek} />}
      {section === 'cut' && (
        <>
          <SmartCut isPro={isPro} seek={seek} playRanges={playRanges} />
          <RetakeHint onOpen={onOpenTranscript} />
        </>
      )}
      {section === 'broll' && <AutoBroll isPro={isPro} seek={seek} />}
      <ActivityLog />
      </div>
    </PanelShell>
  );
}

const INTENSITIES: { id: Intensity; label: string }[] = [
  { id: 'light', label: '輕微' },
  { id: 'normal', label: '標準' },
  { id: 'strong', label: '強烈' },
];
const PARTS: { key: keyof Omit<AutoEffectOptions, 'intensity'>; label: string; hint: string }[] = [
  { key: 'cut', label: '剪掉空拍', hint: '剪掉沒有人說話的段落和「嗯、啊」' },
  { key: 'subtitles', label: '自動上字幕', hint: '辨識語音，產生繁體中文字幕' },
  { key: 'motion', label: '放大縮小運鏡', hint: '重點時刻特寫推近，其他段落慢慢放大或縮小' },
  { key: 'transitions', label: '轉場', hint: '換場景的地方依氣氛挑轉場' },
  { key: 'captions', label: '字幕動畫', hint: '驚嘆句彈出、問句上滑、其他淡入' },
  { key: 'stickers', label: '貼紙特效', hint: '依字幕關鍵字加上表情或標籤貼紙' },
];

/** 重講段落的偵測結果列在「文字剪輯」，這裡給個入口和目前找到幾處 */
function RetakeHint({ onOpen }: { onOpen: () => void }) {
  const captions = useEditor((s) => s.data.captions);
  const speech = useMemo(() => captions.filter((c) => !c.role).sort((a, b) => a.start - b.start), [captions]);
  const count = useMemo(() => suggestCuts(speech).length, [speech]);
  return (
    <section className="mt-6 border-t border-line pt-5">
      <h2 className="text-sm font-extrabold">找重講段落</h2>
      <p className="mt-2 text-xs leading-relaxed text-ink-soft">
        列出可能重講的句子和「再一次」這類指導語，試聽確認後再剪。
        {!speech.length ? '先產生字幕才找得到。' : count ? `目前找到 ${count} 處。` : '目前沒有找到。'}
      </p>
      <Button variant="secondary" size="sm" className="mt-3 w-full" onClick={onOpen}>
        到「文字剪輯」查看
      </Button>
    </section>
  );
}

const PART_LABELS: [EffectPart, string][] = [['motion', '運鏡'], ['transitions', '轉場'], ['captions', '字幕動畫'], ['stickers', '貼紙']];

/** AI 自動剪輯：依聲音起伏、字幕內容、場景切換，一次加上運鏡、轉場、字幕動畫和貼紙 */
function AutoEffects({ isPro, seek, playRanges }: { isPro: boolean; seek: (t: number) => void; playRanges: (ranges: Range[]) => void }) {
  const upgrade = useUpgrade();
  const toast = useToast();
  const hasClips = useEditor((s) => s.data.clips.length > 0);
  const captionCount = useEditor((s) => s.data.captions.length);
  const saved = useAiState((s) => s.effectOpts);
  // 已經有字幕時預設不重新產生，避免蓋掉手動修改過的字幕
  const [initial] = useState<AutoEffectOptions>(() => ({
    intensity: 'normal',
    cut: true,
    subtitles: useEditor.getState().data.captions.length === 0,
    motion: true,
    transitions: true,
    captions: true,
    stickers: true,
  }));
  const opts = saved ?? initial;
  const setOpts = (next: AutoEffectOptions) => useAiState.setState({ effectOpts: next, effectPlan: null });
  const plan = useAiState((s) => s.effectPlan);
  const busy = useAiJob((s) => s.busy);
  const stale = useEditor((s) => !!plan && s.data !== plan.base);
  const fail = (message: string) => toast('分析失敗：' + message, 'error');

  const analyze = () => {
    if (!isPro) return upgrade('AI 自動剪輯是專業版功能，會依影片內容自動加上運鏡、轉場和動畫。');
    const base = useEditor.getState().data;
    if (!base.clips.length) return toast('主軌上還沒有影片', 'error');
    useAiState.setState({ effectPlan: null });
    void runAiJob('effects', '分析影片內容', async (signal, status) => {
      const cache: NonNullable<AutoEffectRun['cache']> = new Map();
      const result = await planAutoEffects(base, opts, status, { signal, cache });
      signal.throwIfAborted();
      const c = result.counts;
      if (!c.cuts && !c.subtitles && !c.punch && !c.shake && !c.zoom && !c.transitions && !c.captions && !c.stickers) toast('沒有找到適合加特效的地方，可以試試「強烈」', 'info');
      else useAiState.setState({ effectPlan: { base, opts, result, cache, skip: new Set(), off: new Set() } });
    }, fail);
  };

  const apply = () => {
    if (!plan) return;
    // 分析之後專案改過了：用目前的內容重新安排（已辨識過的影片有快取，不會再辨識一次）
    const current = useEditor.getState().data;
    const moved = current !== plan.base;
    void runAiJob('effects', moved ? '依目前的內容重新安排' : '套用中', async (signal, status) => {
      const useOpts = withoutParts(plan.opts, plan.off);
      const result = plan.skip.size || plan.off.size || moved ? await planAutoEffects(current, useOpts, status, { signal, cache: plan.cache, keep: plan.skip }) : plan.result;
      signal.throwIfAborted();
      if (useEditor.getState().data !== current) {
        useAiState.setState({ effectPlan: null });
        return toast('專案剛剛又有變動，請再按一次', 'info');
      }
      void snapshotNow('AI 自動剪輯前');
      useEditor.getState().commit(() => result.data);
      logAi('AI 自動剪輯', moved ? '專案改過，已重新安排' : '已套用', current);
      useAiState.setState({ effectPlan: null });
      toast('已套用 AI 自動剪輯，不滿意可以按 ⌘Z 復原', 'success');
    }, (message) => toast('套用失敗：' + message, 'error'));
  };

  /** 取消或加回某一類特效：用剛剛的辨識結果重排，不用重新分析 */
  const togglePart = (part: EffectPart) => {
    if (!plan) return;
    const off = new Set(plan.off);
    off.has(part) ? off.delete(part) : off.add(part);
    void runAiJob('effects', '重新安排', async (signal, status) => {
      const result = await planAutoEffects(plan.base, withoutParts(plan.opts, off), status, { signal, cache: plan.cache, keep: plan.skip });
      signal.throwIfAborted();
      useAiState.setState({ effectPlan: { ...plan, result, off } });
    }, fail);
  };

  const cuts = plan?.result.cuts ?? [];
  const chosen = cuts.filter((cut) => !plan!.skip.has(cutKey(cut)));
  const toggle = (cut: Range) => {
    const skip = new Set(plan!.skip);
    const key = cutKey(cut);
    skip.has(key) ? skip.delete(key) : skip.add(key);
    useAiState.setState({ effectPlan: { ...plan!, skip } });
  };

  const c = plan?.result.counts;
  const lines = c
    ? [
        cuts.length > 0 && `剪掉 ${chosen.length} 段空拍，共 ${mergedSeconds(chosen.map(([start, end]) => ({ start, end }))).toFixed(1)} 秒`,
        c.subtitles > 0 && `${c.subtitles} 句自動字幕`,
        c.punch + c.shake > 0 && `${c.punch + c.shake} 個重點特寫${c.shake ? `（含 ${c.shake} 個震動）` : ''}`,
        c.zoom > 0 && `${c.zoom} 段放大縮小運鏡`,
        c.transitions > 0 && `${c.transitions} 個轉場`,
        c.captions > 0 && `${c.captions} 句字幕動畫`,
        c.stickers > 0 && `${c.stickers} 個貼紙`,
      ].filter(Boolean)
    : [];

  return (
    <section>
      <div className="flex items-center gap-2">
        <span className="grid size-8 place-items-center rounded-xl bg-brand-soft text-brand">
          <Clapperboard className="size-4" />
        </span>
        <h2 className="text-sm font-extrabold">AI 自動剪輯</h2>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-ink-soft">一鍵完成剪輯：剪掉空拍、自動上字幕，再依內容加上特效。聲音激動或字幕有驚嘆的地方特寫推近，換場景加轉場，字幕和貼紙配上動畫。</p>

      <div className="mt-3">
        <div className="mb-1.5 text-xs font-semibold text-ink-soft">特效強度</div>
        <Chips options={INTENSITIES} value={opts.intensity} onChange={(intensity) => setOpts({ ...opts, intensity })} />
      </div>
      <div className="mt-3 space-y-2">
        {PARTS.map((p) => (
          <label key={p.key} className="flex items-start gap-2 text-xs">
            <input type="checkbox" className="mt-0.5 accent-brand" checked={opts[p.key]} onChange={(e) => setOpts({ ...opts, [p.key]: e.target.checked })} />
            <span>
              <span className="font-semibold">{p.label}</span>
              <span className="block text-[11px] text-ink-mute">
                {p.key === 'subtitles' && captionCount > 0 ? `會取代目前的 ${captionCount} 句字幕` : p.hint}
              </span>
            </span>
          </label>
        ))}
      </div>

      {plan ? (
        <div className="mt-4 rounded-2xl bg-brand-soft/60 p-3">
          <div className="text-sm font-extrabold text-brand">分析完成，準備加上：</div>
          <ul className="mt-1.5 space-y-0.5 text-xs text-ink-soft">
            {lines.map((l) => (
              <li key={l as string}>・{l}</li>
            ))}
          </ul>
          {cuts.length > 0 && !stale && (
            <ul className="mt-2 max-h-56 space-y-1.5 overflow-y-auto pr-1" aria-label="要剪掉的空拍">
              {cuts.map((cut) => {
                const on = !plan.skip.has(cutKey(cut));
                return (
                  <li key={cutKey(cut)} data-testid="effect-cut" className={`flex items-center gap-2 rounded-xl border bg-surface px-2 py-1.5 text-xs ${on ? 'border-brand/40' : 'border-line opacity-70'}`}>
                    <input type="checkbox" className="accent-brand" checked={on} aria-label={`剪掉 ${formatTime(cut[0], true)} 這段`} onChange={() => toggle(cut)} />
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => seek(cut[0])} title="移到這裡">
                      <span className="font-mono">{formatTime(cut[0], true)}</span>
                      <span className="ml-1.5 text-ink-mute">{(cut[1] - cut[0]).toFixed(1)} 秒</span>
                    </button>
                    <button type="button" className="shrink-0 font-bold text-brand hover:underline" onClick={() => playRanges(seamPreview({ start: cut[0], end: cut[1] }, useEditor.getState().data.duration))}>
                      試聽剪後
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {PART_LABELS.some(([k]) => plan.opts[k]) && !stale && (
            <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs" data-testid="effect-parts">
              {PART_LABELS.filter(([k]) => plan.opts[k]).map(([k, label]) => (
                <label key={k} className="flex items-center gap-1.5">
                  <input type="checkbox" className="accent-brand" data-testid={`part-${k}`} checked={!plan.off.has(k)} disabled={!!busy} onChange={() => togglePart(k)} />
                  {label}
                </label>
              ))}
            </div>
          )}
          {stale && <p className="mt-2 text-xs font-semibold text-coral" role="alert">專案在分析之後改過了，按「套用」會用目前的內容重新安排（已辨識的不用再等）。</p>}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button variant="secondary" size="sm" onClick={() => useAiState.setState({ effectPlan: null })}>
              取消
            </Button>
            <Button size="sm" onClick={apply} disabled={!!busy}>
              套用
            </Button>
          </div>
        </div>
      ) : (
        <Button className="mt-4 w-full" onClick={analyze} disabled={!!busy || !hasClips}>
          {busy === 'effects' ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
          {busy === 'effects' ? '分析中…' : hasClips ? '分析影片並加上特效' : '先把影片加到主軌'}
        </Button>
      )}
      <p className="mt-2 text-[11px] text-ink-mute">已經手動設定過的動態效果和轉場不會被改掉。</p>
    </section>
  );
}

/** 辨識模型的選擇記在這台電腦，下次開啟不用再選 */
function useAsrModel(): [string, (v: string) => void] {
  const [model, set] = useState<string>(() => { try { const v = localStorage.getItem('silhouette.asrModel'); return ASR_MODELS.some((m) => m.id === v) ? v! : ASR_MODELS[0].id; } catch { return ASR_MODELS[0].id; } });
  return [model, (v) => { set(v); try { localStorage.setItem('silhouette.asrModel', v); } catch { /* 只留在這次 */ } }];
}

/** 這個模型的檔案是不是已經在瀏覽器快取裡（查不到就回傳 null） */
async function modelDownloaded(id: string): Promise<boolean | null> {
  try {
    for (const name of await caches.keys()) {
      const keys = await (await caches.open(name)).keys();
      if (keys.some((r) => r.url.includes(id) && r.url.includes('.onnx'))) return true;
    }
    return false;
  } catch { return null; }
}

type Scope = 'all' | 'selected' | 'range';
const SCOPES: { id: Scope; label: string }[] = [
  { id: 'all', label: '整條主軌' },
  { id: 'selected', label: '選取的項目' },
  { id: 'range', label: '指定時間' },
];
const timeField = 'w-full min-w-0 rounded-lg border border-line bg-surface px-2 py-1.5 text-xs tabular-nums outline-none focus:border-brand';
const shortTime = (t: number) => formatCaptionTime(t).slice(3);

/** 時間軸上選取的片段與字幕所涵蓋的時間範圍（合併重疊） */
function selectedRanges(): TimeRange[] {
  const { data, selected } = useEditor.getState();
  const placed = layoutMain(data.clips);
  const ranges: TimeRange[] = [];
  for (const item of selected) {
    if (item.type === 'clip') {
      const c = placed.find((p) => p.id === item.id);
      if (c) ranges.push([c.start, c.end]);
    } else if (item.type === 'caption') {
      const c = data.captions.find((x) => x.id === item.id);
      if (c) ranges.push([c.start, c.end]);
    }
  }
  return merged(ranges);
}

/** 把辨識好的字幕寫進時間軸（取代範圍內原有的一般字幕，取代前存一個版本） */
function applyCaptions(list: Caption[], ranges: TimeRange[] | undefined, note: string) {
  const { data: current, commit } = useEditor.getState();
  if (replacedCount(current.captions, ranges)) void snapshotNow('重新辨識字幕前');
  commit((d) => ({ ...d, captions: replaceCaptionsInRanges(d.captions, list, ranges) }));
  logAi('自動字幕', `${list.length} 句`, current);
  const where = ranges ? `（${ranges.map(([a, b]) => `${shortTime(a)}–${shortTime(b)}`).join('、')}）` : '';
  notify(`已產生 ${list.length} 句字幕${where}${note}`, 'success');
}

const confirmReplace = (count: number) => !count || window.confirm(`會取代目前的 ${count} 句字幕（改過的內容也會蓋掉，套用前自動存一個版本）。要繼續嗎？`);

function AutoCaptions({ isPro, seek, playRanges }: { isPro: boolean; seek: (t: number) => void; playRanges: (ranges: Range[]) => void }) {
  const upgrade = useUpgrade();
  const toast = useToast();
  const [model, setModel] = useAsrModel();
  const [downloaded, setDownloaded] = useState<boolean | null>(null);
  useEffect(() => { let on = true; void modelDownloaded(model).then((v) => on && setDownloaded(v)); return () => { on = false; }; }, [model]);
  const flag = (k: string, d: boolean) => { try { const v = localStorage.getItem(k); return v === null ? d : v === '1'; } catch { return d; } };
  const [lang, setLangState] = useState<AsrLang>(() => { try { return parseLang(localStorage.getItem('silhouette.asrLang')); } catch { return 'chinese'; } });
  const [denoise, setDenoiseState] = useState(() => flag('silhouette.asrDenoise', false));
  const [fuzzy, setFuzzyState] = useState(() => flag('silhouette.asrFuzzy', false));
  const [previewFirst, setPreviewFirstState] = useState(() => flag('silhouette.asrPreview', true));
  const keep = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* 只留在這次 */ } };
  const setLang = (v: AsrLang) => (setLangState(v), keep('silhouette.asrLang', v));
  const setDenoise = (v: boolean) => (setDenoiseState(v), keep('silhouette.asrDenoise', v ? '1' : '0'));
  const setFuzzy = (v: boolean) => (setFuzzyState(v), keep('silhouette.asrFuzzy', v ? '1' : '0'));
  const setPreviewFirst = (v: boolean) => (setPreviewFirstState(v), keep('silhouette.asrPreview', v ? '1' : '0'));
  const preview = useAiState((s) => s.captionPreview);
  const busy = useAiJob((s) => s.busy);
  const [scope, setScope] = useState<Scope>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const pickedCount = useEditor((s) => s.selected.filter((i) => i.type === 'clip' || i.type === 'caption').length);
  const duration = useEditor((s) => s.data.duration);

  const rangeOf = (): TimeRange[] | null => {
    if (scope === 'selected') {
      const r = selectedRanges();
      if (!r.length) {
        toast('先在時間軸點選要重新辨識的影片片段或字幕', 'error');
        return null;
      }
      return r;
    }
    let a = NaN;
    let b = NaN;
    try {
      a = parseEditTime(from || '0');
      b = parseEditTime(to || String(duration));
    } catch {
      /* 格式錯誤，下面統一提示 */
    }
    if (!Number.isFinite(a) || !Number.isFinite(b) || b - a < 0.3) {
      toast('請輸入有效的時間，例如 00:12.500 或 12.5（秒），結束要比開始晚', 'error');
      return null;
    }
    return [[Math.max(0, a), Math.min(duration, b)]];
  };

  let scopeSeconds = duration;
  if (scope === 'selected') scopeSeconds = selectedRanges().reduce((n, [a, b]) => n + b - a, 0);
  else if (scope === 'range') { try { scopeSeconds = parseEditTime(to || String(duration)) - parseEditTime(from || '0'); } catch { scopeSeconds = 0; } }
  const suspects = useMemo(() => new Map((preview ? suspiciousCaptions(preview.out) : []).map((s) => [s.id, s.reason])), [preview]);

  const run = () => {
    if (!isPro) return upgrade('AI 自動字幕是專業版功能，升級後可以自動聽寫影片並產生字幕。');
    if (!ensureUnlocked('caption')) return;
    const { data } = useEditor.getState();
    if (!data.clips.length) return toast('主軌上還沒有影片', 'error');
    let ranges: TimeRange[] | undefined;
    if (scope !== 'all') {
      const r = rangeOf();
      if (!r) return;
      ranges = r;
    }
    if (!confirmReplace(replacedCount(data.captions, ranges))) return;
    const key = timingKey(data);
    void runAiJob('captions', '準備辨識', async (signal, status) => {
      const out = await transcribeTimeline(data, model, status, ranges, signal, { language: lang, denoise });
      signal.throwIfAborted();
      // 辨識期間剪過影片，時間會整個錯位，不套用
      if (timingKey(useEditor.getState().data) !== key) return toast('辨識期間時間軸改過了，字幕時間會對不上，沒有套用。請再按一次。', 'error');
      if (!ensureUnlocked('caption')) return;
      if (!out.length) return toast('沒有辨識到語音', 'info');
      const { data: current } = useEditor.getState();
      const fixed = correctCaptions(out, current.captionDictionary);
      let list = fixed.captions;
      let near = 0;
      if (fuzzy && (current.captionDictionary?.length || readGlobalRules().length)) {
        const terms = mergeRules(current.captionDictionary, readGlobalRules()).filter((r) => !r.off).map((r) => r.to);
        list = list.map((c) => {
          const r = fuzzyFix(c.text, terms);
          near += r.changed;
          return r.changed ? { ...c, text: r.text } : c;
        });
      }
      const note = `${fixed.changed ? `，其中 ${fixed.changed} 句依專案字典校正` : ''}${near ? `，${near} 處近似字也校正了` : ''}`;
      if (previewFirst) {
        useAiState.setState({ captionPreview: { key, out: list, ranges, picked: new Set(list.map((c) => c.id)), note } });
        return toast(`辨識到 ${list.length} 句，下方勾選要保留的再按「套用」`, 'success');
      }
      applyCaptions(list, ranges, note);
    }, (message) => toast('自動字幕失敗：' + message + (cachedPieces() ? `。已辨識完的 ${cachedPieces()} 段有保留，再按一次會從中斷的地方繼續` : ''), 'error'));
  };

  return (
    <section>
      <div className="flex items-center gap-2">
        <span className="grid size-8 place-items-center rounded-xl bg-coral-soft text-coral">
          <Captions className="size-4" />
        </span>
        <h2 className="text-sm font-extrabold">AI 自動字幕</h2>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-ink-soft">聽寫主軌影片的語音，自動產生繁體中文字幕，完成後可以逐句修改。只想重做某一段時，選「選取的項目」或「指定時間」，其他已經修好的字幕不會被動到。</p>
      <div className="mt-3">
        <div className="mb-1.5 text-xs font-semibold text-ink-soft">辨識範圍</div>
        <Chips options={SCOPES} value={scope} onChange={setScope} />
        {scope === 'selected' && (
          <p className="mt-2 text-[11px] text-ink-mute">
            {pickedCount ? `已選取 ${pickedCount} 個片段或字幕，只重新辨識這些時間。` : '在時間軸點選影片片段或字幕（按住 Shift 可多選）。'}
          </p>
        )}
        {scope === 'range' && (
          <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
            <TimeInput label="開始時間" value={from} placeholder="00:00.0" onChange={setFrom} />
            <span className="text-xs text-ink-mute">到</span>
            <TimeInput label="結束時間" value={to} placeholder={shortTime(duration)} onChange={setTo} />
          </div>
        )}
      </div>
      <div className="mt-3">
        <div className="mb-1.5 text-xs font-semibold text-ink-soft">辨識模型</div>
        <Chips options={ASR_MODELS.map((m) => ({ id: m.id, label: m.label }))} value={model} onChange={setModel} />
        <p className="mt-1.5 text-[11px] text-ink-mute" data-testid="asr-estimate">{describeEstimate(scopeSeconds || duration, model, downloaded)}</p>
      </div>
      <div className="mt-3" data-testid="asr-lang">
        <div className="mb-1.5 text-xs font-semibold text-ink-soft">影片的語言</div>
        <Chips options={ASR_LANGS.map((l) => ({ id: l.id, label: l.label }))} value={lang} onChange={setLang} />
        {lang !== 'chinese' && <p className="mt-1 text-[11px] text-ink-mute">{lang === 'auto' ? '讓模型自己判斷語言，混著講的影片可能判錯，建議直接指定。' : '外語字幕不做簡轉繁；斷句長度依語言調整。'}</p>}
      </div>
      <div className="mt-3 grid gap-1.5 text-xs font-semibold text-ink-soft">
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand" data-testid="asr-denoise" checked={denoise} onChange={(e) => setDenoise(e.target.checked)} /> 辨識前先降噪（背景雜音、音樂大時比較準）</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand" data-testid="asr-fuzzy" checked={fuzzy} onChange={(e) => setFuzzy(e.target.checked)} /> 字典的詞也校正「只差一個字」的近似寫法</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand" data-testid="asr-preview" checked={previewFirst} onChange={(e) => setPreviewFirst(e.target.checked)} /> 先預覽，勾選要保留的再套用</label>
      </div>
      <Button className="mt-4 w-full" onClick={run} disabled={!!busy}>
        {busy === 'captions' ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        {busy === 'captions' ? '辨識中…' : scope === 'all' ? '開始產生字幕' : '重新辨識這個範圍'}
      </Button>
      <p className="mt-2 text-[11px] text-ink-mute">{scope === 'all' ? '會取代目前的一般字幕，花字保留。' : '只取代這個範圍內的字幕。'}取代前會自動存一個版本，專案字典會自動套用。語音辨識在你的瀏覽器裡執行，影片不會傳到外部服務。</p>
      {preview && (
        <div className="mt-3 rounded-2xl border border-brand/30 bg-brand-soft/30 p-3" data-testid="caption-preview">
          <div className="flex items-center justify-between text-xs font-extrabold">
            <span>辨識結果（已勾 {preview.picked.size}／{preview.out.length} 句{suspects.size ? `，${suspects.size} 句可疑` : ''}）</span>
            <button type="button" className="text-[11px] font-bold text-brand" onClick={() => useAiState.setState({ captionPreview: { ...preview, picked: new Set(preview.picked.size === preview.out.length ? [] : preview.out.map((c) => c.id)) } })}>{preview.picked.size === preview.out.length ? '全不選' : '全選'}</button>
          </div>
          <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto pr-1">
            {preview.out.map((c) => (
              <li key={c.id} data-testid="preview-line" className={`flex items-start gap-2 text-xs ${suspects.has(c.id) ? 'rounded bg-coral-soft/50 px-1' : ''}`} title={suspects.get(c.id)}>
                <input type="checkbox" className="mt-0.5 accent-brand" aria-label={`保留 ${shortTime(c.start)} 這句`} checked={preview.picked.has(c.id)} onChange={(e) => { const picked = new Set(preview.picked); if (e.target.checked) picked.add(c.id); else picked.delete(c.id); useAiState.setState({ captionPreview: { ...preview, picked } }); }} />
                <button type="button" className="shrink-0 tabular-nums text-ink-mute hover:text-brand" onClick={() => seek(c.start)}>{shortTime(c.start)}</button>
                <span className="min-w-0 flex-1 break-words">{c.text}{suspects.has(c.id) && <span className="ml-1 text-[10px] font-bold text-coral">可疑：{suspects.get(c.id)}</span>}</span>
                <button type="button" className="shrink-0 font-bold text-brand hover:underline" onClick={() => playRanges([[c.start, c.end]])}>聽</button>
              </li>
            ))}
          </ul>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button size="sm" data-testid="caption-preview-apply" disabled={!preview.picked.size} onClick={() => {
              if (timingKey(useEditor.getState().data) !== preview.key) { useAiState.setState({ captionPreview: null }); return toast('預覽之後時間軸改過了，字幕時間會對不上，沒有套用。請再辨識一次。', 'error'); }
              if (!ensureUnlocked('caption')) return;
              const list = preview.out.filter((c) => preview.picked.has(c.id));
              if (!confirmReplace(replacedCount(useEditor.getState().data.captions, preview.ranges))) return;
              applyCaptions(list, preview.ranges, preview.note);
              useAiState.setState({ captionPreview: null });
            }}>套用已勾的</Button>
            <Button size="sm" variant="secondary" data-testid="caption-preview-drop" onClick={() => useAiState.setState({ captionPreview: null })}>捨棄</Button>
          </div>
        </div>
      )}
    </section>
  );
}


/** 時間輸入框：可打「1:23.5」或秒數，旁邊的按鈕帶入播放頭位置 */
function TimeInput({ label, value, placeholder, onChange }: { label: string; value: string; placeholder: string; onChange: (v: string) => void }) {
  return (
    <div className="flex min-w-0 items-center gap-1">
      <input aria-label={label} className={timeField} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      <button
        className="shrink-0 rounded-lg px-1.5 py-1 text-[11px] font-bold text-brand hover:bg-brand-soft"
        title="帶入播放頭位置"
        onClick={() => onChange(shortTime(useEditor.getState().time))}
      >
        播放頭
      </button>
    </div>
  );
}

/** 雙語字幕：把一般字幕翻成英文，顯示在原文下一行 */
function Bilingual({ isPro, seek }: { isPro: boolean; seek: (t: number) => void }) {
  const upgrade = useUpgrade();
  const toast = useToast();
  const [target, setTarget] = useState<TranslateTarget>('en');
  const [onlyMissing, setOnlyMissing] = useState(true);
  const busy = useAiJob((s) => s.busy);
  const captions = useEditor((s) => s.data.captions);
  const spoken = captions.filter((c) => !c.role && c.text.trim());
  const lines = spoken.length;
  const translated = spoken.filter((c) => c.translation?.trim()).length;
  const stale = spoken.filter(isStaleTranslation);
  /** 這句已經有這個語言、而且原文沒改過的翻譯（顯示中的或收起來的）；舊專案沒記語言的翻譯當成已經有 */
  const hasLang = (c: Caption, lang: string) =>
    (c.translationLang === lang && c.translationOf === c.text) ||
    (c.translationStash?.[lang]?.of === c.text) ||
    (c.translationLang === undefined && !!c.translation?.trim() && !isStaleTranslation(c));
  const missing = (c: Caption) => !c.role && !!c.text.trim() && !hasLang(c, target);
  const count = onlyMissing ? spoken.filter(missing).length : lines;
  const langs = translationLangs(spoken);
  const others = TRANSLATE_TARGETS.filter((t) => t.id !== target && langs.has(t.id));
  const shown = spoken.find((c) => c.translation?.trim())?.translationLang;
  const long = spoken.filter(isLongTranslation);
  const [context, setContext] = useState(true);

  const run = (pick: (c: Caption) => boolean) => {
    if (!isPro) return upgrade('雙語字幕是專業版功能。');
    if (!ensureUnlocked('caption')) return;
    const todo = useEditor.getState().data.captions.filter((c) => !c.role && c.text.trim() && pick(c));
    if (!todo.length) return toast(lines ? '每一句都已經有翻譯了' : '還沒有字幕，先產生或輸入字幕', 'info');
    // 太短的句子併進前一句一起翻，翻得比較完整
    const groups = context ? groupForTranslation(todo) : todo.map((c) => ({ ids: [c.id], text: c.text.replace(/\n/g, ' ') }));
    void runAiJob('bilingual', '準備翻譯', async (signal, status) => {
      const out = await translateTexts(
        groups.map((g) => g.text),
        target,
        (p) => status(p.phase === 'download' ? `下載翻譯模型 ${Math.round(p.progress)}%（只有第一次）` : `翻譯中 ${Math.round(p.progress)}%`),
        signal,
      );
      signal.throwIfAborted();
      if (!ensureUnlocked('caption')) return;
      const text = new Map(todo.map((c) => [c.id, c.text]));
      const result = new Map<string, string>();
      groups.forEach((g, i) => spreadTranslation(g, out[i] ?? '').forEach((v, id) => result.set(id, v)));
      let done = 0;
      const before = useEditor.getState().data;
      // 翻譯期間字幕被改過的話，只更新文字沒變的句子
      useEditor.getState().commit((d) => ({
        ...d,
        captions: d.captions.map((c) => {
          if (!result.has(c.id) || text.get(c.id) !== c.text) return c;
          done++;
          return setTranslation(c, target, result.get(c.id)!);
        }),
      }));
      logAi('雙語字幕', `翻成${TRANSLATE_TARGETS.find((t) => t.id === target)?.label ?? target} ${done} 句`, before);
      toast(`已翻譯 ${done} 句，可以在「字幕」分頁逐句修改`, 'success');
    }, (message) => toast('翻譯失敗：' + message, 'error'));
  };

  const keep = () => {
    if (!ensureUnlocked('caption')) return;
    useEditor.getState().commit((d) => ({ ...d, captions: d.captions.map((c) => (isStaleTranslation(c) ? { ...c, translationOf: c.text } : c)) }));
  };

  const remove = () => {
    if (!ensureUnlocked('caption')) return;
    useEditor.getState().commit((d) => ({ ...d, captions: d.captions.map(({ translation: _t, translationOf: _o, translationLang: _l, translationStash: _h, translationScale: _s, ...c }) => c) }));
    toast('已移除所有翻譯', 'success');
  };

  return (
    <section>
      <div className="flex items-center gap-2">
        <span className="grid size-8 place-items-center rounded-xl bg-coral-soft text-coral">
          <Languages className="size-4" />
        </span>
        <h2 className="text-sm font-extrabold">雙語字幕</h2>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-ink-soft">
        把字幕翻成外語，顯示在原文下方、字小一點，經營海外觀眾更方便。翻譯在你的瀏覽器裡執行，匯出 SRT／VTT 時也會帶上翻譯。
      </p>
      <div className="mt-3">
        <div className="mb-1.5 text-xs font-semibold text-ink-soft">翻譯成</div>
        <Chips options={TRANSLATE_TARGETS.map((t) => ({ id: t.id, label: t.label }))} value={target} onChange={setTarget} />
      </div>
      {translated > 0 && (
        <label className="mt-3 flex items-center gap-1.5 text-xs">
          <input type="checkbox" className="accent-brand" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />
          只翻還沒翻、或原文改過的句子（保留其他翻譯）
        </label>
      )}
      <label className="mt-2 flex items-center gap-1.5 text-xs">
        <input type="checkbox" className="accent-brand" data-testid="tr-context" checked={context} onChange={(e) => setContext(e.target.checked)} />
        太短的句子（3 個字以下）併進前一句一起翻
      </label>
      <Button className="mt-3 w-full" onClick={() => run(onlyMissing ? missing : () => true)} disabled={!!busy || !lines}>
        {busy === 'bilingual' ? <Loader2 className="size-4 animate-spin" /> : <Languages className="size-4" />}
        {busy === 'bilingual' ? '翻譯中…' : lines ? `翻譯 ${count} 句字幕` : '先產生或輸入字幕'}
      </Button>
      {others.length > 0 && (
        <div className="mt-3 rounded-2xl bg-sunken p-3" data-testid="tr-langs">
          <div className="text-xs font-extrabold">已翻過的其他語言</div>
          <p className="mt-1 text-[11px] text-ink-mute">目前顯示{TRANSLATE_TARGETS.find((t) => t.id === shown)?.label ?? '的翻譯'}；換語言不會蓋掉另一種。</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {others.map((t) => (
              <button key={t.id} type="button" data-testid={`tr-show-${t.id}`} className="rounded-lg border border-line px-2 py-1 text-[11px] font-bold text-brand hover:bg-brand-soft"
                onClick={() => { if (!ensureUnlocked('caption')) return; useEditor.getState().commit((d) => ({ ...d, captions: d.captions.map((c) => switchTranslation(c, t.id)) })); toast(`改顯示${t.label}翻譯`, 'success'); }}>
                顯示{t.label}（{langs.get(t.id)} 句）
              </button>
            ))}
          </div>
        </div>
      )}
      {long.length > 0 && (
        <div className="mt-3 rounded-2xl bg-coral-soft/60 p-3" data-testid="long-translations">
          <div className="text-xs font-extrabold">有 {long.length} 句翻譯太長，可能擠滿畫面</div>
          <ul className="mt-1.5 max-h-24 space-y-0.5 overflow-y-auto text-[11px]">
            {long.slice(0, 20).map((c) => (
              <li key={c.id}><button type="button" className="w-full truncate text-left hover:text-brand" onClick={() => seek(c.start + 0.05)}>{c.translation}</button></li>
            ))}
          </ul>
          <Button size="sm" variant="secondary" className="mt-2 w-full" data-testid="shrink-translations" onClick={() => { if (!ensureUnlocked('caption')) return; const ids = new Set(long.map((c) => c.id)); useEditor.getState().commit((d) => ({ ...d, captions: d.captions.map((c) => (ids.has(c.id) ? { ...c, translationScale: fitScale(c.translation!) } : c)) })); toast(`已把 ${ids.size} 句翻譯的字級縮小`, 'success'); }}>
            把這些翻譯的字縮小
          </Button>
        </div>
      )}
      {stale.length > 0 && (
        <div className="mt-3 rounded-2xl bg-coral-soft/60 p-3" data-testid="stale-translations">
          <div className="text-xs font-extrabold">有 {stale.length} 句改過中文，翻譯可能過期</div>
          <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto pr-1">
            {stale.map((c) => (
              <li key={c.id}>
                <button type="button" className="w-full rounded-lg bg-surface px-2 py-1.5 text-left text-xs" onClick={() => seek(c.start + 0.05)} title="移到這裡">
                  <span className="block truncate font-semibold">{c.text}</span>
                  <span className="block truncate text-ink-mute">{c.translation}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button variant="secondary" size="sm" onClick={keep}>翻譯沒問題</Button>
            <Button size="sm" disabled={!!busy} onClick={() => run(isStaleTranslation)}>重新翻譯這些</Button>
          </div>
        </div>
      )}
      {translated > 0 && (
        <button className="mt-2 w-full text-center text-[11px] font-bold text-ink-soft hover:text-brand" onClick={remove}>
          移除全部翻譯（目前 {translated} 句）
        </button>
      )}
      <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">機器翻譯是逐句翻的，太短的句子可能翻得不完整，建議發佈前看過一遍。</p>
    </section>
  );
}

const SCRIPT_LIMIT = 20000;

/** 貼上講稿自動對時：字幕文字用講稿，時間用語音辨識的逐字時間 */
function ScriptSync({ isPro, seek }: { isPro: boolean; seek: (t: number) => void }) {
  const upgrade = useUpgrade();
  const toast = useToast();
  const script = useAiState((s) => s.script);
  const weakIds = useAiState((s) => s.weak);
  const busy = useAiJob((s) => s.busy);
  const [redo, setRedo] = useState(false);
  const [model, setModel] = useAsrModel();
  const captions = useEditor((s) => s.data.captions);
  const weak = captions.filter((c) => weakIds.includes(c.id));
  // 目前的字幕有逐字時間，就直接拿來對時，不用再辨識一次
  const timed = useEditor((s) => {
    const lines = s.data.captions.filter((c) => !c.role);
    return lines.length > 0 && lines.filter((c) => captionWords(c)).length >= lines.length * 0.6;
  });
  const chars = [...script.replace(/[\s\p{P}\p{S}]/gu, '')].length;

  const load = async (file: File | undefined) => {
    if (!file) return;
    const { text, cut } = importScript(file.name, await file.text(), SCRIPT_LIMIT);
    if (!text) return toast('檔案裡沒有文字', 'error');
    setScript(text);
    if (cut) toast(`講稿太長，只帶入前 ${SCRIPT_LIMIT} 字`, 'info');
  };

  const run = () => {
    if (!isPro) return upgrade('貼上講稿自動對時是專業版功能。');
    if (!ensureUnlocked('caption')) return;
    const { data } = useEditor.getState();
    if (!data.clips.length) return toast('主軌上還沒有影片', 'error');
    if (!chars) return toast('請先貼上講稿', 'error');
    if (!confirmReplace(replacedCount(data.captions))) return;
    const key = timingKey(data);
    void runAiJob('script', '對齊講稿', async (signal, status) => {
      const recognized = timed && !redo ? data.captions : await transcribeTimeline(data, model, status, undefined, signal);
      status('對齊講稿');
      const convert = await getConverter();
      signal.throwIfAborted();
      if (timingKey(useEditor.getState().data) !== key) return toast('辨識期間時間軸改過了，字幕時間會對不上，沒有套用。請再按一次。', 'error');
      if (!ensureUnlocked('caption')) return;
      const style = data.captions.find((c) => !c.role)?.style;
      const result = alignScript(script, recognized, style, convert);
      if (!result.captions.length) return toast('沒有可用的講稿文字', 'error');
      const rate = result.total ? result.matched / result.total : 0;
      if (replacedCount(useEditor.getState().data.captions)) void snapshotNow('講稿對時前');
      const before = useEditor.getState().data;
      useEditor.getState().commit((d) => ({ ...d, captions: [...d.captions.filter((c) => c.role), ...result.captions].sort((a, b) => a.start - b.start) }));
      logAi('講稿對時', `${result.captions.length} 句`, before);
      useAiState.setState({ weak: result.weak.map((w) => w.id) });
      if (rate < 0.5) toast(`講稿和影片說的內容差很多（只對上 ${Math.round(rate * 100)}%），時間可能不準，請確認是同一份講稿；可按 ⌘Z 復原`, 'info');
      else toast(`已依講稿產生 ${result.captions.length} 句字幕，對上 ${Math.round(rate * 100)}% 的字`, 'success');
    }, (message) => toast('對時失敗：' + message + (cachedPieces() ? `。已辨識完的 ${cachedPieces()} 段有保留，再按一次會從中斷的地方繼續` : ''), 'error'));
  };

  return (
    <section>
      <div className="flex items-center gap-2">
        <span className="grid size-8 place-items-center rounded-xl bg-coral-soft text-coral">
          <FileText className="size-4" />
        </span>
        <h2 className="text-sm font-extrabold">貼上講稿自動對時</h2>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-ink-soft">
        有講稿就不用逐字校對：貼上正確的講稿，系統用語音辨識找出每個字說出的時間，字幕文字完全照講稿，不會有錯字。換行和句號會自動分句。
      </p>
      <textarea
        aria-label="講稿"
        value={script}
        onChange={(e) => setScript(e.target.value)}
        rows={6}
        placeholder="把講稿貼在這裡…"
        className="mt-3 w-full resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm leading-relaxed outline-none focus:border-brand"
      />
      <div className="mt-1 flex items-center justify-between text-[11px] text-ink-mute">
        <span className="flex items-center gap-3">
          <span className="tabular-nums">{chars} 字</span>
          <label className="flex cursor-pointer items-center gap-1 font-bold text-brand hover:underline">
            <Upload className="size-3" /> 匯入檔案
            <input
              type="file"
              accept=".txt,.srt,.vtt,text/plain"
              className="sr-only"
              data-testid="script-file"
              onChange={(e) => {
                void load(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
        </span>
        {timed && (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" className="accent-brand" checked={redo} onChange={(e) => setRedo(e.target.checked)} />
            重新辨識語音
          </label>
        )}
      </div>
      {(!timed || redo) && (
        <div className="mt-3" data-testid="script-model">
          <div className="mb-1.5 text-xs font-semibold text-ink-soft">辨識模型</div>
          <Chips options={ASR_MODELS.map((m) => ({ id: m.id, label: m.label }))} value={model} onChange={setModel} />
        </div>
      )}
      <Button className="mt-3 w-full" onClick={run} disabled={!!busy || !chars}>
        {busy === 'script' ? <Loader2 className="size-4 animate-spin" /> : <FileText className="size-4" />}
        {busy === 'script' ? '對時中…' : '依講稿對時'}
      </Button>
      {weak.length > 0 && (
        <div className="mt-3 rounded-2xl bg-coral-soft/60 p-3" data-testid="weak-lines">
          <div className="flex items-center justify-between gap-2 text-xs font-extrabold">
            這 {weak.length} 句和聲音對得不好，建議檢查時間
            <button type="button" className="grid size-5 shrink-0 place-items-center rounded text-ink-mute hover:bg-surface" aria-label="收起清單" onClick={() => useAiState.setState({ weak: [] })}>
              <X className="size-3.5" />
            </button>
          </div>
          <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto pr-1">
            {weak.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="flex w-full gap-2 rounded-lg bg-surface px-2 py-1.5 text-left text-xs"
                  onClick={() => {
                    useEditor.getState().select({ type: 'caption', id: c.id });
                    seek(c.start + 0.05);
                  }}
                >
                  <span className="font-mono">{formatTime(c.start, true)}</span>
                  <span className="min-w-0 truncate">{c.text}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">
        {timed && !redo ? '目前的字幕已有逐字時間，會直接拿來對時，幾秒就好。' : '會先辨識影片語音（和 AI 自動字幕相同），再對齊講稿。'}會取代目前的字幕，花字不受影響；可以復原。
      </p>
    </section>
  );
}

function merged(ranges: Range[]) {
  const out: Range[] = [];
  for (const r of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else out.push([...r]);
  }
  return out;
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { Check, Captions, Film, Loader2, Pause, Play, Scissors, Sparkles } from 'lucide-react';
import { analyzeVideo, applyAutoEdit, toEditedTime, type AutoEditChoice, type AutoEditResult, type AutoEditStage } from '../lib/autoEdit';
import { buildHook, DEFAULT_SETTINGS, makePlan, makeVariants, removedParts, restoreRanges, STYLES, type PlanSettings } from '../lib/autoPlan';
import { planAutoEffects } from '../lib/autoEffects';
import { ctaFor, platformOf } from '../lib/platforms';
import { loadPrefs, recordRestore, savePrefs, suggestedKeeps, toggleKeep, type AutoPrefs } from '../lib/autoPrefs';
import { addCard } from '../lib/cards';
import { AutoEditTuner } from './AutoEditTuner';
import { formatTime, uid } from '../lib/format';
import type { MediaItem } from '../lib/types';
import { Button, Modal, useToast } from '../components/ui';
import { useEditor } from './store';
import { snapshotNow } from './snapshot';
import { captionTrackKeys, isLocked, mainDuration } from '../lib/timeline';

// ---------- 工作佇列：一次上傳多支影片時依序處理 ----------

interface Job {
  media: MediaItem;
  stage: AutoEditStage;
  progress?: number;
  result?: AutoEditResult;
  error?: string;
}

interface AutoEditState {
  jobs: Job[];
  /** 之後的影片都照目前設定自動套用，不再詢問 */
  autoAll: boolean;
  setAutoAll: (on: boolean) => void;
  enqueue: (m: MediaItem) => void;
  done: () => void;
}

let running = false;
let current: { id: string; controller: AbortController } | null = null;
/** 分析過的影片記在這次開啟期間：從素材庫再按一次自動剪輯不用重新辨識 */
const analyzed = new Map<string, AutoEditResult>();

export const useAutoEdit = create<AutoEditState>((set, get) => ({
  jobs: [],
  autoAll: false,
  setAutoAll: (on) => set({ autoAll: on }),
  enqueue: (media) => {
    if (get().jobs.some((j) => j.media.id === media.id)) return;
    set((s) => ({ jobs: [...s.jobs, { media, stage: 'audio', result: analyzed.get(media.id) }] }));
    void runNext();
  },
  done: () => {
    // 略過或關掉視窗時分析還沒跑完：停掉，下一支馬上開始
    if (current && current.id === get().jobs[0]?.media.id) current.controller.abort();
    set((s) => ({ jobs: s.jobs.slice(1) }));
    void runNext();
  },
}));

const patchJob = (media: MediaItem, patch: Partial<Job>) =>
  useAutoEdit.setState((s) => ({ jobs: s.jobs.map((j) => (j.media.id === media.id ? { ...j, ...patch } : j)) }));

/** 一次只分析一支（語音辨識共用同一個 worker） */
async function runNext() {
  if (running) return;
  const job = useAutoEdit.getState().jobs.find((j) => !j.result && !j.error);
  if (!job) return;
  running = true;
  const controller = new AbortController();
  current = { id: job.media.id, controller };
  try {
    const result = await analyzeVideo(job.media, (stage, progress) => patchJob(job.media, { stage, progress }), undefined, controller.signal);
    analyzed.set(job.media.id, result);
    patchJob(job.media, { result });
  } catch (e) {
    if (!controller.signal.aborted) patchJob(job.media, { error: (e as Error).message });
  } finally {
    running = false;
    current = null;
    void runNext();
  }
}

// ---------- 對話框 ----------

const STEPS: { stage: AutoEditStage[]; label: string }[] = [
  { stage: ['audio'], label: '讀取影片音軌' },
  { stage: ['silence'], label: '偵測空拍與停頓' },
  { stage: ['download', 'speech'], label: '辨識人聲、產生字幕' },
];

export function AutoEditDialog() {
  const job = useAutoEdit((s) => s.jobs[0]);
  const queued = useAutoEdit((s) => s.jobs.length - 1);
  const done = useAutoEdit((s) => s.done);
  const toast = useToast();
  const [choice, setChoice] = useState<AutoEditChoice>('edited');
  const [withCaptions, setWithCaptions] = useState(true);
  const [settings, setSettings] = useState<PlanSettings>(DEFAULT_SETTINGS);
  const [platformId, setPlatformId] = useState<string | null>(null);
  const [hookOn, setHookOn] = useState(false);
  const [effectsOn, setEffectsOn] = useState(false);
  const [restored, setRestored] = useState<Set<number>>(new Set());
  const [ctaOn, setCtaOn] = useState(false);
  const [prefs, setPrefs] = useState<AutoPrefs>(() => loadPrefs());
  const autoAll = useAutoEdit((s) => s.autoAll);
  const skipId = useRef<string | null>(null);
  const raw = job?.result;
  const analysis = raw?.analysis;

  // 離開編輯器時清掉佇列，避免分析結果加到別的專案
  useEffect(() => () => {
    current?.controller.abort();
    useAutoEdit.setState({ jobs: [], autoAll: false });
  }, []);

  // 換下一支影片時：選了「之後都自動套用」就沿用目前設定，否則回到上次記住的偏好
  useEffect(() => {
    setRestored(new Set());
    if (useAutoEdit.getState().autoAll) return;
    const p = loadPrefs();
    const plat = platformOf(p.platformId);
    setPrefs(p);
    setChoice('edited');
    setWithCaptions(true);
    setSettings({ ...DEFAULT_SETTINGS, intensity: p.intensity, style: p.style, targetSec: plat?.target ?? null });
    setPlatformId(p.platformId);
    setHookOn(p.hookOn);
    setEffectsOn(p.effectsOn);
    setCtaOn(p.ctaOn);
  }, [job?.media.id]);

  // 依目前的設定重新規劃要留的段落（不用重新分析）；使用者按「還原」的段落加回去
  const plan = useMemo(() => (analysis ? makePlan(analysis, settings) : null), [analysis, settings]);
  const parts = useMemo(() => (analysis && plan ? removedParts(analysis, plan.keeps) : []), [analysis, plan]);
  // 偏好裡「以後不要剪」的類別預設還原；手動切換是反過來
  const effRestored = useMemo(() => {
    const out = new Set<number>();
    parts.forEach((x, i) => {
      if (prefs.keepReasons.includes(x.reason) !== restored.has(i)) out.add(i);
    });
    return out;
  }, [parts, prefs.keepReasons, restored]);
  const keeps = useMemo(() => (plan ? restoreRanges(plan.keeps, parts.filter((_, i) => effRestored.has(i)).map((x) => x.range)) : null), [plan, parts, effRestored]);
  const variants = useMemo(() => (analysis ? makeVariants(analysis, settings) : []), [analysis, settings]);
  const hook = useMemo(() => (analysis && keeps ? buildHook(analysis.speech, keeps) : null), [analysis, keeps]);
  const result = useMemo<AutoEditResult | undefined>(() => {
    if (!raw || !keeps) return raw;
    const kept = keeps.reduce((n, [a, b]) => n + b - a, 0);
    const cuts = parts.length - effRestored.size;
    return { ...raw, keeps, removed: raw.duration - kept, cuts: Math.max(0, cuts) };
  }, [raw, keeps, parts, effRestored]);
  const setTuned = (next: PlanSettings) => {
    setSettings(next);
    setRestored(new Set());
  };

  // 勾了「之後都自動套用」：後面的影片分析完直接照目前設定加進來
  const confirmRef = useRef<() => void>(() => {});
  const ready = !!job?.result;
  useEffect(() => {
    if (!autoAll || !ready || !job || skipId.current === job.media.id) return;
    confirmRef.current();
  }, [autoAll, ready, job?.media.id]);

  if (!job) return null;
  const { media, error } = job;
  const canEdit = !!result?.hasSpeech;
  const pick: AutoEditChoice = canEdit ? choice : 'original';

  const addOriginalOnly = () => {
    if (isLocked(useEditor.getState().data, 'main')) toast('主軌已鎖定，影片先放在素材庫', 'info');
    else useEditor.getState().commit((d) => ({ ...d, clips: [...d.clips, { id: uid(), mediaId: media.id, in: 0, out: media.duration, speed: 1, volume: 1 }] }));
    done();
  };

  const choosePlatform = (id: string | null) => {
    setPlatformId(id);
    const p = platformOf(id);
    if (!p) return;
    setTuned({ ...settings, style: p.style, targetSec: p.target, variant: 0 });
    setHookOn(p.hook);
  };

  const confirm = () => {
    if (!result) return;
    const { data, commit } = useEditor.getState();
    if (isLocked(data, 'main')) {
      toast('主軌已鎖定，請先解鎖再加入影片', 'error');
      return;
    }
    const captionsOk = withCaptions && result.segments.length > 0 && !captionTrackKeys(data.captions).some((t) => isLocked(data, t));
    if (withCaptions && result.segments.length && !captionsOk) toast('字幕軌已鎖定，這次不加字幕', 'info');
    void snapshotNow('一鍵自動剪輯前');
    const plat = platformOf(platformId);
    commit((d) => {
      const out = applyAutoEdit(d, media, result, pick, { captions: captionsOk, style: d.captions[0]?.style, hook: hookOn ? hook?.range : null });
      // 還沒有任何影片時，順便把畫面比例換成平台常用的
      return plat && d.clips.length === 0 && out.aspect !== plat.aspect ? { ...out, aspect: plat.aspect } : out;
    });
    if (effectsOn && pick === 'edited') {
      void planAutoEffects(useEditor.getState().data, { intensity: STYLES[settings.style].effects, cut: false, subtitles: false, motion: true, transitions: true, captions: false, stickers: false })
        .then((r) => useEditor.getState().commit(() => r.data))
        .catch(() => toast('運鏡與轉場沒加成，影片已照剪好的版本加入', 'info'));
    }
    if (ctaOn) {
      commit((d) => {
        const out = addCard(d, 'end', mainDuration(d.clips)).data;
        const text = ctaFor(platformId);
        return { ...out, captions: out.captions.map((c) => (c.cardKind === 'end' ? { ...c, text } : c)) };
      });
    }
    const saved = { ...prefs, intensity: settings.intensity, style: settings.style, platformId, hookOn, effectsOn, ctaOn };
    setPrefs(saved);
    savePrefs(saved);
    toast(
      pick === 'edited' ? `已加入剪輯後的影片，剪掉 ${result.removed.toFixed(1)} 秒${captionsOk ? `，加上 ${result.segments.length} 句字幕` : ''}` : `已加入原始影片${captionsOk ? `，加上 ${result.segments.length} 句字幕` : ''}`,
      'success',
    );
    done();
  };

  confirmRef.current = confirm;

  return (
    <Modal open onClose={done} width="max-w-2xl">
      <div className="flex items-center gap-2 text-xs font-bold text-coral">
        <Sparkles className="size-3.5" /> 自動剪輯
        {queued > 0 && <span className="rounded-full bg-sunken px-2 py-0.5 text-[11px] text-ink-soft">還有 {queued} 支排隊中</span>}
      </div>
      <h2 className="mt-1 pr-8 text-xl font-extrabold">
        {result ? (canEdit ? '剪好了，要用哪個版本？' : '沒有偵測到人聲') : error ? '這支影片無法自動剪輯' : '正在自動剪輯…'}
      </h2>
      <p className="mt-1 truncate text-sm text-ink-soft">{media.name}</p>

      {!result && !error && <Progress job={job} />}

      {error && (
        <>
          <p className="mt-4 rounded-2xl bg-sunken p-4 text-sm text-ink-soft">{error}</p>
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="secondary" onClick={done}>
              先放在素材庫
            </Button>
            <Button onClick={addOriginalOnly}>加入原始影片</Button>
          </div>
        </>
      )}

      {result && (
        <>
          {!canEdit && <p className="mt-3 text-sm text-ink-soft">這支影片聽不到有人說話，所以沒有剪輯，也沒有字幕。可以直接加入原始影片。</p>}
          {canEdit && <CutBar result={result} marks={analysis?.speech.filter((g) => g.score >= 0.7).map((g) => g.start)} />}
          {canEdit && analysis && plan && (
            <AutoEditTuner
              analysis={analysis}
              settings={settings}
              onSettings={setTuned}
              platformId={platformId}
              onPlatform={choosePlatform}
              variants={variants}
              hook={hook}
              hookOn={hookOn}
              onHook={setHookOn}
              effectsOn={effectsOn}
              onEffects={setEffectsOn}
              parts={parts}
              restored={effRestored}
              onRestore={(i) => {
                if (!effRestored.has(i)) {
                  const next = recordRestore(prefs, parts[i].reason);
                  setPrefs(next);
                  savePrefs(next);
                }
                setRestored((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });
              }}
              reached={plan.reached}
              keptSec={result.duration - result.removed}
              aspect={useEditor.getState().data.aspect}
              ctaOn={ctaOn}
              onCta={setCtaOn}
              ctaText={ctaFor(platformId)}
              keepReasons={prefs.keepReasons}
              suggested={suggestedKeeps(prefs)}
              onKeepReason={(r) => {
                const next = toggleKeep(prefs, r);
                setPrefs(next);
                savePrefs(next);
                setRestored(new Set());
              }}
              autoAll={autoAll}
              onAutoAll={(on) => {
                skipId.current = job.media.id;
                useAutoEdit.getState().setAutoAll(on);
              }}
            />
          )}

          <div className="mt-4 grid gap-4 sm:grid-cols-[200px_1fr]">
            <PreviewPlayer media={media} result={result} choice={pick} showCaptions={withCaptions} />
            <div className="space-y-2.5">
              <ChoiceCard
                active={pick === 'edited'}
                disabled={!canEdit}
                onClick={() => setChoice('edited')}
                icon={Scissors}
                title="剪輯後"
                badge="推薦"
                detail={
                  canEdit
                    ? `${formatTime(result.duration - result.removed)}・剪掉 ${result.cuts} 段空拍共 ${result.removed.toFixed(1)} 秒${result.retakes ? `・${result.retakes} 處重複口白只留後面那次` : ''}`
                    : '沒有可剪的段落'
                }
              />
              <ChoiceCard
                active={pick === 'original'}
                onClick={() => setChoice('original')}
                icon={Film}
                title="剪輯前（原始影片）"
                detail={`${formatTime(result.duration)}・保留完整內容`}
              />
              {result.segments.length > 0 && (
                <label className="flex items-center gap-2.5 rounded-2xl border border-line px-3.5 py-3 text-sm">
                  <input type="checkbox" checked={withCaptions} onChange={(e) => setWithCaptions(e.target.checked)} className="size-4 accent-brand" />
                  <Captions className="size-4 text-coral" />
                  <span className="flex-1 font-semibold">加上自動字幕</span>
                  <span className="text-xs text-ink-mute">{result.segments.length} 句</span>
                </label>
              )}
              <p className="text-[11px] leading-relaxed text-ink-mute">影片會接在主軌最後面。之後都能在時間軸上調整，也可以按 ⌘Z 復原。</p>
            </div>
          </div>

          <div className="mt-6 flex flex-col-reverse justify-end gap-2 sm:flex-row">
            <Button variant="secondary" onClick={done}>
              先放在素材庫
            </Button>
            <Button onClick={confirm}>
              <Check className="size-4" /> 使用{pick === 'edited' ? '剪輯後' : '剪輯前'}的版本
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}

function Progress({ job }: { job: Job }) {
  const current = STEPS.findIndex((s) => s.stage.includes(job.stage));
  return (
    <>
      <ol className="mt-5 space-y-2.5">
        {STEPS.map((s, i) => {
          const state = i < current ? 'done' : i === current ? 'active' : 'todo';
          return (
            <li key={s.label} className="flex items-center gap-3 text-sm">
              <span
                className={`grid size-6 shrink-0 place-items-center rounded-full ${state === 'done' ? 'bg-mint text-white' : state === 'active' ? 'bg-brand-soft text-brand' : 'bg-sunken text-ink-mute'}`}
              >
                {state === 'done' ? <Check className="size-3.5" strokeWidth={3} /> : state === 'active' ? <Loader2 className="size-3.5 animate-spin" /> : <span className="text-[11px] font-bold">{i + 1}</span>}
              </span>
              <span className={state === 'todo' ? 'text-ink-mute' : 'font-semibold'}>{s.label}</span>
              {state === 'active' && job.stage === 'download' && <span className="text-xs text-ink-mute">下載語音模型 {Math.round(job.progress ?? 0)}%（只有第一次）</span>}
            </li>
          );
        })}
      </ol>
      <p className="mt-4 text-[11px] text-ink-mute">分析在你的瀏覽器裡進行，影片不會傳到外部服務。影片越長需要越久。</p>
      <div className="mt-5 flex justify-end">
        <Button variant="secondary" onClick={() => useAutoEdit.getState().done()}>
          略過，先放在素材庫
        </Button>
      </div>
    </>
  );
}

/** 保留（紫）與剪掉（斜線）的段落示意 */
function CutBar({ result, marks }: { result: AutoEditResult; marks?: number[] }) {
  return (
    <div className="mt-4">
      <div className="relative h-7 overflow-hidden rounded-lg bg-[repeating-linear-gradient(135deg,var(--color-sunken)_0_6px,var(--color-line)_6px_8px)]" aria-label={`保留 ${result.keeps.length} 段，剪掉 ${result.cuts} 段`}>
        {result.keeps.map(([a, b]) => (
          <span key={a} className="absolute inset-y-0 rounded-[3px] border-x border-white/60 bg-brand/80" style={{ left: `${(a / result.duration) * 100}%`, width: `${((b - a) / result.duration) * 100}%` }} />
        ))}
        {marks?.map((t) => (
          <span key={`m${t}`} data-testid="highlight-mark" title="精彩點（強調詞、笑聲、音量大或語速快）" className="absolute top-0 h-2 w-1 -translate-x-1/2 rounded-b bg-coral" style={{ left: `${(t / result.duration) * 100}%` }} />
        ))}
      </div>
      <div className="mt-1.5 flex gap-4 text-[11px] text-ink-mute">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-brand/80" /> 保留的人聲
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-[repeating-linear-gradient(135deg,var(--color-sunken)_0_2px,var(--color-ink-mute)_2px_3px)]" /> 剪掉的空拍
        </span>
        {!!marks?.length && (
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-1 rounded-b bg-coral" /> 精彩點
          </span>
        )}
      </div>
    </div>
  );
}

function ChoiceCard({
  active,
  disabled,
  onClick,
  icon: Icon,
  title,
  badge,
  detail,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  icon: typeof Film;
  title: string;
  badge?: string;
  detail: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={`flex w-full items-center gap-3 rounded-2xl border-2 px-3.5 py-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${active ? 'border-brand bg-brand-soft/50' : 'border-line hover:border-brand/40'}`}
    >
      <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${active ? 'bg-brand text-white' : 'bg-sunken text-ink-soft'}`}>
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-sm font-extrabold">
          {title}
          {badge && !disabled && <span className="rounded-full bg-coral-soft px-1.5 py-0.5 text-[10px] font-bold text-coral">{badge}</span>}
        </span>
        <span className="mt-0.5 block text-xs text-ink-soft">{detail}</span>
      </span>
      <span className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${active ? 'border-brand bg-brand text-white' : 'border-line'}`}>{active && <Check className="size-3" strokeWidth={3} />}</span>
    </button>
  );
}

/** 小預覽：剪輯後版本播放時自動跳過被剪掉的段落，下方顯示當下的字幕 */
function PreviewPlayer({ media, result, choice, showCaptions }: { media: MediaItem; result: AutoEditResult; choice: AutoEditChoice; showCaptions: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const edited = choice === 'edited' && result.hasSpeech;
  const total = edited ? result.duration - result.removed : result.duration;

  // 切換版本時回到開頭（剪輯後版本從第一段人聲開始）；影片還沒載入時等載入後再跳
  const startAt = edited ? (result.keeps[0]?.[0] ?? 0) : 0;
  const rewind = () => {
    const v = video.current;
    if (!v) return;
    v.currentTime = startAt;
    setT(startAt);
  };
  useEffect(() => {
    video.current?.pause();
    setPlaying(false);
    rewind();
  }, [edited, result]);

  const onTime = () => {
    const v = video.current!;
    if (edited) {
      const now = v.currentTime;
      const inKeep = result.keeps.find(([a, b]) => now >= a - 0.02 && now < b);
      if (!inKeep) {
        const next = result.keeps.find(([a]) => a > now);
        if (next) v.currentTime = next[0];
        else {
          v.pause();
          setPlaying(false);
        }
      }
    }
    setT(v.currentTime);
  };

  const toggle = () => {
    const v = video.current!;
    if (playing) {
      v.pause();
      setPlaying(false);
    } else {
      if (v.ended || (edited && v.currentTime >= (result.keeps.at(-1)?.[1] ?? 0) - 0.05)) v.currentTime = startAt;
      v.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  };

  const shown = edited ? toEditedTime(result.keeps, t) : t;
  const caption = showCaptions ? result.segments.find((s) => t >= s.start && t < s.end)?.text : undefined;

  return (
    <div className="mx-auto w-full max-w-[200px]">
      <div className="relative overflow-hidden rounded-2xl bg-ink">
        <video ref={video} src={media.url} className="aspect-[9/16] w-full object-contain" playsInline preload="auto" onLoadedMetadata={rewind} onTimeUpdate={onTime} onEnded={() => setPlaying(false)} />
        {caption && (
          <div className="pointer-events-none absolute inset-x-2 bottom-[16%] text-center text-[13px] leading-tight font-black text-white [-webkit-text-stroke:4px_#1f1d2b] [paint-order:stroke]">{caption}</div>
        )}
        <button onClick={toggle} className="absolute inset-0 grid place-items-center text-white opacity-0 transition hover:opacity-100 focus-visible:opacity-100" aria-label={playing ? '暫停預覽' : '播放預覽'}>
          <span className="grid size-12 place-items-center rounded-full bg-ink/50 backdrop-blur-sm">{playing ? <Pause className="size-5" fill="currentColor" /> : <Play className="ml-0.5 size-5" fill="currentColor" />}</span>
        </button>
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-ink-mute tabular-nums">
        <span>{edited ? '剪輯後預覽' : '原始影片預覽'}</span>
        <span>
          {formatTime(shown)} / {formatTime(total)}
        </span>
      </div>
    </div>
  );
}

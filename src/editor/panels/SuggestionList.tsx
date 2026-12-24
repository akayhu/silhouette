import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Captions, Check, Clock, Images, Loader2, Music2, Scissors, Undo2, X } from 'lucide-react';
import { Button, useToast } from '../../components/ui';
import { checkOpeningHook, swapToOpening } from '../../lib/hookCheck';
import { findSimilarAdjacentShots, type SimilarShotPair } from '../../lib/shotSimilarity';
import { splitCaptionByTime } from '../../lib/captions';
import { audioCategoryOf, layoutMain, mainDuration, rippleRemove } from '../../lib/timeline';
import {
  SENS_LABELS,
  THRESHOLDS,
  audioSuggestions,
  captionSuggestions,
  cleanDismissed,
  gapSuggestions,
  lengthSuggestion,
  sortSuggestions,
  splitDismissed,
  validSens,
  type Fix,
  type Sensitivity,
  type Suggestion,
} from '../../lib/suggestions';
import { useEditor } from '../store';
import { ensureUnlocked } from '../locks';
import type { ProjectData } from '../../lib/types';

const KEY = (projectId: string | null) => `silhouette.suggest.${projectId ?? 'none'}`;
const load = (projectId: string | null): { sens: Sensitivity; dismissed: string[] } => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY(projectId)) ?? '{}');
    return { sens: validSens(v.sens), dismissed: cleanDismissed(v.dismissed) };
  } catch {
    return { sens: 'normal', dismissed: [] };
  }
};
const save = (projectId: string | null, v: { sens: Sensitivity; dismissed: string[] }) => {
  try {
    localStorage.setItem(KEY(projectId), JSON.stringify(v));
  } catch {
    /* 存不了就算了，這次照用 */
  }
};

/** 把一個處理動作套到專案上（純資料轉換；回傳同一個物件代表沒有變動） */
export function applyFix(d: ProjectData, fix: Fix): ProjectData {
  switch (fix.type) {
    case 'opening':
      return swapToOpening(d, fix.clipId);
    case 'transition':
      return { ...d, clips: d.clips.map((c) => (c.id === fix.nextId && !c.transition ? { ...c, transition: { type: 'fade', duration: 0.4 } } : c)) };
    case 'cut':
      return rippleRemove(d, [[fix.from, fix.to]]);
    case 'split': {
      const c = d.captions.find((x) => x.id === fix.captionId);
      if (!c) return d;
      try {
        const [a, b] = splitCaptionByTime(c, fix.at);
        return { ...d, captions: d.captions.flatMap((x) => (x.id === c.id ? [a, b] : [x])) };
      } catch {
        return d;
      }
    }
    case 'extend':
      return { ...d, captions: d.captions.map((c) => (c.id === fix.captionId ? { ...c, end: fix.end } : c)) };
    case 'music-volume': {
      const ids = new Set(fix.audioIds);
      return { ...d, audio: d.audio.map((a) => (ids.has(a.id) ? { ...a, volume: fix.volume } : a)) };
    }
    case 'duck-on': {
      const { off: _o, ...rest } = d.duck ?? {};
      return { ...d, duck: rest };
    }
    case 'fade-out':
      return { ...d, audio: d.audio.map((a) => (a.id === fix.audioId ? { ...a, fadeOut: fix.seconds } : a)) };
  }
}
const lockFor = (fix: Fix) => (fix.type === 'opening' || fix.type === 'transition' || fix.type === 'cut' ? 'main' : fix.type === 'split' || fix.type === 'extend' ? 'caption' : fix.type === 'duck-on' ? null : 'audio-music');

const ICONS = { opening: Activity, similar: Images, gap: Scissors, 'caption-long': Captions, 'caption-fast': Clock, 'music-loud': Music2, ending: Music2, 'too-long': Clock } as const;

/** 智慧建議清單：偵測、排序、一鍵處理、忽略、敏感度 */
export function SuggestionList({ seek }: { seek: (t: number) => void }) {
  const toast = useToast();
  const projectId = useEditor((s) => s.projectId);
  const data = useEditor((s) => s.data);
  const [state, setState] = useState(() => load(projectId));
  const { sens } = state;
  const dismissed = useMemo(() => new Set(state.dismissed), [state.dismissed]);
  const [handled, setHandled] = useState(0);
  const [showIgnored, setShowIgnored] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [opening, setOpening] = useState<Suggestion | null>(null);
  const [pairs, setPairs] = useState<{ s: Suggestion; thumbs: (string | undefined)[] }[]>([]);
  const clipsKey = useMemo(() => data.clips.map((c) => `${c.id}:${c.mediaId}:${c.in}:${c.out}:${c.speed}:${c.transition ? 1 : 0}`).join('|'), [data.clips]);
  const dataRef = useRef(data);
  dataRef.current = data;
  const t = THRESHOLDS[sens];

  // 要逐格讀畫面的偵測：等一下再算（連續改動時不要一直重算），算的時候顯示「分析中」
  useEffect(() => {
    setOpening(null);
    setPairs([]);
    if (!data.clips.length) return;
    let cancelled = false;
    setAnalyzing(true);
    const timer = setTimeout(async () => {
      const base = dataRef.current;
      const mediaById = new Map(base.media.map((m) => [m.id, m]));
      const [hook, sim] = await Promise.all([checkOpeningHook(base, t.weakRatio).catch(() => null), findSimilarAdjacentShots(base.clips, mediaById, t.similar).catch(() => [] as SimilarShotPair[])]);
      if (cancelled) return;
      if (hook?.weak && hook.betterClipId) {
        const ratio = hook.openingScore ? (hook.bestScore ?? 0) / hook.openingScore : null;
        setOpening({ key: `opening:${hook.betterClipId}`, kind: 'opening', severity: 'high', title: '開場有點靜', detail: '前幾秒畫面變化不大，容易被滑掉；後面有一段動態明顯更強。', evidence: `開場動態分數 ${(hook.openingScore ?? 0).toFixed(2)}，候選片段 ${(hook.bestScore ?? 0).toFixed(2)}${ratio && isFinite(ratio) ? `（約 ${ratio.toFixed(1)} 倍，門檻 ${t.weakRatio} 倍）` : ''}`, at: 0, fix: { type: 'opening', clipId: hook.betterClipId }, fixLabel: '換成開場' });
      }
      const withTransition = new Set(base.clips.filter((c) => c.transition).map((c) => c.id));
      setPairs(
        sim
          .filter((p) => !withTransition.has(p.nextId))
          .map((p, i) => ({
            s: { key: `similar:${p.nextId}`, kind: 'similar' as const, severity: 'mid' as const, title: `接點 ${i + 1}：前後畫面很像`, detail: '兩段接起來色調、畫面都很接近，可能看不太出來有剪接。加一個淡化轉場會比較自然。', evidence: `色彩差異 ${(p.diff ?? 0).toFixed(1)}，門檻 ${t.similar}（越小越像）`, at: p.at, fix: { type: 'transition' as const, nextId: p.nextId }, fixLabel: '加淡化轉場' },
            thumbs: [mediaById.get(p.prevMediaId ?? '')?.thumb, mediaById.get(p.nextMediaId ?? '')?.thumb],
          })),
      );
      setAnalyzing(false);
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      setAnalyzing(false);
    };
  }, [clipsKey, t.weakRatio, t.similar]); // eslint-disable-line react-hooks/exhaustive-deps

  const fast = useMemo(() => {
    const total = mainDuration(data.clips);
    const hasSpeech = data.captions.some((c) => !c.role);
    const audio = data.audio.map((clip) => ({ clip, category: audioCategoryOf(data.media.find((m) => m.id === clip.mediaId)) }));
    return [...captionSuggestions(data.captions, t), ...gapSuggestions(data.captions, total, t), ...audioSuggestions(audio, total, hasSpeech, !!data.duck?.off), ...lengthSuggestion(total, data.aspect)];
  }, [data.clips, data.captions, data.audio, data.media, data.duck, data.aspect, t]);

  const all = useMemo(() => sortSuggestions([...(opening ? [opening] : []), ...pairs.map((p) => p.s), ...fast]), [opening, pairs, fast]);
  const { active, ignored } = splitDismissed(all, dismissed);
  const thumbsOf = (key: string) => pairs.find((p) => p.s.key === key)?.thumbs;

  const update = (next: { sens: Sensitivity; dismissed: string[] }) => {
    setState(next);
    save(projectId, next);
  };
  const dismiss = (key: string) => update({ ...state, dismissed: [...state.dismissed, key] });
  const restore = (key: string) => update({ ...state, dismissed: state.dismissed.filter((k) => k !== key) });

  const apply = (list: Suggestion[]) => {
    const fixes = list.filter((s) => s.fix);
    const locked = fixes.find((s) => {
      const l = lockFor(s.fix!);
      return l && !ensureUnlocked(l as never);
    });
    if (locked) return;
    const base = useEditor.getState().data;
    // 剪空檔會讓後面的時間往前移，從後面往前處理才不會錯位
    const ordered = [...fixes].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
    let next = base;
    for (const s of ordered) next = applyFix(next, s.fix!);
    if (next === base) return toast('這項現在沒辦法自動處理，可能已經改過了', 'info');
    useEditor.getState().commit(() => next);
    setHandled((n) => n + fixes.length);
    toast(fixes.length > 1 ? `已處理 ${fixes.length} 項` : `已處理：${fixes[0].title}`, 'success', { label: '復原', run: () => useEditor.getState().undo() });
  };

  const longOnes = active.filter((s) => s.kind === 'caption-long' && s.fix);

  return (
    <div className="mt-3" data-testid="suggestion-list">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-bold" data-testid="suggest-summary">
          {analyzing ? <span className="inline-flex items-center gap-1 text-ink-mute"><Loader2 className="size-3 animate-spin" /> 分析中…</span> : `${active.length} 項建議`}
          {handled > 0 && <span className="ml-1.5 font-normal text-mint" data-testid="suggest-handled">已處理 {handled} 項</span>}
        </div>
        <div className="flex overflow-hidden rounded-lg bg-sunken" role="group" aria-label="偵測敏感度">
          {(['strict', 'normal', 'loose'] as Sensitivity[]).map((k) => (
            <button key={k} type="button" aria-pressed={sens === k} data-testid={`sens-${k}`} onClick={() => update({ ...state, sens: k })} className={`px-2.5 py-1 text-[11px] font-bold ${sens === k ? 'bg-brand text-white' : 'text-ink-soft hover:text-ink'}`}>
              {SENS_LABELS[k]}
            </button>
          ))}
        </div>
      </div>
      {!analyzing && active.length === 0 && (
        <p className="mt-2 rounded-xl bg-sunken p-3 text-xs text-ink-soft" data-testid="suggest-empty">{data.clips.length ? '目前沒有建議，這個專案看起來不錯。調成「嚴格」會抓得更仔細。' : '主軌上還沒有影片，先加入影片再回來看建議。'}</p>
      )}
      {longOnes.length > 1 && (
        <Button size="sm" variant="secondary" className="mt-2" data-testid="split-all" onClick={() => apply(longOnes)}>
          <Captions className="size-3.5" /> 全部拆句（{longOnes.length}）
        </Button>
      )}
      <ul className="mt-2 divide-y divide-line rounded-xl border border-line empty:hidden">
        {active.map((s) => (
          <Row key={s.key} s={s} thumbs={thumbsOf(s.key)} seek={seek} onFix={() => apply([s])} onDismiss={() => dismiss(s.key)} />
        ))}
      </ul>
      {ignored.length > 0 && (
        <div className="mt-2">
          <button type="button" className="text-[11px] font-bold text-ink-mute hover:text-ink" data-testid="toggle-ignored" onClick={() => setShowIgnored((v) => !v)}>
            已忽略 {ignored.length} 項（{showIgnored ? '收起' : '查看'}）
          </button>
          {showIgnored && (
            <ul className="mt-1 space-y-1">
              {ignored.map((s) => (
                <li key={s.key} className="flex items-center gap-2 rounded-lg bg-sunken px-2.5 py-1.5 text-[11px] text-ink-soft">
                  <span className="min-w-0 flex-1 truncate">{s.title}</span>
                  <button type="button" className="inline-flex items-center gap-0.5 font-bold text-brand" data-testid={`restore-${s.key}`} onClick={() => restore(s.key)}><Undo2 className="size-3" />還原</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function Row({ s, thumbs, seek, onFix, onDismiss }: { s: Suggestion; thumbs?: (string | undefined)[]; seek: (t: number) => void; onFix: () => void; onDismiss: () => void }) {
  const Icon = ICONS[s.kind];
  return (
    <li className="flex items-start gap-2.5 p-3" data-testid={`suggest-${s.kind}`} data-key={s.key}>
      <Icon className={`mt-0.5 size-4 shrink-0 ${s.severity === 'high' ? 'text-red-500' : s.severity === 'mid' ? 'text-brand' : 'text-ink-mute'}`} />
      <div className="min-w-0 flex-1">
        <div className="text-xs font-bold">{s.title}</div>
        <p className="mt-0.5 text-[11px] leading-relaxed text-ink-soft">{s.detail}</p>
        {thumbs && thumbs.some(Boolean) && (
          <div className="mt-1.5 flex items-center gap-1.5" data-testid="suggest-thumbs">
            {thumbs.map((src, i) => (src ? <img key={i} src={src} alt={i === 0 ? '前一段' : '後一段'} className="h-12 w-auto rounded-md object-cover" /> : null))}
          </div>
        )}
        {s.evidence && <p className="mt-1 text-[10px] text-ink-mute" data-testid="suggest-evidence">依據：{s.evidence}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {s.fix && <Button size="sm" onClick={onFix} data-testid={`fix-${s.kind}`}><Check className="size-3.5" />{s.fixLabel ?? '處理'}</Button>}
          {s.at !== undefined && <button type="button" className="rounded-lg border border-line px-2 py-1 text-[11px] font-bold text-ink-soft hover:border-brand/40 hover:text-brand" onClick={() => seek(s.at!)}>跳到這裡</button>}
          <button type="button" className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-bold text-ink-mute hover:text-ink" onClick={onDismiss} data-testid={`ignore-${s.kind}`}><X className="size-3" />忽略</button>
        </div>
      </div>
    </li>
  );
}

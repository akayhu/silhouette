import { useEffect, useRef, useState } from 'react';
import { Ear, Loader2, Repeat, Square, Trash2, Volume2 } from 'lucide-react';
import { AI_MAX_SECONDS, aiRange, removeAi, withAiAudio, withAiVoice } from '../../lib/aiDenoiseCore';
import { DEFAULT_CLIP_DENOISE } from '../../lib/denoise';
import { checkAudioSpread, copyDenoise, hissAmount, suggestFor } from '../../lib/noiseExtra';
import { uid } from '../../lib/format';
import { aiDenoisedMedia, renderDenoised, repairedMedia, segmentOf } from '../../lib/noiseAudio';
import {
  AUDIO_ISSUES, boostedVolume, checkAudio, comparePeaks, detectHum, gateSettings, isDenoiseOn, makeDenoiseLook, noiseProfile,
  parseDenoiseLooks, quietestWindow, strengthFor, type AudioReport, type DenoiseLook,
} from '../../lib/noiseTools';
import { audioCategoryOf, clipAt, layoutMain, overlayEnd } from '../../lib/timeline';
import type { ClipDenoise, MediaItem, ProjectData, TrackKey } from '../../lib/types';
import { vocalsMedia } from '../../lib/vocals';
import { Button, useToast } from '../../components/ui';
import { Slider } from '../Inspector';
import { EnvSection, NoiseLibrary } from './DenoiseExtras';
import { ensureUnlocked, LockedBanner } from '../locks';
import { snapshotNow } from '../snapshot';
import { useEditor } from '../store';

const PRESETS: { id: string; name: string; strength: number }[] = [
  { id: 'light', name: '輕度', strength: 30 },
  { id: 'normal', name: '標準', strength: DEFAULT_CLIP_DENOISE.strength },
  { id: 'strong', name: '強力', strength: 90 },
];
const LOOK_KEY = 'silhouette.denoiseLooks';
/** 試算與分析最多看幾秒 */
const COMPARE_SECONDS = 20;
const CHECK_SECONDS = 60;
/** 推薦、健檢、掃描最多聽多長（秒）；分成小段各自檢查 */
const SCAN_SECONDS = 600;

const loadLooks = () => {
  try {
    return parseDenoiseLooks(localStorage.getItem(LOOK_KEY));
  } catch {
    return [];
  }
};

type Kind = 'clip' | 'overlay' | 'audio';
interface Target {
  kind: Kind;
  id: string;
  mediaId: string;
  in: number;
  out: number;
  speed: number;
  volume: number;
  start: number;
  end: number;
  denoise?: ClipDenoise;
  label: string;
}

/** 這個片段實際播放的聲音在哪個檔、從幾秒到幾秒（去掉背景音樂或修復過的片段用處理後的檔） */
function soundOf(d: ProjectData, t: Target): { media: MediaItem; from: number; to: number } | null {
  const media = d.media.find((m) => m.id === t.mediaId);
  if (!media?.url) return null;
  if (t.kind === 'clip') {
    const clip = d.clips.find((c) => c.id === t.id);
    const stem = clip && vocalsMedia(clip, d.media);
    if (stem) return { media: stem, from: Math.max(0, t.in - clip.vocals!.from), to: t.out - clip.vocals!.from };
  }
  return { media, from: t.in, to: t.out };
}

type WithDenoise = { id: string; denoise?: ClipDenoise & { volumeBefore?: number } };

/** replace=true 是整組換掉（不留目標原本的細項，只保留「人聲清理」記住的原音量） */
const update = (d: ProjectData, kind: Kind, id: string, next: ClipDenoise | undefined, replace = false): ProjectData => {
  const merge = (old: WithDenoise['denoise']) => (replace ? { ...next!, volumeBefore: old?.volumeBefore } : { ...old, ...next! });
  const patch = <T extends WithDenoise>(list: T[]) => list.map((c) => (c.id === id ? { ...c, denoise: next && merge(c.denoise) } : c));
  if (kind === 'clip') return { ...d, clips: patch(d.clips) };
  if (kind === 'overlay') return { ...d, overlays: patch(d.overlays) };
  return { ...d, audio: patch(d.audio) };
};

/** 全部可以處理聲音的片段：主軌和疊加的影片、音訊軌的人聲 */
function allTargets(d: ProjectData): Target[] {
  const media = new Map(d.media.map((m) => [m.id, m]));
  const main = layoutMain(d.clips).flatMap((c, i): Target[] => (media.get(c.mediaId)?.kind === 'video' ? [{ kind: 'clip', ...c, label: `片段 ${i + 1}` }] : []));
  const over = d.overlays.flatMap((o): Target[] => (media.get(o.mediaId)?.kind === 'video' ? [{ kind: 'overlay', ...o, end: overlayEnd(o), label: `疊加第 ${o.lane + 1} 層` }] : []));
  const voice = d.audio.flatMap((a, i): Target[] => {
    const m = media.get(a.mediaId);
    const speed = a.speed ?? 1;
    return m && audioCategoryOf(m) === 'voice' ? [{ kind: 'audio', ...a, speed, end: a.start + (a.out - a.in) / speed, label: `人聲 ${i + 1}` }] : [];
  });
  return [...main, ...over, ...voice];
}

export function DenoisePanel({ seek, togglePlay }: { seek: (t: number) => void; togglePlay: () => void }) {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const time = useEditor((s) => s.time);
  const selection = useEditor((s) => s.selection);
  const bypass = useEditor((s) => s.denoiseBypass);
  const loop = useEditor((s) => s.loop);
  const { commit, live, checkpoint, setLook } = useEditor.getState();
  const [busy, setBusy] = useState('');
  const [looks, setLooks] = useState<DenoiseLook[]>(loadLooks);
  const [name, setName] = useState('');
  const [compare, setCompare] = useState<{ id: string; denoise?: ClipDenoise; peaks: ReturnType<typeof comparePeaks>; before: number; after: number } | null>(null);
  const [found, setFound] = useState<(Target & { report: AudioReport })[] | null>(null);
  const [skip, setSkip] = useState<string[]>([]);
  const looping = useRef(false);
  const [aiMix, setAiMix] = useState(1);
  const [aiProgress, setAiProgress] = useState(0);

  // 離開面板：聽回降噪後的聲音，收掉這裡開的循環播放
  useEffect(
    () => () => {
      const s = useEditor.getState();
      s.setLook({ denoiseBypass: false });
      if (looping.current) s.setRange(null);
    },
    [],
  );

  // 處理對象：選取中的音訊、疊加或主軌片段，否則是播放頭所在的主軌片段
  const targets = allTargets(data);
  const placed = layoutMain(data.clips);
  const fallback = clipAt(placed, time);
  const picked = selection && (selection.type === 'audio' || selection.type === 'overlay' || selection.type === 'clip') ? selection : null;
  // 配樂、音效不在健檢清單裡，選到時仍可手動處理
  const music = picked?.type === 'audio' ? data.audio.find((a) => a.id === picked.id) : undefined;
  const target =
    (picked && targets.find((t) => t.kind === picked.type && t.id === picked.id)) ||
    (music ? ({ kind: 'audio', ...music, speed: music.speed ?? 1, end: music.start + (music.out - music.in) / (music.speed ?? 1), label: '音訊' } as Target) : undefined) ||
    targets.find((t) => t.kind === 'clip' && t.id === fallback?.id);
  const media = target ? data.media.find((m) => m.id === target.mediaId) : undefined;

  if (!target || !media) {
    return (
      <div className="p-4">
        <h2 className="text-sm font-extrabold">降噪</h2>
        <div className="mt-4 rounded-2xl border-2 border-dashed border-line p-6 text-center text-xs leading-relaxed text-ink-soft">
          把播放頭移到影片上，
          <br />
          或在時間軸點選影片、人聲片段。
        </div>
      </div>
    );
  }

  const track: TrackKey = target.kind === 'clip' ? 'main' : target.kind === 'overlay' ? 'overlay' : `audio-${audioCategoryOf(media)}`;
  const locked = !!data.locks?.[track];
  const denoise = target.denoise;
  const strength = denoise?.strength ?? 0;
  const on = isDenoiseOn(denoise);
  const gate = gateSettings(denoise);
  const set = (patch: Partial<ClipDenoise> | undefined, record = true) => {
    const fn = (d: ProjectData) => update(d, target.kind, target.id, patch && { strength, ...patch });
    record ? commit(fn) : live(fn);
  };
  const activePreset = !on ? 'none' : PRESETS.find((p) => p.strength === strength)?.id;

  const run = async (label: string, job: () => Promise<void>) => {
    setBusy(label);
    try {
      await job();
    } catch (error) {
      toast((error as Error).message, 'error');
    }
    setBusy('');
  };
  const sound = () => {
    const s = soundOf(data, target);
    if (!s) throw new Error('找不到素材檔案，請先重新提供素材');
    return s;
  };
  const suggest = () =>
    run('suggest', async () => {
      const s = sound();
      const { samples, sr } = await segmentOf(s.media.url, s.from, Math.min(s.to, s.from + SCAN_SECONDS));
      // 整段分小段檢查，後半段才出現的雜音也抓得到
      const report = checkAudioSpread(samples, sr, target.volume || 1);
      const next = strengthFor(report.floorDb);
      const quiet = quietestWindow(samples, sr);
      const hiss = hissAmount(samples.subarray(Math.floor(quiet * sr), Math.floor((quiet + 0.6) * sr)));
      const pick = suggestFor(report, next, hiss);
      if (!next && !report.hum && !pick.lowCut) return toast(`這段很乾淨（底噪 ${report.floorDb} dB），不需要降噪`, 'info');
      const profile = pick.sample ? noiseProfile(samples.subarray(Math.floor(quiet * sr), Math.floor(quiet * sr) + Math.floor(sr * 0.6)), sr) : null;
      set({
        strength: next,
        ...(report.hum ? { hum: report.hum } : {}),
        ...(pick.hiss ? { hiss: pick.hiss } : {}),
        ...(pick.lowCut ? { lowCut: pick.lowCut } : {}),
        ...(profile ? { noise: profile, subtract: denoise?.subtract || 60 } : {}),
      });
      const extra = [report.hum && `消除 ${report.hum} Hz 哼聲`, pick.hiss && `壓嘶聲 ${pick.hiss}`, pick.lowCut && `切 ${pick.lowCut} Hz 以下`, profile && '取了雜音樣本'].filter(Boolean);
      toast(`底噪 ${report.floorDb} dB，已套用強度 ${next}${extra.length ? `、${extra.join('、')}` : ''}`, 'success');
    });
  const takeSample = (auto: boolean) =>
    run('sample', async () => {
      const s = sound();
      const seg = await segmentOf(s.media.url, s.from, Math.min(s.to, s.from + CHECK_SECONDS));
      let at: number;
      if (auto) at = quietestWindow(seg.samples, seg.sr);
      else {
        if (time < target.start || time >= target.end) throw new Error('先把播放頭移到這個片段裡只有雜音的地方');
        at = (time - target.start) * target.speed;
      }
      const from = Math.floor(at * seg.sr);
      const profile = noiseProfile(seg.samples.subarray(from, from + Math.floor(seg.sr * 0.6)), seg.sr);
      if (!profile) throw new Error('這一小段太短或完全沒有聲音，換個地方取樣');
      set({ noise: profile, subtract: denoise?.subtract || 60 });
      toast(`已取樣第 ${(s.from + at).toFixed(1)} 秒起的雜音`, 'success');
    });
  const findHum = () =>
    run('hum', async () => {
      const s = sound();
      const { samples, sr } = await segmentOf(s.media.url, s.from, Math.min(s.to, s.from + CHECK_SECONDS));
      const hum = detectHum(samples, sr);
      if (!hum) return toast('沒有偵測到電流哼聲', 'info');
      set({ hum });
      toast(`偵測到 ${hum} Hz 哼聲，已消除`, 'success');
    });
  const showCompare = () =>
    run('compare', async () => {
      const s = sound();
      const { samples, sr } = await segmentOf(s.media.url, s.from, Math.min(s.to, s.from + COMPARE_SECONDS));
      const after = await renderDenoised(samples, sr, denoise ?? { strength: 0 });
      setCompare({ id: target.id, denoise, peaks: comparePeaks(samples, after, 120), before: checkAudio(samples, sr).floorDb, after: checkAudio(new Float32Array(after), sr).floorDb });
    });

  const listenLoop = () => {
    const s = useEditor.getState();
    if (looping.current && s.loop) {
      looping.current = false;
      s.setRange(null);
      if (s.playing) togglePlay();
      return;
    }
    looping.current = true;
    s.setRange({ start: target.start, end: target.end });
    s.setLoop(true);
    seek(target.start);
    if (!s.playing) togglePlay();
  };

  const check = () =>
    run('check', async () => {
      const out: (Target & { report: AudioReport })[] = [];
      let failed = 0;
      for (const [i, t] of targets.entries()) {
        setBusy(`check:${i + 1}/${targets.length}`);
        const s = soundOf(data, t);
        if (!s || t.volume <= 0) continue;
        try {
          const { samples, sr } = await segmentOf(s.media.url, s.from, Math.min(s.to, s.from + SCAN_SECONDS));
          const report = checkAudioSpread(samples, sr, t.volume);
          if (report.issues.length) out.push({ ...t, report });
        } catch {
          failed++;
        }
      }
      setFound(out);
      setSkip([]);
      if (failed) toast(`有 ${failed} 個片段沒有聲音或讀不到，沒有檢查`, 'info');
    });
  const chosen = (found ?? []).filter((f) => !skip.includes(f.id));
  const fix = () =>
    run('fix', async () => {
      const trackOf = (t: Target): TrackKey => (t.kind === 'clip' ? 'main' : t.kind === 'overlay' ? 'overlay' : 'audio-voice');
      const fixesOverlay = chosen.some((f) => f.kind === 'overlay' && (f.report.issues.includes('clip') || f.report.issues.includes('wind')));
      if (!ensureUnlocked(...new Set([...chosen.map(trackOf), ...(fixesOverlay ? (['audio-voice'] as TrackKey[]) : [])]))) return;
      // 爆音、風聲要產生修復後的新檔；同一支素材只做一次
      const repaired = new Map<string, MediaItem>();
      const broken = (f: (typeof chosen)[number]) => f.report.issues.includes('clip') || f.report.issues.includes('wind');
      for (const f of chosen.filter(broken)) {
        const original = data.media.find((m) => m.id === f.mediaId)!;
        const clip = f.kind === 'clip' ? data.clips.find((c) => c.id === f.id) : undefined;
        // 已經用處理過的聲音取代原音的片段不再疊一次
        if (clip?.vocals && !clip.vocals.off) continue;
        if (!repaired.has(original.id)) repaired.set(original.id, await repairedMedia(original));
      }
      void snapshotNow('聲音健檢修正前');
      commit((d) => {
        let x: ProjectData = { ...d, media: [...d.media, ...repaired.values()] };
        for (const f of chosen) {
          const item = f.kind === 'clip' ? x.clips.find((c) => c.id === f.id) : f.kind === 'overlay' ? x.overlays.find((c) => c.id === f.id) : x.audio.find((c) => c.id === f.id);
          if (!item) continue;
          const { issues, floorDb, levelDb, hum } = f.report;
          if (issues.includes('noisy') || (issues.includes('hum') && hum)) {
            x = update(x, f.kind, f.id, { strength: Math.max(item.denoise?.strength ?? 0, issues.includes('noisy') ? strengthFor(floorDb) : 0), ...(hum && issues.includes('hum') ? { hum } : {}) });
          }
          const volume = issues.includes('quiet') ? boostedVolume(levelDb, item.volume) : item.volume;
          const fixed = broken(f) ? repaired.get(f.mediaId) : undefined;
          if (f.kind === 'clip') {
            const duration = d.media.find((m) => m.id === f.mediaId)!.duration;
            x = { ...x, clips: x.clips.map((c) => (c.id === f.id ? { ...c, volume, ...(fixed ? { vocals: { mediaId: fixed.id, from: 0, to: duration } } : {}) } : c)) };
          } else if (f.kind === 'overlay') {
            const o = x.overlays.find((c) => c.id === f.id)!;
            // 疊加片段沒辦法換掉自己的聲音：靜音它，把修復後的聲音放進對齊的音訊軌（降噪設定一起帶過去）
            if (fixed) {
              x = {
                ...x,
                overlays: x.overlays.map((c) => (c.id === f.id ? { ...c, volume: 0, denoise: undefined } : c)),
                audio: [...x.audio, { id: uid(), mediaId: fixed.id, start: o.start, in: o.in, out: o.out, volume, speed: o.speed, ...(o.denoise ? { denoise: o.denoise } : {}) }],
              };
            } else x = { ...x, overlays: x.overlays.map((c) => (c.id === f.id ? { ...c, volume } : c)) };
          }
          else x = { ...x, audio: x.audio.map((c) => (c.id === f.id ? { ...c, volume, ...(fixed ? { mediaId: fixed.id } : {}) } : c)) };
        }
        return x;
      });
      toast(`已處理 ${chosen.length} 個片段，可按復原取消`, 'success');
      const left = (found ?? []).filter((f) => skip.includes(f.id));
      setFound(left.length ? left : null);
    });

  // AI 降噪：產生處理後的新檔取代原本的聲音（原檔不動）
  const aiClip = target.kind === 'clip' ? data.clips.find((c) => c.id === target.id) : undefined;
  const aiAudio = target.kind === 'audio' ? data.audio.find((a) => a.id === target.id) : undefined;
  const aiOn = !!(aiClip?.vocals?.ai || aiAudio?.ai);
  const aiBlocked = target.kind === 'overlay' ? '疊加片段還不能用 AI 降噪。' : target.kind === 'audio' && audioCategoryOf(media) !== 'voice' ? '這是配樂或音效。AI 降噪只留人聲，會把它弄壞。' : '';
  const aiMissing = aiOn && !!aiClip && !vocalsMedia(aiClip, data.media);
  const applyAi = () =>
    run('ai', async () => {
      if (!ensureUnlocked(track)) return;
      setAiProgress(0);
      const { projectId } = useEditor.getState();
      const kind = target.kind === 'clip' ? 'clip' : 'audio';
      // 已經做過的話，從處理前的聲音重做，不疊兩次
      const base = removeAi(data, kind, target.id);
      const item = (kind === 'clip' ? base.clips : base.audio).find((c) => c.id === target.id)!;
      const original = base.media.find((m) => m.id === item.mediaId);
      if (!original?.url) throw new Error('找不到素材檔案，請先重新提供素材');
      // 去掉背景音樂或修復過的片段，接著處理那個檔（它的 0 秒是素材的 vocals.from 秒）
      const clip = kind === 'clip' ? base.clips.find((c) => c.id === target.id) : undefined;
      const stem = clip && vocalsMedia(clip, base.media);
      const offset = stem ? clip.vocals!.from : 0;
      let { from, to } = aiRange(item, original.duration);
      if (stem) {
        from = Math.max(from, clip.vocals!.from);
        to = Math.min(to, clip.vocals!.to);
      }
      if (to - from > AI_MAX_SECONDS + 2) throw new Error(`一次最多處理 ${AI_MAX_SECONDS / 60} 分鐘，請先把片段分割短一點`);
      const made = await aiDenoisedMedia(stem ?? original, from - offset, to - offset, aiMix, setAiProgress);
      const state = useEditor.getState();
      const now = (kind === 'clip' ? removeAi(state.data, kind, target.id).clips : removeAi(state.data, kind, target.id).audio).find((c) => c.id === target.id);
      // 處理期間換了專案、片段被刪掉或改了範圍就不套用
      if (state.projectId !== projectId || !now) return;
      if (now.mediaId !== item.mediaId || now.in < from - 0.05 || now.out > to + 0.05) throw new Error('處理期間片段改過了，請再按一次');
      if (!ensureUnlocked(track)) return;
      commit((d) => {
        const x = { ...d, media: [...d.media, kind === 'clip' ? { ...made, origin: 'stem' as const } : made] };
        return kind === 'clip' ? withAiVoice(x, target.id, made.id, from, to) : withAiAudio(removeAi(x, kind, target.id), target.id, made.id, from);
      });
      toast('AI 降噪完成，播放聽聽看；不滿意可以拿掉', 'success');
    });

  const sameKind = targets.filter((t) => t.kind === target.kind);
  const applyAll = () => {
    const others = sameKind.filter((t) => t.id !== target.id && isDenoiseOn(t.denoise)).length;
    if (others && !window.confirm(`${others} 個片段已經有自己的降噪，套用後數值會被這一組取代（各自取樣的雜音和強度曲線保留）。要繼續嗎？（可以按 ⌘Z 復原）`)) return;
    commit((d) => sameKind.reduce((x, t) => (t.id === target.id ? x : update(x, t.kind, t.id, copyDenoise(denoise!, t.denoise), true)), d));
    toast(`已套用到 ${sameKind.length} 個片段`, 'success');
  };
  const saveLooks = (next: DenoiseLook[]) => {
    setLooks(next);
    try {
      localStorage.setItem(LOOK_KEY, JSON.stringify(next));
    } catch {
      /* 存不了就只在這次有效 */
    }
  };

  const spin = (key: string) => busy === key && <Loader2 className="size-3.5 animate-spin" />;
  const chip = (active: boolean) => `rounded-xl border-2 py-2 text-xs font-bold transition ${active ? 'border-brand bg-brand-soft/60 text-brand' : 'border-line text-ink-soft hover:border-ink-mute/40'}`;
  const head = 'text-xs font-extrabold text-ink-soft';
  const hint = 'mt-1 text-[11px] leading-relaxed text-ink-mute';
  const isLooping = loop && looping.current;
  const shown = compare && compare.id === target.id ? compare : null;

  return (
    <div className="p-4">
      <h2 className="text-sm font-extrabold">降噪</h2>
      <p className="mt-1 text-xs leading-relaxed text-ink-mute">把影片和人聲清乾淨一點。主軌、疊加、音訊片段都能用，預覽和匯出一致。</p>

      <LockedBanner track={track} />

      <div className="mt-3 flex items-center gap-2.5 rounded-2xl bg-sunken/70 p-2.5">
        {media.thumb && <img src={media.thumb} alt="" className="h-10 w-14 rounded-lg object-cover" />}
        <div className="min-w-0 text-xs">
          <div className="truncate font-bold">
            {target.label}：{media.name}
          </div>
          <div className="text-ink-mute">目前：{on ? `強度 ${strength}${denoise?.hum ? '・消哼聲' : ''}${denoise?.noise && denoise.subtract ? '・扣雜音' : ''}` : '未開啟'}</div>
        </div>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2">
        <button className={`flex items-center justify-center gap-1.5 ${chip(bypass)}`} aria-pressed={bypass} disabled={!on} onClick={() => setLook({ denoiseBypass: !bypass })}>
          <Volume2 className="size-3.5" /> {bypass ? '正在聽原聲' : '改聽原聲'}
        </button>
        <button className={`flex items-center justify-center gap-1.5 ${chip(isLooping)}`} aria-pressed={isLooping} onClick={listenLoop}>
          {isLooping ? <Square className="size-3.5" /> : <Repeat className="size-3.5" />} {isLooping ? '停止循環' : '循環播放這段'}
        </button>
      </div>

      <fieldset disabled={locked} className={locked ? 'pointer-events-none opacity-50' : ''}>
        <Button variant="secondary" size="sm" className="mt-3 w-full" disabled={!!busy} onClick={() => void suggest()}>
          {spin('suggest') || <Ear className="size-3.5" />}
          {busy === 'suggest' ? '分析中…' : '依背景雜訊為你推薦'}
        </Button>

        <div className="mt-4 grid grid-cols-4 gap-1.5">
          <button onClick={() => set(undefined)} aria-pressed={activePreset === 'none'} className={chip(activePreset === 'none')}>
            關閉
          </button>
          {PRESETS.map((p) => (
            <button key={p.id} onClick={() => set({ strength: p.strength })} aria-pressed={activePreset === p.id} className={chip(activePreset === p.id)}>
              {p.name}
            </button>
          ))}
        </div>
        <div className="mt-4">
          <Slider label="強度" value={strength} min={0} max={100} onStart={checkpoint} onChange={(v) => set({ strength: v }, false)} />
        </div>

        <div className="mt-5 border-t border-line pt-4" data-testid="ai-denoise">
          <div className={head}>AI 降噪</div>
          {aiBlocked ? (
            <p className={hint}>{aiBlocked}</p>
          ) : (
            <>
              <p className={hint}>用 RNNoise 模型分辨人聲和雜音，講話時的雜音也清得掉。在你的瀏覽器裡執行，不上傳。背景音樂會一起被清掉。</p>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {([[1, '清乾淨'], [0.7, '留一點環境音']] as const).map(([v, label]) => (
                  <button key={v} className={chip(aiMix === v)} aria-pressed={aiMix === v} onClick={() => setAiMix(v)}>
                    {label}
                  </button>
                ))}
              </div>
              <Button size="sm" className="mt-2 w-full" disabled={!!busy} onClick={() => void applyAi()}>
                {spin('ai')} {busy === 'ai' ? `處理中 ${Math.round(aiProgress * 100)}%` : aiOn ? '重新 AI 降噪' : '開始 AI 降噪'}
              </Button>
              {aiOn && (
                <button className="mt-1.5 text-[11px] font-bold text-brand" onClick={() => commit((d) => removeAi(d, aiClip ? 'clip' : 'audio', target.id))}>
                  拿掉 AI 降噪
                </button>
              )}
              {aiMissing && <p className="mt-1 text-[11px] font-semibold text-coral">這台裝置沒有處理好的聲音檔，或片段拉長超出範圍，目前播放原聲，請重新處理。</p>}
              {aiOn && !aiMissing && <p className={hint}>目前播放 AI 降噪後的聲音。下面和上面的降噪設定會再疊上去，聽起來太悶就按「關閉」。</p>}
            </>
          )}
        </div>

        <div className="mt-5 border-t border-line pt-4">
          <div className={head}>扣掉固定雜音</div>
          <p className={hint}>取一小段只有雜音（冷氣、風扇、底噪）的地方當樣本，從整段聲音扣掉，講話時也有效。</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button variant="secondary" size="sm" disabled={!!busy} onClick={() => void takeSample(true)}>
              {spin('sample')} 自動找安靜處
            </Button>
            <Button variant="secondary" size="sm" disabled={!!busy} onClick={() => void takeSample(false)}>
              用播放頭這裡
            </Button>
          </div>
          {denoise?.noise && (
            <div className="mt-2">
              <Slider label="扣除力道" value={denoise.subtract ?? 0} min={0} max={100} onStart={checkpoint} onChange={(v) => set({ subtract: v }, false)} />
              <button className="mt-1 text-[11px] font-bold text-brand" onClick={() => set({ noise: undefined, subtract: undefined })}>
                清除雜音樣本
              </button>
              <p className={hint}>力道太高聲音會發悶或出現水聲，調低一點。</p>
            </div>
          )}
          <NoiseLibrary denoise={denoise} set={(p) => set(p)} />
        </div>

        <div className="mt-5 border-t border-line pt-4">
          <div className={head}>電流哼聲與嘶聲</div>
          <div className="mt-2 grid grid-cols-4 gap-1.5">
            {([undefined, 60, 50] as const).map((hz) => (
              <button key={hz ?? 0} className={chip(denoise?.hum === hz)} aria-pressed={denoise?.hum === hz} onClick={() => set({ hum: hz })}>
                {hz ? `${hz} Hz` : '關'}
              </button>
            ))}
            <button className={chip(false)} disabled={!!busy} onClick={() => void findHum()}>
              {busy === 'hum' ? '偵測中' : '偵測'}
            </button>
          </div>
          <p className={hint}>台灣的電源是 60 Hz。</p>
          <div className="mt-2">
            <Slider label="壓高頻嘶聲" value={denoise?.hiss ?? 0} min={0} max={100} onStart={checkpoint} onChange={(v) => set({ hiss: v }, false)} />
          </div>
          <div className="mt-3">
            <Slider label="低頻切除（冷氣、風、碰麥克風）" value={denoise?.lowCut ?? 0} min={0} max={300} format={(v) => (v ? `${v} Hz 以下` : '關')} onStart={checkpoint} onChange={(v) => set({ lowCut: v || undefined }, false)} />
          </div>
          <div className="mt-3">
            <Slider label="去回音（殘響）" value={denoise?.reverb ?? 0} min={0} max={100} onStart={checkpoint} onChange={(v) => set({ reverb: v || undefined }, false)} />
            <p className={hint}>壓掉講完話後拖長的尾巴；太高會讓句尾變得突然。</p>
          </div>
        </div>

        <EnvSection denoise={denoise} target={target} set={(p) => set(p)} getSound={sound} seek={seek} />

        <details className="mt-5 border-t border-line pt-4">
          <summary className={`cursor-pointer ${head}`}>進階：雜訊閘與齒音</summary>
          <div className="mt-3 space-y-3">
            <Slider label="門檻（多小聲算雜音）" value={denoise?.threshold ?? Math.round((Math.log(Math.max(0.002, gate.threshold || 0.026) / 0.002) / Math.log(30)) * 100)} min={0} max={100} onStart={checkpoint} onChange={(v) => set({ threshold: v }, false)} />
            <Slider label="壓多少" value={denoise?.reduce ?? strength} min={0} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ reduce: v }, false)} />
            <Slider label="放開速度" value={denoise?.release ?? 250} min={50} max={800} format={(v) => `${v} 毫秒`} onStart={checkpoint} onChange={(v) => set({ release: v }, false)} />
            <label className="flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" checked={!!denoise?.deEss} onChange={(e) => set({ deEss: e.target.checked || undefined })} />
              壓低齒音（ㄙ、ㄘ、ㄒ）
            </label>
            <button className="text-[11px] font-bold text-brand" onClick={() => set({ threshold: undefined, reduce: undefined, release: undefined })}>
              改回跟著強度自動
            </button>
          </div>
          <p className={hint}>句子開頭或尾音被吃掉，就把門檻調低、放開速度調長。</p>
        </details>

        <div className="mt-5 border-t border-line pt-4">
          <Button variant="secondary" size="sm" className="w-full" disabled={!!busy || !on} onClick={() => void showCompare()}>
            {spin('compare')} 看降噪前後差多少
          </Button>
          {shown && (
            <div className="mt-2" data-testid="denoise-compare">
              <svg viewBox="0 0 240 60" preserveAspectRatio="none" className="h-16 w-full rounded-lg bg-sunken/60" role="img" aria-label="降噪前後波形">
                {shown.peaks.before.map((v, i) => {
                  const a = Math.max(1, Math.sqrt(v) * 58);
                  const b = Math.max(1, Math.sqrt(shown.peaks.after[i]) * 58);
                  return (
                    <g key={i}>
                      <rect x={i * 2} y={30 - a / 2} width={1.6} height={a} className={shown.peaks.cut[i] ? 'fill-amber-400/70' : 'fill-ink-mute/40'} />
                      <rect x={i * 2} y={30 - b / 2} width={1.6} height={b} className="fill-brand" />
                    </g>
                  );
                })}
              </svg>
              <p className={hint}>
                淡色是原聲、深色是降噪後，黃色是被壓低一半以上的地方。底噪 {shown.before} dB → {shown.after} dB（數字越小越安靜；看前 {COMPARE_SECONDS} 秒）。
                {shown.denoise !== denoise && ' 設定改過了，再按一次更新。'}
              </p>
            </div>
          )}
        </div>

        <div className="mt-5 border-t border-line pt-4">
          <div className={head}>我的降噪</div>
          <p className={hint}>同一支麥克風、同一個房間調一次就好，雜音樣本也一起存。只存在這台裝置。</p>
          <div className="mt-2 flex gap-2">
            <input className="min-w-0 flex-1 rounded-xl border border-line px-3 py-1.5 text-xs" placeholder="取個名字" aria-label="我的降噪名稱" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} />
            <Button
              size="sm"
              disabled={!on}
              onClick={() => {
                const look = makeDenoiseLook(uid(), name || `我的降噪 ${looks.length + 1}`, denoise!);
                saveLooks([look, ...looks].slice(0, 20));
                setName('');
                toast(`已存成「${look.name}」`, 'success');
              }}
            >
              儲存
            </Button>
          </div>
          {looks.map((look) => (
            <div key={look.id} className="mt-1.5 flex items-center gap-2 rounded-xl border border-line p-1.5 pl-3">
              <button
                className="min-w-0 flex-1 truncate text-left text-xs font-bold"
                onClick={() => {
                  commit((d) => update(d, target.kind, target.id, structuredClone(look.denoise), true));
                  toast(`已套用「${look.name}」`, 'success');
                }}
              >
                {look.name}
              </button>
              <button className="rounded-lg p-1.5 text-ink-mute hover:bg-red-50 hover:text-red-600" aria-label={`刪除我的降噪 ${look.name}`} onClick={() => saveLooks(looks.filter((l) => l.id !== look.id))}>
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button variant="secondary" size="sm" onClick={() => set(undefined)} disabled={!denoise}>
            重設
          </Button>
          <Button size="sm" onClick={applyAll} disabled={sameKind.length < 2 || !denoise}>
            套用到同類片段
          </Button>
        </div>
      </fieldset>

      <div className="mt-5 border-t border-line pt-4">
        <div className={head}>全部片段健檢</div>
        <Button variant="secondary" size="sm" className="mt-2 w-full" disabled={!!busy || !targets.length} onClick={() => void check()}>
          {busy.startsWith('check') ? `檢查中 ${busy.slice(6)}` : '檢查全部聲音'}
        </Button>
        {found?.length === 0 && <p className="mt-2 text-xs text-ink-mute">沒有發現問題。</p>}
        {!!found?.length && (
          <>
            <ul className="mt-2 space-y-1">
              {found.map((f) => (
                <li key={f.id}>
                  <label className="flex items-center gap-2 rounded-lg border border-line px-2 py-1.5 text-xs">
                    <input type="checkbox" checked={!skip.includes(f.id)} onChange={() => setSkip(skip.includes(f.id) ? skip.filter((x) => x !== f.id) : [...skip, f.id])} />
                    <span className="min-w-0 flex-1 truncate">{f.label}</span>
                    <span className="shrink-0 font-bold text-amber-700">{f.report.issues.map((i) => AUDIO_ISSUES[i]).join('、')}</span>
                  </label>
                </li>
              ))}
            </ul>
            <Button size="sm" className="mt-2 w-full" disabled={!!busy || !chosen.length} onClick={() => void fix()}>
              {spin('fix')} 處理勾選的 {chosen.length} 個
            </Button>
            <p className={hint}>每段最多聽前 {SCAN_SECONDS / 60} 分鐘，分成小段各自檢查。爆音和風聲會另存修復後的聲音（原檔不動）；疊加片段的爆音、風聲會改成靜音該片段，並把修復後的聲音放進對齊的音訊軌。</p>
          </>
        )}
      </div>
    </div>
  );
}

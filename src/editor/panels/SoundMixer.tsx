import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Loader2, Scale, Volume2, VolumeX } from 'lucide-react';
import type { AudioClip, MediaItem, ProjectData, TrackKey } from '../../lib/types';
import { audioCategoryOf, DUCK_AMOUNT, mainDuration } from '../../lib/timeline';
import { mixAudio } from '../../lib/offlineExport';
import { integratedLoudness } from '../../lib/lufs';
import { analyzeMixLoudness, applyMixGain } from '../../lib/mixLoudness';
import { addScene, balanceAdvice, captureScene, cleanScenes, GROUP_LABEL, GROUPS as ALL_GROUPS, loudnessVerdict, LOUDNESS_TARGETS, muteSummary, previewRows, removeScene, restoreSolo, sceneToPreset, scaleGroup, soloData, type Group as LvGroup, type GroupLufs, type SavedScene } from '../../lib/soundLevels';
import { uid } from '../../lib/format';
import { applyLevelMatch, matchVoiceLevels } from '../../lib/levelMatch';
import { Button, useToast } from '../../components/ui';
import { applyMixPreset, MIX_PRESETS, type MixPreset } from '../../lib/mixPresets';
import { SEAM_MAX } from '../../lib/seam';
import { useEditor } from '../store';
import { ensureUnlocked } from '../locks';

/**
 * 聲音大小：一次調整整組聲音（影片原聲、背景音樂、音效、朗讀配音），
 * 也可以展開逐條調整時間軸上的每段聲音。100% 是原本的音量，最大 200%。
 */

type Group = 'video' | 'music' | 'sfx' | 'voice';
const GROUPS: { id: Group; label: string; hint: string }[] = [
  { id: 'video', label: '影片原聲', hint: '主軌與疊加影片本身的聲音' },
  { id: 'music', label: '背景音樂', hint: '配樂與你加入的音樂' },
  { id: 'sfx', label: '音效', hint: '叮、咻等短音效' },
  { id: 'voice', label: '朗讀配音', hint: '文字朗讀產生的人聲' },
];

const groupOfAudio = (m: MediaItem | undefined): Exclude<Group, 'video'> => audioCategoryOf(m);
const trackKeyOf = (g: Exclude<Group, 'video'>): TrackKey => `audio-${g}`;

function members(d: ProjectData, g: Group) {
  const media = new Map(d.media.map((m) => [m.id, m]));
  if (g === 'video') {
    const isVideo = (id: string) => media.get(id)?.kind === 'video';
    return { clips: d.clips.filter((c) => isVideo(c.mediaId)), overlays: d.overlays.filter((o) => isVideo(o.mediaId)), audio: [] as AudioClip[] };
  }
  return { clips: [], overlays: [], audio: d.audio.filter((a) => groupOfAudio(media.get(a.mediaId)) === g) };
}

function setGroupVolume(d: ProjectData, g: Group, volume: number): ProjectData {
  const m = members(d, g);
  const ids = new Set([...m.clips, ...m.overlays, ...m.audio].map((x) => x.id));
  return {
    ...d,
    clips: d.clips.map((c) => (ids.has(c.id) ? { ...c, volume } : c)),
    overlays: d.overlays.map((o) => (ids.has(o.id) ? { ...o, volume } : o)),
    audio: d.audio.map((a) => (ids.has(a.id) ? { ...a, volume } : a)),
  };
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

function VolumeRow({
  label,
  hint,
  value,
  mixed,
  onStart,
  onChange,
  onToggleMute,
}: {
  label: string;
  hint?: string;
  value: number;
  mixed?: boolean;
  onStart: () => void;
  onChange: (v: number) => void;
  onToggleMute: () => void;
}) {
  const muted = value === 0;
  return (
    <div>
      <div className="flex items-center gap-2">
        <button
          onClick={onToggleMute}
          className={`grid size-7 shrink-0 place-items-center rounded-lg transition ${muted ? 'bg-brand-soft text-brand' : 'text-ink-soft hover:bg-sunken hover:text-ink'}`}
          aria-label={muted ? `取消靜音：${label}` : `靜音：${label}`}
          aria-pressed={muted}
          title={muted ? '取消靜音' : '靜音'}
        >
          {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="truncate font-bold">{label}</span>
            <span className="shrink-0 font-semibold text-ink-soft tabular-nums">{mixed ? '各自不同' : pct(value)}</span>
          </div>
          {hint && <div className="truncate text-[11px] text-ink-mute">{hint}</div>}
        </div>
      </div>
      <input
        type="range"
        min={0}
        max={200}
        step={5}
        value={Math.round(value * 100)}
        aria-label={`${label}音量`}
        onPointerDown={onStart}
        onKeyDown={onStart}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        className="mt-1.5 w-full accent-brand"
      />
    </div>
  );
}

export function SoundMixer() {
  const data = useEditor((s) => s.data);
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [leveling, setLeveling] = useState(false);
  const [scenes, setScenes] = useState<SavedScene[]>(() => {
    try {
      return cleanScenes(JSON.parse(localStorage.getItem('pianke.mixScenes') ?? '[]'));
    } catch {
      return [];
    }
  });
  const keepScenes = (next: SavedScene[]) => {
    try {
      localStorage.setItem('pianke.mixScenes', JSON.stringify(next));
    } catch {
      return toast('瀏覽器空間不足，場景沒有存成功', 'error');
    }
    setScenes(next);
  };
  const [sceneName, setSceneName] = useState('');
  const [pending, setPending] = useState<MixPreset | null>(null);
  const [target, setTarget] = useState<number>(() => {
    const v = Number(localStorage.getItem('pianke.mixTarget'));
    return (LOUDNESS_TARGETS as readonly number[]).includes(v) ? v : -14;
  });
  const [analysis, setAnalysis] = useState<{ base: ProjectData; overall: number | null; groups: GroupLufs } | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [solo, setSolo] = useState<{ group: LvGroup; saved: Record<string, number> } | null>(null);
  const soloRef = useRef(solo);
  soloRef.current = solo;
  // 離開面板時結束獨奏，避免聲音一直被關著
  useEffect(() => () => {
    if (soloRef.current) useEditor.getState().live((d) => restoreSolo(d, soloRef.current!.saved));
  }, []);
  // 記住靜音前的音量，取消靜音時還原
  const before = useRef(new Map<string, number>());
  const { checkpoint, live, select } = useEditor.getState();

  const groups = GROUPS.map((g) => {
    const m = members(data, g.id);
    const vols = [...m.clips, ...m.overlays, ...m.audio].map((x) => x.volume);
    return { ...g, count: vols.length, value: vols[0] ?? 1, mixed: vols.some((v) => Math.abs(v - vols[0]) > 0.001) };
  }).filter((g) => g.count > 0);

  const media = new Map(data.media.map((m) => [m.id, m]));
  const tracks = [...data.audio].sort((a, b) => a.start - b.start);

  const unlocked = (g: Group) => (g === 'video' ? ensureUnlocked('main', 'overlay') : ensureUnlocked(trackKeyOf(g)));
  const setGroup = (g: Group, v: number) => live((d) => setGroupVolume(d, g, v));
  const toggleGroup = (g: Group, value: number) => {
    if (!unlocked(g)) return;
    checkpoint();
    const key = 'g:' + g;
    if (value > 0) {
      before.current.set(key, value);
      setGroup(g, 0);
    } else setGroup(g, before.current.get(key) ?? (g === 'music' ? 0.5 : 1));
  };
  const voiceCount = tracks.filter((a) => groupOfAudio(media.get(a.mediaId)) === 'voice').length;
  const levelMatchVoices = async () => {
    if (!ensureUnlocked(trackKeyOf('voice'))) return;
    setLeveling(true);
    try {
      const base = useEditor.getState().data;
      const result = await matchVoiceLevels(base);
      if (useEditor.getState().data !== base) return toast('分析期間專案有變動，請再試一次', 'info');
      if (!result.volumes.size) return toast('沒有分析出可以拉齊的朗讀段落', 'info');
      useEditor.getState().commit((d) => applyLevelMatch(d, result));
      toast(`已拉齊 ${result.volumes.size} 段朗讀的音量`, 'success');
    } finally {
      setLeveling(false);
    }
  };
  const setTrack = (id: string, v: number) => live((d) => ({ ...d, audio: d.audio.map((a) => (a.id === id ? { ...a, volume: v } : a)) }));
  const toggleTrack = (a: AudioClip) => {
    if (!ensureUnlocked(trackKeyOf(groupOfAudio(media.get(a.mediaId))))) return;
    checkpoint();
    const key = 't:' + a.id;
    if (a.volume > 0) {
      before.current.set(key, a.volume);
      setTrack(a.id, 0);
    } else setTrack(a.id, before.current.get(key) ?? 1);
  };

  const catOf = (id: string) => audioCategoryOf(media.get(id));
  const mutes = muteSummary(data, catOf);
  const preview = pending ? previewRows(data, applyMixPreset(data, pending, catOf).data, catOf) : [];
  const applyPending = () => {
    if (!pending || !ensureUnlocked('main', 'audio-music', 'audio-voice', 'audio-sfx')) return;
    const r = applyMixPreset(useEditor.getState().data, pending, catOf);
    useEditor.getState().commit(() => r.data);
    toast(`已套用「${pending.label}」。不滿意可以按復原`, 'success');
    setPending(null);
  };
  const saveScene = () => {
    const sc = captureScene(useEditor.getState().data, catOf, sceneName, uid(), DUCK_AMOUNT);
    if (!sc) return;
    keepScenes(addScene(scenes, sc));
    setSceneName('');
    toast(`已存成場景「${sc.name}」`, 'success');
  };
  const toggleSolo = (g: LvGroup) => {
    const st = useEditor.getState();
    if (solo) {
      st.live((d) => restoreSolo(d, solo.saved));
      const same = solo.group === g;
      setSolo(null);
      if (same) return;
    }
    if (!ensureUnlocked('main', 'overlay', 'audio-music', 'audio-voice', 'audio-sfx')) return;
    const r = soloData(useEditor.getState().data, catOf, g);
    st.checkpoint();
    st.live(() => r.data);
    setSolo({ group: g, saved: r.saved });
  };
  const analyze = async () => {
    if (solo) return toast('請先結束「只聽」再分析', 'info');
    const base = useEditor.getState().data;
    const dur = mainDuration(base.clips);
    if (dur < 0.5) return toast('時間軸太短，沒辦法分析', 'info');
    setAnalyzing(true);
    const ctl = new AbortController();
    try {
      const overall = await analyzeMixLoudness(base, dur, ctl.signal);
      const groupsL: GroupLufs = {};
      for (const g of ALL_GROUPS) {
        const s = soloData(base, catOf, g);
        // 單獨量這一組：關掉自動閃避，量的是它自己的大小（說話時配樂另外還會自動壓低）
        const buf = await mixAudio({ ...s.data, duck: { ...(s.data.duck ?? {}), off: true } }, dur, ctl.signal);
        groupsL[g] = integratedLoudness(Array.from({ length: buf.numberOfChannels }, (_, ch) => buf.getChannelData(ch)), buf.sampleRate);
      }
      setAnalysis({ base, overall: overall?.lufs ?? null, groups: groupsL });
    } catch (e) {
      toast((e as Error).message || '分析失敗', 'error');
    } finally {
      setAnalyzing(false);
    }
  };
  const stale = !!analysis && analysis.base !== data;
  const advice = analysis ? balanceAdvice(analysis.groups) : null;
  const verdict = analysis ? loudnessVerdict(analysis.overall, target) : null;

  if (!groups.length) return null;

  return (
    <section className="mt-4 rounded-2xl border border-line p-3" aria-label="聲音大小">
      <h3 className="text-xs font-extrabold">聲音大小</h3>
      <div className="mt-3" data-testid="mix-presets">
        <div className="mb-1.5 text-[11px] font-bold text-ink-soft">混音場景（一鍵套用）</div>
        <div className="flex flex-wrap gap-1.5">
          {MIX_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              title={p.hint}
              data-testid={`mix-preset-${p.id}`}
              className="rounded-lg border border-line px-2.5 py-1 text-xs font-semibold hover:border-brand"
              onClick={() => setPending(p)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
      {scenes.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5" data-testid="mix-scenes">
          {scenes.map((x) => (
            <span key={x.id} className="inline-flex items-center overflow-hidden rounded-lg bg-brand-soft text-xs font-bold text-brand">
              <button type="button" data-testid={`scene-${x.name}`} className="px-2 py-1" onClick={() => setPending(sceneToPreset(x))}>{x.name}</button>
              <button type="button" aria-label={`刪除場景 ${x.name}`} data-testid={`scene-del-${x.name}`} className="px-1.5 py-1 hover:bg-brand/20" onClick={() => keepScenes(removeScene(scenes, x.id))}>×</button>
            </span>
          ))}
        </div>
      )}
      <div className="mt-2 flex gap-1.5">
        <input aria-label="場景名稱" data-testid="scene-name" maxLength={16} value={sceneName} onChange={(e) => setSceneName(e.target.value)} placeholder="把目前的音量存成我的場景" className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 text-xs" />
        <Button size="sm" variant="secondary" data-testid="scene-save" onClick={saveScene}>存場景</Button>
      </div>
      {pending && (
        <div className="mt-2 rounded-xl border border-brand/40 bg-brand-soft/20 p-3 text-xs" data-testid="scene-preview">
          <div className="font-extrabold">套用「{pending.label}」會變成：</div>
          <ul className="mt-1.5 space-y-0.5">
            {preview.map((r) => (
              <li key={r.group} className="flex justify-between tabular-nums" data-testid={`preview-${r.group}`}>
                <span>{GROUP_LABEL[r.group]}</span>
                <span className={r.changed ? 'font-bold text-brand' : 'text-ink-mute'}>{r.from == null ? '-' : pct(r.from)} → {r.to == null ? '-' : pct(r.to)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-ink-mute">{pending.hint}；說話時配樂{pending.duck.off ? '不' : ''}自動壓低。</p>
          <div className="mt-2 flex gap-1.5">
            <Button size="sm" data-testid="scene-apply" onClick={applyPending}>套用</Button>
            <Button size="sm" variant="secondary" onClick={() => setPending(null)}>取消</Button>
          </div>
        </div>
      )}
      {mutes.text && (
        <div className="mt-2 rounded-lg bg-amber-50 p-2 text-[11px] text-amber-800" data-testid="mute-summary">⚠ 目前有靜音：{mutes.text}。匯出前確認是你要的。</div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5" data-testid="solo-bar">
        <span className="text-[11px] font-bold text-ink-soft">只聽</span>
        {groups.map((g) => (
          <button key={g.id} type="button" aria-pressed={solo?.group === g.id} data-testid={`solo-${g.id}`} onClick={() => toggleSolo(g.id)} className={`rounded-lg px-2 py-1 text-[11px] font-bold ${solo?.group === g.id ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-brand'}`}>{g.label}</button>
        ))}
      </div>
      {solo && <p className="mt-1 text-[11px] font-bold text-brand" data-testid="solo-note">獨奏中：其他組暫時是 0。再按一次結束；匯出前請先結束。</p>}
      <div className="mt-3 rounded-xl bg-sunken p-3" data-testid="level-check">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-extrabold text-ink-soft">響度檢查</div>
          <label className="flex items-center gap-1 text-[11px] font-bold text-ink-soft">目標
            <select data-testid="lufs-target" value={target} onChange={(e) => { setTarget(Number(e.target.value)); try { localStorage.setItem('pianke.mixTarget', e.target.value); } catch { /* 存不了就算了 */ } }} className="h-7 rounded-lg border border-line bg-surface px-1 text-xs font-normal">
              {LOUDNESS_TARGETS.map((t) => <option key={t} value={t}>{t} LUFS</option>)}
            </select>
          </label>
          <Button size="sm" variant="secondary" data-testid="level-run" disabled={analyzing} onClick={analyze}>{analyzing ? '分析中…' : '分析'}</Button>
        </div>
        {analysis && (
          <div className="mt-2 space-y-1 text-[11px]" data-testid="level-result">
            {stale && <div className="text-amber-700">分析之後專案有變動，數字可能過時，請重新分析。</div>}
            <ul className="grid grid-cols-2 gap-x-3 tabular-nums">
              {ALL_GROUPS.filter((g) => groups.some((x) => x.id === g)).map((g) => (
                <li key={g} className="flex justify-between"><span>{GROUP_LABEL[g]}</span><span data-testid={`lufs-${g}`}>{analysis.groups[g] == null ? '量不出' : `${Math.round(analysis.groups[g]! * 10) / 10} LUFS`}</span></li>
              ))}
            </ul>
            {advice && (
              <div className={advice.kind === 'ok' ? 'text-mint' : 'text-amber-700'} data-testid="balance-advice">
                {advice.kind === 'ok' ? '✓ ' : '⚠ '}{advice.text}
                {advice.kind !== 'ok' && <button type="button" data-testid="balance-apply" className="ml-2 rounded bg-surface px-1.5 py-0.5 font-bold text-ink-soft hover:text-brand" onClick={() => { useEditor.getState().commit((d) => scaleGroup(d, catOf, 'music', advice.musicFactor)); toast('已調整配樂音量，可以再分析一次確認', 'success'); }}>照建議調配樂</button>}
              </div>
            )}
            {verdict && (
              <div className={verdict.kind === 'ok' ? 'text-mint' : 'text-amber-700'} data-testid="level-verdict">
                {verdict.kind === 'ok' ? '✓ ' : verdict.kind === 'unknown' ? '' : '⚠ '}{verdict.text}
                {(verdict.kind === 'loud' || verdict.kind === 'quiet') && <button type="button" data-testid="level-apply" className="ml-2 rounded bg-surface px-1.5 py-0.5 font-bold text-ink-soft hover:text-brand" onClick={() => { useEditor.getState().commit((d) => applyMixGain(d, verdict.gain)); toast(`已把整體音量乘上 ${verdict.gain}，可以再分析一次確認`, 'success'); }}>整體調到目標</button>}
              </div>
            )}
            <p className="text-ink-mute">各組是單獨混出來量的；說話時配樂還會自動壓低。這是用數字量，不是聽得懂內容。</p>
          </div>
        )}
      </div>
      <div className="mt-3 space-y-4">
        {groups.map((g) => (
          <VolumeRow
            key={g.id}
            label={g.label}
            hint={`${g.hint}・${g.count} 段`}
            value={g.value}
            mixed={g.mixed}
            onStart={() => unlocked(g.id) && checkpoint()}
            onChange={(v) => setGroup(g.id, v)}
            onToggleMute={() => toggleGroup(g.id, g.value)}
          />
        ))}
      </div>
      {tracks.some((a) => groupOfAudio(media.get(a.mediaId)) === 'music') && (
        <div className="mt-4 border-t border-line pt-3">
          <label className="flex items-center gap-2 text-xs font-bold">
            <input
              type="checkbox"
              className="accent-brand"
              checked={!data.duck?.off}
              onChange={(e) => useEditor.getState().commit((d) => ({ ...d, duck: { ...d.duck, off: !e.target.checked } }))}
            />
            有人說話時自動壓低配樂
          </label>
          {!data.duck?.off && (
            <label className="mt-2 block text-[11px] text-ink-mute">
              <span className="flex justify-between">
                <span>說話時配樂剩下</span>
                <span className="font-semibold tabular-nums">{pct(data.duck?.amount ?? DUCK_AMOUNT)}</span>
              </span>
              <input
                type="range"
                min={0}
                max={80}
                step={5}
                aria-label="說話時配樂音量"
                className="mt-1 w-full accent-brand"
                value={Math.round((data.duck?.amount ?? DUCK_AMOUNT) * 100)}
                onPointerDown={checkpoint}
                onKeyDown={checkpoint}
                onChange={(e) => live((d) => ({ ...d, duck: { ...d.duck, amount: Number(e.target.value) / 100 } }))}
              />
            </label>
          )}
        </div>
      )}
      {tracks.some((a) => groupOfAudio(media.get(a.mediaId)) === 'voice') && (
        <div className="mt-4 border-t border-line pt-3">
          <label className="flex items-center gap-2 text-xs font-bold">
            <input
              type="checkbox"
              className="accent-brand"
              data-testid="duck-original"
              checked={(data.duck?.original ?? 1) < 1}
              onChange={(e) => useEditor.getState().commit((d) => ({ ...d, duck: { ...d.duck, original: e.target.checked ? 0.3 : undefined } }))}
            />
            有旁白時自動壓低影片原聲
          </label>
          {(data.duck?.original ?? 1) < 1 && (
            <label className="mt-2 block text-[11px] text-ink-mute">
              <span className="flex justify-between"><span>旁白時原聲剩下</span><span className="font-semibold tabular-nums">{pct(data.duck!.original!)}</span></span>
              <input type="range" min={0} max={80} step={5} aria-label="旁白時原聲音量" className="mt-1 w-full accent-brand" value={Math.round(data.duck!.original! * 100)} onPointerDown={checkpoint} onKeyDown={checkpoint} onChange={(e) => live((d) => ({ ...d, duck: { ...d.duck, original: Number(e.target.value) / 100 } }))} />
            </label>
          )}
        </div>
      )}
      <div className="mt-4 border-t border-line pt-3">
        <label className="block text-[11px] text-ink-mute">
          <span className="flex justify-between">
            <span className="font-bold text-ink">剪接點音訊淡化（消除啪聲）</span>
            <span className="font-semibold tabular-nums">{data.seam ? `${Math.round(data.seam * 1000)} 毫秒` : '關'}</span>
          </span>
          <input
            type="range"
            min={0}
            max={Math.round(SEAM_MAX * 100)}
            step={1}
            aria-label="剪接點音訊淡化"
            data-testid="seam-slider"
            className="mt-1 w-full accent-brand"
            value={Math.round((data.seam ?? 0) * 100)}
            onPointerDown={checkpoint}
            onKeyDown={checkpoint}
            onChange={(e) => live((d) => ({ ...d, seam: Number(e.target.value) / 100 || undefined }))}
          />
          <span className="block leading-relaxed">主軌片段接在一起的地方，聲音在切點前後各淡出、淡入一小段，切點的「啪」聲會消失。設太大切點會有一小段變小聲，一般 20～50 毫秒就夠；有轉場的地方不受影響。</span>
        </label>
      </div>
      {voiceCount > 1 && (
        <Button variant="secondary" size="sm" className="mt-3 w-full" disabled={leveling} onClick={levelMatchVoices}>
          {leveling ? <Loader2 className="size-3.5 animate-spin" /> : <Scale className="size-3.5" />}
          {leveling ? '分析音量中…' : `朗讀音量自動拉齊（${voiceCount} 段）`}
        </Button>
      )}
      {tracks.length > 0 && (
        <>
          <button onClick={() => setOpen(!open)} aria-expanded={open} className="mt-4 flex w-full items-center justify-between border-t border-line pt-3 text-xs font-bold text-ink-soft hover:text-ink">
            逐條調整（{tracks.length} 段聲音）
            <ChevronDown className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
          {open && (
            <div className="mt-3 space-y-4">
              {tracks.map((a) => {
                const m = media.get(a.mediaId);
                return (
                  <div key={a.id} onClick={() => select({ type: 'audio', id: a.id })}>
                    <VolumeRow
                      label={m?.name ?? '聲音'}
                      hint={`${GROUPS.find((g) => g.id === groupOfAudio(m))!.label}・從 ${a.start.toFixed(1)} 秒開始`}
                      value={a.volume}
                      onStart={() => ensureUnlocked(trackKeyOf(groupOfAudio(m))) && checkpoint()}
                      onChange={(v) => setTrack(a.id, v)}
                      onToggleMute={() => toggleTrack(a)}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
      <p className="mt-3 text-[11px] leading-relaxed text-ink-mute">100% 是原本的音量。單一片段也可以在時間軸點選後，於右側屬性調整。</p>
    </section>
  );
}

import { useRef, useState } from 'react';
import { ChevronDown, Loader2, Scale, Volume2, VolumeX } from 'lucide-react';
import type { AudioClip, MediaItem, ProjectData, TrackKey } from '../../lib/types';
import { audioCategoryOf, DUCK_AMOUNT } from '../../lib/timeline';
import { applyLevelMatch, matchVoiceLevels } from '../../lib/levelMatch';
import { Button, useToast } from '../../components/ui';
import { applyMixPreset, MIX_PRESETS } from '../../lib/mixPresets';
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
              onClick={() => {
                if (!ensureUnlocked('main', 'audio-music', 'audio-voice', 'audio-sfx')) return;
                const r = applyMixPreset(useEditor.getState().data, p, (id) => audioCategoryOf(media.get(id)));
                useEditor.getState().commit(() => r.data);
                toast(`已套用「${p.label}」：${p.hint}。不滿意可以按復原`, 'success');
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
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

import { useEffect, useMemo, useRef, useState } from 'react';
import { saveLocalFile } from '../../lib/localMedia';
import { Check, Loader2, Music2, Pause, Play, Plus, Search, Star, Trash2, UploadCloud } from 'lucide-react';
import { applyAutoSfx, removeAutoSfx } from '../../lib/autoSfx';
import { layoutMain } from '../../lib/timeline';
import { loadPrefs, pushRecent, savePrefs, toggleFav } from '../../lib/soundPrefs';
import { api } from '../../lib/api';
import { formatTime, uid } from '../../lib/format';
import { audioPeaks, probe } from '../../lib/media';
import { unreadableHint } from '../../lib/mediaFiles';
import { importOrReuse } from '../mediaImport';
import { alignedTrackOffset } from '../../lib/musicAlign';
import { recommendMusic } from '../../lib/musicRecommend';
import { mainDuration } from '../../lib/timeline';
import type { LibraryTrack, MediaItem } from '../../lib/types';
import { useToast } from '../../components/ui';
import { Chips } from '../Inspector';
import { useEditor } from '../store';
import { ensureUnlocked } from '../locks';
import { PanelNav, panelContentClass, PanelShell } from '../PanelNav';
import { AudioProTools } from './AudioProTools';
import { VisualRecommend } from './VisualRecommend';
import { SoundMixer } from './SoundMixer';

// 卡片封面：沒有真實封面圖，用調色盤裡的既有顏色依 id 雜湊出固定的漸層，同一首歌永遠同一張「封面」
const COVERS = [
  'linear-gradient(135deg, var(--color-brand), var(--color-coral))',
  'linear-gradient(135deg, var(--color-mint), var(--color-track-overlay-edge))',
  'linear-gradient(135deg, var(--color-sun), var(--color-coral))',
  'linear-gradient(135deg, var(--color-track-sticker-edge), var(--color-brand))',
  'linear-gradient(135deg, var(--color-mint), var(--color-sun))',
  'linear-gradient(135deg, var(--color-track-overlay-edge), var(--color-track-sticker-edge))',
];
function coverFor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return COVERS[h % COVERS.length];
}

const FAV = '★ 收藏';
const RECENT = '最近使用';

type Tab = 'music' | 'sfx' | 'mine' | 'mixer' | 'tools';
const TABS: { id: Tab; label: string }[] = [
  { id: 'music', label: '配樂' },
  { id: 'sfx', label: '音效' },
  { id: 'mine', label: '我的音樂' },
  { id: 'mixer', label: '聲音大小' },
  { id: 'tools', label: '音訊工具' },
];

/** 把音樂庫的曲目加到音訊軌：同一首只建立一次素材 */
function addTrack(track: LibraryTrack) {
  const existing = useEditor.getState().data.media.find((m) => m.url === track.url);
  const media: MediaItem = existing ?? { id: uid(), name: track.title, kind: 'audio', url: track.url, duration: track.duration, origin: 'library', peaks: track.peaks, bpm: track.bpm ?? undefined };
  return placeAudio(media, track.category === 'music');
}

/** 從播放頭放到音訊軌；配樂會自動配合影片長度並淡出，音效保持原長 */
function placeAudio(media: MediaItem, isMusic: boolean) {
  if (!ensureUnlocked(isMusic ? 'audio-music' : 'audio-sfx')) return false;
  const { data, time, commit, select } = useEditor.getState();
  const existing = data.media.some((m) => m.id === media.id);
  const remaining = mainDuration(data.clips) - time;
  // 配樂且有波形資料時，讓配樂的高潮對齊影片下一個智能剪輯標記的重點特寫；
  // 還沒跑過智能剪輯、沒有重點特寫可以對齊時回傳 0，維持原本從頭播放
  const inOffset = isMusic && media.peaks ? alignedTrackOffset({ peaks: media.peaks, duration: media.duration }, data.clips, time) : 0;
  const available = media.duration - inOffset;
  const placedDuration = isMusic && remaining > 1 ? Math.min(available, remaining) : available;
  const clip = {
    id: uid(),
    mediaId: media.id,
    start: time,
    in: inOffset,
    out: inOffset + placedDuration,
    volume: isMusic ? 0.5 : 1,
    fadeIn: isMusic ? 0.5 : 0,
    fadeOut: isMusic ? Math.min(2, placedDuration / 4) : 0,
  };
  commit((d) => ({ ...d, media: existing ? d.media : [...d.media, media], audio: [...d.audio, clip] }));
  select({ type: 'audio', id: clip.id });
}

export function MusicPanel({ seek }: { seek: (t: number) => void }) {
  const toast = useToast();
  const [items, setItems] = useState<LibraryTrack[] | null>(null);
  const [license, setLicense] = useState('');
  const [tab, setTab] = useState<Tab>('music');
  const [mood, setMood] = useState('全部');
  const [query, setQuery] = useState('');
  const [playing, setPlaying] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [added, setAdded] = useState<string | null>(null);
  const [prefs, setPrefs] = useState(() => loadPrefs());
  const updatePrefs = (next: typeof prefs) => {
    setPrefs(next);
    savePrefs(next);
  };
  const audio = useRef<HTMLAudioElement | null>(null);
  const projectId = useEditor((s) => s.projectId);
  const allMedia = useEditor((s) => s.data.media);
  const audioClips = useEditor((s) => s.data.audio);
  const captions = useEditor((s) => s.data.captions);
  const videoClips = useEditor((s) => s.data.clips);
  const mine = useMemo(() => allMedia.filter((m) => m.kind === 'audio' && m.origin === 'upload'), [allMedia]);
  const usedAudio = useMemo(() => new Set(audioClips.map((a) => a.mediaId)), [audioClips]);
  const [uploading, setUploading] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api
      .music()
      .then((r) => {
        setItems(r.items);
        setLicense(r.license);
      })
      .catch((e) => toast(e.message, 'error'));
    return () => audio.current?.pause();
  }, []);

  // 為你推薦：規則式比對字幕內容猜氣氛、用語速猜節奏，不呼叫任何 AI API，只在「配樂」分類顯示
  const recommended = useMemo(
    () => (tab === 'music' ? recommendMusic({ captions, clips: videoClips }, items ?? []) : []),
    [tab, captions, videoClips, items],
  );
  const inTab = useMemo(() => (items ?? []).filter((t) => t.category === tab), [items, tab]);
  const moods = useMemo(() => ['全部', FAV, RECENT, ...new Set(inTab.map((t) => t.mood))], [inTab]);
  const matchesMood = (t: LibraryTrack) => (mood === '全部' ? true : mood === FAV ? prefs.favs.includes(t.id) : mood === RECENT ? prefs.recent.includes(t.id) : t.mood === mood);
  const list = inTab
    .filter((t) => matchesMood(t) && (!query || `${t.title}${t.desc}${t.mood}`.includes(query)))
    .sort((a, b) => (mood === RECENT ? prefs.recent.indexOf(a.id) - prefs.recent.indexOf(b.id) : 0));

  const toggle = (t: { id: string; url: string; duration: number }) => {
    if (playing === t.id) {
      audio.current?.pause();
      setPlaying(null);
      return;
    }
    audio.current?.pause();
    const a = new Audio(t.url);
    a.volume = 0.8;
    a.ontimeupdate = () => setProgress(a.currentTime / (a.duration || t.duration));
    a.onended = () => setPlaying(null);
    a.play().catch(() => setPlaying(null));
    audio.current = a;
    setProgress(0);
    setPlaying(t.id);
  };

  const flash = (id: string) => {
    setAdded(id);
    setTimeout(() => setAdded((x) => (x === id ? null : x)), 1500);
  };
  const [autoT, setAutoT] = useState(true);
  const [autoS, setAutoS] = useState(true);
  const hasAuto = audioClips.some((a) => a.role === 'auto');
  const runAutoSfx = () => {
    if (!items || !ensureUnlocked('audio-sfx')) return;
    const st = useEditor.getState();
    const junctions = layoutMain(st.data.clips).filter((c) => c.transition && c.index > 0).map((c) => ({ time: c.start, type: c.transition!.type }));
    const r = applyAutoSfx(st.data, items, { transitions: autoT, stickers: autoS }, junctions);
    if (!r.added) return toast('沒有找到可以配音效的轉場或貼紙', 'info');
    st.commit(() => r.data);
    toast(`已加入 ${r.added} 個音效，不滿意可以按復原，或按「移除自動音效」`, 'success');
  };
  const add = (t: LibraryTrack) => {
    if (addTrack(t) === false) return;
    flash(t.id);
    updatePrefs(pushRecent(prefs, t.id));
  };
  const addMine = (m: MediaItem) => placeAudio(m, true) !== false && flash(m.id);

  // 上傳自己的音樂：存成這個專案的音訊素材，並先算好波形
  const upload = async (files: FileList | File[]) => {
    if (!projectId) return;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('audio/')) {
        toast(`不是音訊檔：${file.name}`, 'error');
        continue;
      }
      setUploading((u) => [...u, file.name]);
      const local = URL.createObjectURL(file);
      try {
        const { media: m, reused } = await importOrReuse(file, async () => {
          const [meta, peaks] = await Promise.all([probe(local, 'audio'), audioPeaks(file)]).catch(() => {
            throw new Error(unreadableHint(file.name, file.type));
          });
          // 本機優先：音樂檔只存在這台裝置，不上傳到伺服器
          const id = uid();
          const { url, local: stored } = await saveLocalFile(id, file, file.name);
          const item: MediaItem = { id, name: file.name.replace(/\.[^.]+$/, ''), kind: 'audio', url, origin: 'upload', peaks, local: stored, ...meta };
          useEditor.getState().commit((d) => ({ ...d, media: [...d.media, item] }));
          return item;
        });
        toast(reused ? `沿用素材庫裡的「${m.name}」` : `已加入「${m.name}」`, reused ? 'info' : 'success');
      } catch (err) {
        toast((err as Error).message || `無法讀取 ${file.name}`, 'error');
      } finally {
        URL.revokeObjectURL(local);
        setUploading((u) => u.filter((x) => x !== file.name));
      }
    }
  };
  const removeMine = (m: MediaItem) => {
    if (playing === m.id) (audio.current?.pause(), setPlaying(null));
    useEditor.getState().commit((d) => ({ ...d, media: d.media.filter((x) => x.id !== m.id), audio: d.audio.filter((a) => a.mediaId !== m.id) }));
  };

  return (
    <PanelShell>
      <PanelNav sections={TABS} value={tab} onChange={(t) => (setTab(t), setMood('全部'))} />
      <div className={panelContentClass}>
      {tab === 'tools' && <AudioProTools seek={seek} />}
      {tab === 'mixer' && <>
        <h2 className="text-sm font-extrabold">聲音大小</h2>
        <SoundMixer />
      </>}
      {tab === 'mine' && (
        <div>
          <h2 className="text-sm font-extrabold">我的音樂</h2>
          <button
            onClick={() => fileInput.current?.click()}
            onDragOver={(e) => (e.preventDefault(), setOver(true))}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              upload(e.dataTransfer.files);
            }}
            className={`flex w-full flex-col items-center gap-1.5 rounded-2xl border-2 border-dashed px-3 py-5 text-center transition ${over ? 'border-brand bg-brand-soft/40' : 'border-line hover:border-brand/50 hover:bg-sunken/50'}`}
          >
            <UploadCloud className="size-6 text-brand" />
            <span className="text-sm font-bold">上傳音樂</span>
            <span className="text-[11px] text-ink-mute">點一下選擇，或把 MP3、WAV、M4A 拖進來</span>
          </button>
          <input ref={fileInput} type="file" multiple accept="audio/*" className="hidden" onChange={(e) => (e.target.files && upload(e.target.files), (e.target.value = ''))} />

          <ul className="mt-4 space-y-2">
            {uploading.map((name) => (
              <li key={name} className="flex items-center gap-2 rounded-2xl border border-line bg-surface p-3 text-xs text-ink-soft">
                <Loader2 className="size-4 animate-spin text-brand" /> 正在上傳 {name}…
              </li>
            ))}
            {mine.length === 0 && uploading.length === 0 && (
              <li className="flex flex-col items-center gap-2 py-6 text-center text-xs text-ink-mute">
                <Music2 className="size-6 text-ink-mute/60" />
                還沒有上傳的音樂
              </li>
            )}
            {mine.map((m) => {
              const active = playing === m.id;
              return (
                <li key={m.id} className={`rounded-2xl border p-2.5 transition ${active ? 'border-brand/50 bg-brand-soft/30' : 'border-line bg-surface hover:border-brand/30'}`}>
                  <div className="flex items-center gap-2.5">
                    <button
                      onClick={() => toggle(m)}
                      className={`grid size-9 shrink-0 place-items-center rounded-full transition ${active ? 'bg-brand text-white' : 'bg-sunken text-ink hover:bg-brand-soft hover:text-brand'}`}
                      aria-label={active ? `暫停 ${m.name}` : `試聽 ${m.name}`}
                    >
                      {active ? <Pause className="size-4" fill="currentColor" /> : <Play className="ml-0.5 size-4" fill="currentColor" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold">{m.name}</div>
                      <div className="text-[11px] text-ink-mute">
                        {formatTime(m.duration)}
                        {usedAudio.has(m.id) && ' · 已在音訊軌'}
                      </div>
                    </div>
                    <button
                      onClick={() => removeMine(m)}
                      className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-mute transition hover:bg-red-50 hover:text-red-600"
                      aria-label={`刪除 ${m.name}`}
                      title="從專案移除"
                    >
                      <Trash2 className="size-4" />
                    </button>
                    <button
                      onClick={() => addMine(m)}
                      className={`grid size-8 shrink-0 place-items-center rounded-lg text-white transition ${added === m.id ? 'bg-mint' : 'bg-brand hover:bg-brand-hover'}`}
                      aria-label={`把 ${m.name} 加到音訊軌`}
                    >
                      {added === m.id ? <Check className="size-4" /> : <Plus className="size-4" />}
                    </button>
                  </div>
                  {m.peaks && <Waveform peaks={m.peaks} progress={active ? progress : 0} />}
                </li>
              );
            })}
          </ul>
          <p className="mt-4 text-[11px] leading-relaxed text-ink-mute">
            請上傳你擁有版權或已取得授權的音樂。加入時會從播放頭開始，自動配合影片長度並淡出，之後可以在音訊軌調整。
          </p>
        </div>
      )}
      {(tab === 'music' || tab === 'sfx') && (
        <>
          <h2 className="text-sm font-extrabold">{tab === 'music' ? '配樂' : '音效'}</h2>
          <p className="mt-1 text-xs text-ink-mute">無版權音樂，可免費用於個人與商業影片。</p>
          {recommended.length > 0 && (
            <div className="mt-3">
              <div className="mb-2 text-xs font-extrabold text-ink-soft">為你推薦</div>
              <ul className="space-y-1.5">
                {recommended.map(({ track: t, reason }) => {
                  const active = playing === t.id;
                  return (
                    <li key={t.id} className="flex items-center gap-2.5 rounded-xl bg-surface p-2">
                      <button
                        onClick={() => toggle(t)}
                        className={`grid size-8 shrink-0 place-items-center rounded-full transition ${active ? 'bg-brand text-white' : 'bg-sunken text-ink hover:bg-brand-soft hover:text-brand'}`}
                        aria-label={active ? `暫停 ${t.title}` : `試聽 ${t.title}`}
                      >
                        {active ? <Pause className="size-3.5" fill="currentColor" /> : <Play className="ml-0.5 size-3.5" fill="currentColor" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold">{t.title}</div>
                        <div className="truncate text-[11px] text-ink-mute">{reason}</div>
                      </div>
                      <button
                        onClick={() => add(t)}
                        className={`grid size-7 shrink-0 place-items-center rounded-full text-white transition ${added === t.id ? 'bg-mint' : 'bg-brand hover:bg-brand-hover'}`}
                        aria-label={`把 ${t.title} 加到音訊軌`}
                      >
                        {added === t.id ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {tab === 'music' && items && <VisualRecommend items={items} add={add} />}
          {tab === 'sfx' && (
            <div className="mt-3 rounded-xl bg-sunken p-3" data-testid="auto-sfx">
              <div className="text-xs font-extrabold text-ink-soft">一鍵配音效</div>
              <div className="mt-2 flex gap-4 text-xs font-semibold">
                <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-brand" checked={autoT} onChange={(e) => setAutoT(e.target.checked)} />轉場</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-brand" checked={autoS} onChange={(e) => setAutoS(e.target.checked)} />貼紙</label>
              </div>
              <div className="mt-2 flex gap-1.5">
                <button type="button" onClick={runAutoSfx} disabled={!items || (!autoT && !autoS)} data-testid="auto-sfx-run" className="rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">為轉場與貼紙配音效</button>
                {hasAuto && <button type="button" onClick={() => useEditor.getState().commit((d) => removeAutoSfx(d))} className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold hover:border-brand">移除自動音效</button>}
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-ink-mute">依轉場種類挑音效（滑動配咻、故障配電流聲…），貼紙出現時配「啵」；太近的只留一個。重按會先清掉上次自動加的。</p>
            </div>
          )}
          <label className="mt-3 flex h-9 items-center gap-2 rounded-xl border border-line bg-surface px-3 focus-within:border-brand">
            <Search className="size-4 text-ink-mute" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜尋名稱或風格" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
          </label>
          <div className="mt-3">
            <Chips options={moods.map((m) => ({ id: m, label: m }))} value={mood} onChange={setMood} />
          </div>

          {items === null && (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-ink-mute">
              <Loader2 className="size-4 animate-spin" /> 載入中…
            </div>
          )}
          {items !== null && list.length === 0 && <p className="py-8 text-center text-xs text-ink-mute">找不到符合的{tab === 'music' ? '配樂' : '音效'}</p>}
          <div className="mt-4 grid grid-cols-3 gap-2">
            {list.map((t) => {
              const active = playing === t.id;
              return (
                <div key={t.id} className="group">
                  <button
                    onClick={() => toggle(t)}
                    aria-label={active ? `暫停 ${t.title}` : `試聽 ${t.title}`}
                    className={`relative block aspect-square w-full overflow-hidden rounded-2xl text-left shadow-card transition ${active ? 'ring-2 ring-brand ring-offset-2 ring-offset-surface' : ''}`}
                    style={t.cover ? undefined : { background: coverFor(t.id) }}
                  >
                    {t.cover ? (
                      <img src={t.cover} alt="" className="absolute inset-0 size-full object-cover" loading="lazy" />
                    ) : (
                      <>
                        <div
                          className="absolute inset-0 opacity-20"
                          style={{ backgroundImage: 'repeating-linear-gradient(135deg, #fff 0 2px, transparent 2px 14px)' }}
                        />
                        <Music2 className="absolute top-1/2 left-1/2 size-9 -translate-x-1/2 -translate-y-1/2 text-white/55" strokeWidth={1.5} />
                      </>
                    )}
                    <span
                      role="button"
                      tabIndex={0}
                      aria-label={prefs.favs.includes(t.id) ? `取消收藏 ${t.title}` : `收藏 ${t.title}`}
                      aria-pressed={prefs.favs.includes(t.id)}
                      data-testid={`fav-${t.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        updatePrefs(toggleFav(prefs, t.id));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          updatePrefs(toggleFav(prefs, t.id));
                        }
                      }}
                      className={`absolute top-1.5 right-1.5 z-10 grid size-6 place-items-center rounded-full bg-black/35 transition hover:bg-black/55 ${prefs.favs.includes(t.id) ? 'text-sun' : 'text-white/80'}`}
                    >
                      <Star className="size-3.5" fill={prefs.favs.includes(t.id) ? 'currentColor' : 'none'} />
                    </span>
                    <div className={`absolute inset-0 grid place-items-center bg-black/35 opacity-0 transition group-hover:opacity-100 ${active ? '!opacity-100' : ''}`}>
                      <span className="grid size-10 place-items-center rounded-full bg-white/95 text-[#16171b] shadow-card">
                        {active ? <Pause className="size-5" fill="currentColor" /> : <Play className="ml-0.5 size-5" fill="currentColor" />}
                      </span>
                    </div>
                    {active && (
                      <div className="absolute inset-x-0 bottom-0 h-[3px] bg-black/25">
                        <div className="h-full bg-white" style={{ width: `${Math.round(progress * 100)}%` }} />
                      </div>
                    )}
                  </button>

                  <div className="mt-1.5 flex items-start justify-between gap-1.5">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold" title={tab === 'music' ? t.desc : t.title}>
                        {t.title}
                      </div>
                      <div className="truncate text-[11px] text-ink-mute">
                        {t.mood}
                        {t.bpm ? ` · ${t.bpm} BPM` : ''} · {formatTime(t.duration)}
                      </div>
                    </div>
                    <button
                      onClick={() => add(t)}
                      className={`grid size-6 shrink-0 place-items-center rounded-full text-white transition ${added === t.id ? 'bg-mint' : 'bg-brand hover:bg-brand-hover'}`}
                      aria-label={`把 ${t.title} 加到音訊軌`}
                    >
                      {added === t.id ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-4 text-[11px] leading-relaxed text-ink-mute">
            {license} 配樂加入時會從播放頭開始，自動配合影片長度並淡出；播放到有字幕或朗讀配音的時間，配樂也會自動降低音量，講完再回升。
          </p>
        </>
      )}
      </div>
    </PanelShell>
  );
}

function Waveform({ peaks, progress }: { peaks: number[]; progress: number }) {
  return (
    <div className="mt-2 flex h-6 items-center gap-[2px]" aria-hidden>
      {peaks.map((p, i) => (
        <span
          key={i}
          className={`flex-1 rounded-full ${i / peaks.length < progress ? 'bg-brand' : 'bg-track-audio-edge/35'}`}
          style={{ height: `${Math.max(12, p * 100)}%` }}
        />
      ))}
    </div>
  );
}

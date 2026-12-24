import { useEffect, useMemo, useRef, useState } from 'react';
import { saveLocalFile } from '../../lib/localMedia';
import { Check, Loader2, Music2, Pause, Play, Plus, Search, Star, Trash2, UploadCloud } from 'lucide-react';
import { applyAutoSfx, autoSfxList, cleanAutoSettings, cleanSfxAdd, pinAuto, quieterAuto, removeAutoOne, removeAutoSfx, sfxAddPlan, sfxIdForTransition, sfxWarnings, swapAutoSfx, type AutoSfxSettings, type SfxAddOpts } from '../../lib/autoSfx';
import { audioCategoryOf, layoutMain } from '../../lib/timeline';
import { loadPrefs, pushRecent, savePrefs, toggleFav } from '../../lib/soundPrefs';
import { api } from '../../lib/api';
import { formatTime, uid } from '../../lib/format';
import { audioPeaks, decodeAudio, probe } from '../../lib/media';
import { integratedLoudness } from '../../lib/lufs';
import { detectBeats } from '../../lib/beats';
import { filterBpm, isAudioFile, musicClips, overlappingIds, placementRange, sortTracks, swapMusic, type BpmBand, type MusicWhere, type SortKey } from '../../lib/musicPlace';
import { unreadableHint } from '../../lib/mediaFiles';
import { importOrReuse } from '../mediaImport';
import { alignedTrackOffset } from '../../lib/musicAlign';
import { recommendMusic } from '../../lib/musicRecommend';
import { arrangeMine, cleanUseRange, effectiveRange, loudnessLabel, noteMine, normalizeMine, removeMine as removeMineData, renameMine, setUseRange, usageCount, type MineBand, type MineSort } from '../../lib/myMusic';
import { addVolume, chorusStart, cleanAddOpts, cleanPreviewVolume, loopInfo, type AddOpts } from '../../lib/musicPicks';
import { mainDuration } from '../../lib/timeline';
import type { AudioClip, LibraryTrack, MediaItem } from '../../lib/types';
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
const USED = '這個專案用過';

type Tab = 'music' | 'sfx' | 'mine' | 'mixer' | 'tools';
const TABS: { id: Tab; label: string }[] = [
  { id: 'music', label: '配樂' },
  { id: 'sfx', label: '音效' },
  { id: 'mine', label: '我的音樂' },
  { id: 'mixer', label: '聲音大小' },
  { id: 'tools', label: '音訊工具' },
];

const ADD_KEY = 'pianke.musicAdd';
const PREV_KEY = 'pianke.musicPreview';
const loadAdd = (): AddOpts => {
  try {
    return cleanAddOpts(JSON.parse(localStorage.getItem(ADD_KEY) ?? 'null'));
  } catch {
    return cleanAddOpts(null);
  }
};
const loadPrev = (): number => {
  try {
    return cleanPreviewVolume(JSON.parse(localStorage.getItem(PREV_KEY) ?? 'null'));
  } catch {
    return cleanPreviewVolume(null);
  }
};
const remember = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* 存不了就算了 */
  }
};

const AUTO_KEY = 'pianke.autoSfx';
const SFXADD_KEY = 'pianke.sfxAdd';
const load = <T,>(k: string, clean: (r: unknown) => T): T => {
  try {
    return clean(JSON.parse(localStorage.getItem(k) ?? 'null'));
  } catch {
    return clean(null);
  }
};

interface PlaceOpts {
  sfx: SfxAddOpts;
  add: AddOpts;
  where: MusicWhere;
  overlap: 'replace' | 'stack';
  /** 要換掉的音訊片段（換一首） */
  swapId: string | null;
}
export interface PlaceResult {
  volume: number;
  loops: number;
  replaced: number;
  swapped: boolean;
}

const loudCache = new Map<string, number | null>();
/** 量一首歌的響度（最多看前 2 分鐘，量過的記起來） */
async function loudnessOf(m: MediaItem): Promise<number | null> {
  if (m.lufs != null) return m.lufs;
  if (loudCache.has(m.url)) return loudCache.get(m.url)!;
  let v: number | null = null;
  try {
    const buf = await decodeAudio(m.url);
    const n = Math.min(buf.length, buf.sampleRate * 120);
    v = integratedLoudness(Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => buf.getChannelData(i).subarray(0, n)), buf.sampleRate);
  } catch {
    v = null;
  }
  loudCache.set(m.url, v);
  return v;
}

/** 把音樂庫的曲目加到音訊軌：同一首只建立一次素材 */
function addTrack(track: LibraryTrack, o: PlaceOpts) {
  const existing = useEditor.getState().data.media.find((m) => m.url === track.url);
  const media: MediaItem = existing ?? { id: uid(), name: track.title, kind: 'audio', url: track.url, duration: track.duration, origin: 'library', peaks: track.peaks, bpm: track.bpm ?? undefined };
  return placeAudio(media, track.category === 'music', o);
}

/**
 * 配樂：依「加入位置」鋪滿那一段，比影片短就重複，跟已有的配樂重疊時取代或疊加，
 * 音量依這首歌本身的響度決定，也可以換掉選取的那首；音效維持從播放頭放原長。
 */
async function placeAudio(media: MediaItem, isMusic: boolean, o: PlaceOpts): Promise<PlaceResult | false> {
  if (!ensureUnlocked(isMusic ? 'audio-music' : 'audio-sfx')) return false;
  if (!isMusic) {
    const { data, time, commit, select } = useEditor.getState();
    const plan = sfxAddPlan(o.sfx, data, time);
    const clip = { id: uid(), mediaId: media.id, start: plan.start, in: 0, out: media.duration, volume: plan.volume, fadeIn: 0, fadeOut: 0 };
    commit((d) => ({ ...d, media: data.media.some((m) => m.id === media.id) ? d.media : [...d.media, media], audio: [...d.audio, clip] }));
    select({ type: 'audio', id: clip.id });
    return { volume: plan.volume, loops: 1, replaced: 0, swapped: false };
  }
  const lufs = await loudnessOf(media);
  const m: MediaItem = lufs != null && media.lufs == null ? { ...media, lufs } : media;
  const st = useEditor.getState();
  const { data, time } = st;
  const withMedia = (d: typeof data) => (d.media.some((x) => x.id === m.id) ? d.media : [...d.media, m]);
  if (o.swapId) {
    const next = swapMusic(data.audio, o.swapId, { id: uid, mediaId: m.id, mediaDuration: m.duration, inOffset: 0 });
    if (!next) return false;
    st.commit((d) => ({ ...d, media: withMedia(d), audio: next }));
    const first = next.filter((a) => a.mediaId === m.id).sort((a, b) => a.start - b.start)[0];
    if (first) st.select({ type: 'audio', id: first.id });
    return { volume: data.audio.find((a) => a.id === o.swapId)?.volume ?? 0.5, loops: next.filter((a) => a.mediaId === m.id).length, replaced: 0, swapped: true };
  }
  const total = mainDuration(data.clips);
  const sel = st.selection?.type === 'clip' ? layoutMain(data.clips).find((c) => c.id === st.selection!.id) : undefined;
  const [from, to] = placementRange(o.where, { time, total, selected: sel ? [sel.start, sel.end] : null, trackLen: m.duration });
  // 配樂有波形資料時，讓配樂的高潮對齊影片下一個智能剪輯標記的重點特寫；沒有重點特寫可以對齊時是 0
  // 「我的音樂」設了只用一段：從那一段的起點放，重複時也回到那一段的起點
  const part = m.useRange ? effectiveRange(m) : null;
  const inOffset = part ? part[0] : m.peaks ? alignedTrackOffset({ peaks: m.peaks, duration: m.duration }, data.clips, from) : 0;
  // 影片有人講話（有字幕或朗讀配音）時，自動音量再小聲一點
  const hasSpeech = data.captions.some((c) => !c.role && c.text.trim()) || data.audio.some((a) => a.dub);
  const volume = addVolume(o.add, lufs, hasSpeech);
  const clips = musicClips({ id: uid, mediaId: m.id, mediaDuration: part ? part[1] : m.duration, loopFrom: part ? part[0] : undefined, from, to, inOffset, volume, fadeIn: o.add.fadeIn, fadeOut: o.add.fadeOut });
  if (!clips.length) return false;
  const isMus = (a: AudioClip) => !a.dub && audioCategoryOf(data.media.find((x) => x.id === a.mediaId)) === 'music';
  const gone = o.overlap === 'replace' ? new Set(overlappingIds(data.audio, isMus, from, to)) : new Set<string>();
  st.commit((d) => ({ ...d, media: withMedia(d), audio: [...d.audio.filter((a) => !gone.has(a.id)), ...clips] }));
  st.select({ type: 'audio', id: clips[0].id });
  return { volume, loops: clips.length, replaced: gone.size, swapped: false };
}

function describe(r: PlaceResult) {
  return r.swapped ? '已換成這首，位置、音量和淡入淡出都保留' : `已加入，音量 ${Math.round(r.volume * 100)}%（依這首歌的響度）${r.loops > 1 ? `，比影片短所以重複 ${r.loops} 次` : ''}${r.replaced ? `，取代了 ${r.replaced} 段重疊的配樂` : ''}`;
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
  const [where, setWhere] = useState<MusicWhere>('playhead');
  const [overlap, setOverlap] = useState<'replace' | 'stack'>('replace');
  const [swap, setSwap] = useState(false);
  const [sort, setSort] = useState<SortKey>('default');
  const [band, setBand] = useState<BpmBand>('all');
  const [withVideo, setWithVideo] = useState(false);
  const [addOpts, setAddOpts] = useState(loadAdd);
  const patchAdd = (p: Partial<AddOpts>) => {
    const next = cleanAddOpts({ ...addOpts, ...p });
    setAddOpts(next);
    remember(ADD_KEY, next);
  };
  const [prevVol, setPrevVol] = useState(loadPrev);
  const [ab, setAb] = useState<{ a: string | null; b: string | null }>({ a: null, b: null });
  const [mineQuery, setMineQuery] = useState('');
  const [mineBand, setMineBand] = useState<MineBand>('all');
  const [mineSort, setMineSort] = useState<MineSort>('recent');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [recN, setRecN] = useState(3);
  const [recSkip, setRecSkip] = useState(0);
  const startedVideo = useRef(false);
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
  const selAudio = useEditor((s) => (s.selection?.type === 'audio' ? s.data.audio.find((a) => a.id === s.selection!.id) : undefined));
  const selMedia = selAudio ? allMedia.find((m) => m.id === selAudio.mediaId) : undefined;
  const swapTarget = selAudio && selMedia && audioCategoryOf(selMedia) === 'music' && !selAudio.dub ? selAudio : undefined;
  const placeOpts = (): PlaceOpts => ({ sfx: sfxAdd, add: addOpts, where, overlap, swapId: swap && swapTarget ? swapTarget.id : null });
  const videoSec = useMemo(() => mainDuration(videoClips), [videoClips]);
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
    return () => {
      audio.current?.pause();
      if (startedVideo.current) useEditor.getState().setPlaying(false);
    };
  }, []);

  // 為你推薦：規則式比對字幕內容猜氣氛、用語速猜節奏，不呼叫任何 AI API，只在「配樂」分類顯示
  const recommended = useMemo(
    () => (tab === 'music' ? recommendMusic({ captions, clips: videoClips }, items ?? [], recN, recSkip) : []),
    [tab, captions, videoClips, items, recN, recSkip],
  );
  const inTab = useMemo(() => (items ?? []).filter((t) => t.category === tab), [items, tab]);
  const usedUrls = useMemo(() => new Set(allMedia.filter((m) => usedAudio.has(m.id)).map((m) => m.url)), [allMedia, usedAudio]);
  const moods = useMemo(() => ['全部', FAV, RECENT, ...(tab === 'music' ? [USED] : []), ...new Set(inTab.map((t) => t.mood))], [inTab, tab]);
  const matchesMood = (t: LibraryTrack) => (mood === '全部' ? true : mood === FAV ? prefs.favs.includes(t.id) : mood === RECENT ? prefs.recent.includes(t.id) : mood === USED ? usedUrls.has(t.url) : t.mood === mood);
  const list = sortTracks(
    filterBpm(inTab.filter((t) => matchesMood(t) && (!query || `${t.title}${t.desc}${t.mood}`.includes(query))), tab === 'music' ? band : 'all')
      .sort((a, b) => (mood === RECENT ? prefs.recent.indexOf(a.id) - prefs.recent.indexOf(b.id) : 0)),
    sort,
    videoSec,
  );

  const toggle = (t: { id: string; url: string; duration: number }, startAt = 0) => {
    const stopVideo = () => {
      if (startedVideo.current) useEditor.getState().setPlaying(false);
      startedVideo.current = false;
    };
    if (playing === t.id) {
      audio.current?.pause();
      stopVideo();
      setPlaying(null);
      return;
    }
    audio.current?.pause();
    stopVideo();
    const a = new Audio(t.url);
    a.volume = prevVol;
    if (startAt > 0) a.addEventListener('loadedmetadata', () => { a.currentTime = Math.min(startAt, Math.max(0, (a.duration || t.duration) - 1)); }, { once: true });
    a.ontimeupdate = () => setProgress(a.currentTime / (a.duration || t.duration));
    a.onended = () => (stopVideo(), setPlaying(null));
    a.play().catch(() => setPlaying(null));
    // 配影片試聽：影片從播放頭一起播，聽聽看搭不搭
    if (withVideo && videoSec > 0 && !useEditor.getState().playing) {
      useEditor.getState().setPlaying(true);
      startedVideo.current = true;
    }
    audio.current = a;
    setProgress(0);
    setPlaying(t.id);
  };

  const changePrevVol = (v: number) => {
    const c = cleanPreviewVolume(v);
    setPrevVol(c);
    remember(PREV_KEY, c);
    if (audio.current) audio.current.volume = c;
  };
  const byId = (id: string | null) => (id ? (items ?? []).find((x) => x.id === id) : undefined);
  // A/B：切到另一首時停在同一個位置，方便比較
  const listenTo = (id: string | null) => {
    const t = byId(id);
    if (!t || playing === t.id) return;
    toggle(t, audio.current?.currentTime ?? 0);
  };
  const playingTrack = byId(playing);
  const playingChorus = playingTrack ? chorusStart(playingTrack.peaks, playingTrack.duration) : null;
  const seekPreview = (frac: number) => {
    const a = audio.current;
    if (a && Number.isFinite(a.duration)) a.currentTime = Math.max(0, Math.min(1, frac)) * a.duration;
  };
  const flash = (id: string) => {
    setAdded(id);
    setTimeout(() => setAdded((x) => (x === id ? null : x)), 1500);
  };
  const [auto, setAuto] = useState<AutoSfxSettings>(() => load(AUTO_KEY, cleanAutoSettings));
  const patchAuto = (p: Partial<AutoSfxSettings>) => {
    const next = cleanAutoSettings({ ...auto, ...p });
    setAuto(next);
    remember(AUTO_KEY, next);
  };
  const [sfxAdd, setSfxAdd] = useState<SfxAddOpts>(() => load(SFXADD_KEY, cleanSfxAdd));
  const patchSfxAdd = (p: Partial<SfxAddOpts>) => {
    const next = cleanSfxAdd({ ...sfxAdd, ...p });
    setSfxAdd(next);
    remember(SFXADD_KEY, next);
  };
  const hasAuto = audioClips.some((a) => a.role === 'auto');
  const autoRows = useMemo(() => autoSfxList({ audio: audioClips }), [audioClips]);
  const sfxItems = useMemo(() => (items ?? []).filter((t) => t.category === 'sfx'), [items]);
  const usedTransitions = useMemo(() => [...new Set(layoutMain(videoClips).filter((c) => c.transition && c.index > 0).map((c) => c.transition!.type as string))], [videoClips]);
  const warns = useMemo(
    () => sfxWarnings({ audio: audioClips }, (a) => !a.dub && audioCategoryOf(allMedia.find((m) => m.id === a.mediaId)) === 'music'),
    [audioClips, allMedia],
  );
  const runAutoSfx = () => {
    if (!items || !ensureUnlocked('audio-sfx')) return;
    const st = useEditor.getState();
    const placed = layoutMain(st.data.clips);
    const junctions = placed.filter((c) => c.transition && c.index > 0).map((c) => ({ time: c.start, type: c.transition!.type }));
    const highlights = placed.filter((c) => c.motion === 'punch' || c.motion === 'shake').map((c) => c.start);
    const r = applyAutoSfx(st.data, items, auto, junctions, { map: auto.map, volume: auto.volume, duck: auto.duck, lead: auto.lead, highlights });
    if (!r.added && !r.kept) return toast('沒有找到可以配音效的轉場、貼紙、字幕或重點特寫', 'info');
    st.commit(() => r.data);
    toast(`已加入 ${r.added} 個音效${r.kept ? `，保留你手動調過的 ${r.kept} 個` : ''}，不滿意可以按復原，或在下面的清單單獨調整`, 'success');
  };
  const add = async (t: LibraryTrack) => {
    const r = await addTrack(t, placeOpts());
    if (r === false) return;
    flash(t.id);
    updatePrefs(pushRecent(prefs, t.id));
    if (r.swapped) setSwap(false);
    if (t.category === 'music') toast(describe(r), 'success');
  };
  const addMine = async (m: MediaItem) => {
    const r = await placeAudio(m, true, placeOpts());
    if (r === false) return;
    flash(m.id);
    if (r.swapped) setSwap(false);
    toast(describe(r), 'success');
  };

  // 上傳自己的音樂：存成這個專案的音訊素材，並先算好波形
  const upload = async (files: FileList | File[]) => {
    if (!projectId) return;
    for (const file of Array.from(files)) {
      if (!isAudioFile(file)) {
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
          // 順便偵測節奏和響度：我的音樂可以看到 BPM，加入時音量也依歌的響度決定
          let extra: Pick<MediaItem, 'bpm' | 'beat' | 'lufs'> = {};
          try {
            const buf = await decodeAudio(local);
            const beat = detectBeats(buf.getChannelData(0), buf.sampleRate);
            const n = Math.min(buf.length, buf.sampleRate * 120);
            const lufs = integratedLoudness(Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => buf.getChannelData(i).subarray(0, n)), buf.sampleRate);
            extra = { ...(beat ? { bpm: Math.round(beat.bpm), beat } : {}), ...(lufs != null ? { lufs } : {}) };
          } catch {
            /* 偵測不到就只是少了 BPM 和響度 */
          }
          const id = uid();
          const { url, local: stored } = await saveLocalFile(id, file, file.name);
          const item: MediaItem = { id, name: file.name.replace(/\.[^.]+$/, ''), kind: 'audio', url, origin: 'upload', peaks, local: stored, ...meta, ...extra };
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
    setConfirmDel(null);
    const n = usageCount(useEditor.getState().data.audio, m.id);
    useEditor.getState().commit((d) => removeMineData(d, m.id));
    toast(`已刪除「${m.name}」${n ? `，音訊軌上 ${n} 處也一併移除` : ''}`, 'info', { label: '復原', run: () => useEditor.getState().undo() });
  };
  const arranged = useMemo(() => arrangeMine(mine, { query: mineQuery, band: mineBand, sort: mineSort }), [mine, mineQuery, mineBand, mineSort]);
  const normalizeMineVolumes = () => {
    const r = normalizeMine(useEditor.getState().data, new Set(mine.map((x) => x.id)));
    if (!r.changed) return toast('軌道上我的音樂的音量都已經是依響度算的建議值', 'info');
    useEditor.getState().commit(() => r.data);
    toast(`已統一 ${r.changed} 段的音量，不滿意可以復原`, 'success');
  };

  const addOptsEl = (
            <details className="mt-3 rounded-xl bg-sunken p-3" data-testid="music-add-opts">
              <summary className="cursor-pointer text-xs font-extrabold text-ink-soft">加入設定（音量、淡入、淡出）</summary>
              <div className="mt-2 space-y-2 text-[11px] font-bold text-ink-soft">
                <label className="flex items-center gap-2">音量
                  <select data-testid="add-volmode" value={addOpts.volMode} onChange={(e) => patchAdd({ volMode: e.target.value as AddOpts['volMode'] })} className="h-7 rounded-lg border border-line bg-surface px-1.5 text-xs font-normal">
                    <option value="auto">自動（依響度，有講話再小聲）</option>
                    <option value="custom">我自己決定</option>
                  </select>
                </label>
                {addOpts.volMode === 'custom' && (
                  <label className="flex items-center gap-2">　
                    <input type="range" min={5} max={100} data-testid="add-vol" value={Math.round(addOpts.volume * 100)} onChange={(e) => patchAdd({ volume: Number(e.target.value) / 100 })} className="flex-1 accent-brand" />
                    <span className="w-9 text-right tabular-nums">{Math.round(addOpts.volume * 100)}%</span>
                  </label>
                )}
                <label className="flex items-center gap-2">淡入
                  <input type="range" min={0} max={5} step={0.5} data-testid="add-fadein" value={addOpts.fadeIn} onChange={(e) => patchAdd({ fadeIn: Number(e.target.value) })} className="flex-1 accent-brand" />
                  <span className="w-9 text-right tabular-nums">{addOpts.fadeIn} 秒</span>
                </label>
                <label className="flex items-center gap-2">淡出
                  <input type="range" min={0} max={8} step={0.5} data-testid="add-fadeout" value={addOpts.fadeOut} onChange={(e) => patchAdd({ fadeOut: Number(e.target.value) })} className="flex-1 accent-brand" />
                  <span className="w-9 text-right tabular-nums">{addOpts.fadeOut} 秒</span>
                </label>
                <p className="font-normal text-ink-mute">講話或朗讀配音的時候，配樂會自動降低音量（可在「聲音大小」調整）；這裡的設定會記住，下次還是一樣。</p>
              </div>
            </details>
  );

  return (
    <PanelShell>
      <PanelNav sections={TABS} value={tab} onChange={(t) => (setTab(t), setMood('全部'))} />
      <div className={panelContentClass}>
      {tab === 'tools' && <AudioProTools seek={seek} />}
      {tab === 'mixer' && <>
        <h2 className="text-sm font-extrabold">聲音大小</h2>
        <SoundMixer />
      </>}
      {(tab === 'music' || tab === 'mine') && (
        <div className="mb-3 space-y-2 rounded-xl bg-sunken p-3" data-testid="music-place">
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[11px] font-extrabold text-ink-soft">加入位置
              <select data-testid="music-where" className="mt-1 h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs font-normal outline-none focus:border-brand" value={where} onChange={(e) => setWhere(e.target.value as MusicWhere)}>
                <option value="playhead">從播放頭到結尾</option>
                <option value="start">整支影片</option>
                <option value="selection">選取的片段</option>
              </select>
            </label>
            <label className="text-[11px] font-extrabold text-ink-soft">已有配樂時
              <select data-testid="music-overlap" className="mt-1 h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs font-normal outline-none focus:border-brand" value={overlap} onChange={(e) => setOverlap(e.target.value as 'replace' | 'stack')}>
                <option value="replace">取代重疊的</option>
                <option value="stack">疊在一起</option>
              </select>
            </label>
          </div>
          {swapTarget && (
            <label className="flex items-center gap-2 text-xs font-semibold" data-testid="music-swap-row">
              <input type="checkbox" className="accent-brand" data-testid="music-swap" checked={swap} onChange={(e) => setSwap(e.target.checked)} />
              換掉選取的「{selMedia?.name}」（保留位置、音量和淡入淡出）
            </label>
          )}
          <label className="flex items-center gap-2 text-xs font-semibold">
            <input type="checkbox" className="accent-brand" data-testid="music-with-video" checked={withVideo} onChange={(e) => setWithVideo(e.target.checked)} />
            試聽時一起播放影片（從播放頭）
          </label>
        </div>
      )}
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
            <span className="text-[11px] text-ink-mute">點一下選擇，或把 MP3、WAV、M4A，或帶聲音的影片檔拖進來</span>
          </button>
          <input ref={fileInput} type="file" multiple accept="audio/*,video/mp4,video/quicktime,.mp3,.wav,.m4a,.aac,.flac,.ogg,.opus,.aiff,.mov,.mp4" className="hidden" onChange={(e) => (e.target.files && upload(e.target.files), (e.target.value = ''))} />

          {mine.length > 1 && (
            <div className="mt-3 space-y-2" data-testid="mine-tools">
              <input aria-label="搜尋我的音樂" data-testid="mine-search" value={mineQuery} onChange={(e) => setMineQuery(e.target.value)} placeholder="搜尋名稱或備註" className="h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs" />
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[11px] font-extrabold text-ink-soft">排序
                  <select data-testid="mine-sort" value={mineSort} onChange={(e) => setMineSort(e.target.value as MineSort)} className="mt-1 h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs font-normal">
                    <option value="recent">最近上傳</option><option value="bpmAsc">BPM 由慢到快</option><option value="bpmDesc">BPM 由快到慢</option><option value="length">長度</option><option value="name">名稱</option>
                  </select>
                </label>
                <label className="text-[11px] font-extrabold text-ink-soft">節奏
                  <select data-testid="mine-band" value={mineBand} onChange={(e) => setMineBand(e.target.value as MineBand)} className="mt-1 h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs font-normal">
                    <option value="all">全部</option><option value="slow">慢（&lt; 90）</option><option value="mid">中（90–120）</option><option value="fast">快（&gt; 120）</option>
                  </select>
                </label>
              </div>
              {arranged.length === 0 && <p className="py-2 text-center text-xs text-ink-mute">找不到符合的音樂</p>}
            </div>
          )}
          {mine.length > 0 && (
            <button type="button" data-testid="mine-normalize" onClick={normalizeMineVolumes} className="mt-3 rounded-lg bg-sunken px-2.5 py-1 text-[11px] font-bold text-ink-soft hover:bg-brand-soft hover:text-brand">把軌道上我的音樂音量統一（依響度）</button>
          )}
          <div className="mt-3">{addOptsEl}</div>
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
            {arranged.map((m, mi) => {
              const active = playing === m.id;
              const uses = usageCount(audioClips, m.id);
              const loud = loudnessLabel(m.lufs);
              const range = effectiveRange(m);
              const chorus = chorusStart(m.peaks, m.duration);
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
                      {renaming === m.id ? (
                        <input autoFocus aria-label="音樂名稱" data-testid={`mine-name-input-${mi}`} defaultValue={m.name} maxLength={40} className="h-7 w-full rounded border border-brand px-1.5 text-sm font-bold" onBlur={(e) => { useEditor.getState().commit((d) => renameMine(d, m.id, e.target.value)); setRenaming(null); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }} />
                      ) : (
                        <button type="button" title="點一下改名" data-testid={`mine-name-${mi}`} onClick={() => setRenaming(m.id)} className="block max-w-full truncate text-left text-sm font-bold hover:text-brand">{m.name}</button>
                      )}
                      <div className="text-[11px] text-ink-mute">
                        {formatTime(m.duration)}
                        {m.bpm ? ` · ${m.bpm} BPM` : ''}
                        {uses > 0 && ` · 已用在音訊軌 ${uses} 處`}
                      </div>
                      {loud.text && <div className={`text-[10px] ${loud.kind === 'ok' ? 'text-mint' : 'text-ink-mute'}`} data-testid={`mine-loud-${mi}`}>{loud.text}</div>}
                      {m.useRange && <div className="text-[10px] font-bold text-brand" data-testid={`mine-range-label-${mi}`}>只用 {formatTime(range[0])}–{formatTime(range[1])}</div>}
                    </div>
                    <button
                      onClick={() => (uses > 0 ? setConfirmDel(m.id) : removeMine(m))}
                      data-testid={`mine-del-${mi}`}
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
                  {confirmDel === m.id && (
                    <div className="mt-2 flex items-center gap-2 rounded-lg bg-red-50 p-2 text-[11px] text-red-700" data-testid={`mine-confirm-${mi}`}>
                      <span className="flex-1">「{m.name}」已用在音訊軌 {uses} 處，刪除會一併移除（可復原）。</span>
                      <button type="button" data-testid={`mine-confirm-yes-${mi}`} className="rounded bg-red-600 px-2 py-1 font-bold text-white" onClick={() => removeMine(m)}>刪除</button>
                      <button type="button" className="rounded px-2 py-1 font-bold" onClick={() => setConfirmDel(null)}>取消</button>
                    </div>
                  )}
                  {m.peaks && <Waveform peaks={m.peaks} progress={active ? progress : 0} onSeek={active ? seekPreview : undefined} />}
                  <details className="mt-1.5" data-testid={`mine-more-${mi}`}>
                    <summary className="cursor-pointer text-[11px] font-bold text-ink-soft">備註、只用一段</summary>
                    <div className="mt-1.5 space-y-1.5 text-[11px] font-bold text-ink-soft">
                      <input aria-label="備註" data-testid={`mine-note-${mi}`} defaultValue={m.note ?? ''} maxLength={60} placeholder="備註（例如：片頭用）" className="h-7 w-full rounded border border-line bg-surface px-1.5 text-xs font-normal" onBlur={(e) => { if (e.target.value.trim() !== (m.note ?? '')) useEditor.getState().commit((d) => noteMine(d, m.id, e.target.value)); }} />
                      <div className="flex items-center gap-1.5">只用
                        <input type="number" aria-label="起點秒數" data-testid={`mine-from-${mi}`} min={0} max={Math.floor(m.duration)} step={1} key={`f${range[0]}`} defaultValue={range[0]} className="h-7 w-16 rounded border border-line bg-surface px-1 text-xs font-normal" onBlur={(e) => useEditor.getState().commit((d) => setUseRange(d, m.id, [Number(e.target.value), range[1]]))} />
                        到
                        <input type="number" aria-label="終點秒數" data-testid={`mine-to-${mi}`} min={1} max={Math.ceil(m.duration)} step={1} key={`t${range[1]}`} defaultValue={range[1]} className="h-7 w-16 rounded border border-line bg-surface px-1 text-xs font-normal" onBlur={(e) => useEditor.getState().commit((d) => setUseRange(d, m.id, [range[0], Number(e.target.value)]))} />
                        秒
                        {chorus != null && <button type="button" data-testid={`mine-chorus-${mi}`} className="rounded bg-sunken px-1.5 py-1 hover:text-brand" onClick={() => useEditor.getState().commit((d) => setUseRange(d, m.id, [chorus, m.duration]))}>從副歌開始（{formatTime(chorus)}）</button>}
                        {m.useRange && <button type="button" data-testid={`mine-whole-${mi}`} className="rounded px-1.5 py-1 text-ink-mute hover:text-brand" onClick={() => useEditor.getState().commit((d) => setUseRange(d, m.id, null))}>整首</button>}
                      </div>
                    </div>
                  </details>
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
                {recommended.map(({ track: t, reason }, ri) => {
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
                        <div className="text-[11px] leading-snug text-ink-mute" data-testid={`rec-reason-${ri}`}>{reason}</div>
                        {videoSec > 1 && loopInfo(t.duration, videoSec).text && <div className="text-[10px] text-ink-mute">{formatTime(t.duration)}・{loopInfo(t.duration, videoSec).text}</div>}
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
              <div className="mt-2 flex gap-1.5">
                <button type="button" data-testid="rec-next" className="rounded-lg bg-sunken px-2.5 py-1 text-[11px] font-bold text-ink-soft hover:bg-brand-soft hover:text-brand" onClick={() => setRecSkip((s) => s + recN)}>換一批</button>
                {recN < 6 ? (
                  <button type="button" data-testid="rec-more" className="rounded-lg bg-sunken px-2.5 py-1 text-[11px] font-bold text-ink-soft hover:bg-brand-soft hover:text-brand" onClick={() => setRecN(6)}>看更多（6 首）</button>
                ) : (
                  <button type="button" data-testid="rec-less" className="rounded-lg bg-sunken px-2.5 py-1 text-[11px] font-bold text-ink-soft hover:bg-brand-soft hover:text-brand" onClick={() => setRecN(3)}>只看 3 首</button>
                )}
                {recSkip > 0 && <button type="button" data-testid="rec-reset" className="rounded-lg px-2.5 py-1 text-[11px] font-bold text-ink-mute hover:text-brand" onClick={() => setRecSkip(0)}>回到第一批</button>}
              </div>
            </div>
          )}
          {tab === 'music' && items && <VisualRecommend items={items} add={add} />}
          {tab === 'music' && addOptsEl}
          {tab === 'music' && (playing || ab.a || ab.b) && (
            <div className="mt-3 space-y-2 rounded-xl bg-sunken p-3" data-testid="music-audition">
              <label className="flex items-center gap-2 text-[11px] font-bold text-ink-soft">試聽音量
                <input type="range" min={10} max={100} data-testid="preview-vol" value={Math.round(prevVol * 100)} onChange={(e) => changePrevVol(Number(e.target.value) / 100)} className="flex-1 accent-brand" />
                <span className="w-9 text-right tabular-nums">{Math.round(prevVol * 100)}%</span>
              </label>
              {playingTrack && (
                <div className="flex flex-wrap gap-1.5">
                  {playingChorus != null && <button type="button" data-testid="preview-chorus" className="rounded-lg bg-surface px-2 py-1 text-[11px] font-bold text-ink-soft hover:text-brand" onClick={() => seekPreview(playingChorus / (audio.current?.duration || playingTrack.duration))}>跳到副歌（{formatTime(playingChorus)}）</button>}
                  <button type="button" data-testid="pin-a" aria-pressed={ab.a === playingTrack.id} className="rounded-lg bg-surface px-2 py-1 text-[11px] font-bold text-ink-soft hover:text-brand" onClick={() => setAb((x) => ({ ...x, a: playingTrack.id }))}>釘成 A</button>
                  <button type="button" data-testid="pin-b" aria-pressed={ab.b === playingTrack.id} className="rounded-lg bg-surface px-2 py-1 text-[11px] font-bold text-ink-soft hover:text-brand" onClick={() => setAb((x) => ({ ...x, b: playingTrack.id }))}>釘成 B</button>
                </div>
              )}
              {(ab.a || ab.b) && (
                <div className="flex items-center gap-1.5 text-[11px]" data-testid="music-ab">
                  {(['a', 'b'] as const).map((k) => {
                    const t = byId(ab[k]);
                    return (
                      <button key={k} type="button" disabled={!t} data-testid={`listen-${k}`} aria-pressed={!!t && playing === t.id} onClick={() => listenTo(ab[k])} className={`min-w-0 flex-1 truncate rounded-lg px-2 py-1 font-bold ${t && playing === t.id ? 'bg-brand text-white' : 'bg-surface text-ink-soft disabled:opacity-50'}`}>
                        {k.toUpperCase()}：{t?.title ?? '還沒釘'}
                      </button>
                    );
                  })}
                  <button type="button" aria-label="清除 A/B" data-testid="ab-clear" className="px-1 text-ink-mute hover:text-brand" onClick={() => setAb({ a: null, b: null })}>×</button>
                </div>
              )}
              {(ab.a || ab.b) && <p className="text-[10px] text-ink-mute">按 A 或 B 會從同一個位置接著聽，方便比較。</p>}
            </div>
          )}
          {tab === 'sfx' && (
            <div className="mt-3 rounded-xl bg-sunken p-3" data-testid="auto-sfx">
              <div className="text-xs font-extrabold text-ink-soft">一鍵配音效</div>
              <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs font-semibold">
                {([['transitions', '轉場'], ['stickers', '貼紙'], ['captions', '字幕出現'], ['highlights', '重點特寫']] as const).map(([k, label]) => (
                  <label key={k} className="flex items-center gap-1.5"><input type="checkbox" className="accent-brand" data-testid={`auto-${k}`} checked={auto[k]} onChange={(e) => patchAuto({ [k]: e.target.checked })} />{label}</label>
                ))}
              </div>
              <details className="mt-2" data-testid="auto-sfx-opts">
                <summary className="cursor-pointer text-[11px] font-extrabold text-ink-soft">音量、提前量、每種轉場的音效</summary>
                <div className="mt-2 space-y-2 text-[11px] font-bold text-ink-soft">
                  <label className="flex items-center gap-2">音量
                    <input type="range" min={10} max={100} data-testid="auto-vol" value={Math.round(auto.volume * 100)} onChange={(e) => patchAuto({ volume: Number(e.target.value) / 100 })} className="flex-1 accent-brand" />
                    <span className="w-9 text-right tabular-nums">{Math.round(auto.volume * 100)}%</span>
                  </label>
                  <label className="flex items-center gap-1.5 font-semibold"><input type="checkbox" className="accent-brand" data-testid="auto-duck" checked={auto.duck} onChange={(e) => patchAuto({ duck: e.target.checked })} />有人講話的地方自動再小聲</label>
                  <label className="flex items-center gap-2">轉場音效提前
                    <input type="range" min={0} max={50} data-testid="auto-lead" value={Math.round(auto.lead * 100)} onChange={(e) => patchAuto({ lead: Number(e.target.value) / 100 })} className="flex-1 accent-brand" />
                    <span className="w-12 text-right tabular-nums">{auto.lead} 秒</span>
                  </label>
                  {usedTransitions.length > 0 ? usedTransitions.map((tt) => (
                    <label key={tt} className="flex items-center gap-2">轉場「{tt}」
                      <select data-testid={`auto-map-${tt}`} value={auto.map[tt] ?? ''} onChange={(e) => { const m = { ...auto.map }; if (e.target.value) m[tt] = e.target.value; else delete m[tt]; patchAuto({ map: m }); }} className="h-7 min-w-0 flex-1 rounded-lg border border-line bg-surface px-1.5 text-xs font-normal">
                        <option value="">預設（{sfxItems.find((x) => x.id === sfxIdForTransition(tt))?.title ?? '咻'}）</option>
                        {sfxItems.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
                      </select>
                    </label>
                  )) : <p className="font-normal text-ink-mute">時間軸上有轉場之後，這裡可以替每一種轉場指定音效。</p>}
                </div>
              </details>
              <div className="mt-2 flex gap-1.5">
                <button type="button" onClick={runAutoSfx} disabled={!items || !(auto.transitions || auto.stickers || auto.captions || auto.highlights)} data-testid="auto-sfx-run" className="rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">{hasAuto ? '重新配音效' : '一鍵配音效'}</button>
                {hasAuto && <button type="button" data-testid="auto-sfx-clear" onClick={() => useEditor.getState().commit((d) => removeAutoSfx(d))} className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold hover:bg-sunken">移除自動音效</button>}
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-ink-mute">依轉場種類挑音效，貼紙出現配「啵」，字幕與重點特寫可選；太近的只留一個。重新配的時候，你調過位置、音量、換過音效或釘住的會保留。</p>
              {warns.texts.length > 0 && (
                <div className="mt-2 rounded-lg bg-surface p-2 text-[11px] text-amber-700" data-testid="sfx-warnings">
                  {warns.texts.map((w) => <div key={w}>⚠ {w}</div>)}
                  <button type="button" data-testid="sfx-quieter" className="mt-1.5 rounded-lg bg-sunken px-2 py-1 font-bold text-ink-soft hover:text-brand" onClick={() => useEditor.getState().commit((d) => quieterAuto(d, 0.7))}>自動音效整體調小 30%</button>
                </div>
              )}
              {autoRows.length > 0 && (
                <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto" data-testid="auto-sfx-list">
                  {autoRows.map((r, i) => {
                    const m = allMedia.find((x) => x.id === r.mediaId);
                    return (
                      <li key={r.id} className="flex items-center gap-1.5 rounded-lg bg-surface p-1.5 text-[11px]" data-testid={`auto-row-${i}`}>
                        <button type="button" className="min-w-0 flex-1 truncate text-left font-bold hover:text-brand" title="跳到這個音效的位置" onClick={() => seek(r.start)}>{formatTime(r.start)}　{r.label}</button>
                        <select aria-label="換音效" data-testid={`auto-swap-${i}`} value="" onChange={(e) => { const t = sfxItems.find((x) => x.id === e.target.value); if (t) useEditor.getState().commit((d) => swapAutoSfx(d, r.id, t)); }} className="h-6 w-24 rounded border border-line bg-surface text-[11px]">
                          <option value="">{m?.name ?? '音效'}</option>
                          {sfxItems.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
                        </select>
                        <label className="flex items-center gap-0.5" title="釘住：重新配音效時不會被換掉"><input type="checkbox" className="accent-brand" data-testid={`auto-pin-${i}`} checked={r.pinned || r.tuned} disabled={r.tuned && !r.pinned} onChange={(e) => useEditor.getState().commit((d) => pinAuto(d, r.id, e.target.checked))} />釘</label>
                        <button type="button" aria-label="刪除這個音效" data-testid={`auto-del-${i}`} className="px-1 text-ink-mute hover:text-brand" onClick={() => useEditor.getState().commit((d) => removeAutoOne(d, r.id))}>×</button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
          {tab === 'sfx' && (
            <details className="mt-3 rounded-xl bg-sunken p-3" data-testid="sfx-add-opts">
              <summary className="cursor-pointer text-xs font-extrabold text-ink-soft">單個音效的加入設定</summary>
              <div className="mt-2 space-y-2 text-[11px] font-bold text-ink-soft">
                <label className="flex items-center gap-2">音量
                  <select data-testid="sfx-volmode" value={sfxAdd.volMode} onChange={(e) => patchSfxAdd({ volMode: e.target.value as SfxAddOpts['volMode'] })} className="h-7 rounded-lg border border-line bg-surface px-1.5 text-xs font-normal">
                    <option value="auto">自動（播放頭有人講話就小聲）</option>
                    <option value="custom">我自己決定</option>
                  </select>
                </label>
                {sfxAdd.volMode === 'custom' && (
                  <label className="flex items-center gap-2">　
                    <input type="range" min={5} max={100} data-testid="sfx-vol" value={Math.round(sfxAdd.volume * 100)} onChange={(e) => patchSfxAdd({ volume: Number(e.target.value) / 100 })} className="flex-1 accent-brand" />
                    <span className="w-9 text-right tabular-nums">{Math.round(sfxAdd.volume * 100)}%</span>
                  </label>
                )}
                <label className="flex items-center gap-2">比播放頭提早
                  <input type="range" min={0} max={50} data-testid="sfx-lead" value={Math.round(sfxAdd.lead * 100)} onChange={(e) => patchSfxAdd({ lead: Number(e.target.value) / 100 })} className="flex-1 accent-brand" />
                  <span className="w-12 text-right tabular-nums">{sfxAdd.lead} 秒</span>
                </label>
                <p className="font-normal text-ink-mute">讓聲音貼著畫面切點；設定會記住。</p>
              </div>
            </details>
          )}
          <label className="mt-3 flex h-9 items-center gap-2 rounded-xl border border-line bg-surface px-3 focus-within:border-brand">
            <Search className="size-4 text-ink-mute" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜尋名稱或風格" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
          </label>
          <div className="mt-3">
            <Chips options={moods.map((m) => ({ id: m, label: m }))} value={mood} onChange={setMood} />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="text-[11px] font-extrabold text-ink-soft">排序
              <select data-testid="music-sort" className="mt-1 h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs font-normal outline-none focus:border-brand" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
                <option value="default">預設</option>
                <option value="bpmAsc">BPM 由慢到快</option>
                <option value="bpmDesc">BPM 由快到慢</option>
                <option value="length">長度接近影片</option>
                <option value="name">名稱</option>
              </select>
            </label>
            {tab === 'music' && (
              <div className="text-[11px] font-extrabold text-ink-soft">節奏
                <div className="mt-1 flex gap-1" role="group" aria-label="節奏">
                  {([['all', '全部'], ['slow', '慢'], ['mid', '中'], ['fast', '快']] as [BpmBand, string][]).map(([k, label]) => (
                    <button key={k} type="button" data-testid={`band-${k}`} aria-pressed={band === k} onClick={() => setBand(k)} className={`h-8 flex-1 rounded-lg text-[11px] font-bold ${band === k ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`}>{label}</button>
                  ))}
                </div>
              </div>
            )}
          </div>
          {tab === 'music' && <p className="mt-1 text-[10px] text-ink-mute">節奏：慢 &lt; 90、中 90–120、快 &gt; 120 BPM</p>}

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
                    {usedUrls.has(t.url) && <span data-testid={`used-${t.id}`} className="absolute left-1.5 top-1.5 rounded-full bg-black/55 px-1.5 py-0.5 text-[10px] font-bold text-white">已使用</span>}
                  </button>
                  {active && (
                    <div role="slider" tabIndex={0} aria-label="試聽位置" aria-valuenow={Math.round(progress * 100)} data-testid="preview-seek" className="mt-1 h-2 cursor-pointer rounded-full bg-sunken" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); seekPreview((e.clientX - r.left) / r.width); }}>
                      <div className="h-full rounded-full bg-brand" style={{ width: `${Math.round(progress * 100)}%` }} />
                    </div>
                  )}

                  <div className="mt-1.5 flex items-start justify-between gap-1.5">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold" title={tab === 'music' ? t.desc : t.title}>
                        {t.title}
                      </div>
                      <div className="truncate text-[11px] text-ink-mute">
                        {t.mood}
                        {t.bpm ? ` · ${t.bpm} BPM` : ''} · {formatTime(t.duration)}
                      </div>
                      {tab === 'music' && videoSec > 1 && (() => {
                        const li = loopInfo(t.duration, videoSec);
                        return li.text ? <div className={`truncate text-[10px] ${li.kind === 'fit' ? 'text-mint' : 'text-ink-mute'}`} data-testid={`loop-${t.id}`}>{li.text}</div> : null;
                      })()}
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

function Waveform({ peaks, progress, onSeek }: { peaks: number[]; progress: number; onSeek?: (frac: number) => void }) {
  return (
    <div className={`mt-2 flex h-6 items-center gap-[2px] ${onSeek ? 'cursor-pointer' : ''}`} aria-hidden={!onSeek} role={onSeek ? 'slider' : undefined} aria-label={onSeek ? '試聽位置' : undefined} aria-valuenow={Math.round(progress * 100)} data-testid={onSeek ? 'mine-seek' : undefined} onClick={onSeek ? (e) => { const r = e.currentTarget.getBoundingClientRect(); onSeek((e.clientX - r.left) / r.width); } : undefined}>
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

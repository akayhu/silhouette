import { useMemo, useState } from 'react';
import { AudioLines, Check, Disc3, Hand, Layers, ListMusic, Loader2, Magnet, Scissors, Sparkles, TrendingUp, Wind } from 'lucide-react';
import { decodeAudio } from '../../lib/media';
import { detectBeats, projectBeatTimes } from '../../lib/beats';
import { energyEnvelope, findSections, removeSection, chorusPlacement, shortenPlan, splitByRanges, type Section } from '../../lib/musicStructure';
import { beatFromTaps, double, halve, nudge, snapJunctions, type Beat } from '../../lib/beatTune';
import { AMBIENCES, ambience, declip, envelopeOf, findOffset, noiseAt, noiseFloor, swellEnvelope, windCut, type AmbienceKind } from '../../lib/audioPro';
import { firstHighlightTime } from '../../lib/musicAlign';
import { audioStats, clampCrossfade, healthIssues, joinPreview, keepRanges, lengthChange, loopPlan, mergeSections, moveBoundary, moveItem, scanTargets, SECTION_LABELS, setSectionLabel, withSectionMarkers, type AudioStats, type HealthIssue, type JoinOrder } from '../../lib/audioToolsPlus';
import { encodeWav } from '../../lib/wav';
import { saveLocalFile } from '../../lib/localMedia';
import { audioCategoryOf, layoutMain, mainDuration } from '../../lib/timeline';
import { formatTime, uid } from '../../lib/format';
import type { AudioClip, MediaItem, ProjectData } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { snapshotNow } from '../snapshot';
import { useEditor } from '../store';
import { AssistCard as Card } from './AssistCard';

const chip = (on: boolean) => `rounded-lg px-2.5 py-1 text-[11px] font-bold ${on ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`;

/** 把合成或修復後的聲音存成這台電腦上的素材 */
async function saveSamples(name: string, left: Float32Array, right: Float32Array, sr: number, cat: 'music' | 'voice' | 'sfx' = 'sfx'): Promise<MediaItem> {
  const id = uid();
  const blob = encodeWav(left, right, sr);
  const saved = await saveLocalFile(id, blob, `${name}.wav`);
  return { id, name, kind: 'audio', url: saved.url, local: saved.local, duration: left.length / sr, origin: 'upload', cat };
}

const patchAudio = (id: string, f: (a: AudioClip) => AudioClip) => useEditor.getState().commit((d) => ({ ...d, audio: d.audio.map((a) => (a.id === id ? f(a) : a)) }));

/** 音訊工具：配樂貼合與結構、節拍校正與吸附、前奏尾奏起伏、串接、底噪與環境音、錄音對時、爆音與風聲修復 */
export function AudioProTools({ seek }: { seek: (t: number) => void }) {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const selection = useEditor((s) => s.selection);
  const duration = mainDuration(data.clips);
  const musicClips = useMemo(() => data.audio.filter((a) => audioCategoryOf(data.media.find((m) => m.id === a.mediaId)) === 'music'), [data.audio, data.media]);
  const clip = (selection?.type === 'audio' && musicClips.find((a) => a.id === selection.id)) || musicClips[0] || null;
  const media = clip ? data.media.find((m) => m.id === clip.mediaId) ?? null : null;
  const [busy, setBusy] = useState<string | null>(null);
  // 每個工具剛才做了什麼（留在卡片下面，不會像提示一樣一下就消失）
  const [notes, setNotes] = useState<Record<string, string>>({});
  const say = (key: string, text: string, tone?: 'info' | 'error' | 'success') => {
    toast(text, tone);
    setNotes((n) => ({ ...n, [key]: text }));
  };
  const Note = ({ k }: { k: string }) => (notes[k] ? <p className="mt-2 rounded-lg bg-sunken/70 px-2 py-1 text-[11px] text-ink-soft" data-testid={`note-${k}`}>剛才：{notes[k]}</p> : null);
  const need = () => {
    if (!clip || !media) {
      toast('先在音訊軌加入一段配樂（選取那段更準）', 'info');
      return false;
    }
    return ensureUnlocked('audio-music');
  };

  /** 這首音樂的節拍：專案裡有就用，沒有就偵測 */
  const beatOf = async (m: MediaItem): Promise<Beat | null> => {
    if (m.beat) return m.beat;
    const buf = await decodeAudio(m.url);
    const b = detectBeats(buf.getChannelData(0), buf.sampleRate);
    if (b) useEditor.getState().commit((d) => ({ ...d, media: d.media.map((x) => (x.id === m.id ? { ...x, beat: b } : x)) }));
    return b;
  };

  // 1. 縮短貼合
  const fit = async () => {
    if (!need() || !clip || !media) return;
    const D = clip.out - clip.in;
    const T = duration - clip.start;
    if (T < 3 || T >= D - 0.5) return toast(T < 3 ? '主軌比配樂短太多或還沒有影片' : '這段配樂本來就沒有比影片長', 'info');
    setBusy('fit');
    try {
      const beat = await beatOf(media);
      const plan = shortenPlan(D, T, beat);
      if (plan.ranges.length < 2) return toast('縮不出合適的剪法', 'info');
      void snapshotNow('縮短配樂前');
      const origFadeOut = clip.fadeOut;
      useEditor.getState().commit((d) => ({
        ...d,
        audio: d.audio.flatMap((a) => {
          if (a.id !== clip.id) return [a];
          const parts = splitByRanges(a, plan.ranges.map(([x, y]) => [clip.in + x, clip.in + y] as [number, number]), uid);
          parts[parts.length - 1].fadeOut = origFadeOut;
          return parts;
        }),
      }));
      say('fit', plan.snapped ? `已縮短（${lengthChange(D, plan.total)}）：中間拿掉整數個小節，結尾保留自然收尾` : `已縮短（${lengthChange(D, plan.total)}）（偵測不到節拍，接縫只做淡化）`, 'success');
    } finally {
      setBusy(null);
    }
  };

  // 2. 歌曲結構
  const [structure, setStructure] = useState<{ clipId: string; sections: Section[]; total: number } | null>(null);
  const analyzeStructure = async () => {
    if (!clip || !media) return toast('先在音訊軌加入一段配樂', 'info');
    setBusy('struct');
    try {
      const buf = await decodeAudio(media.url);
      const beat = await beatOf(media);
      const env = energyEnvelope(buf.getChannelData(0), buf.sampleRate, 0.5);
      const sections = findSections(env, 0.5, beat);
      setStructure({ clipId: clip.id, sections, total: media.duration });
      if (!sections.length) toast('這首太短或起伏不明顯，分不出段落', 'info');
    } catch {
      toast('讀不到這首音樂', 'error');
    } finally {
      setBusy(null);
    }
  };
  const sectionClip = structure ? data.audio.find((a) => a.id === structure.clipId) : null;
  // 可編輯：改名、合併、移動邊界、勾選要保留的段落
  const [keep, setKeep] = useState<number[]>([]);
  const editSections = (f2: (s: Section[]) => Section[], resetKeep = false) => {
    setStructure((st) => (st ? { ...st, sections: f2(st.sections) } : st));
    if (resetKeep) setKeep([]);
  };
  const keepOnly = () => {
    if (!structure || !sectionClip || !ensureUnlocked('audio-music')) return;
    const picked = keep.length ? keep : structure.sections.map((_, i) => i);
    const ranges = keepRanges([sectionClip.in, sectionClip.out], structure.sections, picked);
    if (!ranges.length) return toast('沒有勾選的段落', 'info');
    const whole = ranges.length === 1 && ranges[0][0] <= sectionClip.in + 0.05 && ranges[0][1] >= sectionClip.out - 0.05;
    if (whole) return toast('勾選的就是整首，沒有東西要拿掉', 'info');
    void snapshotNow('重組配樂段落前');
    const origFadeOut = sectionClip.fadeOut;
    useEditor.getState().commit((d) => ({
      ...d,
      audio: d.audio.flatMap((a) => {
        if (a.id !== sectionClip.id) return [a];
        const parts = splitByRanges(a, ranges, uid);
        parts[parts.length - 1].fadeOut = origFadeOut;
        return parts;
      }),
    }));
    say('struct', `只保留 ${picked.length} 段（${ranges.map(([x, y]) => `${formatTime(x)}–${formatTime(y)}`).join('、')}），其他的拿掉、後面接上來`, 'success');
    setStructure(null);
    setKeep([]);
  };
  const markSections = () => {
    if (!structure || !sectionClip) return;
    useEditor.getState().commit((d) => withSectionMarkers(d, sectionClip, structure.sections, uid));
    say('struct', `已在時間軸標出 ${structure.sections.length} 個段落（標記以「配樂：」開頭，重做會換掉舊的）`, 'success');
  };
  const removeSec = (s: Section) => {
    if (!sectionClip || !ensureUnlocked('audio-music')) return;
    const ranges = removeSection([sectionClip.in, sectionClip.out], s);
    if (!ranges.length) return;
    void snapshotNow('移除配樂段落前');
    const origFadeOut = sectionClip.fadeOut;
    useEditor.getState().commit((d) => ({
      ...d,
      audio: d.audio.flatMap((a) => {
        if (a.id !== sectionClip.id) return [a];
        const parts = splitByRanges(a, ranges, uid);
        parts[parts.length - 1].fadeOut = origFadeOut;
        return parts;
      }),
    }));
    setStructure(null);
    say('struct', `已拿掉「${s.label}」${(s.end - s.start).toFixed(0)} 秒，後面的音樂接上來`, 'success');
  };
  const chorusToHighlight = (s: Section) => {
    if (!sectionClip || !ensureUnlocked('audio-music')) return;
    const h = firstHighlightTime(data.clips, 0);
    if (h === null) return toast('影片還沒有重點特寫標記，先跑一次智能剪輯，或把播放頭放在要對齊的位置', 'info');
    const p = chorusPlacement(s.start, h);
    patchAudio(sectionClip.id, (a) => ({ ...a, start: p.start, in: p.in, out: Math.max(p.in + 1, Math.min(a.out, p.in + (a.out - a.in))) }));
    say('struct', `副歌會從影片 ${formatTime(h)} 的重點特寫開始`, 'success');
  };

  // 3. 節拍校正
  const [taps, setTaps] = useState<number[]>([]);
  const beat = media?.beat ?? null;
  const setBeat = (b: Beat) => {
    if (!media || !clip) return;
    useEditor.getState().commit((d) => ({ ...d, media: d.media.map((x) => (x.id === media.id ? { ...x, beat: b } : x)), audio: d.audio.map((a) => (a.id === clip.id ? { ...a, beats: true } : a)) }));
  };
  const tap = () => {
    if (!clip) return;
    const t = useEditor.getState().time;
    setTaps((x) => [...x.slice(-15), clip.in + (t - clip.start) * (clip.speed ?? 1)]);
  };
  const applyTaps = () => {
    const b = beatFromTaps(taps);
    if (!b) return toast('敲的次數太少或太亂，播放音樂跟著拍子至少敲 4 下', 'info');
    setBeat(b);
    setTaps([]);
    toast(`節拍改成約 ${Math.round(b.bpm)} BPM`, 'success');
  };
  const redetect = async () => {
    if (!media) return;
    setBusy('beat');
    try {
      const buf = await decodeAudio(media.url);
      const b = detectBeats(buf.getChannelData(0), buf.sampleRate);
      if (b) setBeat(b);
      else toast('偵測不到明顯節拍，可以用「敲節拍」自己標', 'info');
    } finally {
      setBusy(null);
    }
  };

  // 4. 剪接點吸附
  const beats = useMemo(() => projectBeatTimes(data), [data]);
  const snapMoves = useMemo(() => {
    const placed = layoutMain(data.clips);
    const js = placed.slice(1).map((c, i) => {
      const prev = placed[i];
      const m = data.media.find((x) => x.id === prev.mediaId);
      const speed = prev.speed || 1;
      return { clipId: prev.id, time: c.start, room: m ? Math.max(0, (m.duration - prev.out) / speed) : 0, shrink: Math.max(0, (prev.out - prev.in) / speed - 0.4) };
    });
    return snapJunctions(js, beats, 0.2);
  }, [data, beats]);
  const snapCuts = () => {
    if (!snapMoves.length || !ensureUnlocked('main')) return;
    void snapshotNow('剪接點對拍前');
    useEditor.getState().commit((d) => ({ ...d, clips: d.clips.map((c) => { const m = snapMoves.find((x) => x.clipId === c.id); return m ? { ...c, out: c.out + m.delta * (c.speed || 1) } : c; }) }));
    say('snap', `已把 ${snapMoves.length} 個剪接點移到最近的拍點（每個最多 0.2 秒）`, 'success');
  };

  // 5. 前奏尾奏起伏
  const swell = () => {
    if (!need() || !clip) return;
    if (clip.volEnv?.length) {
      patchAudio(clip.id, ({ volEnv, ...a }) => a as AudioClip);
      return say('swell', '已移除音量起伏', 'info');
    }
    const sp = (clip.speed ?? 1);
    const ranges = data.captions.filter((c) => !c.role).map((c) => [clip.in + (c.start - clip.start) * sp, clip.in + (c.end - clip.start) * sp] as [number, number]).filter(([a, b]) => b > clip.in && a < clip.out).map(([a, b]) => [Math.max(clip.in, a) - clip.in, Math.min(clip.out, b) - clip.in] as [number, number]);
    const env = swellEnvelope(clip.out - clip.in, ranges);
    if (!env) return toast('這段配樂太短，不加起伏', 'info');
    patchAudio(clip.id, (a) => ({ ...a, volEnv: env.map((p) => ({ t: p.t + clip.in, v: p.v })) }));
    say('swell', ranges.length ? '片頭片尾和沒人講話的長停頓會拉大音量，講話時回到原本大小' : '沒有字幕，只做片頭片尾的起伏', 'success');
  };

  // 6. 串接
  const [pickedMusic, setPickedMusic] = useState<string[]>([]);
  const [joinMode, setJoinMode] = useState<JoinOrder>('speed');
  const [crossfade, setCrossfade] = useState(3);
  const musicMedia = data.media.filter((m) => m.kind === 'audio' && audioCategoryOf(m) === 'music');
  const joinPrev = useMemo(() => {
    if (pickedMusic.length < 2) return null;
    const tr = pickedMusic.flatMap((id) => {
      const m = data.media.find((x) => x.id === id);
      return m ? [{ id: m.id, duration: m.duration, bpm: m.beat?.bpm ?? m.bpm ?? null, offset: m.beat?.offset ?? 0 }] : [];
    });
    return tr.length >= 2 ? joinPreview(tr, joinMode, crossfade, duration > 3 ? duration : undefined) : null;
  }, [pickedMusic, joinMode, crossfade, data.media, duration]);
  const join = async () => {
    if (pickedMusic.length < 2 || !ensureUnlocked('audio-music')) return;
    setBusy('join');
    try {
      const tracks = [];
      for (const id of pickedMusic) {
        const m = musicMedia.find((x) => x.id === id)!;
        const b = await beatOf(m).catch(() => null);
        tracks.push({ id: m.id, duration: m.duration, bpm: b?.bpm ?? m.bpm ?? null, offset: b?.offset ?? 0 });
      }
      const r = joinPreview(tracks, joinMode, crossfade, duration > 3 ? duration : undefined);
      const ordered = r.ordered;
      void snapshotNow('串接配樂前');
      useEditor.getState().commit((d) => ({ ...d, audio: [...d.audio, ...r.items.map((i) => ({ id: uid(), mediaId: i.id, start: i.start, in: i.in, out: i.out, volume: 0.5, fadeIn: i.fadeIn, fadeOut: i.fadeOut }))] }));
      say('join', `已接成一條配樂（${r.items.length} 首，${joinMode === 'speed' ? '由慢到快' : '照你排的順序'}，交疊 ${crossfade} 秒，共約 ${formatTime(r.total)}）${r.items.length < ordered.length ? `。影片只有 ${formatTime(duration)}，後面 ${ordered.length - r.items.length} 首放不下沒有加` : ''}${r.warnings.length ? '。' + r.warnings[0] : ''}`, 'success');
      setPickedMusic([]);
    } finally {
      setBusy(null);
    }
  };

  // 7. 環境音與底噪
  // 環境音：可選整支或選取的那一段、音量、淡入淡出；按兩種就疊兩層
  const [ambWhere, setAmbWhere] = useState<'all' | 'selection'>('all');
  const [ambVol, setAmbVol] = useState<number | null>(null);
  const [ambFade, setAmbFade] = useState(1);
  const ambRange = (): [number, number] => {
    if (ambWhere === 'selection' && selection?.type === 'clip') {
      const c = layoutMain(data.clips).find((x) => x.id === selection.id);
      if (c) return [c.start, c.end];
    }
    return [0, Math.max(5, duration || 5)];
  };
  const addSynth = async (name: string, mono: Float32Array, sr: number, volume: number, range?: [number, number]) => {
    if (!ensureUnlocked('audio-sfx')) return;
    const m = await saveSamples(name, mono, mono, sr, 'sfx');
    const [from, to] = range ?? [0, Math.max(5, duration || m.duration)];
    const plan = loopPlan(m.duration, from, to, volume, ambFade);
    if (!plan.length) return toast('這一段太短，沒有鋪', 'info');
    useEditor.getState().commit((d) => ({ ...d, media: [...d.media, m], audio: [...d.audio, ...plan.map((p) => ({ id: uid(), mediaId: m.id, ...p }))] }));
  };
  const addAmbience = async (k: AmbienceKind) => {
    setBusy('amb');
    try {
      const a = AMBIENCES.find((x) => x.id === k)!;
      const sec = Math.min(60, Math.max(10, duration || 20));
      const [from, to] = ambRange();
      await addSynth(`${a.label}（合成）`, ambience(k, sec, 22050, Math.floor(Math.random() * 1e6)), 22050, ambVol ?? (k === 'room' ? 1 : 0.4), [from, to]);
      say('amb', `已在 ${formatTime(from)}–${formatTime(to)} 墊上${a.label}（音量 ${Math.round((ambVol ?? (k === 'room' ? 1 : 0.4)) * 100)}%），再按另一種可以疊兩層，音量可以在音效軌調整`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };
  const roomTone = async () => {
    const first = layoutMain(data.clips).map((c) => data.media.find((m) => m.id === c.mediaId)).filter((m): m is MediaItem => m?.kind === 'video');
    if (!first.length || duration < 2) return toast('先在主軌放影片', 'info');
    setBusy('room');
    try {
      const floors: number[] = [];
      for (const m of [...new Set(first)].slice(0, 4)) {
        const buf = await decodeAudio(m.url).catch(() => null);
        if (buf) floors.push(noiseFloor(buf.getChannelData(0), buf.sampleRate));
      }
      if (!floors.length) return toast('讀不到影片的聲音', 'error');
      floors.sort((a, b) => a - b);
      const floor = floors[floors.length >> 1];
      if (floor > 0.05) return toast('原音底噪已經很大聲，不用再補', 'info');
      const sr = 22050;
      await addSynth('房間底噪（補）', noiseAt(Math.min(60, duration), sr, Math.max(floor, 0.0015), 11), sr, 1);
      say('amb', `已鋪上和這支影片背景差不多大聲的底噪（約 ${(20 * Math.log10(Math.max(floor, 1e-5))).toFixed(0)} dB），剪接處不會突然死寂。這是近似的粉紅雜訊，不是真的房間聲`, 'success');
    } finally {
      setBusy(null);
    }
  };

  // 8. 錄音對時
  const [extId, setExtId] = useState('');
  const [muteOrig, setMuteOrig] = useState(true);
  const mainClip = (selection?.type === 'clip' && data.clips.find((c) => c.id === selection.id)) || data.clips[0] || null;
  const externals = data.media.filter((m) => m.kind === 'audio' && audioCategoryOf(m) !== 'sfx');
  const syncExternal = async () => {
    const ext = externals.find((m) => m.id === extId);
    const base = mainClip && data.media.find((m) => m.id === mainClip.mediaId);
    if (!ext || !mainClip || !base) return toast('先選一段主軌影片和一個外接錄音', 'info');
    if (!ensureUnlocked('main', 'audio-voice')) return;
    setBusy('sync');
    try {
      const [a, b] = await Promise.all([decodeAudio(base.url), decodeAudio(ext.url)]);
      const rate = 100;
      const ra = a.getChannelData(0).subarray(Math.floor(mainClip.in * a.sampleRate), Math.floor((mainClip.in + Math.min(120, mainClip.out - mainClip.in)) * a.sampleRate));
      const rb = b.getChannelData(0).subarray(0, Math.floor(Math.min(60, ext.duration) * b.sampleRate));
      const r = findOffset(envelopeOf(ra, a.sampleRate, rate), envelopeOf(rb, b.sampleRate, rate), rate, 30);
      if (!r || r.score < 0.15) return toast('兩邊的聲音對不上（可能不是同一個現場，或錄音裡幾乎沒有聲音變化）', 'error');
      const at = layoutMain(data.clips).find((c) => c.id === mainClip.id)?.start ?? 0;
      const start = r.delay >= 0 ? at + r.delay : at;
      const inAt = r.delay >= 0 ? 0 : -r.delay;
      void snapshotNow('錄音對時前');
      useEditor.getState().commit((d) => ({
        ...d,
        clips: muteOrig ? d.clips.map((c) => (c.id === mainClip.id ? { ...c, volume: 0 } : c)) : d.clips,
        audio: [...d.audio, { id: uid(), mediaId: ext.id, start, in: inAt, out: Math.min(ext.duration, inAt + (mainClip.out - mainClip.in - Math.max(0, r.delay))), volume: 1 }],
      }));
      say('sync', `已對時：錄音${r.delay >= 0 ? `晚 ${r.delay.toFixed(2)} 秒進來` : `比影片早 ${(-r.delay).toFixed(2)} 秒開始`}（相似度 ${Math.round(r.score * 100)}%）${muteOrig ? '，影片原音已靜音' : ''}`, 'success');
    } catch {
      toast('讀不到音訊檔', 'error');
    } finally {
      setBusy(null);
    }
  };

  // 9. 爆音與風聲修復
  const repair = async () => {
    const subject = (selection?.type === 'audio' && data.audio.find((a) => a.id === selection.id)) || null;
    const clipV = !subject ? mainClip : null;
    const m = subject ? data.media.find((x) => x.id === subject.mediaId) : clipV ? data.media.find((x) => x.id === clipV.mediaId) : null;
    if (!m) return toast('先選一段音訊或主軌影片', 'info');
    if (m.duration > 600) return toast('素材超過 10 分鐘，請先切短再修復', 'info');
    if (!ensureUnlocked(subject ? 'audio-music' : 'main')) return;
    setBusy('repair');
    try {
      const buf = await decodeAudio(m.url);
      const chans = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => buf.getChannelData(i));
      let runs = 0;
      let wind = 0;
      const out = chans.map((c) => {
        const d = declip(c);
        const w = windCut(d.samples, buf.sampleRate);
        runs += d.runs;
        wind = Math.max(wind, w.windSec);
        return w.samples;
      });
      if (!runs && !wind) return toast('沒有偵測到爆音或明顯的風切聲', 'success');
      const fixed = await saveSamples(`${m.name}（修復）`, out[0], out[1] ?? out[0], buf.sampleRate, subject ? audioCategoryOf(m) : 'voice');
      void snapshotNow('修復音訊前');
      useEditor.getState().commit((d) => ({
        ...d,
        media: [...d.media, fixed],
        audio: subject ? d.audio.map((a) => (a.id === subject.id ? { ...a, mediaId: fixed.id } : a)) : d.audio,
        clips: clipV ? d.clips.map((c) => (c.mediaId === m.id ? { ...c, vocals: { mediaId: fixed.id, from: 0, to: m.duration } } : c)) : d.clips,
      }));
      say('repair', `已修復：${runs ? `${runs} 處爆音` : ''}${runs && wind ? '、' : ''}${wind ? `約 ${wind.toFixed(0)} 秒風切聲` : ''}${clipV ? '（用修復後的聲音取代這支影片的原音，同一支素材的片段都會套用）' : ''}`, 'success');
    } catch (e) {
      toast(`修復失敗：${(e as Error).message}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  // 10. 音訊健康檢查
  const [health, setHealth] = useState<{ base: ProjectData; issues: HealthIssue[]; scanned: number } | null>(null);
  const scanHealth = async () => {
    const ids = scanTargets(data);
    if (!ids.length) return toast('專案裡沒有可以檢查的聲音', 'info');
    setBusy('health');
    try {
      const stats: Record<string, AudioStats> = {};
      for (const id of ids) {
        const m = data.media.find((x) => x.id === id);
        if (!m) continue;
        try {
          const buf = await decodeAudio(m.url);
          stats[id] = audioStats(Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => buf.getChannelData(i)), buf.sampleRate);
          stats[id].channels = buf.numberOfChannels;
        } catch {
          /* 讀不到的略過 */
        }
      }
      const placed = layoutMain(data.clips);
      const issues = healthIssues(data, stats, (cid) => placed.find((c) => c.id === cid)?.start ?? null);
      setHealth({ base: data, issues, scanned: Object.keys(stats).length });
    } finally {
      setBusy(null);
    }
  };
  const goIssue = (i: HealthIssue) => {
    if (i.time != null) seek(i.time);
    if (i.clipId) useEditor.getState().select({ type: data.audio.some((a) => a.id === i.clipId) ? 'audio' : 'clip', id: i.clipId });
  };

  const spin = (k: string, label: string) => (busy === k ? <><Loader2 className="size-3.5 animate-spin" /> 處理中</> : label);

  return (
    <div className="space-y-3" data-testid="audio-pro">
      <h2 className="text-sm font-extrabold">音訊工具</h2>
      <p className="text-[11px] leading-relaxed text-ink-mute" data-testid="audio-target">
        {media
          ? `目前對象：${media.name}（${formatTime(clip!.out - clip!.in)}）。沒選取時用第一段配樂，要換就點音訊軌上的那一段。`
          : '還沒有配樂，所以縮短、結構、節拍、起伏這幾個按鈕是灰的。先到「配樂」分頁加入一首（或在「我的音樂」上傳），再點音訊軌上要處理的那一段；環境音、錄音對時、修復爆音不需要配樂。'}
      </p>

      <Card icon={Check} title="音訊健康檢查" desc="一次掃描專案裡用到的聲音（最多 8 個、超過 10 分鐘的略過）：爆音、整段太小聲、超過 3 秒幾乎沒聲音、單聲道和立體聲混用。點一項會跳到那個位置並選取那段。">
        <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => void scanHealth()} data-testid="health-run">{spin('health', '掃描')}</Button>
        {health && (
          <div className="mt-2" data-testid="health-result">
            {health.base !== data && <p className="mb-1 text-[11px] text-amber-700">掃描之後專案有變動，結果可能過時。</p>}
            {health.issues.length === 0 ? (
              <p className="text-[11px] text-mint" data-testid="health-ok">✓ 檢查了 {health.scanned} 個聲音，沒有發現問題</p>
            ) : (
              <ul className="space-y-1">
                {health.issues.map((it, i) => (
                  <li key={i} className="flex items-center gap-1.5 rounded-lg bg-sunken/60 px-2 py-1 text-[11px]" data-testid={`health-issue-${i}`}>
                    <span className="min-w-0 flex-1">{it.text}</span>
                    {it.tool === 'repair' && <span className="text-ink-mute">→ 用下面「修復爆音與風聲」</span>}
                    {it.tool === 'volume' && <span className="text-ink-mute">→ 到「聲音大小」調整</span>}
                    {it.time != null && <button type="button" className="font-bold text-brand" data-testid={`health-go-${i}`} onClick={() => goIssue(it)}>跳過去 {formatTime(it.time)}</button>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Card>

      <Card icon={Scissors} title="縮短配樂貼合影片" desc="配樂比影片長時，中間拿掉整數個小節、保留開頭和自然的結尾，不是硬淡出。">
        <Button size="sm" variant="secondary" disabled={!clip || busy !== null} onClick={() => void fit()} data-testid="fit-music">{spin('fit', '縮短成影片長度')}</Button>
        <Note k="fit" />
      </Card>

      <Card icon={Layers} title="歌曲結構" desc="依能量變化分出前奏、主歌、副歌、尾奏（邊界對到小節線）。可以跳過去、拿掉重複的段落，或讓副歌對上影片的重點特寫。">
        <Button size="sm" variant="secondary" disabled={!clip || busy !== null} onClick={() => void analyzeStructure()} data-testid="analyze-structure">{spin('struct', '分析結構')}</Button>
        {structure && structure.sections.length > 0 && sectionClip && (
          <div className="mt-2" data-testid="structure-result">
            <div className="flex h-6 overflow-hidden rounded-lg" role="img" aria-label="歌曲結構">
              {structure.sections.map((s) => (
                <span key={s.start} title={`${s.label} ${formatTime(s.start)}–${formatTime(s.end)}`} className={`grid place-items-center text-[10px] font-bold text-white ${s.label === '副歌' ? 'bg-coral' : s.label === '主歌' ? 'bg-brand' : 'bg-ink-mute'}`} style={{ width: `${((s.end - s.start) / structure.total) * 100}%` }}>{s.label}</span>
              ))}
            </div>
            <ul className="mt-2 space-y-1">
              {structure.sections.map((s, i) => (
                <li key={`${i}-${s.start}`} className="flex flex-wrap items-center gap-1.5 rounded-lg bg-sunken/60 px-2 py-1 text-[11px]" data-testid={`section-row-${i}`}>
                  <input type="checkbox" className="accent-brand" aria-label={`保留${s.label}`} data-testid={`section-keep-${i}`} checked={keep.length === 0 || keep.includes(i)} onChange={() => setKeep((k) => { const cur = k.length === 0 ? structure.sections.map((_, x) => x) : k; return cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]; })} />
                  <button type="button" onClick={() => seek(sectionClip.start + (s.start - sectionClip.in))} className="font-bold tabular-nums hover:text-brand">{formatTime(s.start)}</button>
                  <select aria-label="段落名稱" data-testid={`section-label-${i}`} value={s.label} onChange={(e) => editSections((x) => setSectionLabel(x, i, e.target.value))} className="rounded border border-line bg-surface px-1 py-0.5 font-bold">
                    {SECTION_LABELS.map((l) => <option key={l} value={l}>{l}</option>)}
                  </select>
                  <span className="text-ink-mute">{(s.end - s.start).toFixed(0)} 秒</span>
                  <span className="ml-auto flex flex-wrap items-center gap-1.5">
                    {i < structure.sections.length - 1 && (
                      <>
                        <label className="flex items-center gap-0.5 text-ink-mute">邊界
                          <input type="number" aria-label="與下一段的邊界秒數" data-testid={`section-edge-${i}`} key={`e${i}-${s.end}`} step={1} defaultValue={s.end} className="h-6 w-14 rounded border border-line bg-surface px-1" onBlur={(e) => editSections((x) => moveBoundary(x, i, Number(e.target.value)))} />
                        </label>
                        <button type="button" className="font-bold text-ink-mute hover:text-brand" data-testid={`section-merge-${i}`} onClick={() => editSections((x) => mergeSections(x, i), true)}>併下一段</button>
                      </>
                    )}
                    {s.label === '副歌' && <button type="button" className="font-bold text-brand" onClick={() => chorusToHighlight(s)}>對上高潮</button>}
                    {s.label !== '前奏' && s.label !== '尾奏' && <button type="button" className="font-bold text-ink-mute hover:text-coral" onClick={() => removeSec(s)} data-testid="remove-section">拿掉</button>}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button type="button" className={chip(false)} data-testid="section-mark" onClick={markSections}>在時間軸標出段落</button>
              <button type="button" className={chip(true)} data-testid="section-keep-only" onClick={keepOnly}>只保留勾選的段落</button>
            </div>
          </div>
        )}
        <Note k="struct" />
      </Card>

      <Card icon={Hand} title="校正節拍" desc="偵測錯的時候（速度差一倍、拍子偏掉）手動修：播放音樂跟著拍子敲「敲節拍」至少 4 下，或切換半速、倍速、微調第一拍。">
        <p className="text-[11px] text-ink-soft" data-testid="beat-info">{beat ? `目前約 ${beat.bpm} BPM，第一拍在 ${beat.offset.toFixed(3)} 秒` : '這首還沒有節拍資訊（先按重新偵測）'}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button type="button" className={chip(false)} data-testid="beat-tap" onClick={tap} disabled={!clip}>敲節拍{taps.length ? `（${taps.length}）` : ''}</button>
          {taps.length >= 4 && <button type="button" className={chip(true)} onClick={applyTaps}>套用敲的節拍</button>}
          <button type="button" className={chip(false)} data-testid="beat-half" disabled={!beat} onClick={() => beat && setBeat(halve(beat))}>半速</button>
          <button type="button" className={chip(false)} data-testid="beat-double" disabled={!beat} onClick={() => beat && setBeat(double(beat))}>倍速</button>
          <button type="button" className={chip(false)} disabled={!beat} onClick={() => beat && setBeat(nudge(beat, -0.01))}>第一拍 −10ms</button>
          <button type="button" className={chip(false)} disabled={!beat} onClick={() => beat && setBeat(nudge(beat, 0.01))}>＋10ms</button>
          <button type="button" className={chip(false)} disabled={!clip || busy !== null} onClick={() => void redetect()}>{spin('beat', '重新偵測')}</button>
        </div>
      </Card>

      <Card icon={Magnet} title="剪接點對拍" desc="把主軌已經剪好的接點，移到最近的拍點（每個最多 0.2 秒，會讓前一段稍微變長或變短）。需要音樂片段開著「節拍標記」。">
        <p className="text-[11px] text-ink-soft" data-testid="snap-info">{beats.length ? `可以調整 ${snapMoves.length} 個接點` : '還沒有開節拍標記的音樂（先在音樂片段勾選「節拍標記」，或用上面的校正節拍）'}</p>
        <Button size="sm" className="mt-2" disabled={!snapMoves.length} onClick={snapCuts} data-testid="snap-cuts"><Check className="size-3.5" /> 全部對拍</Button>
        <Note k="snap" />
      </Card>

      <Card icon={TrendingUp} title="前奏尾奏起伏" desc="片頭片尾和沒人講話的長停頓把音樂拉大聲，講話時回到原本大小（講話時再由閃避壓低）。再按一次移除。">
        <Button size="sm" variant="secondary" disabled={!clip} onClick={swell} data-testid="swell">{clip?.volEnv?.length ? '移除音量起伏' : '加上起伏'}</Button>
        <Note k="swell" />
      </Card>

      <Card icon={ListMusic} title="多首串接" desc="勾選幾首專案裡的音樂，依速度由慢到快排，下一首在上一首快結束時淡入，第一拍落在上一首的拍點上。">
        {musicMedia.length < 2 ? <p className="text-[11px] text-ink-mute">專案裡要有至少兩首音樂。</p> : (
          <>
            <ul className="space-y-1">
              {musicMedia.map((m) => (
                <li key={m.id}>
                  <label className="flex items-center gap-2 text-[11px]"><input type="checkbox" className="accent-brand" checked={pickedMusic.includes(m.id)} onChange={() => setPickedMusic((s) => (s.includes(m.id) ? s.filter((x) => x !== m.id) : [...s, m.id]))} data-testid={`join-pick-${m.id}`} /><span className="truncate">{m.name}</span><span className="ml-auto text-ink-mute tabular-nums">{formatTime(m.duration)}</span></label>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-bold text-ink-soft">
              <label className="flex items-center gap-1">順序
                <select data-testid="join-mode" value={joinMode} onChange={(e) => setJoinMode(e.target.value as JoinOrder)} className="rounded border border-line bg-surface px-1 py-0.5 font-normal">
                  <option value="speed">依速度（慢到快）</option><option value="picked">照我排的順序</option>
                </select>
              </label>
              <label className="flex items-center gap-1">交疊
                <select data-testid="join-cross" value={crossfade} onChange={(e) => setCrossfade(clampCrossfade(Number(e.target.value)))} className="rounded border border-line bg-surface px-1 py-0.5 font-normal">
                  {[1, 2, 3, 4, 6, 8].map((v) => <option key={v} value={v}>{v} 秒</option>)}
                </select>
              </label>
            </div>
            {joinPrev && (
              <div className="mt-2 rounded-lg bg-sunken/70 p-2 text-[11px]" data-testid="join-preview">
                <ol className="space-y-0.5">
                  {(joinMode === 'picked' ? pickedMusic : joinPrev.ordered.map((t) => t.id)).map((id, i, arr) => (
                    <li key={id} className="flex items-center gap-1.5">
                      <span className="w-4 tabular-nums text-ink-mute">{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate font-bold">{data.media.find((x) => x.id === id)?.name}</span>
                      {joinMode === 'picked' && (
                        <>
                          <button type="button" aria-label="往前" data-testid={`join-up-${i}`} disabled={i === 0} className="px-1 disabled:opacity-30" onClick={() => setPickedMusic((p) => moveItem(p, i, -1))}>↑</button>
                          <button type="button" aria-label="往後" data-testid={`join-down-${i}`} disabled={i === arr.length - 1} className="px-1 disabled:opacity-30" onClick={() => setPickedMusic((p) => moveItem(p, i, 1))}>↓</button>
                        </>
                      )}
                    </li>
                  ))}
                </ol>
                <p className="mt-1 text-ink-soft" data-testid="join-total">接起來約 {formatTime(joinPrev.total)}，放得下 {joinPrev.items.length} 首{duration > 3 ? `（影片 ${formatTime(duration)}）` : ''}</p>
              </div>
            )}
            <Button size="sm" className="mt-2" disabled={pickedMusic.length < 2 || busy !== null} onClick={() => void join()} data-testid="join-music">{spin('join', `串接（${pickedMusic.length} 首）`)}</Button>
            <Note k="join" />
          </>
        )}
      </Card>

      <Card icon={Wind} title="環境音與房間底噪" desc="程式合成的雨聲、風聲、咖啡廳、室內空氣聲（沒有版權），墊在整支影片下面；或量這支影片的底噪，鋪一層差不多大聲的粉紅雜訊，剪接處不會突然死寂。">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] font-bold text-ink-soft" data-testid="amb-opts">
          <label className="flex items-center gap-1">鋪在
            <select data-testid="amb-where" value={ambWhere} onChange={(e) => setAmbWhere(e.target.value as 'all' | 'selection')} className="rounded border border-line bg-surface px-1 py-0.5 font-normal">
              <option value="all">整支影片</option><option value="selection">選取的主軌片段</option>
            </select>
          </label>
          <label className="flex items-center gap-1">音量
            <input type="range" min={5} max={100} data-testid="amb-vol" value={Math.round((ambVol ?? 0.4) * 100)} onChange={(e) => setAmbVol(Number(e.target.value) / 100)} className="w-20 accent-brand" />
            <span className="w-8 tabular-nums">{ambVol == null ? '預設' : `${Math.round(ambVol * 100)}%`}</span>
          </label>
          <label className="flex items-center gap-1">淡入淡出
            <select data-testid="amb-fade" value={ambFade} onChange={(e) => setAmbFade(Number(e.target.value))} className="rounded border border-line bg-surface px-1 py-0.5 font-normal">
              {[0, 1, 2, 3].map((v) => <option key={v} value={v}>{v} 秒</option>)}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {AMBIENCES.map((a) => <button key={a.id} type="button" title={a.hint} className={chip(false)} disabled={busy !== null} data-testid={`amb-${a.id}`} onClick={() => void addAmbience(a.id)}>{a.label}</button>)}
          <button type="button" className={chip(false)} disabled={busy !== null || !data.clips.length} data-testid="room-tone" onClick={() => void roomTone()}>{busy === 'room' ? '量底噪中…' : '補房間底噪'}</button>
        </div>
        <Note k="amb" />
      </Card>

      <Card icon={AudioLines} title="外接錄音對時" desc="用外接麥克風另外錄的聲音，比對影片原音的起伏，自動放在對得上的位置。先把錄音檔加進專案，再選主軌影片。">
        <select value={extId} onChange={(e) => setExtId(e.target.value)} aria-label="外接錄音" data-testid="sync-pick" className="h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs outline-none focus:border-brand">
          <option value="">選一個錄音檔</option>
          {externals.map((m) => <option key={m.id} value={m.id}>{m.name}（{formatTime(m.duration)}）</option>)}
        </select>
        <label className="mt-2 flex items-center gap-2 text-[11px] font-semibold text-ink-soft"><input type="checkbox" className="accent-brand" checked={muteOrig} onChange={(e) => setMuteOrig(e.target.checked)} /> 對好後把影片原音靜音</label>
        <Button size="sm" className="mt-2" disabled={!extId || !mainClip || busy !== null} onClick={() => void syncExternal()} data-testid="sync-run">{spin('sync', '對時')}</Button>
        <Note k="sync" />
      </Card>

      <Card icon={Sparkles} title="修復爆音與風聲" desc="選一段音訊或主軌影片：把削波爆音用前後的波形重畫，低頻的風切聲濾掉，輸出修復後的聲音取代原音（原素材保留，可復原）。">
        <Button size="sm" variant="secondary" disabled={busy !== null || (!data.clips.length && !data.audio.length)} onClick={() => void repair()} data-testid="repair-audio">{spin('repair', '偵測並修復')}</Button>
        <Note k="repair" />
      </Card>

      <Card icon={Disc3} title="說明" desc="歌曲結構、節拍、底噪都是看音量和節奏的數字，不是聽得懂音樂；遇到節奏不明顯的音樂可能抓不準，抓不準的用「校正節拍」自己修。">
        <span className="text-[11px] text-ink-mute">所有處理都在這台電腦上，不上傳。</span>
      </Card>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { synthSentences, voiceMedia, VOICE_SR, type SynthItem } from './voiceSynth';
import { aiWait, estimateScript, joinSegments, parsePrefs, pushDraftVersion, recordVoiceUse, toggleFavorite, ttsKey } from '../../lib/voiceAssist';
import { cachedKeys } from '../../lib/ttsCache';
import { checkReadRules, COMMON_READINGS, mergeReadings, overlapCount, placeStart, PLACE_LABELS, processParts, type PlaceMode } from '../../lib/voiceExtra';
import { encodeWav } from '../../lib/wav';
import { AudioLines, FileText, Info, Lightbulb, Loader2, Mic, Play, Square, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { uid } from '../../lib/format';
import { formatOutline, inferOutline } from '../../lib/outline';
import { applyReading, parseReadRules, parseScript, scriptTags, type ScriptItem } from '../../lib/voiceScript';
import { VoicePolish, RerecordSentence } from './VoiceTools';
import { DubSection, VoiceCompare, type VoiceSettings } from './DubPanel';
import { cancelVoiceJob, runVoiceJob, setVoiceProgress, useVoiceJob } from './voiceJob';
import { importScript } from '../../lib/dubbing';
import { audioCategoryOf, newCaption, totalDuration } from '../../lib/timeline';
import { progressLabel } from '../../lib/tts';
import type { AudioClip, Caption, MediaItem, Voice } from '../../lib/types';
import { Button, ProBadge, useToast, useUpgrade } from '../../components/ui';
import { Slider } from '../Inspector';
import { useEditor } from '../store';
import { ensureUnlocked } from '../locks';
import { PanelNav, panelContentClass, PanelShell } from '../PanelNav';
import { RecordCaption, type RecordPlayback } from './RecordCaption';
import { VoiceCloneDialog } from './VoiceCloneDialog';

type Section = 'tts' | 'myvoice' | 'record' | 'rerecord' | 'polish' | 'captions';
const DICT_KEY = 'silhouette.readDict';

const LOCALE: Record<string, string> = { zh_TW: '系統語音・台灣國語', zh_CN: '系統語音・中國普通話', zh_HK: '系統語音・香港粵語' };

// macOS 語音的英文名稱對應成繁體中文顯示名稱
const VOICE_NAMES: Record<string, string> = {
  Meijia: '美佳（女聲）',
  Eddy: '艾迪（男聲）',
  Flo: '芙蘿（女聲）',
  Grandma: '奶奶（年長女聲）',
  Grandpa: '爺爺（年長男聲）',
  Reed: '里德（男聲）',
  Rocko: '洛可（男聲）',
  Sandy: '珊蒂（女聲）',
  Shelley: '雪莉（女聲）',
  Sinji: '善怡（女聲）',
  Tingting: '婷婷（女聲）',
};

const voiceLabel = (v: Voice) => {
  if (v.engine === 'breezy') return v.custom ? `我的聲音：${v.name}` : `${v.name}（${v.desc}）`;
  const base = v.id.replace(/ \(.*\)$/, '');
  return VOICE_NAMES[base] ?? base;
};

const PREF_KEY = 'silhouette.voicePrefs';
const readPrefs = () => { try { return parsePrefs(localStorage.getItem(PREF_KEY)); } catch { return parsePrefs(null); } };

export function VoicePanel({ playback }: { playback: RecordPlayback }) {
  const [section, setSection] = useState<Section>('tts');
  const { user } = useAuth();
  const upgrade = useUpgrade();
  const toast = useToast();
  const projectId = useEditor((s) => s.projectId)!;
  const captionCount = useEditor((s) => s.data.captions.length);
  const clips = useEditor((s) => s.data.clips);
  const allCaptions = useEditor((s) => s.data.captions);
  const [voices, setVoices] = useState<Voice[]>([]);
  const [breezy, setBreezy] = useState(false);
  const [voice, setVoice] = useState('');
  const [rate, setRate] = useState(180);
  const [text, setText] = useState(() => useEditor.getState().data.voiceDraft?.text ?? '');
  const [prefs, setPrefs] = useState(readPrefs);
  const savePrefs = (p: ReturnType<typeof readPrefs>) => { setPrefs(p); try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* 存不了就算了 */ } };
  const history = useEditor((s) => s.data.voiceDraft?.history);
  const textRef = useRef(text);
  textRef.current = text;
  /** 稿子跟著專案存（不進復原紀錄） */
  const saveDraft = (version = false) => {
    const t = textRef.current;
    const cur = useEditor.getState().data.voiceDraft;
    if (!version && (cur?.text ?? '') === t) return;
    useEditor.getState().live((d) => ({ ...d, voiceDraft: { text: t, history: version ? pushDraftVersion(d.voiceDraft?.history ?? [], t, Date.now()) : d.voiceDraft?.history ?? [] } }));
  };
  useEffect(() => { const h = setTimeout(() => saveDraft(), 600); return () => clearTimeout(h); }, [text]);
  useEffect(() => () => saveDraft(), []);
  const [known, setKnown] = useState<Set<string>>(new Set());
  const busy = useVoiceJob((s) => s.busy);
  const progress = useVoiceJob((s) => s.progress);
  const [preview, setPreview] = useState<HTMLAudioElement | null>(null);
  const [withCaptions, setWithCaptions] = useState(true);
  const [cloning, setCloning] = useState(false);
  const [gap, setGap] = useState(0.2);
  const [readNums, setReadNums] = useState(true);
  const [dictText, setDictText] = useState(() => { try { return localStorage.getItem(DICT_KEY) ?? ''; } catch { return ''; } });
  const [tagVoice, setTagVoice] = useState<Record<string, string>>({});
  /** 逐句換聲音：句子文字 → 聲音（優先於標籤） */
  const [lineVoice, setLineVoice] = useState<Record<string, string>>({});
  const [normalize, setNormalize] = useState(true);
  const [fade, setFade] = useState(true);
  const [placeMode, setPlaceMode] = useState<PlaceMode>('playhead');
  const isPro = user?.plan === 'pro';

  const loadVoices = async (select?: string) => {
    const r = await api.voices();
    const sorted = [...r.voices].sort((a, b) => rank(a) - rank(b));
    setVoices(sorted);
    setBreezy(r.breezy);
    setVoice((cur) => select ?? (sorted.some((v) => v.id === cur) ? cur : (sorted.find((v) => v.engine === 'breezy') ?? sorted.find((v) => v.id.startsWith('Meijia')) ?? sorted[0])?.id ?? ''));
  };

  useEffect(() => {
    loadVoices();
  }, []);

  const current = voices.find((v) => v.id === voice);
  const isAI = current?.engine === 'breezy';

  const grouped = useMemo(() => {
    const g = new Map<string, Voice[]>();
    voices.forEach((v) => {
      const key = v.engine === 'breezy' ? 'breezy' : v.locale;
      g.set(key, [...(g.get(key) ?? []), v]);
    });
    return [...g.entries()];
  }, [voices]);

  const guard = () => {
    if (!isPro) {
      upgrade('文字朗讀是專業版功能，升級後可以把文字變成中文配音。');
      return false;
    }
    return true;
  };

  // 用時間軸上已經有的資訊（片段數量、長度、已經下過的字幕）猜一個開頭／中段／結尾的骨架當起點，
  // 不做任何影像辨識，純粹是規則式整理，不呼叫任何 AI 服務
  const suggestOutline = () => {
    const sections = inferOutline({ clips, captions: allCaptions });
    if (!sections.length) return toast('主軌上還沒有影片，沒辦法建議大綱', 'error');
    if (text.trim() && !confirm('目前文字框裡已經有內容，要換成大綱建議嗎？')) return;
    setText(formatOutline(sections));
  };

  const rules = useMemo(() => parseReadRules(dictText), [dictText]);
  const scriptItems = useMemo(() => parseScript(text), [text]);
  const tags = useMemo(() => scriptTags(scriptItems), [scriptItems]);
  const reading = (t: string) => applyReading(t, rules, readNums);
  const voiceOf = (it: ScriptItem) => lineVoice[it.speak] || (it.tag && tagVoice[it.tag]) || voice;
  const dictCheck = useMemo(() => checkReadRules(dictText), [dictText]);
  const polish = (parts: Float32Array[]) => processParts(parts, VOICE_SR, { normalize, fade });
  const aiOf = (id: string) => voices.find((v) => v.id === id)?.engine === 'breezy';
  /** 一句稿子 → 要合成的內容（AI 人聲不分語速，語速在放進時間軸後用片段速度調） */
  const synthOf = (it: ScriptItem): SynthItem => {
    const v = voiceOf(it);
    return { text: reading(it.speak), voice: v, rate: aiOf(v) ? null : Math.min(300, Math.max(110, Math.round(rate * it.rate))) };
  };
  const synth = (list: SynthItem[], signal: AbortSignal, force = false) => synthSentences(projectId, list, { force, signal, onProgress: setVoiceProgress });
  const job = (key: string, work: (signal: AbortSignal) => Promise<void>) => void runVoiceJob(key, work, (m) => toast(m, 'error'));
  const refreshKnown = () => void cachedKeys().then(setKnown);
  useEffect(refreshKnown, []);
  const estimate = useMemo(() => {
    const seconds = estimateScript(scriptItems.map((i) => ({ ...i, speak: reading(i.speak) })), rate, gap);
    const aiLeft = scriptItems.filter((i) => aiOf(voiceOf(i)) && !known.has(ttsKey(voiceOf(i), null, reading(i.speak)))).length;
    const hit = scriptItems.filter((i) => { const x = synthOf(i); return known.has(ttsKey(x.voice, x.rate, x.text)); }).length;
    return { seconds, aiLeft, hit };
  }, [scriptItems, rate, gap, voice, voices, tagVoice, rules, readNums, known]);
  const videoLength = useEditor((s) => totalDuration(s.data));

  const play = (parts: Float32Array[]) => {
    preview?.pause();
    const x = joinSegments(polish(parts), VOICE_SR, gap).samples;
    const a = new Audio(URL.createObjectURL(encodeWav(x, x, VOICE_SR)));
    a.onended = () => { URL.revokeObjectURL(a.src); setPreview(null); };
    void a.play();
    setPreview(a);
  };

  const playOne = (i: number, force: boolean) => {
    if (!guard()) return;
    job(`line-${i}`, async (signal) => {
      const r = await synth([synthOf(scriptItems[i])], signal, force);
      play(r.parts);
      refreshKnown();
    });
  };

  const listen = () => {
    if (!guard() || !text.trim() || !scriptItems.length) return;
    preview?.pause();
    job('preview', async (signal) => {
      // AI 人聲較慢，試聽只念第一句
      const list = scriptItems.map(synthOf);
      const r = await synth(aiOf(list[0].voice) ? list.slice(0, 1) : list, signal);
      play(r.parts);
      refreshKnown();
    });
  };

  const addVoice = () => {
    if (!guard() || !text.trim()) return;
    if (!ensureUnlocked('audio-voice', ...(withCaptions ? (['caption'] as const) : []))) return;
    if (!scriptItems.length) return;
    job('add', async (signal) => {
      saveDraft(true);
      const { time, data } = useEditor.getState();
      const style = data.captions[0]?.style;
      const r = await synth(scriptItems.map(synthOf), signal);
      const { media: m, segments } = await voiceMedia(polish(r.parts), scriptItems[0].display);
      signal.throwIfAborted();
      // 生成期間換了專案就不套用
      if (useEditor.getState().projectId !== projectId) return;
      const newAudio: AudioClip[] = [];
      const newCaps: Caption[] = [];
      // 先算出整段配音多長，再決定放在哪裡
      const lens = segments.map((seg, i) => (seg.end - seg.start) / (aiOf(voiceOf(scriptItems[i])) && scriptItems[i].rate !== 1 ? scriptItems[i].rate : 1));
      const total = lens.reduce((n, l, i) => n + l + (i < lens.length - 1 ? scriptItems[i].pause ?? gap : 0), 0);
      const spans = data.audio.flatMap((a) => (audioCategoryOf(data.media.find((x) => x.id === a.mediaId)) === 'voice' ? [{ start: a.start, end: a.start + (a.out - a.in) / (a.speed ?? 1) }] : []));
      const begin = placeStart(placeMode, time, total, spans);
      const clash = overlapCount(spans, begin, total);
      let cursor = begin;
      segments.forEach((seg, i) => {
        const it = scriptItems[i];
        const speed = aiOf(voiceOf(it)) && it.rate !== 1 ? it.rate : undefined;
        const dur = (seg.end - seg.start) / (speed ?? 1);
        newAudio.push({ id: uid(), mediaId: m.id, start: cursor, in: seg.start, out: seg.end, volume: it.volume, ...(speed ? { speed } : {}) });
        if (withCaptions) newCaps.push(newCaption(cursor, cursor + dur, it.display, style));
        cursor += dur + (it.pause ?? gap);
      });
      useEditor.getState().commit((d) => ({ ...d, media: [...d.media, m], audio: [...d.audio, ...newAudio], captions: [...d.captions, ...newCaps] }));
      savePrefs(recordVoiceUse(prefs, voice, rate, gap));
      refreshKnown();
      const where = begin !== time ? `，放在 ${begin.toFixed(1)} 秒` : '';
      toast(`${newCaps.length ? `已加入配音和 ${newCaps.length} 句字幕` : '已加入音訊軌'}${where}${clash ? `；和 ${clash} 段原有的人聲重疊了，可改選「避開已有的人聲」` : ''}${r.cached ? `（${r.cached} 句用了之前念過的）` : ''}`, 'success');
    });
  };

  const removeVoice = async (v: Voice) => {
    if (!confirm(`刪除「${v.name}」這個聲音？`)) return;
    await api.deleteVoice(v.id);
    toast('已刪除聲音');
    loadVoices();
  };

  const customVoices = voices.filter((v) => v.custom);
  const settings: VoiceSettings = { voices, voice, rate, isAI: aiOf, reading, label: voiceLabel, guard };
  const pickVoice = (id: string) => {
    setVoice(id);
    const set = prefs.settings[id];
    if (set) {
      setRate(set.rate);
      setGap(set.gap);
    }
  };
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 200_000) return toast('檔案太大，稿子最多 2000 字', 'error');
    const r = importScript(file.name, await file.text());
    if (!r.text) return toast('檔案裡沒有找到文字', 'error');
    if (text.trim() && !confirm('目前的稿子會被換掉，要匯入嗎？')) return;
    saveDraft(true);
    setText(r.text);
    toast(r.cut ? '已匯入前 2000 字，後面的沒有帶進來' : '已匯入稿子', r.cut ? 'info' : 'success');
  };
  const busyLabel = isAI ? progressLabel(progress) : '產生中…';
  const sections: { id: Section; label: string }[] = [
    { id: 'tts', label: '文字朗讀' },
    { id: 'record', label: '錄音' },
    { id: 'rerecord', label: '分句重錄' },
    { id: 'polish', label: '口白工具' },
    ...(breezy ? [{ id: 'myvoice' as const, label: '我的聲音' }] : []),
    { id: 'captions', label: '字幕配音' },
  ];

  return (
    <PanelShell>
      <PanelNav sections={sections} value={section} onChange={setSection} />
      <div className={panelContentClass}>
      {busy && busy !== 'export-voice' && (
        <div className="mb-3 flex items-center gap-2 rounded-xl bg-brand-soft/60 px-3 py-2 text-xs font-bold" data-testid="voice-job">
          <Loader2 className="size-3.5 shrink-0 animate-spin" />
          <span className="min-w-0 flex-1" aria-live="polite">{progress ? progressLabel(progress) : '語音產生中…'}</span>
          <button className="shrink-0 text-brand" onClick={cancelVoiceJob}>取消</button>
        </div>
      )}
      {section === 'tts' && <>
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-extrabold">文字朗讀</h2>
        {!isPro && <ProBadge />}
      </div>
      <p className="mt-1 text-xs text-ink-mute">輸入文字，選一個聲音，產生中文配音放進音訊軌。</p>
      <button onClick={suggestOutline} className="mt-2 flex items-center gap-1 text-xs font-bold text-brand hover:underline">
        <Lightbulb className="size-3.5" /> 用素材內容建議大綱
      </button>
      <label className="mt-1.5 flex cursor-pointer items-center gap-1 text-xs font-bold text-brand hover:underline">
        <FileText className="size-3.5" /> 匯入稿子（.txt、.srt）
        <input type="file" accept=".txt,.srt,.vtt,text/plain" className="sr-only" data-testid="import-script" onChange={(e) => (void importFile(e.target.files?.[0]), (e.target.value = ''))} />
      </label>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="例如：大家好，今天要帶你們去一間超好吃的拉麵店！"
        maxLength={2000}
        className="mt-3 h-28 w-full resize-none rounded-xl border border-line bg-surface p-3 text-sm outline-none focus:border-brand"
      />
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">標記：<code>【男】【女】</code>換聲音、<code>[停0.5]</code>或<code>／</code>停頓、<code>[速1.2]</code>語速、<code>[量0.8]</code>音量（0.1～2，往後的句子都套用）。</p>
      {tags.length > 0 && (
        <div data-testid="tag-voices" className="mt-2 space-y-1.5">
          {tags.map((t) => (
            <label key={t} className="flex items-center gap-2 text-[11px]"><b className="w-10 shrink-0">【{t}】</b>
              <select aria-label={`【${t}】的聲音`} className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-1.5 text-xs" value={tagVoice[t] ?? ''} onChange={(e) => setTagVoice({ ...tagVoice, [t]: e.target.value })}>
                <option value="">用上面選的聲音</option>
                {voices.map((v) => <option key={v.id} value={v.id}>{voiceLabel(v)}</option>)}
              </select>
            </label>
          ))}
        </div>
      )}
      <div className="mt-3 space-y-3">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ink-soft">聲音</span>
          <select className="h-9 w-full rounded-lg border border-line bg-surface px-2 text-sm" value={voice} onChange={(e) => { const id = e.target.value; setVoice(id); const set = prefs.settings[id]; if (set) { setRate(set.rate); setGap(set.gap); } }}>
            {voices.length === 0 && <option>載入中…</option>}
            {([['★ 釘選', prefs.favorites], ['最近使用', prefs.recent.filter((id) => !prefs.favorites.includes(id))]] as const).map(([label, ids]) => {
              const vs = ids.map((id) => voices.find((v) => v.id === id)).filter((v) => !!v);
              return vs.length ? <optgroup key={label} label={label}>{vs.map((v) => <option key={`${label}-${v!.id}`} value={v!.id}>{voiceLabel(v!)}</option>)}</optgroup> : null;
            })}
            {grouped.map(([key, vs]) => (
              <optgroup key={key} label={key === 'breezy' ? '台灣腔 AI 人聲（最自然）' : LOCALE[key] ?? key}>
                {vs.map((v) => (
                  <option key={v.id} value={v.id}>
                    {voiceLabel(v)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <button type="button" data-testid="fav-voice" aria-pressed={prefs.favorites.includes(voice)} disabled={!voice} className="text-[11px] font-bold text-brand disabled:opacity-40" onClick={() => savePrefs(toggleFavorite(recordVoiceUse(prefs, voice, rate, gap), voice))}>
          {prefs.favorites.includes(voice) ? '★ 已釘選（按一下取消）' : '☆ 釘選這個聲音和目前語速'}
        </button>
        {isAI ? (
          <p className="flex gap-2 rounded-xl bg-brand-soft/60 px-3 py-2 text-[11px] leading-relaxed text-ink-soft">
            <Info className="mt-0.5 size-3.5 shrink-0 text-brand" />
            <span>台灣腔 AI 人聲由 BreezyVoice 在這台電腦上產生，聲音最自然，但每句約需 30–60 秒，第一次使用要先載入模型。</span>
          </p>
        ) : (
          <Slider label="語速" value={rate} min={110} max={300} step={10} format={(v) => (v < 160 ? '慢' : v > 220 ? '快' : '正常')} onChange={setRate} />
        )}
        <Slider label="句間停頓" value={gap} min={0} max={1.5} step={0.05} format={(v) => `${v.toFixed(2)} 秒`} onChange={setGap} />
        <label className="flex items-center gap-2 text-xs font-semibold text-ink">
          <input type="checkbox" className="accent-brand" data-testid="read-nums" checked={readNums} onChange={(e) => setReadNums(e.target.checked)} />
          數字念成中文（350元 → 三百五十元、3/15 → 三月十五日）
        </label>
        <details className="text-xs">
          <summary className="cursor-pointer font-semibold text-ink-soft">讀音字典（多音字、品牌名、英文縮寫）</summary>
          <textarea data-testid="read-dict" aria-label="讀音字典" placeholder={'每行一筆：原文 => 念法\niPhone => 愛風'} className="mt-1 h-20 w-full resize-none rounded-lg border border-line bg-surface p-2 text-xs outline-none focus:border-brand" value={dictText} onChange={(e) => { setDictText(e.target.value); try { localStorage.setItem(DICT_KEY, e.target.value); } catch { /* 存不了就算了 */ } }} />
          <div className="mt-1 flex flex-wrap gap-1.5">
            <button type="button" data-testid="dict-common" className="rounded-lg border border-line px-2 py-1 text-[11px] font-bold text-brand" onClick={() => { const m = mergeReadings(dictText, COMMON_READINGS); setDictText(m.text); try { localStorage.setItem(DICT_KEY, m.text); } catch { /* 存不了就算了 */ } toast(m.added ? `加入 ${m.added} 條常用讀音` : '常用讀音都已經在字典裡了', m.added ? 'success' : 'info'); }}>加入常用讀音</button>
            <button type="button" data-testid="dict-export" className="rounded-lg border border-line px-2 py-1 text-[11px] font-bold text-ink-soft disabled:opacity-40" disabled={!dictText.trim()} onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([dictText], { type: 'text/plain;charset=utf-8' })); a.download = '讀音字典.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }}>匯出</button>
            <label className="cursor-pointer rounded-lg border border-line px-2 py-1 text-[11px] font-bold text-ink-soft">匯入<input type="file" accept=".txt,text/plain" className="sr-only" data-testid="dict-import" onChange={async (e) => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; if (file.size > 100_000) return toast('字典檔太大', 'error'); const m = mergeReadings(dictText, (await file.text()).split(/\r?\n/).filter((l) => l.includes('=>'))); setDictText(m.text); try { localStorage.setItem(DICT_KEY, m.text); } catch { /* 存不了就算了 */ } toast(m.added ? `匯入 ${m.added} 條` : '沒有新的讀音可以匯入', m.added ? 'success' : 'info'); }} /></label>
          </div>
          {dictCheck.issues.length > 0 && (
            <ul data-testid="dict-issues" className="mt-1.5 space-y-0.5 rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] font-bold text-amber-800">
              {dictCheck.issues.slice(0, 6).map((it, i) => <li key={i}>{it.line ? `第 ${it.line} 行：` : ''}{it.reason}</li>)}
            </ul>
          )}
          <p className="mt-1 text-[11px] text-ink-mute">只影響念出來的聲音，字幕仍顯示原文。每個字只會換一次，換出來的念法不會再被別條規則換掉。</p>
        </details>
        <VoiceCompare {...settings} sample={scriptItems[0]?.speak ?? ''} onPick={pickVoice} />
        <label className="flex items-center gap-2 text-xs font-semibold text-ink">
          <input type="checkbox" className="accent-brand" data-testid="opt-normalize" checked={normalize} onChange={(e) => setNormalize(e.target.checked)} />
          統一每句的響度（換聲音時不會忽大忽小）
        </label>
        <label className="flex items-center gap-2 text-xs font-semibold text-ink">
          <input type="checkbox" className="accent-brand" data-testid="opt-fade" checked={fade} onChange={(e) => setFade(e.target.checked)} />
          每句頭尾淡化（避免接縫的細小爆音）
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ink-soft">放在哪裡</span>
          <select data-testid="place-mode" className="h-9 w-full rounded-lg border border-line bg-surface px-2 text-sm" value={placeMode} onChange={(e) => setPlaceMode(e.target.value as PlaceMode)}>
            {(Object.keys(PLACE_LABELS) as PlaceMode[]).map((k) => <option key={k} value={k}>{PLACE_LABELS[k]}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-xs font-semibold text-ink">
          <input type="checkbox" className="accent-brand" checked={withCaptions} onChange={(e) => setWithCaptions(e.target.checked)} />
          同時加上字幕（依句子自動對齊配音）
        </label>
      </div>
      {scriptItems.length > 0 && (
        <p data-testid="tts-estimate" className="mt-2 text-[11px] leading-relaxed text-ink-soft">
          {scriptItems.length} 句・預估配音約 {Math.round(estimate.seconds)} 秒
          {videoLength > 0 && estimate.seconds > videoLength + 0.5 ? `，比影片（${Math.round(videoLength)} 秒）長` : ''}
          {estimate.aiLeft > 0 ? `・AI 人聲還要念 ${estimate.aiLeft} 句，約 ${Math.ceil(aiWait(estimate.aiLeft)[0] / 60)}–${Math.ceil(aiWait(estimate.aiLeft)[1] / 60)} 分鐘` : ''}
          {estimate.hit > 0 ? `・${estimate.hit} 句之前念過，不用重等` : ''}
        </p>
      )}
      {scriptItems.length > 0 && (
        <details className="mt-2 text-xs" data-testid="line-list">
          <summary className="cursor-pointer font-semibold text-ink-soft">逐句清單（單句試聽、改字、重念）</summary>
          <ul className="mt-1.5 max-h-56 space-y-1 overflow-y-auto">
            {scriptItems.slice(0, 100).map((it, i) => (
              <li key={`${i}-${it.speak}`} className="flex items-center gap-1">
                <input aria-label={`第 ${i + 1} 句`} data-testid={`line-${i}`} className="min-w-0 flex-1 rounded border border-line bg-surface px-1.5 py-1 text-xs" defaultValue={it.speak} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== it.speak) { setText(text.replace(it.speak, v)); if (lineVoice[it.speak]) setLineVoice(({ [it.speak]: keep, ...rest }) => ({ ...rest, [v]: keep })); } }} />
                <select data-testid={`line-voice-${i}`} aria-label={`第 ${i + 1} 句的聲音`} className="h-7 w-16 shrink-0 rounded border border-line bg-surface px-0.5 text-[11px]" value={lineVoice[it.speak] ?? ''} onChange={(e) => setLineVoice(({ [it.speak]: _old, ...rest }) => (e.target.value ? { ...rest, [it.speak]: e.target.value } : rest))}>
                  <option value="">同上</option>
                  {voices.map((v) => <option key={v.id} value={v.id}>{voiceLabel(v)}</option>)}
                </select>
                <button className="rounded px-1.5 py-1 text-[11px] font-bold text-brand hover:bg-brand-soft disabled:opacity-40" data-testid={`line-play-${i}`} disabled={!!busy} onClick={() => void playOne(i, false)}>{busy === `line-${i}` ? '…' : '試聽'}</button>
                <button className="rounded px-1.5 py-1 text-[11px] font-bold text-ink-soft hover:bg-sunken disabled:opacity-40" data-testid={`line-redo-${i}`} disabled={!!busy} onClick={() => void playOne(i, true)}>重念</button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {!!history?.length && (
        <details className="mt-2 text-xs" data-testid="draft-history">
          <summary className="cursor-pointer font-semibold text-ink-soft">最近幾版稿子（{history.length}）</summary>
          <ul className="mt-1.5 space-y-1">
            {history.map((h) => (
              <li key={h.at}><button className="w-full truncate rounded bg-sunken px-2 py-1 text-left hover:bg-brand-soft" onClick={() => { if (!text.trim() || text === h.text || confirm('目前的稿子會被換掉，要用這一版嗎？')) setText(h.text); }}>{h.text}</button></li>
            ))}
          </ul>
        </details>
      )}
      <div className="mt-4 grid grid-cols-[auto_1fr] gap-2">
        <Button variant="secondary" onClick={preview ? () => (preview.pause(), setPreview(null)) : listen} disabled={!!busy || !text.trim()}>
          {busy === 'preview' ? <Loader2 className="size-4 animate-spin" /> : preview ? <Square className="size-4" /> : <Play className="size-4" />}
          試聽
        </Button>
        <Button onClick={addVoice} disabled={!!busy || !text.trim()}>
          {busy === 'add' ? <Loader2 className="size-4 animate-spin" /> : <AudioLines className="size-4" />}
          {busy === 'add' ? busyLabel : '加到時間軸'}
        </Button>
      </div>
      {busy === 'preview' && isAI && <p className="mt-2 text-center text-[11px] text-ink-mute">{busyLabel}（試聽只念第一句）</p>}
      </>}

      {section === 'myvoice' && breezy && (
        <div>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold">我的聲音</h2>
            <span className="text-[11px] text-ink-mute">{customVoices.length}/10</span>
          </div>
          <p className="mt-1 text-xs text-ink-soft">錄一段 10 秒左右的朗讀，就能做出新的台灣腔 AI 人聲。</p>
          {customVoices.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {customVoices.map((v) => (
                <li key={v.id} className="flex items-center gap-2 rounded-lg bg-sunken/60 px-2.5 py-1.5 text-xs font-semibold">
                  <Mic className="size-3.5 text-brand" />
                  <span className="flex-1 truncate">{v.name}</span>
                  <button onClick={() => removeVoice(v)} className="rounded p-1 text-ink-mute hover:bg-red-50 hover:text-red-600" aria-label={`刪除 ${v.name}`}>
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Button variant="secondary" size="sm" className="mt-3 w-full" onClick={() => (guard() ? setCloning(true) : null)} disabled={customVoices.length >= 10}>
            <Mic className="size-3.5" /> 建立新的聲音
          </Button>
        </div>
      )}

      {section === 'record' && <RecordCaption isPro={isPro} guard={guard} playback={playback} />}
      {section === 'rerecord' && <RerecordSentence guard={guard} />}
      {section === 'polish' && <VoicePolish />}

      {section === 'captions' && <DubSection {...settings} />}

      {cloning && (
        <VoiceCloneDialog
          onClose={() => setCloning(false)}
          onCreated={(v) => {
            setCloning(false);
            toast(`已建立「${v.name}」`, 'success');
            loadVoices(v.id);
          }}
        />
      )}
      </div>
    </PanelShell>
  );
}

// AI 人聲排最前面，其次台灣國語
const rank = (v: Voice) => (v.engine === 'breezy' ? (v.custom ? 1 : 0) : v.locale === 'zh_TW' ? 2 : 3);

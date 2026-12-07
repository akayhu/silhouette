import { useMemo, useRef, useState } from 'react';
import { Loader2, Mic, Square } from 'lucide-react';
import { cleanVoice, cutSpans, findBreaths, findPops, removePops, softenSpans, trimSilence, type Span } from '../../lib/voiceClean';
import { cutAudioRange } from '../../lib/voiceScript';
import { addTake } from '../../lib/voiceAssist';
import { decodeAudio, probe, audioPeaks, sliceMono } from '../../lib/media';
import { saveLocalFile } from '../../lib/localMedia';
import { encodeWav } from '../../lib/wav';
import { uid } from '../../lib/format';
import type { MediaItem } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { snapshotNow } from '../snapshot';
import { useEditor } from '../store';
import { AssistCard as Card } from './AssistCard';

const field = 'rounded-lg border border-line bg-surface px-2 py-1 text-xs';
const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** 把處理好的聲音存成新素材 */
async function saveSamples(samples: Float32Array, sr: number, name: string): Promise<MediaItem> {
  const blob = encodeWav(samples, samples, sr);
  const id = uid();
  const saved = await saveLocalFile(id, blob, name + '.wav');
  const [{ duration }, peaks] = await Promise.all([probe(saved.url, 'audio'), audioPeaks(blob)]);
  return { id, name, kind: 'audio', url: saved.url, duration, origin: 'record', peaks, local: saved.local };
}

const SR = 24000;

/** 口白工具：美化、修剪空白、換氣與爆音、速度音調淡入淡出 */
export function VoicePolish() {
  const toast = useToast();
  const audio = useEditor((s) => s.data.audio);
  const media = useEditor((s) => s.data.media);
  const items = useMemo(() => audio.map((a, i) => ({ a, m: media.find((x) => x.id === a.mediaId) })).filter((x) => x.m), [audio, media]);
  const [pick, setPick] = useState('');
  const sel = items.find((x) => x.a.id === pick) ?? items[0];
  const [busy, setBusy] = useState<string | null>(null);
  const [maxGap, setMaxGap] = useState(0.6);
  const [gap, setGap] = useState(0.25);
  const [found, setFound] = useState<{ id: string; breaths: Span[]; pops: Span[] } | null>(null);
  const clip = sel?.a;
  const [speed, setSpeed] = useState<number | null>(null);
  const [pitch, setPitch] = useState<number | null>(null);
  const [fadeIn, setFadeIn] = useState<number | null>(null);
  const [fadeOut, setFadeOut] = useState<number | null>(null);

  /** 讀出這個片段用到的那一段聲音（單聲道），處理完存成新素材並換上去 */
  const render = async (label: string, fn: (x: Float32Array, sr: number) => Float32Array) => {
    if (!clip || !sel?.m || !ensureUnlocked('audio-voice')) return;
    setBusy(label);
    try {
      const buf = await decodeAudio(sel.m.url);
      const x = await sliceMono(buf, clip.in, clip.out, SR);
      const y = fn(x, SR);
      const m = await saveSamples(y, SR, `${sel.m.name.slice(0, 12)}（${label}）`);
      void snapshotNow(`${label}前`);
      useEditor.getState().commit((d) => ({
        ...d,
        media: [...d.media, m],
        audio: d.audio.map((a) => (a.id === clip.id ? { ...a, mediaId: m.id, in: 0, out: m.duration, volEnv: undefined } : a)),
      }));
      setFound(null);
      toast(`已${label}，原本的素材還在素材庫；可以按 ⌘Z 復原`, 'success');
    } catch (e) {
      toast((e as Error).message || '處理失敗', 'error');
    } finally { setBusy(null); }
  };

  const analyze = async () => {
    if (!clip || !sel?.m) return;
    setBusy('分析');
    try {
      const buf = await decodeAudio(sel.m.url);
      const x = await sliceMono(buf, clip.in, clip.out, SR);
      setFound({ id: clip.id, breaths: findBreaths(x, SR), pops: findPops(x, SR) });
    } catch (e) { toast((e as Error).message || '分析失敗', 'error'); } finally { setBusy(null); }
  };
  const f = found && found.id === clip?.id ? found : null;

  const applyLive = () => {
    if (!clip || !ensureUnlocked('audio-voice')) return;
    useEditor.getState().commit((d) => ({
      ...d,
      audio: d.audio.map((a) => {
        if (a.id !== clip.id) return a;
        const p = pitch ?? a.tone?.pitch ?? 0;
        const tone = { ...a.tone, pitch: p || undefined };
        return { ...a, speed: speed ?? a.speed, fadeIn: fadeIn ?? a.fadeIn, fadeOut: fadeOut ?? a.fadeOut, tone: p || a.tone?.pan || a.tone?.panTo ? tone : undefined };
      }),
    }));
    toast('已套用速度、音調與淡入淡出', 'success');
  };

  if (!items.length) return <p className="text-xs text-ink-mute">音訊軌上還沒有聲音。先錄音或用文字朗讀產生配音，再回來處理。</p>;
  return (
    <div data-testid="voice-polish" className="space-y-3">
      <div>
        <h2 className="text-sm font-extrabold">口白工具</h2>
        <label className="mt-2 block text-[11px] text-ink-soft">選擇要處理的音訊片段
          <select data-testid="vp-clip" aria-label="選擇音訊片段" className={`${field} mt-1 w-full`} value={sel?.a.id} onChange={(e) => { setPick(e.target.value); setSpeed(null); setPitch(null); setFadeIn(null); setFadeOut(null); }}>
            {items.map(({ a, m }, i) => <option key={a.id} value={a.id}>{i + 1}．{m!.name}（{fmt(a.start)} 開始，{(a.out - a.in).toFixed(1)} 秒）</option>)}
          </select>
        </label>
      </div>

      <Card icon={Mic} title="一鍵美化口白" desc="去掉頭尾空白、濾掉低頻隆隆聲、輕度壓縮讓音量平均，再把音量標準化。處理後存成新素材，原本的不會被改。">
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <label className="flex items-center gap-1">句中停頓超過<input type="number" step={0.1} min={0.2} max={3} className={`${field} w-14`} aria-label="停頓上限秒數" value={maxGap} onChange={(e) => setMaxGap(Number(e.target.value) || 0.6)} />秒</label>
          <label className="flex items-center gap-1">壓成<input type="number" step={0.05} min={0.05} max={1} className={`${field} w-14`} aria-label="壓縮後停頓秒數" value={gap} onChange={(e) => setGap(Number(e.target.value) || 0.25)} />秒</label>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" data-testid="vp-clean" disabled={!!busy} onClick={() => void render('美化', (x, sr) => cleanVoice(x, sr, { maxGap, gap }).samples)}>{busy === '美化' ? <Loader2 className="size-3.5 animate-spin" /> : '一鍵美化'}</Button>
          <Button size="sm" variant="secondary" data-testid="vp-trim" disabled={!!busy} onClick={() => void render('修剪空白', (x, sr) => trimSilence(x, sr, { maxGap, gap }).samples)}>只修剪空白</Button>
        </div>
      </Card>

      <Card icon={Mic} title="換氣與爆音偵測" desc="找出明顯的換氣聲和噴麥爆音，可以壓低音量或剪掉。這是規則判斷，會漏掉很輕的換氣，也可能把氣音字當成換氣，處理前可以先看時間點。">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" data-testid="vp-analyze" disabled={!!busy} onClick={() => void analyze()}>{busy === '分析' ? <Loader2 className="size-3.5 animate-spin" /> : '偵測'}</Button>
          {f && <span data-testid="vp-found" className="self-center text-[11px] text-ink-soft">換氣 {f.breaths.length} 處、爆音 {f.pops.length} 處</span>}
        </div>
        {f && (f.breaths.length > 0 || f.pops.length > 0) && (
          <>
            <p className="mt-1.5 text-[11px] text-ink-mute">{[...f.breaths.map((b) => `換氣 ${b.start.toFixed(1)}s`), ...f.pops.map((p) => `爆音 ${p.start.toFixed(1)}s`)].slice(0, 12).join('、')}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={!!busy || !f.breaths.length} data-testid="vp-soften" onClick={() => void render('壓低換氣', (x, sr) => softenSpans(x, sr, f.breaths, -14))}>壓低換氣</Button>
              <Button size="sm" variant="secondary" disabled={!!busy || !f.breaths.length} data-testid="vp-cut-breath" onClick={() => void render('剪掉換氣', (x, sr) => cutSpans(x, sr, f.breaths))}>剪掉換氣</Button>
              <Button size="sm" variant="secondary" disabled={!!busy || !f.pops.length} data-testid="vp-pops" onClick={() => void render('處理爆音', (x, sr) => removePops(x, sr, f.pops))}>處理爆音</Button>
            </div>
          </>
        )}
      </Card>

      <Card icon={Mic} title="速度、音調與淡入淡出" desc="不重新處理聲音，直接調整這個片段：速度會保持音高，音調另外調（±6 半音內比較自然）。">
        {clip && (
          <div className="space-y-1.5 text-[11px]">
            <label className="flex items-center gap-2">速度<input data-testid="vp-speed" type="range" min={0.7} max={1.5} step={0.05} value={speed ?? clip.speed ?? 1} onChange={(e) => setSpeed(Number(e.target.value))} /><b className="w-10 tabular-nums">{(speed ?? clip.speed ?? 1).toFixed(2)}×</b></label>
            <label className="flex items-center gap-2">音調<input data-testid="vp-pitch" type="range" min={-6} max={6} step={1} value={pitch ?? clip.tone?.pitch ?? 0} onChange={(e) => setPitch(Number(e.target.value))} /><b className="w-10 tabular-nums">{pitch ?? clip.tone?.pitch ?? 0} 半音</b></label>
            <label className="flex items-center gap-2">淡入<input data-testid="vp-fadein" type="range" min={0} max={2} step={0.1} value={fadeIn ?? clip.fadeIn ?? 0} onChange={(e) => setFadeIn(Number(e.target.value))} /><b className="w-10 tabular-nums">{(fadeIn ?? clip.fadeIn ?? 0).toFixed(1)}s</b></label>
            <label className="flex items-center gap-2">淡出<input data-testid="vp-fadeout" type="range" min={0} max={2} step={0.1} value={fadeOut ?? clip.fadeOut ?? 0} onChange={(e) => setFadeOut(Number(e.target.value))} /><b className="w-10 tabular-nums">{(fadeOut ?? clip.fadeOut ?? 0).toFixed(1)}s</b></label>
            <Button size="sm" variant="secondary" data-testid="vp-live" onClick={applyLive}>套用</Button>
          </div>
        )}
      </Card>
    </div>
  );
}

/** 分句重錄：錄壞某一句，只重錄那一句，自動換掉原本那段 */
export function RerecordSentence({ guard }: { guard: () => boolean }) {
  const toast = useToast();
  const captions = useEditor((s) => s.data.captions);
  const takes = useEditor((s) => s.data.voiceTakes);
  const media = useEditor((s) => s.data.media);
  const audio = useEditor((s) => s.data.audio);
  const plain = useMemo(() => [...captions].filter((c) => !c.role).sort((a, b) => a.start - b.start), [captions]);
  const [recording, setRecording] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [clean, setClean] = useState(true);
  const rec = useRef<{ mr: MediaRecorder; stream: MediaStream; chunks: Blob[] } | null>(null);

  const start = async (id: string) => {
    if (!guard() || rec.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => chunks.push(e.data);
      mr.onstop = () => { stream.getTracks().forEach((t) => t.stop()); void finish(id, new Blob(chunks, { type: mr.mimeType })); };
      mr.start();
      rec.current = { mr, stream, chunks };
      setRecording(id);
    } catch { toast('無法使用麥克風，請確認瀏覽器已允許錄音', 'error'); }
  };
  const stop = () => { rec.current?.mr.stop(); };
  const cancel = () => { if (rec.current) { rec.current.mr.onstop = () => rec.current?.stream.getTracks().forEach((t) => t.stop()); rec.current.mr.stop(); rec.current = null; setRecording(null); } };

  const finish = async (id: string, blob: Blob) => {
    rec.current = null;
    setRecording(null);
    const cap = useEditor.getState().data.captions.find((c) => c.id === id);
    if (!cap || !ensureUnlocked('audio-voice')) return;
    setBusy(id);
    try {
      const ctx = new AudioContext();
      const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
      void ctx.close();
      let x: Float32Array = await sliceMono(buf, 0, buf.duration, SR);
      if (clean) x = cleanVoice(x, SR).samples;
      const m = await saveSamples(x, SR, '重錄');
      void snapshotNow('分句重錄前');
      useEditor.getState().commit((d) => {
        const voiceMedia = new Set(d.media.filter((v) => v.origin === 'tts' || v.origin === 'record').map((v) => v.id));
        const cut = cutAudioRange(d.audio, voiceMedia, cap.start, cap.end, uid);
        // 這句之前如果已經重錄過，舊的那次也列入可切換的版本
        const before = d.audio.find((a) => voiceMedia.has(a.mediaId) && Math.abs(a.start - cap.start) < 0.05 && d.media.find((x) => x.id === a.mediaId)?.name === '重錄');
        let takes = d.voiceTakes ?? {};
        if (before) takes = addTake(takes, id, before.mediaId);
        takes = addTake(takes, id, m.id);
        return { ...d, voiceTakes: takes, media: [...d.media, m], audio: [...cut.clips, { id: uid(), mediaId: m.id, start: cap.start, in: 0, out: m.duration, volume: 1 }] };
      });
      toast(`已換掉「${cap.text.slice(0, 10)}」那一句的聲音；新錄的 ${m.duration.toFixed(1)} 秒從字幕開頭開始，可以按 ⌘Z 復原`, 'success');
    } catch (e) { toast((e as Error).message || '重錄失敗', 'error'); } finally { setBusy(null); }
  };

  /** 切換成某一次錄音：換掉從這句開頭放的那段 */
  const pickTake = (capId: string, start: number, mediaId: string) => {
    const d = useEditor.getState().data;
    const m = d.media.find((x) => x.id === mediaId);
    if (!m || !ensureUnlocked('audio-voice')) return;
    const mine = new Set(d.voiceTakes?.[capId] ?? []);
    useEditor.getState().commit((x) => ({ ...x, audio: [...x.audio.filter((a) => !(mine.has(a.mediaId) && Math.abs(a.start - start) < 0.05)), { id: uid(), mediaId, start, in: 0, out: m.duration, volume: 1 }] }));
  };

  if (!plain.length) return <p className="text-xs text-ink-mute">還沒有字幕。先加字幕或匯入講稿，這裡會照字幕一句一句列出來。</p>;
  return (
    <div data-testid="rerecord" className="space-y-2">
      <div><h2 className="text-sm font-extrabold">分句重錄</h2><p className="mt-1 text-xs text-ink-soft">哪一句錄壞了就按「錄這句」，只重錄那一句，原本那段配音或錄音會被換掉，其他不動。建議戴耳機，避免麥克風收進專案的聲音。</p></div>
      <label className="flex items-center gap-1.5 text-[11px]"><input type="checkbox" checked={clean} onChange={(e) => setClean(e.target.checked)} />錄完自動美化（修剪空白、標準化）</label>
      <ul className="space-y-1">
        {plain.slice(0, 80).map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-sunken/60 px-2 py-1.5 text-xs">
            <span className="w-10 shrink-0 tabular-nums text-ink-mute">{fmt(c.start)}</span>
            <span className="min-w-0 flex-1 truncate">{c.text}</span>
            {recording === c.id ? (
              <>
                <Button size="sm" data-testid={`rr-stop-${c.id}`} onClick={stop}><Square className="size-3" />停止</Button>
                <button className="text-[11px] text-ink-mute hover:text-ink" onClick={cancel}>取消</button>
              </>
            ) : (
              <Button size="sm" variant="secondary" data-testid={`rr-${c.id}`} disabled={!!recording || !!busy} onClick={() => void start(c.id)}>{busy === c.id ? <Loader2 className="size-3 animate-spin" /> : <Mic className="size-3" />}錄這句</Button>
            )}
            {(() => {
              const list = (takes?.[c.id] ?? []).map((id) => media.find((m) => m.id === id)).filter((m) => !!m);
              if (list.length < 2) return null;
              return (
                <div data-testid={`takes-${c.id}`} className="flex w-full flex-wrap items-center gap-1 pl-12 text-[11px]">
                  {list.map((m, i) => {
                    const on = audio.some((a) => a.mediaId === m!.id && Math.abs(a.start - c.start) < 0.05);
                    return (
                      <span key={m!.id} className={`inline-flex items-center rounded-md ${on ? 'bg-brand text-white' : 'bg-surface'}`}>
                        <button className="px-1.5 py-0.5" aria-label={`試聽第 ${i + 1} 次`} onClick={() => void new Audio(m!.url).play()}>▶</button>
                        <button className="pr-2 py-0.5 font-bold" data-testid={`take-${c.id}-${i}`} aria-pressed={on} onClick={() => pickTake(c.id, c.start, m!.id)}>第 {i + 1} 次</button>
                      </span>
                    );
                  })}
                </div>
              );
            })()}
          </li>
        ))}
      </ul>
      {plain.length > 80 && <p className="text-[11px] text-ink-mute">只列出前 80 句。</p>}
    </div>
  );
}

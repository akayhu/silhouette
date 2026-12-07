import { useEffect, useRef, useState } from 'react';
import { AudioLines, Loader2, Mic, Pause, Play, RotateCcw, Square, X } from 'lucide-react';
import { ASR_MODELS, transcribe } from '../../lib/asr';
import { denoiseRecording } from '../../lib/denoise';
import { formatTime, uid } from '../../lib/format';
import { saveLocalFile } from '../../lib/localMedia';
import { audioPeaks, decodeAudio, probe, sliceMono } from '../../lib/media';
import { captionFromWords, newCaption } from '../../lib/timeline';
import type { Caption, MediaItem } from '../../lib/types';
import { Button, ProBadge, useToast } from '../../components/ui';
import { Chips } from '../Inspector';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';
import { MicMeter } from './MicMeter';
import { RecordCheck } from './RecordCheck';
import { Teleprompter } from './Teleprompter';

/** 錄音時讓畫面跟著播放（由編輯器提供） */
export interface RecordPlayback {
  cue: (at: number) => void;
  start: (at: number, muted: boolean) => Promise<void>;
  pause: () => void;
  resume: (muted: boolean) => Promise<void>;
  stop: () => void;
}

type Phase = 'idle' | 'opening' | 'countdown' | 'recording' | 'paused';
/** 最長錄 10 分鐘，避免錄太久忘記停 */
const MAX_SECONDS = 600;

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: string }) {
  return (
    <label className="mt-2 flex items-center gap-2 text-xs font-semibold text-ink">
      <input type="checkbox" className="accent-brand" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

/** 錄一段口白：邊看畫面邊錄，加到音訊軌，還能自動辨識成字幕（辨識在瀏覽器裡執行，和 AI 自動字幕共用同一套模型） */
export function RecordCaption({ isPro, guard, playback }: { isPro: boolean; guard: () => boolean; playback: RecordPlayback }) {
  const toast = useToast();
  const [model, setModel] = useState<string>(ASR_MODELS[0].id);
  const [withCaptions, setWithCaptions] = useState(true);
  const [denoise, setDenoise] = useState(true);
  const [countIn, setCountIn] = useState(true);
  const [mute, setMute] = useState(true);
  const [phase, setPhase] = useState<Phase>('idle');
  const [count, setCount] = useState(3);
  const [elapsed, setElapsed] = useState(0);
  const [take, setTake] = useState(0);
  const [clip, setClip] = useState<{ blob: Blob; url: string; at: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  /** 給音量表用（ref 改變不會重畫） */
  const [micStream, setMicStream] = useState<MediaStream | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const timer = useRef<number>(0);
  /** 取消或重錄時加一，讓還在倒數中的舊流程自己停下來 */
  const session = useRef(0);
  const startAt = useRef(0);
  /** 已錄秒數：暫停前累積的，加上這一段開始到現在 */
  const clock = useRef({ done: 0, since: 0 });
  /** 這次錄音有接管播放才需要在結束時停掉，免得切換面板打斷一般預覽 */
  const holding = useRef(false);
  const playbackRef = useRef(playback);
  playbackRef.current = playback;

  /** 停掉麥克風和播放；keep 為 true 才把錄到的內容留下來 */
  const release = (keep: boolean) => {
    session.current++;
    clearInterval(timer.current);
    const rec = recorder.current;
    recorder.current = null;
    if (rec && rec.state !== 'inactive') {
      if (!keep) rec.onstop = null;
      rec.stop();
    }
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setMicStream(null);
    if (holding.current) playbackRef.current.stop();
    holding.current = false;
  };

  useEffect(() => () => release(false), []);

  // 麥克風清單：沒有給過權限前瀏覽器不會給名稱，第一次錄音後才看得到
  const listDevices = async () => {
    const all = await navigator.mediaDevices?.enumerateDevices?.().catch(() => []);
    setDevices((all ?? []).filter((d) => d.kind === 'audioinput' && d.deviceId && d.label));
  };
  useEffect(() => {
    void listDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', listDevices);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', listDevices);
  }, []);

  const tick = () => {
    clearInterval(timer.current);
    clock.current.since = Date.now();
    timer.current = window.setInterval(() => {
      const s = clock.current.done + (Date.now() - clock.current.since) / 1000;
      setElapsed(s);
      if (s >= MAX_SECONDS) finish();
    }, 200);
  };

  const begin = async (at: number) => {
    if (!guard()) return;
    release(false);
    const mine = session.current;
    setClip((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
    startAt.current = at;
    clock.current = { done: 0, since: 0 };
    setElapsed(0);
    setTake((n) => n + 1);
    // 第一次開麥克風可能要幾秒（或在等使用者按允許），先讓畫面有反應
    setPhase('opening');
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, ...(deviceId && devices.some((d) => d.deviceId === deviceId) ? { deviceId: { exact: deviceId } } : {}) },
      });
      if (session.current !== mine) return media.getTracks().forEach((t) => t.stop());
      stream.current = media;
      setMicStream(media);
      void listDevices();
      holding.current = true;
      playbackRef.current.cue(at);
      if (countIn) {
        setPhase('countdown');
        for (let n = 3; n > 0; n--) {
          setCount(n);
          await new Promise((r) => setTimeout(r, 1000));
          if (session.current !== mine) return;
        }
      }
      const rec = new MediaRecorder(media);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => {
        const blob = new Blob(chunks, { type: rec.mimeType });
        setClip({ blob, url: URL.createObjectURL(blob), at });
      };
      await playbackRef.current.start(at, mute);
      if (session.current !== mine) return;
      rec.start();
      recorder.current = rec;
      setPhase('recording');
      tick();
    } catch {
      release(false);
      setPhase('idle');
      toast('無法使用麥克風，請確認瀏覽器已允許錄音', 'error');
    }
  };

  const pause = () => {
    recorder.current?.pause();
    playbackRef.current.pause();
    clearInterval(timer.current);
    clock.current.done += (Date.now() - clock.current.since) / 1000;
    setPhase('paused');
  };

  const resume = async () => {
    const mine = session.current;
    await playbackRef.current.resume(mute);
    if (session.current !== mine) return;
    recorder.current?.resume();
    setPhase('recording');
    tick();
  };

  const finish = () => {
    release(true);
    setPhase('idle');
  };

  const cancel = () => {
    release(false);
    setPhase('idle');
  };

  const discard = () => {
    setClip((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
  };

  const add = async () => {
    if (!clip || !ensureUnlocked('audio-voice', ...(withCaptions ? (['caption'] as const) : []))) return;
    setBusy(true);
    try {
      const id = uid();
      let blob = clip.blob;
      let ext = clip.blob.type.includes('ogg') ? '.ogg' : clip.blob.type.includes('mp4') ? '.m4a' : '.webm';
      if (denoise) {
        setStatus('降噪處理中…');
        blob = await denoiseRecording(blob);
        ext = '.wav';
      }
      const [{ duration }, peaks, saved] = await Promise.all([probe(clip.url, 'audio'), audioPeaks(blob), saveLocalFile(id, blob, '錄音' + ext)]);
      const m: MediaItem = { id, name: '錄音', kind: 'audio', url: saved.url, duration, origin: 'record', peaks, local: saved.local };
      const { data } = useEditor.getState();
      const time = clip.at;
      let captions: Caption[] = [];
      if (withCaptions) {
        setStatus('讀取錄音');
        const buffer = await decodeAudio(saved.url);
        const samples = await sliceMono(buffer, 0, duration, 16000);
        const segs = await transcribe(
          samples,
          model,
          (p) => setStatus(p.phase === 'download' ? `下載語音模型 ${Math.round(p.progress ?? 0)}%（只有第一次）` : '辨識中…'),
          { words: true },
        );
        const style = data.captions.find((c) => !c.role)?.style;
        captions = segs
          .filter((s) => s.text.trim())
          .map((s) =>
            s.words?.length
              ? captionFromWords(
                  time + s.words[0].start,
                  time + s.words[s.words.length - 1].end,
                  s.text,
                  style,
                  s.words.map((w) => ({ ...w, start: time + w.start, end: time + w.end })),
                )
              : newCaption(time + s.start, time + s.end, s.text, style),
          );
      }
      useEditor.getState().commit((d) => ({
        ...d,
        media: [...d.media, m],
        audio: [...d.audio, { id: uid(), mediaId: m.id, start: time, in: 0, out: duration, volume: 1 }],
        captions: [...d.captions, ...captions],
      }));
      toast(captions.length ? `已加入錄音和 ${captions.length} 句字幕` : '已加入錄音', 'success');
      discard();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
      setStatus(null);
    }
  };

  const live = phase === 'recording' || phase === 'paused';

  return (
    <div className="mt-4 rounded-2xl bg-sunken/70 p-4">
      <div className="flex items-center gap-2">
        <div className="text-sm font-extrabold">錄音上字幕</div>
        {!isPro && <ProBadge />}
      </div>
      <p className="mt-1 text-xs text-ink-soft">邊看畫面邊用麥克風錄口白，從目前播放位置加到音訊軌，還能自動辨識成字幕。</p>

      <Teleprompter active={phase !== 'idle'} scrolling={phase === 'recording'} take={take} />

      <div className="mt-3 rounded-xl bg-surface p-3">
        {phase === 'opening' || phase === 'countdown' ? (
          <div className="flex items-center gap-3">
            <span className="grid w-8 place-items-center text-3xl font-black tabular-nums text-coral" aria-live="assertive">
              {phase === 'countdown' ? count : <Loader2 className="size-5 animate-spin" />}
            </span>
            <span className="flex-1 text-sm font-bold">{phase === 'countdown' ? '準備開始…' : '開啟麥克風中…'}</span>
            <Button variant="secondary" size="sm" onClick={cancel}>
              <X className="size-3.5" /> 取消
            </Button>
          </div>
        ) : live ? (
          <div>
            <div className="flex items-center gap-3">
              <span className="relative flex size-3">
                {phase === 'recording' && <span className="absolute inline-flex size-full animate-ping rounded-full bg-coral opacity-60" />}
                <span className={`relative inline-flex size-3 rounded-full ${phase === 'recording' ? 'bg-coral' : 'bg-ink-mute'}`} />
              </span>
              <span className="flex-1 text-sm font-bold tabular-nums">
                {phase === 'recording' ? '錄音中' : '已暫停'} {elapsed.toFixed(1)} 秒
              </span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <Button variant="secondary" size="sm" onClick={phase === 'recording' ? pause : resume}>
                {phase === 'recording' ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                {phase === 'recording' ? '暫停' : '繼續'}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => begin(startAt.current)}>
                <RotateCcw className="size-3.5" /> 重錄
              </Button>
              <Button variant="coral" size="sm" onClick={finish}>
                <Square className="size-3.5" fill="currentColor" /> 停止
              </Button>
            </div>
          </div>
        ) : clip ? (
          <div>
            <audio src={clip.url} controls className="w-full" />
            <p className="mt-1.5 text-[11px] text-ink-mute">會加在時間軸 {formatTime(clip.at)} 的位置。</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Button variant="secondary" size="sm" onClick={() => begin(clip.at)} disabled={busy}>
                <RotateCcw className="size-3.5" /> 重新錄音
              </Button>
              <Button size="sm" onClick={add} disabled={busy}>
                {busy ? <Loader2 className="size-3.5 animate-spin" /> : <AudioLines className="size-3.5" />}
                {status ?? '加到時間軸'}
              </Button>
            </div>
            <button className="mt-2 text-[11px] font-bold text-ink-mute hover:underline" onClick={discard} disabled={busy}>
              不要這段
            </button>
          </div>
        ) : (
          <Button variant="secondary" className="w-full" onClick={() => begin(useEditor.getState().time)}>
            <Mic className="size-4" /> 開始錄音
          </Button>
        )}
      </div>

      {micStream && <MicMeter stream={micStream} />}

      {phase === 'idle' && !clip && (
        <>
          {devices.length > 1 && (
            <label className="mt-3 block">
              <span className="mb-1 block text-xs font-semibold text-ink-soft">麥克風</span>
              <select className="h-9 w-full rounded-lg border border-line bg-surface px-2 text-sm" value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
                <option value="">系統預設</option>
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>{d.label}</option>
                ))}
              </select>
            </label>
          )}
          <Check checked={countIn} onChange={setCountIn}>開始前倒數 3 秒</Check>
          <Check checked={mute} onChange={setMute}>錄音時專案聲音靜音（避免被麥克風收進去）</Check>
          <Check checked={denoise} onChange={setDenoise}>降噪（濾掉雜訊，人聲更清楚）</Check>
          <Check checked={withCaptions} onChange={setWithCaptions}>同時辨識成字幕</Check>
          {withCaptions && (
            <div className="mt-2">
              <div className="mb-1.5 text-xs font-semibold text-ink-soft">辨識模型</div>
              <Chips options={ASR_MODELS.map((m) => ({ id: m.id, label: m.label }))} value={model} onChange={setModel} />
            </div>
          )}
        </>
      )}
      {phase === 'idle' && <RecordCheck />}
      <p className="mt-3 text-[11px] text-ink-mute">語音辨識在你的瀏覽器裡執行，錄音不會傳到外部服務。</p>
    </div>
  );
}

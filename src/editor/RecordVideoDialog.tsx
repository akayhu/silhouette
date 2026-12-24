import { useEffect, useRef, useState } from 'react';
import { Camera, Circle, Loader2, Mic, Monitor, Square } from 'lucide-react';
import { Button, Modal, useToast } from '../components/ui';
import { canRecord, clock, MAX_RECORD_SECONDS, pickRecordingMime, recordingName, type RecordSource } from '../lib/screenRecord';
import { addToTimeline, importMediaFile } from './panels/MediaPanel';
import { useEditor } from './store';

type Phase = 'choose' | 'countdown' | 'recording' | 'saving';

/** 螢幕錄影、鏡頭錄影：錄完存進素材庫（時間軸是空的就順便放上去） */
export function RecordVideoDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [source, setSource] = useState<RecordSource>('screen');
  const [mic, setMic] = useState(true);
  const [phase, setPhase] = useState<Phase>('choose');
  const [count, setCount] = useState(3);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const streams = useRef<MediaStream[]>([]);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const audioCtx = useRef<AudioContext | null>(null);
  const cancelled = useRef(false);

  const release = () => {
    streams.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    streams.current = [];
    void audioCtx.current?.close().catch(() => {});
    audioCtx.current = null;
  };
  useEffect(() => {
    // 開發模式會先卸載再重掛一次，所以掛上時要把旗標清掉
    cancelled.current = false;
    return () => {
      cancelled.current = true;
      if (recorder.current && recorder.current.state !== 'inactive') {
        recorder.current.onstop = null;
        recorder.current.stop();
      }
      release();
    };
  }, []);

  const mime = typeof MediaRecorder === 'undefined' ? null : pickRecordingMime((m) => MediaRecorder.isTypeSupported(m), source);
  const supported = canRecord(source) && !!mime;

  /** 取得要錄的畫面和聲音；螢幕錄影時可以再把麥克風混進去 */
  const openStream = async (): Promise<MediaStream> => {
    if (source === 'audio') {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      streams.current.push(s);
      return s;
    }
    if (source === 'camera') {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: mic ? { echoCancellation: true, noiseSuppression: true } : false });
      streams.current.push(s);
      return s;
    }
    const screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
    streams.current.push(screen);
    if (!mic) return screen;
    let micStream: MediaStream | null = null;
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      streams.current.push(micStream);
    } catch {
      toast('沒有取得麥克風，這次只錄螢幕（和分頁聲音）', 'info');
      return screen;
    }
    // 螢幕聲音和麥克風混成一軌
    const ctx = new AudioContext();
    audioCtx.current = ctx;
    const dest = ctx.createMediaStreamDestination();
    ctx.createMediaStreamSource(micStream).connect(dest);
    if (screen.getAudioTracks().length) ctx.createMediaStreamSource(new MediaStream(screen.getAudioTracks())).connect(dest);
    return new MediaStream([...screen.getVideoTracks(), ...dest.stream.getAudioTracks()]);
  };

  const begin = async () => {
    setError('');
    if (!mime) return;
    let stream: MediaStream;
    try {
      stream = await openStream();
    } catch (e) {
      release();
      setError((e as Error).name === 'NotAllowedError' ? '沒有取得權限：請在瀏覽器跳出的視窗按「允許」，或到網址列左邊的設定打開。' : `無法開始錄影：${(e as Error).message}`);
      return;
    }
    if (video.current) video.current.srcObject = stream;
    // 錄螢幕時按瀏覽器的「停止共用」也要能結束
    stream.getVideoTracks()[0]?.addEventListener('ended', () => stop());
    setPhase('countdown');
    for (let n = 3; n > 0; n--) {
      setCount(n);
      await new Promise((r) => setTimeout(r, 1000));
      if (cancelled.current) return;
    }
    chunks.current = [];
    const rec = new MediaRecorder(stream, source === 'audio' ? { mimeType: mime, audioBitsPerSecond: 128_000 } : { mimeType: mime, videoBitsPerSecond: source === 'screen' ? 5_000_000 : 3_000_000 });
    recorder.current = rec;
    rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
    rec.onstop = () => void save();
    startedAt.current = performance.now();
    rec.start(1000);
    setSeconds(0);
    setPhase('recording');
  };

  useEffect(() => {
    if (phase !== 'recording') return;
    const timer = window.setInterval(() => {
      const s = (performance.now() - startedAt.current) / 1000;
      setSeconds(s);
      if (s >= MAX_RECORD_SECONDS) stop();
    }, 250);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  function stop() {
    const rec = recorder.current;
    if (rec && rec.state !== 'inactive') rec.stop();
    else if (!rec) {
      // 倒數時就取消
      release();
      setPhase('choose');
    }
  }

  const save = async () => {
    release();
    if (cancelled.current || !mime) return;
    setPhase('saving');
    try {
      const blob = new Blob(chunks.current, { type: mime.split(';')[0] });
      if (blob.size < 1000) throw new Error('沒有錄到內容');
      const first = useEditor.getState().data.clips.length === 0 && source !== 'audio';
      const m = await importMediaFile(new File([blob], recordingName(source, new Date(), mime), { type: blob.type }));
      if (first) addToTimeline(m);
      toast(first ? '錄好了，已放進時間軸' : '錄好了，已存進素材庫', 'success');
      onClose();
    } catch (e) {
      setError(`存檔失敗：${(e as Error).message}`);
      setPhase('choose');
    }
  };

  const busy = phase !== 'choose';
  return (
    <Modal open onClose={busy && phase !== 'countdown' ? () => {} : onClose} width="max-w-lg">
      <h2 className="text-xl font-extrabold">錄影與錄音</h2>
      <p className="mt-1 text-sm text-ink-soft">用瀏覽器直接錄螢幕、鏡頭或只錄聲音，錄好的檔案存在這台電腦，不會上傳。做教學、評測、對鏡頭講話都很方便。</p>

      {phase === 'choose' && (
        <>
          <div className="mt-4 grid grid-cols-3 gap-2" role="radiogroup" aria-label="錄影來源">
            {([['screen', '錄螢幕', '整個螢幕、視窗或瀏覽器分頁', Monitor], ['camera', '錄鏡頭', '用電腦或手機的前鏡頭', Camera], ['audio', '只錄聲音', '用麥克風錄音，存成音訊', Mic]] as const).map(([id, label, sub, Icon]) => (
              <button key={id} role="radio" aria-checked={source === id} onClick={() => setSource(id)} className={`rounded-2xl border-2 p-4 text-left transition ${source === id ? 'border-brand bg-brand-soft/50' : 'border-line hover:border-ink-mute/40'}`}>
                <Icon className="size-5 text-brand" />
                <div className="mt-2 text-sm font-bold">{label}</div>
                <div className="mt-0.5 text-[11px] text-ink-mute">{sub}</div>
              </button>
            ))}
          </div>
          {source !== 'audio' && <label className="mt-3 flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="accent-brand" checked={mic} onChange={(e) => setMic(e.target.checked)} /> 一起錄麥克風{source === 'screen' ? '（螢幕聲音有分享的話也會一起錄）' : ''}
          </label>}
          {!supported && <p role="alert" className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">這個瀏覽器不支援{source === 'screen' ? '螢幕' : source === 'audio' ? '麥克風' : '鏡頭'}錄{source === 'audio' ? '音' : '影'}，請改用最新版 Chrome 或 Edge。手機瀏覽器通常也沒有螢幕錄影。</p>}
          {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</p>}
          <Button size="lg" className="mt-5 w-full" disabled={!supported} onClick={() => void begin()}>
            <Circle className="size-4 fill-current" /> 開始錄影（先倒數 3 秒）
          </Button>
          <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">錄影中請保持這個分頁開著；最長 30 分鐘。錄成 {mime?.startsWith('video/mp4') ? 'MP4' : mime?.startsWith('audio/mp4') ? 'M4A' : 'WebM'}，錄完會加進素材庫。</p>
        </>
      )}

      {phase !== 'choose' && (
        <div className="mt-4">
          <div className="relative overflow-hidden rounded-2xl bg-black">
            <video ref={video} autoPlay muted playsInline className={`max-h-72 w-full object-contain ${source === 'audio' ? 'hidden' : ''}`} />
            {source === 'audio' && <div className="grid h-40 place-items-center text-white"><Mic className="size-10 opacity-80" /></div>}
            {phase === 'countdown' && <div className="absolute inset-0 grid place-items-center bg-black/50 text-7xl font-black text-white">{count}</div>}
            {phase === 'recording' && (
              <div className="absolute top-2 left-2 flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-xs font-bold text-white">
                <span className="size-2 animate-pulse rounded-full bg-red-500" /> {clock(seconds)}
              </div>
            )}
          </div>
          {phase === 'saving' ? (
            <p className="mt-4 flex items-center justify-center gap-2 text-sm font-semibold text-ink-soft">
              <Loader2 className="size-4 animate-spin" /> 存檔中…
            </p>
          ) : (
            <Button size="lg" variant={phase === 'recording' ? 'primary' : 'secondary'} className="mt-4 w-full" onClick={stop} data-testid="record-stop">
              <Square className="size-4 fill-current" /> {phase === 'recording' ? '停止並存檔' : '取消'}
            </Button>
          )}
        </div>
      )}
    </Modal>
  );
}

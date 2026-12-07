import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { assessRecording, type RecordingReport } from '../../lib/voiceAssist';
import { Button, useToast } from '../../components/ui';
import { blobSamples, VOICE_SR } from './voiceSynth';

const SECONDS = 5;

export function ReportView({ r }: { r: RecordingReport }) {
  return (
    <div data-testid="record-report" className={`mt-2 rounded-lg px-2.5 py-2 text-[11px] ${r.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>
      <b>{r.ok ? '聽起來可以' : '建議調整一下'}</b>
      <ul className="mt-0.5 list-disc pl-4">{r.advice.map((a) => <li key={a}>{a}</li>)}</ul>
      <p className="mt-0.5 tabular-nums opacity-70">音量 {r.speechDb} dB・背景 {r.noiseDb} dB・峰值 {r.peakDb} dB</p>
    </div>
  );
}

/** 錄音前檢查：錄 5 秒（前 2 秒安靜、後面說一句話），看噪音、音量、有沒有破音 */
export function RecordCheck() {
  const toast = useToast();
  const [state, setState] = useState<'idle' | 'recording' | 'checking'>('idle');
  const [report, setReport] = useState<RecordingReport | null>(null);
  const run = async () => {
    let stream: MediaStream | null = null;
    try {
      // 檢查要看原始的聲音，所以關掉瀏覽器的降噪與自動增益
      stream = await navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression: false, autoGainControl: false, echoCancellation: false } });
      setReport(null);
      setState('recording');
      const mr = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => chunks.push(e.data);
      const stopped = new Promise<void>((r) => { mr.onstop = () => r(); });
      mr.start();
      await new Promise((r) => setTimeout(r, SECONDS * 1000));
      mr.stop();
      await stopped;
      setState('checking');
      setReport(assessRecording(await blobSamples(new Blob(chunks, { type: mr.mimeType })), VOICE_SR));
    } catch {
      toast('無法使用麥克風，請確認瀏覽器已允許錄音', 'error');
    } finally {
      stream?.getTracks().forEach((t) => t.stop());
      setState('idle');
    }
  };
  return (
    <div className="mt-3 rounded-xl border border-line p-3">
      <div className="text-xs font-extrabold">錄音前檢查</div>
      <p className="mt-0.5 text-[11px] text-ink-soft">錄 {SECONDS} 秒：前 2 秒保持安靜，接著說一句話。</p>
      <Button size="sm" variant="secondary" className="mt-2" data-testid="record-check" disabled={state !== 'idle'} onClick={() => void run()}>
        {state !== 'idle' && <Loader2 className="size-3.5 animate-spin" />}
        {state === 'recording' ? '錄音中…' : state === 'checking' ? '分析中…' : '開始檢查'}
      </Button>
      {report && <ReportView r={report} />}
    </div>
  );
}

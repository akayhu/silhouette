import { useEffect, useRef, useState } from 'react';
import { createMicMonitor } from '../../lib/micLevel';

/** 麥克風音量表：讓使用者在錄之前、錄的時候就知道有沒有收到聲音、有沒有爆音 */
export function MicMeter({ stream }: { stream: MediaStream }) {
  const bar = useRef<HTMLDivElement>(null);
  const [warning, setWarning] = useState<'clip' | 'silent' | null>(null);

  useEffect(() => {
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    ctx.createMediaStreamSource(stream).connect(analyser);
    void ctx.resume();
    const samples = new Float32Array(analyser.fftSize);
    const monitor = createMicMonitor();
    let frame = 0;
    const step = () => {
      analyser.getFloatTimeDomainData(samples);
      let peak = 0;
      for (const v of samples) peak = Math.max(peak, Math.abs(v));
      // 分貝刻度（-50dB～0dB），小聲講話也看得到在動
      const level = Math.max(0, Math.min(1, 1 + (20 * Math.log10(peak || 1e-6)) / 50));
      if (bar.current) bar.current.style.width = `${level * 100}%`;
      setWarning(monitor(peak, performance.now() / 1000));
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      void ctx.close();
    };
  }, [stream]);

  return (
    <div className="mt-2">
      <div className="h-2 overflow-hidden rounded-full bg-sunken" role="img" aria-label="麥克風音量">
        <div ref={bar} className={`h-full rounded-full ${warning === 'clip' ? 'bg-coral' : 'bg-mint'}`} style={{ width: 0 }} />
      </div>
      {warning && (
        <p className="mt-1 text-[11px] font-bold text-coral" role="alert">
          {warning === 'clip' ? '爆音了，離麥克風遠一點或小聲一點' : '沒有收到聲音，請確認麥克風沒有靜音、選對裝置'}
        </p>
      )}
    </div>
  );
}

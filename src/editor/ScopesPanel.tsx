import { useEffect, useRef, useState, type RefObject } from 'react';
import { clipping, drawHistogram, drawWaveform, histogram, waveform } from '../lib/scopes';

const SAMPLE_W = 160;
const OUT_W = 80;
const OUT_H = 48;

/** 預覽畫面上的直方圖與亮度波形：每 0.25 秒看一次預覽畫面（播放時也會動） */
export function ScopesPanel({ canvasRef }: { canvasRef: RefObject<HTMLCanvasElement | null> }) {
  const histRef = useRef<HTMLCanvasElement>(null);
  const waveRef = useRef<HTMLCanvasElement>(null);
  const [clip, setClip] = useState({ shadows: 0, highlights: 0 });

  useEffect(() => {
    const scratch = document.createElement('canvas');
    const tick = () => {
      const src = canvasRef.current;
      const hc = histRef.current;
      const wc = waveRef.current;
      if (!src || !src.width || !hc || !wc) return;
      scratch.width = SAMPLE_W;
      scratch.height = Math.max(1, Math.round((SAMPLE_W * src.height) / src.width));
      const g = scratch.getContext('2d', { willReadFrequently: true });
      if (!g) return;
      g.drawImage(src, 0, 0, scratch.width, scratch.height);
      const { data } = g.getImageData(0, 0, scratch.width, scratch.height);
      const h = histogram(data);
      drawHistogram(hc.getContext('2d')!, h, hc.width, hc.height);
      drawWaveform(wc.getContext('2d')!, waveform(data, scratch.width, scratch.height, OUT_W, OUT_H), OUT_W, OUT_H, wc.width, wc.height);
      const c = clipping(h);
      setClip((prev) => (Math.abs(prev.shadows - c.shadows) < 0.5 && Math.abs(prev.highlights - c.highlights) < 0.5 ? prev : c));
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [canvasRef]);

  return (
    <div className="pointer-events-none absolute bottom-2 left-2 z-20 w-[212px] rounded-xl bg-black/70 p-2 text-white shadow-pop backdrop-blur-sm" data-testid="scopes" aria-label="直方圖與亮度波形">
      <canvas ref={histRef} width={192} height={64} className="h-16 w-full rounded bg-black/40" />
      <canvas ref={waveRef} width={192} height={80} className="mt-1.5 h-20 w-full rounded bg-black/40" />
      <div className="mt-1.5 flex justify-between text-[10px] font-bold tabular-nums">
        <span className={clip.shadows > 5 ? 'text-sky-300' : 'text-white/70'}>死黑 {clip.shadows.toFixed(1)}%</span>
        <span className={clip.highlights > 5 ? 'text-amber-300' : 'text-white/70'}>過曝 {clip.highlights.toFixed(1)}%</span>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Loader2, Scissors } from 'lucide-react';
import { Button, useToast } from '../components/ui';
import { decodeAudio } from '../lib/media';
import { clipLength, splitAudioAt } from '../lib/timeline';
import type { AudioClip, MediaItem } from '../lib/types';
import { slicePeaks, timeAtFraction, viewWindow } from '../lib/waveSlice';
import { useEditor } from './store';

const BARS = 240;
const ZOOMS = [1, 4, 16] as const;

/** 放大波形：用真正解碼的聲音畫出這段音訊的波形，點一下把播放頭移過去，找爆音或停頓點再分割 */
export function WaveZoom({ clip, media }: { clip: AudioClip; media: MediaItem }) {
  const toast = useToast();
  const time = useEditor((s) => s.time);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [samples, setSamples] = useState<{ data: Float32Array; rate: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState<(typeof ZOOMS)[number]>(1);

  useEffect(() => {
    let alive = true;
    setSamples(null);
    setFailed(false);
    decodeAudio(media.url).then(
      (b) => alive && setSamples({ data: b.getChannelData(0), rate: b.sampleRate }),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [media.url]);

  const speed = clip.speed ?? 1;
  const len = clipLength(clip);
  // 目前播放頭在片段裡的位置（素材秒數）；不在片段裡就看中間
  const local = time - clip.start;
  const inside = local >= 0 && local <= len;
  const srcLen = clip.out - clip.in;
  const center = inside ? local * speed : srcLen / 2;
  const win = viewWindow(srcLen, center, zoom);
  const from = clip.in + win.from;
  const to = clip.in + win.to;

  useEffect(() => {
    const el = canvas.current;
    if (!el || !samples) return;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const { width: W, height: H } = el;
    ctx.clearRect(0, 0, W, H);
    const peaks = slicePeaks(samples.data, samples.rate, from, to, BARS);
    const step = W / BARS;
    ctx.fillStyle = '#7b5cff';
    peaks.forEach((p, i) => {
      const h = Math.max(1, p * (H - 6));
      ctx.fillRect(i * step, (H - h) / 2, Math.max(1, step - 1), h);
    });
    if (inside) {
      const x = ((local * speed - win.from) / (win.to - win.from)) * W;
      if (x >= 0 && x <= W) {
        ctx.fillStyle = '#ff4d4f';
        ctx.fillRect(x - 1, 0, 2, H);
      }
    }
  }, [samples, from, to, local, inside, speed, win.from, win.to]);

  const seekFromClick = (clientX: number) => {
    const rect = canvas.current!.getBoundingClientRect();
    const src = timeAtFraction(win.from, win.to, (clientX - rect.left) / rect.width);
    window.dispatchEvent(new CustomEvent('silhouette:seek', { detail: clip.start + src / speed }));
  };
  const split = () => {
    const { data, time: t, commit } = useEditor.getState();
    const next = splitAudioAt(data, clip.id, t);
    if (next === data) return toast('把播放頭放在這段聲音中間再分割', 'info');
    commit(() => next);
  };

  return (
    <div data-testid="wave-zoom">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-xs font-bold text-ink-soft">波形放大</span>
        <div className="flex gap-1" role="group" aria-label="放大倍率">
          {ZOOMS.map((z) => (
            <button key={z} type="button" aria-pressed={zoom === z} onClick={() => setZoom(z)} className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${zoom === z ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`}>
              {z}×
            </button>
          ))}
        </div>
      </div>
      {failed ? (
        <p className="rounded-xl bg-sunken px-3 py-2 text-[11px] text-ink-mute">讀不到這段聲音，沒辦法畫波形。</p>
      ) : !samples ? (
        <div className="flex h-16 items-center justify-center gap-2 rounded-xl bg-sunken text-[11px] text-ink-mute">
          <Loader2 className="size-3.5 animate-spin" /> 讀取波形…
        </div>
      ) : (
        <canvas ref={canvas} width={480} height={96} className="h-16 w-full cursor-crosshair rounded-xl bg-sunken" onPointerDown={(e) => seekFromClick(e.clientX)} aria-label="音訊波形，點一下移動播放頭" />
      )}
      <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={split}>
        <Scissors className="size-4" /> 在播放頭分割這段聲音
      </Button>
      <p className="mt-1.5 text-[11px] leading-relaxed text-ink-mute">波形越高聲音越大；平坦的地方是停頓，突然很高的尖刺可能是爆音。放大後以播放頭為中心，點一下就能把播放頭移到那個位置。</p>
    </div>
  );
}

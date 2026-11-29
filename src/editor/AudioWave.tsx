import { useEffect, useMemo, useState } from 'react';
import { ALL_FORMATS, AudioSampleSink, BlobSource, Input, UrlSource } from 'mediabunny';
import { blobForUrl } from '../lib/localMedia';
import { addToPeaks, barsFor, displayHeight, normalizePeaks, PEAKS_PER_SECOND, peaksFromSamples } from '../lib/wavePeaks';
import type { AudioClip, MediaItem } from '../lib/types';

/** 分段解碼的長度上限：記憶體不吃素材大小，但太長的素材解碼要很久 */
const MAX_DECODE_SECONDS = 3600;
/** 分段解碼不支援的格式才整檔解碼，這條路很吃記憶體，限制小檔 */
const MAX_WHOLE_BYTES = 300 * 1024 * 1024;
const MAX_WHOLE_SECONDS = 1200;
/** 畫波形用不到高音質，整檔解碼時用低取樣率，記憶體省很多 */
const DECODE_RATE = 8000;

const done = new Map<string, number[] | null>();
const pending = new Map<string, Promise<number[] | null>>();
let running = 0;
const queue: (() => void)[] = [];

/** 同時最多解碼 2 個，避免一打開專案就一堆音訊同時解碼卡住畫面 */
function schedule<T>(job: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const run = () => {
      running++;
      job().then(resolve, reject).finally(() => {
        running--;
        queue.shift()?.();
      });
    };
    running < 2 ? run() : queue.push(run);
  });
}

/** 一小段一小段讀取、解碼聲音，幾 GB 的手機影片也能算；沒有音軌回傳 null */
async function streamPeaks(url: string): Promise<number[] | null> {
  const blob = blobForUrl(url);
  const input = new Input({ source: blob ? new BlobSource(blob) : new UrlSource(url), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) return null;
    if (!(await track.canDecode())) throw new Error('無法分段解碼這種聲音格式');
    const peaks: number[] = [];
    let buffer = new Float32Array(0);
    for await (const sample of new AudioSampleSink(track).samples()) {
      const options = { planeIndex: 0, format: 'f32-planar' } as const;
      const length = sample.allocationSize(options) / 4;
      if (buffer.length < length) buffer = new Float32Array(length);
      sample.copyTo(buffer, options);
      addToPeaks(peaks, buffer.subarray(0, length), sample.sampleRate, sample.timestamp);
      sample.close();
    }
    return peaks.length ? peaks : null;
  } finally {
    input.dispose();
  }
}

async function wholePeaks(url: string, duration: number, bytes: number): Promise<number[] | null> {
  if (bytes > MAX_WHOLE_BYTES || duration > MAX_WHOLE_SECONDS) return null;
  const buf = await new OfflineAudioContext(1, 1, DECODE_RATE).decodeAudioData(await (await fetch(url)).arrayBuffer());
  return peaksFromSamples(buf.getChannelData(0), buf.sampleRate);
}

function loadPeaks(url: string, duration: number, bytes: number): Promise<number[] | null> {
  let p = pending.get(url);
  if (!p) {
    p = schedule(async () => {
      try {
        const peaks = await streamPeaks(url).catch(() => wholePeaks(url, duration, bytes));
        return peaks && normalizePeaks(peaks);
      } catch {
        return null;
      }
    }).then((r) => {
      done.set(url, r);
      return r;
    });
    pending.set(url, p);
  }
  return p;
}

/** 音訊或影片聲音的精細波形（每秒 20 個峰值）；還沒算好、算不出來或素材太長是 null */
function useWavePeaks(url: string | undefined, duration: number, bytes = 0) {
  const ok = !!url && duration > 0 && duration <= MAX_DECODE_SECONDS;
  const [peaks, setPeaks] = useState<number[] | null>(() => (ok ? done.get(url!) ?? null : null));
  useEffect(() => {
    if (!ok) return setPeaks(null);
    let alive = true;
    if (done.has(url!)) setPeaks(done.get(url!) ?? null);
    else void loadPeaks(url!, duration, bytes).then((r) => alive && setPeaks(r));
    return () => {
      alive = false;
    };
  }, [ok, url, duration, bytes]);
  return peaks;
}

/** 時間軸音訊片段的波形：畫的是這個片段實際用到的範圍，音量調小波形也跟著變矮 */
export function AudioWave({ media, clip, width }: { media: MediaItem | undefined; clip: AudioClip; width: number }) {
  const fine = useWavePeaks(media?.url, media?.duration ?? 0, media?.local?.size);
  const count = Math.max(8, Math.min(800, Math.floor(width / 3)));
  const bars = useMemo(() => {
    if (fine) return barsFor(fine, PEAKS_PER_SECOND, clip.in, clip.out, count);
    if (media?.peaks?.length && media.duration) return barsFor(media.peaks, media.peaks.length / media.duration, clip.in, clip.out, count);
    return [];
  }, [fine, media?.peaks, media?.duration, clip.in, clip.out, count]);
  if (!bars.length) return null;
  const H = 32;
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox={`0 0 ${count} ${H}`} aria-hidden data-testid="audio-wave">
      {bars.map((b, i) => {
        const h = Math.max(1.2, displayHeight(b, clip.volume) * (H - 6));
        return <rect key={i} x={i + 0.15} y={(H - h) / 2} width={0.7} height={h} rx={0.3} fill="#0d9b75" opacity={0.75} />;
      })}
    </svg>
  );
}

/**
 * 主軌影片片段底部的人聲波形：看得出哪裡在講話、哪裡是停頓，方便剪。
 * 只畫片段用到的範圍；沒有音軌、素材超過一小時時不畫。
 */
export function VideoWave({ media, clip, width }: { media: MediaItem; clip: { in: number; out: number; volume: number }; width: number }) {
  const peaks = useWavePeaks(media.url, media.duration, media.local?.size);
  const count = Math.max(8, Math.min(800, Math.floor(width / 3)));
  const bars = useMemo(() => (peaks ? barsFor(peaks, PEAKS_PER_SECOND, clip.in, clip.out, count) : []), [peaks, clip.in, clip.out, count]);
  if (!bars.length) return null;
  const H = 16;
  return (
    <div className={`pointer-events-none absolute inset-x-0 bottom-0 h-[18px] ${clip.volume === 0 ? 'opacity-35' : ''}`} style={{ background: 'rgba(0,0,0,0.72)' }} data-testid="video-wave">
      <svg className="h-full w-full" preserveAspectRatio="none" viewBox={`0 0 ${count} ${H}`} aria-hidden>
        {bars.map((b, i) => {
          const h = Math.max(0.8, displayHeight(b, clip.volume) * (H - 2));
          return <rect key={i} x={i + 0.15} y={(H - h) / 2} width={0.7} height={h} fill="#5ee6bd" />;
        })}
      </svg>
    </div>
  );
}

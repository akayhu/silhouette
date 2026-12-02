import { BufferTarget, CanvasSource, Mp4OutputFormat, Output } from 'mediabunny';

/**
 * 匯入動態 GIF：瀏覽器沒辦法在時間軸上逐格播 GIF，所以先在這台電腦把每一格解出來，轉成一支 MP4 再加進素材庫。
 * 轉出來的影片沒有透明度：透明的地方會變黑色（疊加時把混合模式改成「濾色」，黑色就會消失）。
 */
export const isGifFile = (f: File) => f.type === 'image/gif' || /\.gif$/i.test(f.name);

export const MAX_GIF_FRAMES = 600;
export const MAX_GIF_SIDE = 720;
const MIN_FRAME = 0.02;
const DEFAULT_FRAME = 0.1;

type DecoderCtor = new (init: { data: ReadableStream | ArrayBuffer; type: string }) => {
  tracks: { ready: Promise<void>; selectedTrack?: { frameCount: number; animated: boolean } };
  decode: (o: { frameIndex: number }) => Promise<{ image: VideoFrame & { duration?: number | null; displayWidth: number; displayHeight: number } }>;
  close: () => void;
};

export const canDecodeGif = () => typeof (globalThis as { ImageDecoder?: unknown }).ImageDecoder !== 'undefined';

/** 縮到最長邊不超過上限，寬高都取偶數（H.264 的要求）；太小就不放大 */
export function gifSize(w: number, h: number, maxSide = MAX_GIF_SIDE): { width: number; height: number } {
  const k = Math.min(1, maxSide / Math.max(w, h, 1));
  const even = (v: number) => Math.max(2, Math.round((v * k) / 2) * 2);
  return { width: even(w), height: even(h) };
}

/** 每一格的長度（秒）：GIF 沒寫就當 0.1 秒，太短的（有些 GIF 寫 0）拉到 0.02 秒 */
export const frameSeconds = (micro: number | null | undefined) => Math.max(MIN_FRAME, micro ? micro / 1e6 : DEFAULT_FRAME);

/**
 * 轉成 MP4。不是動畫（只有一格）、瀏覽器不支援解碼、或格數太多就回傳 null，呼叫端照一般圖片處理。
 */
export async function convertAnimatedGif(file: File, onProgress?: (done: number, total: number) => void): Promise<File | null> {
  if (!canDecodeGif()) return null;
  const Decoder = (globalThis as unknown as { ImageDecoder: DecoderCtor }).ImageDecoder;
  const decoder = new Decoder({ data: await file.arrayBuffer(), type: 'image/gif' });
  try {
    await decoder.tracks.ready;
    const track = decoder.tracks.selectedTrack;
    if (!track || track.frameCount < 2 || track.frameCount > MAX_GIF_FRAMES) return null;
    const first = await decoder.decode({ frameIndex: 0 });
    const { width, height } = gifSize(first.image.displayWidth, first.image.displayHeight);
    first.image.close();
    const canvas = new OffscreenCanvas(width, height);
    const g = canvas.getContext('2d')!;
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    const source = new CanvasSource(canvas, { codec: 'avc', bitrate: 4_000_000 });
    output.addVideoTrack(source, { frameRate: 15 });
    await output.start();
    let t = 0;
    for (let i = 0; i < track.frameCount; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      const seconds = frameSeconds(image.duration);
      g.fillStyle = '#000';
      g.fillRect(0, 0, width, height);
      g.drawImage(image, 0, 0, width, height);
      image.close();
      await source.add(t, seconds);
      t += seconds;
      onProgress?.(i + 1, track.frameCount);
    }
    await output.finalize();
    const buffer = (output.target as BufferTarget).buffer;
    if (!buffer) return null;
    return new File([buffer], file.name.replace(/\.gif$/i, '') + '.mp4', { type: 'video/mp4' });
  } catch {
    return null;
  } finally {
    decoder.close();
  }
}

/** 產生倒放影片：分批解碼再倒著編碼，全部在瀏覽器裡做 */
import { ALL_FORMATS, AudioBufferSource, BlobSource, BufferTarget, CanvasSink, CanvasSource, getFirstEncodableAudioCodec, Input, Mp4OutputFormat, Output, QUALITY_HIGH, UrlSource } from 'mediabunny';
import { blobForUrl } from './localMedia';
import { readRange } from './separate';

/** 倒放要重新編碼整段，限制長度避免跑太久或記憶體不足 */
export const MAX_REVERSE_SECONDS = 30;
const FPS = 30;
/** 一次放進記憶體倒序的格數 */
const BATCH = 15;
const MAX_SIDE = 1920;

export async function reverseVideo(url: string, from: number, to: number, onProgress: (percent: number) => void, signal: AbortSignal) {
  const blob = blobForUrl(url);
  const input = new Input({ source: blob ? new BlobSource(blob) : new UrlSource(url), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('這支影片的格式瀏覽器無法解碼，不能倒放');
    const scale = Math.min(1, MAX_SIDE / Math.max(track.displayWidth, track.displayHeight));
    // H.264 的寬高要是偶數
    const width = Math.round((track.displayWidth * scale) / 2) * 2;
    const height = Math.round((track.displayHeight * scale) / 2) * 2;
    const sink = new CanvasSink(track, { width, height, fit: 'fill' });
    const first = await track.getFirstTimestamp();
    const count = Math.max(1, Math.round((to - from) * FPS));
    const canvas = new OffscreenCanvas(width, height);
    const g = canvas.getContext('2d')!;
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    const video = new CanvasSource(canvas, { codec: 'avc', bitrate: QUALITY_HIGH });
    output.addVideoTrack(video, { frameRate: FPS });

    const sound = (await input.getPrimaryAudioTrack()) ? await readRange(url, from, to) : null;
    const audioCodec = sound ? await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate: sound.sampleRate }) : null;
    const audio = audioCodec ? new AudioBufferSource({ codec: audioCodec, bitrate: QUALITY_HIGH }) : null;
    if (audio) output.addAudioTrack(audio);
    await output.start();
    if (audio && sound) {
      for (let c = 0; c < sound.numberOfChannels; c++) sound.getChannelData(c).reverse();
      await audio.add(sound);
    }

    let written = 0;
    for (let end = count; end > 0; end -= BATCH) {
      signal.throwIfAborted();
      const start = Math.max(0, end - BATCH);
      const times = Array.from({ length: end - start }, (_, i) => Math.max(first, from + (start + i) / FPS));
      const frames: ImageBitmap[] = [];
      for await (const wrapped of sink.canvasesAtTimestamps(times)) {
        if (wrapped) frames.push(await createImageBitmap(wrapped.canvas));
        else if (frames.length) frames.push(await createImageBitmap(frames[frames.length - 1]));
      }
      for (let i = frames.length - 1; i >= 0; i--) {
        g.drawImage(frames[i], 0, 0, width, height);
        await video.add(written / FPS, 1 / FPS);
        written++;
        frames[i].close();
      }
      onProgress(Math.min(99, ((count - start) / count) * 100));
    }
    await output.finalize();
    const small = new OffscreenCanvas(Math.round((width * 240) / Math.max(width, height)), Math.round((height * 240) / Math.max(width, height)));
    small.getContext('2d')!.drawImage(canvas, 0, 0, small.width, small.height);
    const thumbBlob = await small.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
    const thumb = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.readAsDataURL(thumbBlob);
    });
    return { blob: new Blob([output.target.buffer!], { type: 'video/mp4' }), width, height, duration: written / FPS, thumb };
  } finally {
    input.dispose();
  }
}

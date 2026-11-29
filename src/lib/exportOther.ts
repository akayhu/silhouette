/** 只匯出聲音（M4A，瀏覽器不支援 AAC 時用 WAV）和匯出 GIF */
import { AudioBufferSource, BufferTarget, canEncodeAudio, Mp4OutputFormat, Output, QUALITY_HIGH } from 'mediabunny';
import { loadCustomFonts } from './customFonts';
import { Engine } from './engine';
import { validateExport } from './exportVideo';
import { encodeGif } from './gif';
import { mixAudio } from './offlineExport';
import { aspectSize } from './timeline';
import type { ProjectData } from './types';
import { encodeWav } from './wav';

export async function exportAudioOnly(data: ProjectData, signal: AbortSignal): Promise<{ blob: Blob; ext: 'm4a' | 'wav' }> {
  const duration = validateExport(data);
  const mixed = await mixAudio(data, duration, signal);
  if (await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: mixed.sampleRate }).catch(() => false)) {
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    const source = new AudioBufferSource({ codec: 'aac', bitrate: QUALITY_HIGH });
    output.addAudioTrack(source);
    await output.start();
    await source.add(mixed);
    await output.finalize();
    return { blob: new Blob([output.target.buffer!], { type: 'audio/mp4' }), ext: 'm4a' };
  }
  return { blob: encodeWav(mixed.getChannelData(0), mixed.getChannelData(1), mixed.sampleRate), ext: 'wav' };
}

/** GIF 很大，限制長度、尺寸和格數 */
export const GIF_MAX_SECONDS = 10;
const GIF_FPS = 10;
const GIF_SHORT_SIDE = 360;

export async function exportGif(source: ProjectData, from: number, watermark: boolean, onProgress: (percent: number) => void, signal: AbortSignal) {
  const duration = validateExport(source);
  const start = Math.max(0, Math.min(from, duration - 0.1));
  const length = Math.min(GIF_MAX_SECONDS, duration - start);
  const { width, height } = aspectSize(source.aspect, GIF_SHORT_SIDE);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  await loadCustomFonts();
  const engine = new Engine(canvas, { speakers: false, watermark });
  try {
    engine.offline = true;
    engine.setData(source);
    await Promise.all([engine.ready(signal), document.fonts.ready]);
    const count = Math.max(1, Math.round(length * GIF_FPS));
    const frames: Uint8ClampedArray[] = [];
    const g = canvas.getContext('2d')!;
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      await engine.renderAt(start + i / GIF_FPS, signal);
      frames.push(g.getImageData(0, 0, width, height).data);
      onProgress(((i + 1) / count) * 90);
    }
    const bytes = encodeGif(frames, width, height, 1000 / GIF_FPS);
    return { blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/gif' }), seconds: length, width, height };
  } finally {
    engine.destroy();
  }
}

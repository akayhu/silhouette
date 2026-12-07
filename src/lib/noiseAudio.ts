/** 降噪面板要用到的聲音處理（需要瀏覽器）：取一段聲音、試算降噪後的樣子、修爆音風聲 */
import { declip, windCut } from './audioPro';
import { createDenoiseChain } from './denoise';
import { uid } from './format';
import { saveLocalFile } from './localMedia';
import { audioPeaks, decodeAudio } from './media';
import type { ClipDenoise, MediaItem } from './types';
import { encodeWav } from './wav';

/** 素材 [from, to) 秒的聲音（混成單聲道） */
export async function segmentOf(url: string, from: number, to: number) {
  const buf = await decodeAudio(url);
  const sr = buf.sampleRate;
  const a = Math.max(0, Math.floor(from * sr));
  const b = Math.min(buf.length, Math.ceil(to * sr));
  const samples = new Float32Array(Math.max(0, b - a));
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const data = buf.getChannelData(c);
    for (let i = 0; i < samples.length; i++) samples[i] += data[a + i] / buf.numberOfChannels;
  }
  return { samples, sr };
}

/** 和匯出走同一條降噪鏈，算出處理後的聲音 */
export async function renderDenoised(samples: Float32Array, sr: number, denoise: ClipDenoise): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, Math.max(1, samples.length), sr);
  const buffer = ctx.createBuffer(1, Math.max(1, samples.length), sr);
  buffer.getChannelData(0).set(samples);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const chain = await createDenoiseChain(ctx);
  chain.set(denoise);
  src.connect(chain.input);
  chain.output.connect(ctx.destination);
  src.start();
  return (await ctx.startRendering()).getChannelData(0);
}

/** 修爆音和風切聲，另存成新素材（原檔不動） */
export async function repairedMedia(media: MediaItem): Promise<MediaItem> {
  const buf = await decodeAudio(media.url);
  const out = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => windCut(declip(buf.getChannelData(i)).samples, buf.sampleRate).samples);
  const name = `${media.name}（修復）`;
  const blob = encodeWav(out[0], out[1] ?? out[0], buf.sampleRate);
  const id = uid();
  const peaks = await audioPeaks(new File([blob], `${name}.wav`, { type: 'audio/wav' }));
  const { url, local } = await saveLocalFile(id, blob, `${name}.wav`);
  return { id, name, kind: 'audio', url, local, origin: 'upload', cat: 'voice', duration: buf.length / buf.sampleRate, peaks };
}

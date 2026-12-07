import type { TtsResult } from '../../lib/api';
import { runTts, type TtsProgress } from '../../lib/tts';
import { batchTexts, joinSegments, sliceSegments, ttsKey } from '../../lib/voiceAssist';
import { getCached, putCached } from '../../lib/ttsCache';
import { encodeWav } from '../../lib/wav';
import { audioPeaks, probe, sliceMono } from '../../lib/media';
import { saveLocalFile } from '../../lib/localMedia';
import { uid } from '../../lib/format';
import type { MediaItem } from '../../lib/types';

export const VOICE_SR = 24000;
export interface SynthItem { text: string; voice: string; /** 系統語音的語速；AI 人聲是 null */ rate: number | null }

export async function blobSamples(blob: Blob): Promise<Float32Array> {
  const ctx = new AudioContext();
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    return await sliceMono(buf, 0, buf.duration, VOICE_SR);
  } finally {
    void ctx.close();
  }
}

/** 逐句取得聲音：快取裡有的直接用，沒有的依聲音分批合成再切成一句一句存起來。force = 不看快取、重新念 */
export async function synthSentences(projectId: string, list: SynthItem[], opts: { force?: boolean; onProgress?: (p: TtsProgress) => void; signal?: AbortSignal } = {}): Promise<{ parts: Float32Array[]; cached: number }> {
  const keys = list.map((i) => ttsKey(i.voice, i.rate, i.text));
  const found = new Map<string, Float32Array>();
  if (!opts.force) {
    for (const key of new Set(keys)) {
      const blob = await getCached(key);
      if (blob) found.set(key, await blobSamples(blob));
    }
  }
  const cached = keys.filter((k) => found.has(k)).length;
  const groups = new Map<string, { voice: string; rate: number | null; texts: Map<string, string> }>();
  list.forEach((i, n) => {
    if (found.has(keys[n])) return;
    const g = JSON.stringify([i.voice, i.rate]);
    if (!groups.has(g)) groups.set(g, { voice: i.voice, rate: i.rate, texts: new Map() });
    groups.get(g)!.texts.set(i.text.trim(), keys[n]);
  });
  for (const g of groups.values()) {
    for (const batch of batchTexts([...g.texts.keys()])) {
      // 一批念完（或取消後念好的前幾句）就逐句存起來
      const keep = async (res: TtsResult) => {
        const x = await blobSamples(await (await fetch(res.url)).blob());
        const parts = sliceSegments(x, VOICE_SR, res.segments);
        for (let n = 0; n < parts.length; n++) {
          const key = g.texts.get(batch[n])!;
          found.set(key, parts[n]);
          await putCached(key, encodeWav(parts[n], parts[n], VOICE_SR));
        }
      };
      await keep(await runTts(projectId, { segments: batch, voice: g.voice, rate: g.rate ?? 180 }, opts.onProgress, opts.signal, (r) => void keep(r)));
    }
  }
  return { parts: keys.map((k) => found.get(k)!), cached };
}

/** 把逐句的聲音接成一個素材，回傳每句在素材裡的起訖 */
export async function voiceMedia(parts: Float32Array[], name: string): Promise<{ media: MediaItem; segments: { start: number; end: number }[] }> {
  const joined = joinSegments(parts, VOICE_SR);
  const blob = encodeWav(joined.samples, joined.samples, VOICE_SR);
  const id = uid();
  const saved = await saveLocalFile(id, blob, name.slice(0, 18) + '.wav');
  const [{ duration }, peaks] = await Promise.all([probe(saved.url, 'audio'), audioPeaks(blob)]);
  return { media: { id, name: name.slice(0, 18), kind: 'audio', url: saved.url, duration, origin: 'tts', peaks, local: saved.local }, segments: joined.segments };
}

/** AI 降噪（RNNoise）的分框處理與套用規則。純運算：實際的模型由呼叫端傳進來 */
import type { AudioClip, ProjectData, VideoClip } from './types';

/** RNNoise 固定吃 48 kHz、每框 480 個取樣，輸出比輸入晚兩框 */
export const AI_RATE = 48000;
export const AI_FRAME = 480;
export const AI_DELAY = 960;
/** 一次最多處理幾秒（整段聲音要放在記憶體裡） */
export const AI_MAX_SECONDS = 600;
/** 片段前後多處理一點，之後稍微拉長不用重做 */
const PAD = 1;

/** processFrame 就地改寫一框（數值範圍是 16 位元整數）；mix 是降噪結果佔的比例 */
export function runFrames(samples: Float32Array, processFrame: (frame: Float32Array) => void, mix = 1, onProgress?: (p: number) => void): Float32Array {
  const out = new Float32Array(samples.length);
  const frame = new Float32Array(AI_FRAME);
  const total = Math.ceil((samples.length + AI_DELAY) / AI_FRAME);
  for (let f = 0; f < total; f++) {
    const from = f * AI_FRAME;
    for (let i = 0; i < AI_FRAME; i++) frame[i] = (samples[from + i] ?? 0) * 32768;
    processFrame(frame);
    for (let i = 0; i < AI_FRAME; i++) {
      const at = from + i - AI_DELAY;
      if (at >= 0 && at < out.length) out[at] = Math.max(-1, Math.min(1, (frame[i] / 32768) * mix + samples[at] * (1 - mix)));
    }
    if (f % 500 === 0) onProgress?.(f / total);
  }
  return out;
}

export const aiRange = (clip: { in: number; out: number }, duration: number) => ({ from: Math.max(0, clip.in - PAD), to: Math.min(duration, clip.out + PAD) });

/** 主軌片段改用處理後的聲音；原本若已用別的處理檔（去背景音樂、修復），記下來才還得回去 */
export function withAiVoice(d: ProjectData, clipId: string, mediaId: string, from: number, to: number): ProjectData {
  return { ...d, clips: d.clips.map((c) => (c.id === clipId ? { ...c, vocals: { mediaId, from, to, ai: true, before: c.vocals?.ai ? c.vocals.before : c.vocals } } : c)) };
}

/** 音量關鍵影格記的是素材秒數，換檔後要一起平移 */
const shiftEnv = (env: AudioClip['volEnv'], by: number) => env?.map((p) => ({ ...p, t: p.t + by }));

export function withAiAudio(d: ProjectData, audioId: string, mediaId: string, from: number): ProjectData {
  return { ...d, audio: d.audio.map((a) => (a.id === audioId ? { ...a, mediaId, in: a.in - from, out: a.out - from, volEnv: shiftEnv(a.volEnv, -from), ai: { mediaId: a.mediaId, from } } : a)) };
}

/** 拿掉 AI 降噪，回到處理前的聲音 */
export function removeAi(d: ProjectData, kind: 'clip' | 'audio', id: string): ProjectData {
  if (kind === 'clip') {
    return { ...d, clips: d.clips.map((c): VideoClip => (c.id === id && c.vocals?.ai ? { ...c, vocals: c.vocals.before } : c)) };
  }
  return { ...d, audio: d.audio.map((a) => (a.id === id && a.ai ? { ...a, mediaId: a.ai.mediaId, in: a.in + a.ai.from, out: a.out + a.ai.from, volEnv: shiftEnv(a.volEnv, a.ai.from), ai: undefined } : a)) };
}

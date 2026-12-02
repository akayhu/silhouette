/**
 * 變聲效果：花栗鼠、低沉、機器人、電話、回音。一個 AudioWorklet 做完，預覽和匯出用同一套。
 * 處理器原始碼放在字串裡（worklet 要獨立載入）；測試會直接執行這段字串。
 */
import type { VoiceEffect } from './types';

export const VOICE_EFFECTS: { id: VoiceEffect; label: string }[] = [
  { id: 'chipmunk', label: '花栗鼠' },
  { id: 'deep', label: '低沉' },
  { id: 'robot', label: '機器人' },
  { id: 'telephone', label: '電話' },
  { id: 'echo', label: '回音' },
  { id: 'room', label: '空間：小房間' },
  { id: 'hall', label: '空間：大廳' },
];

/** 參數 mode 的值：0 是不處理 */
export const voiceMode = (effect: VoiceEffect | undefined) => (effect ? VOICE_EFFECTS.findIndex((v) => v.id === effect) + 1 : 0);

export const VOICE_WORKLET = `
class VoiceFx extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'mode', defaultValue: 0, minValue: 0, maxValue: 7, automationRate: 'k-rate' }];
  }
  constructor() {
    super();
    this.size = 65536;
    this.channels = [];
    this.t = 0;
  }
  state(ch) {
    return (this.channels[ch] ??= { line: new Float32Array(this.size), write: 0, phase: 0, low: 0, high: 0, prev: 0 });
  }
  // 空間混響：四個梳狀濾波器加兩個全通濾波器（Freeverb 的簡化版），小房間殘響短、大廳殘響長
  reverb(s, x, big) {
    const bank = (s.rv ??= {});
    const key = big ? 'hall' : 'room';
    let r = bank[key];
    if (!r) {
      const scale = (sampleRate / 44100) * (big ? 1.9 : 1);
      r = bank[key] = {
        combs: [1116, 1188, 1277, 1356].map((n) => ({ buf: new Float32Array(Math.round(n * scale)), i: 0, lp: 0 })),
        aps: [556, 441].map((n) => ({ buf: new Float32Array(Math.round(n * (sampleRate / 44100))), i: 0 })),
        fb: big ? 0.9 : 0.78,
        damp: big ? 0.3 : 0.4,
        wet: big ? 0.55 : 0.4,
      };
    }
    let sum = 0;
    for (const c of r.combs) {
      const out = c.buf[c.i];
      c.lp = out * (1 - r.damp) + c.lp * r.damp;
      c.buf[c.i] = x * 0.06 + c.lp * r.fb;
      c.i = (c.i + 1) % c.buf.length;
      sum += out;
    }
    for (const a of r.aps) {
      const out = a.buf[a.i];
      const mixed = -sum + out;
      a.buf[a.i] = sum + out * 0.5;
      a.i = (a.i + 1) % a.buf.length;
      sum = mixed;
    }
    return x * (1 - r.wet * 0.5) + sum * r.wet * 3;
  }
  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !input.length) return true;
    const mode = Math.round(parameters.mode[0]);
    const window = sampleRate * 0.05;
    for (let ch = 0; ch < output.length; ch++) {
      const inCh = input[ch] ?? input[0];
      const outCh = output[ch];
      const s = this.state(ch);
      for (let i = 0; i < outCh.length; i++) {
        const x = inCh[i];
        let y = x;
        if (mode === 1 || mode === 2) {
          // 兩個讀取點在延遲線上快追或慢退，交叉淡化接起來，音高改變、長度不變
          s.line[s.write] = x;
          const ratio = mode === 1 ? 1.5 : 0.75;
          s.phase = (s.phase + (1 - ratio) / window + 1) % 1;
          y = 0;
          for (let tap = 0; tap < 2; tap++) {
            const p = (s.phase + tap * 0.5) % 1;
            const at = (s.write - (p * window + 2) + this.size) % this.size;
            const a = Math.floor(at);
            const f = at - a;
            const v = s.line[a] * (1 - f) + s.line[(a + 1) % this.size] * f;
            y += v * Math.sin(Math.PI * p) ** 2;
          }
        } else if (mode === 3) {
          // 機器人：乘上固定頻率，再疊一個很短的回音
          s.line[s.write] = x;
          const echo = s.line[(s.write - Math.round(sampleRate * 0.008) + this.size) % this.size];
          y = (x + echo * 0.6) * Math.sin((2 * Math.PI * 55 * (this.t + i)) / sampleRate) * 1.2;
        } else if (mode === 4) {
          // 電話：只留 300～3400Hz，稍微破一點
          const hp = Math.exp((-2 * Math.PI * 400) / sampleRate);
          const lp = 1 - Math.exp((-2 * Math.PI * 3000) / sampleRate);
          s.high = hp * (s.high + x - s.prev);
          s.prev = x;
          s.low += lp * (s.high - s.low);
          y = Math.tanh(s.low * 2.5) * 0.7;
        } else if (mode === 5) {
          const delayed = s.line[(s.write - Math.round(sampleRate * 0.22) + this.size) % this.size];
          y = x + delayed * 0.45;
          s.line[s.write] = x + delayed * 0.45;
        } else if (mode === 6 || mode === 7) {
          y = this.reverb(s, x, mode === 7);
        }
        s.write = (s.write + 1) % this.size;
        outCh[i] = Math.max(-1, Math.min(1, y));
      }
    }
    this.t += output[0].length;
    return true;
  }
}
registerProcessor('voice-fx', VoiceFx);
`;

let workletURL: string | null = null;
const ready = new WeakMap<BaseAudioContext, Promise<void>>();

export interface VoiceChain {
  input: AudioNode;
  output: AudioNode;
  set: (effect: VoiceEffect | undefined) => void;
}

export async function createVoiceChain(ctx: BaseAudioContext): Promise<VoiceChain> {
  workletURL ??= URL.createObjectURL(new Blob([VOICE_WORKLET], { type: 'application/javascript' }));
  let loading = ready.get(ctx);
  if (!loading) ready.set(ctx, (loading = ctx.audioWorklet.addModule(workletURL)));
  await loading;
  const node = new AudioWorkletNode(ctx, 'voice-fx', { outputChannelCount: [2] });
  const mode = node.parameters.get('mode')!;
  return { input: node, output: node, set: (effect) => mode.setValueAtTime(voiceMode(effect), ctx.currentTime) };
}

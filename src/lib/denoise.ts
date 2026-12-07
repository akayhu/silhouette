/**
 * 降噪：讓主影片的人聲更接近錄音室效果。用一般的訊號處理（不是 AI 語音辨識）：
 * - 高通濾波：濾掉手機收音常見的低頻悶響、電流聲
 * - 雜訊閘：講話停頓的地方自動壓低背景雜訊（風扇、冷氣、室內迴音），講話時維持原音量
 * - 人聲增豔：中高頻微微提升讓咬字更清楚
 *
 * 老實說：如果背景雜訊整段都跟講話疊在一起（不只是停頓時才有），雜訊閘沒辦法把雜訊從
 * 人聲裡「分離」出來，效果會比單純空拍時降噪有限——這是訊號處理方法本身的限制，不是哪裡沒做好。
 *
 * 用標準 Web Audio 節點組成，AudioContext（預覽）、OfflineAudioContext（匯出）都能用同一套。
 * 註：這裡沒有用 DynamicsCompressorNode 做輕壓縮——瀏覽器的壓縮器會自動加一段「補償增益」，
 * 對已經被雜訊閘壓低的安靜段落來說，補償增益會把壓低的音量幾乎整個加回來，等於白做了，
 * 所以乾脆不用，避免看起來有效果、量出來卻沒有的狀況。
 */
import { gateSettings } from './noiseTools';
import { SPECTRAL_WORKLET } from './spectralWorklet';
import type { ClipDenoise } from './types';

export const DEFAULT_CLIP_DENOISE: ClipDenoise = { strength: 60 };

// threshold、strength 用 AudioParam（不是 postMessage）：postMessage 是非同步的，
// OfflineAudioContext 算圖時可能在訊息送達前就跑完，強度會悄悄沒生效；AudioParam 才能保證生效。
const WORKLET_SRC = `
class NoiseGate extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'threshold', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'strength', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'release', defaultValue: 0.25, minValue: 0.01, maxValue: 2, automationRate: 'k-rate' },
    ];
  }
  constructor() {
    super();
    this.env = 0;
  }
  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !input.length) return true;
    const threshold = parameters.threshold[0];
    const strength = parameters.strength[0];
    const attack = Math.exp(-1 / (sampleRate * 0.004));
    const release = Math.exp(-1 / (sampleRate * parameters.release[0]));
    for (let ch = 0; ch < input.length; ch++) {
      const inCh = input[ch];
      const outCh = output[ch];
      if (!inCh) continue;
      for (let i = 0; i < inCh.length; i++) {
        const x = inCh[i];
        const rect = Math.abs(x);
        this.env = rect > this.env ? attack * this.env + (1 - attack) * rect : release * this.env + (1 - release) * rect;
        let g = 1;
        if (strength > 0 && threshold > 0 && this.env < threshold) {
          const under = 1 - this.env / threshold;
          g = 1 - under * strength;
        }
        outCh[i] = x * g;
      }
    }
    return true;
  }
}
registerProcessor('noise-gate', NoiseGate);
`;

let workletURL: string | null = null;
const workletReady = new WeakSet<BaseAudioContext>();

async function ensureWorklet(ctx: BaseAudioContext) {
  if (workletReady.has(ctx)) return;
  if (!workletURL) workletURL = URL.createObjectURL(new Blob([WORKLET_SRC, SPECTRAL_WORKLET], { type: 'application/javascript' }));
  await ctx.audioWorklet.addModule(workletURL);
  workletReady.add(ctx);
}

export interface DenoiseChain {
  input: AudioNode;
  output: AudioNode;
  /** 沒給或全部是 0 時所有節點都設成不處理（維持圖的連接，不用重新接線） */
  set: (denoise?: ClipDenoise) => void;
}

/** 建一條降噪處理鏈：接在聲音來源和下一個節點（例如音量）中間。設定可以隨時改變，不用重建。 */
export async function createDenoiseChain(ctx: BaseAudioContext): Promise<DenoiseChain> {
  await ensureWorklet(ctx);
  const filter = (type: BiquadFilterType, frequency: number, Q = 1) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = Q;
    f.gain.value = 0;
    return f;
  };

  const highpass = filter('highpass', 20, 0.707); // 0 強度時幾乎不濾到任何聲音內容
  // 電流哼聲：基頻和前幾個倍頻各一個很窄的陷波（關掉時增益 0）
  const notches = [1, 2, 3, 4, 5].map((n) => filter('peaking', 60 * n, 25));
  const gate = new AudioWorkletNode(ctx, 'noise-gate');
  const presence = filter('peaking', 3200);
  // 高頻嘶聲
  const hiss = filter('highshelf', 6000);
  // 齒音（ㄙ、ㄘ、ㄒ）集中的頻段，需要時往下壓一點
  const sibilance = filter('peaking', 7000, 2);

  const head = notches.reduce<AudioNode>((from, to) => from.connect(to), highpass);
  head.connect(gate);
  gate.connect(presence).connect(hiss).connect(sibilance);

  const param = (name: string) => gate.parameters.get(name)!;
  // 頻譜扣除只在有雜音樣本時插進來（換樣本要重建節點）
  let spectral: AudioWorkletNode | null = null;
  let profile: ClipDenoise['noise'];
  const useProfile = (next: ClipDenoise['noise']) => {
    if (next === profile) return;
    profile = next;
    head.disconnect();
    spectral?.disconnect();
    spectral = next ? new AudioWorkletNode(ctx, 'spectral-subtract', { processorOptions: next }) : null;
    if (spectral) head.connect(spectral).connect(gate);
    else head.connect(gate);
  };

  let last: ClipDenoise | undefined | null = null;
  const set = (d?: ClipDenoise) => {
    // 播放中每一格都會呼叫：同一份設定不重複排程
    if (d === last) return;
    last = d;
    const { k, depth, threshold, release } = gateSettings(d);
    const now = ctx.currentTime;
    highpass.frequency.setTargetAtTime(20 + k * 80, now, 0.05);
    presence.gain.setTargetAtTime(k * 3, now, 0.05);
    sibilance.gain.setTargetAtTime(d?.deEss ? -5 : 0, now, 0.05);
    hiss.gain.setTargetAtTime(-((d?.hiss ?? 0) / 100) * 18, now, 0.05);
    notches.forEach((f, i) => {
      f.frequency.setValueAtTime((d?.hum ?? 60) * (i + 1), now);
      f.gain.setValueAtTime(d?.hum ? -30 : 0, now);
    });
    param('threshold').setValueAtTime(threshold, now);
    param('strength').setValueAtTime(depth, now);
    param('release').setValueAtTime(release, now);
    const amount = (d?.subtract ?? 0) / 100;
    useProfile(amount > 0 ? d?.noise : undefined);
    spectral?.parameters.get('amount')!.setValueAtTime(amount, now);
  };

  return { input: highpass, output: sibilance, set };
}

/** 把整段錄音跑過降噪鏈，直接烘進一個新的 WAV（錄音上字幕功能用，取代原始錄音檔） */
export async function denoiseRecording(blob: Blob, strength: number = DEFAULT_CLIP_DENOISE.strength): Promise<Blob> {
  const ctx = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  } finally {
    ctx.close();
  }
  const sr = decoded.sampleRate;
  const off = new OfflineAudioContext(1, decoded.length, sr);
  const src = off.createBufferSource();
  src.buffer = decoded;
  const chain = await createDenoiseChain(off);
  chain.set({ strength });
  src.connect(chain.input);
  chain.output.connect(off.destination);
  src.start();
  const pcm = (await off.startRendering()).getChannelData(0);

  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, 'data');
  view.setUint32(40, pcm.length * 2, true);
  pcm.forEach((v, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
  return new Blob([buf], { type: 'audio/wav' });
}

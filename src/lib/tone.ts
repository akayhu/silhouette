/**
 * 變調與聲像：
 * - 變調：改變音高 ±12 半音，不改變速度。用兩個讀取點在延遲線上快追或慢退、交叉淡化（跟「花栗鼠」「低沉」同一種做法），
 *   小幅度（±3 半音內）很自然，大幅度會有些機械感，這是這種做法的限制。
 * - 聲像：-1 全偏左、0 置中、1 全偏右；可以設一個「結束聲像」，片段播放期間由開始值滑到結束值。
 * 預覽和匯出用同一套。
 */
export interface Tone {
  /** 半音，-12～12，0 = 不變 */
  pitch?: number;
  /** 聲像 -1～1 */
  pan?: number;
  /** 設了就是從 pan 慢慢滑到 panTo */
  panTo?: number;
}

export const PITCH_LIMIT = 12;

const clampNum = (v: unknown, lim: number, step: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(lim, Math.max(-lim, Math.round(v / step) * step)) : 0);

/** 整理：全部是預設值就當作沒有設定 */
export function normalizeTone(raw: unknown): Tone | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const t = raw as Tone;
  const pitch = clampNum(t.pitch, PITCH_LIMIT, 1);
  const pan = clampNum(t.pan, 1, 0.05);
  const panTo = typeof t.panTo === 'number' && Number.isFinite(t.panTo) ? clampNum(t.panTo, 1, 0.05) : undefined;
  const sweeping = panTo !== undefined && panTo !== pan;
  if (!pitch && !pan && !sweeping) return undefined;
  return { ...(pitch ? { pitch } : {}), ...(pan ? { pan } : {}), ...(sweeping ? { panTo } : {}) };
}

export const pitchRatio = (semitones: number | undefined) => Math.pow(2, (semitones ?? 0) / 12);

/** 播放進度 p（0～1）時的聲像 */
export function panAt(tone: Tone | undefined, p: number): number {
  if (!tone) return 0;
  const from = tone.pan ?? 0;
  if (tone.panTo === undefined) return from;
  return from + (tone.panTo - from) * Math.min(1, Math.max(0, p));
}

export const PAN_PRESETS: { id: string; label: string; tone: Tone }[] = [
  { id: 'center', label: '置中', tone: {} },
  { id: 'left', label: '偏左', tone: { pan: -0.7 } },
  { id: 'right', label: '偏右', tone: { pan: 0.7 } },
  { id: 'ltr', label: '由左滑到右', tone: { pan: -1, panTo: 1 } },
  { id: 'rtl', label: '由右滑到左', tone: { pan: 1, panTo: -1 } },
];

export const TONE_WORKLET = `
class PitchShift extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'ratio', defaultValue: 1, minValue: 0.25, maxValue: 4, automationRate: 'k-rate' }];
  }
  constructor() {
    super();
    this.size = 65536;
    this.channels = [];
  }
  state(ch) {
    return (this.channels[ch] ??= { line: new Float32Array(this.size), write: 0, phase: 0 });
  }
  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !input.length) return true;
    const ratio = parameters.ratio[0];
    const window = sampleRate * 0.06;
    for (let ch = 0; ch < output.length; ch++) {
      const inCh = input[ch] ?? input[0];
      const outCh = output[ch];
      const s = this.state(ch);
      for (let i = 0; i < outCh.length; i++) {
        const x = inCh[i];
        s.line[s.write] = x;
        let y = x;
        if (Math.abs(ratio - 1) > 1e-4) {
          s.phase = (s.phase + (1 - ratio) / window + 1) % 1;
          y = 0;
          for (let tap = 0; tap < 2; tap++) {
            const p = (s.phase + tap * 0.5) % 1;
            const at = (s.write - (p * window + 2) + this.size) % this.size;
            const a = Math.floor(at);
            const f = at - a;
            y += (s.line[a] * (1 - f) + s.line[(a + 1) % this.size] * f) * Math.sin(Math.PI * p) ** 2;
          }
        }
        s.write = (s.write + 1) % this.size;
        outCh[i] = y;
      }
    }
    return true;
  }
}
registerProcessor('pitch-shift', PitchShift);
`;

let workletURL: string | null = null;
const ready = new WeakMap<BaseAudioContext, Promise<void>>();

export interface ToneChain {
  input: AudioNode;
  output: AudioNode;
  /** 設定音高與目前的聲像 */
  set: (tone: Tone | undefined, progress?: number) => void;
  panParam: AudioParam;
}

export async function createToneChain(ctx: BaseAudioContext): Promise<ToneChain> {
  workletURL ??= URL.createObjectURL(new Blob([TONE_WORKLET], { type: 'application/javascript' }));
  let loading = ready.get(ctx);
  if (!loading) ready.set(ctx, (loading = ctx.audioWorklet.addModule(workletURL)));
  await loading;
  const shift = new AudioWorkletNode(ctx, 'pitch-shift', { outputChannelCount: [2] });
  const pan = ctx.createStereoPanner();
  shift.connect(pan);
  const ratio = shift.parameters.get('ratio')!;
  return {
    input: shift,
    output: pan,
    panParam: pan.pan,
    set: (tone, progress = 0) => {
      ratio.value = pitchRatio(tone?.pitch);
      pan.pan.value = panAt(tone, progress);
    },
  };
}

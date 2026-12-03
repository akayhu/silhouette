/**
 * 人聲壓縮器：把忽大忽小的聲音壓得比較平均（大聲的部分壓小，再整體補回音量）。
 * 一個 0～100 的強度就好：0＝不處理。用瀏覽器內建的 DynamicsCompressor，預覽和匯出用同一組設定。
 */
export interface CompSettings {
  threshold: number;
  ratio: number;
  knee: number;
  attack: number;
  release: number;
  /** 壓完之後補回的音量（dB） */
  makeup: number;
}

export const MAX_COMP = 100;

export function normalizeComp(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  const v = Math.round(Math.min(MAX_COMP, Math.max(0, raw)));
  return v > 0 ? v : undefined;
}

/** 強度換成壓縮器的參數：越強，門檻越低、比例越高、補回的音量越多 */
export function compSettings(amount: number | undefined): CompSettings {
  const a = normalizeComp(amount) ?? 0;
  if (!a) return { threshold: 0, ratio: 1, knee: 0, attack: 0.01, release: 0.2, makeup: 0 };
  const threshold = -10 - a * 0.3;
  const ratio = 1 + a * 0.08;
  const makeup = Math.min(18, Math.max(0, -threshold * (1 - 1 / ratio) * 0.5));
  return { threshold, ratio, knee: 10, attack: 0.01, release: 0.2, makeup };
}

export interface CompChain {
  input: AudioNode;
  output: AudioNode;
  set: (amount: number | undefined) => void;
}

export function createCompChain(ctx: BaseAudioContext): CompChain {
  const comp = ctx.createDynamicsCompressor();
  const gain = ctx.createGain();
  comp.connect(gain);
  return {
    input: comp,
    output: gain,
    set: (amount) => {
      const s = compSettings(amount);
      comp.threshold.value = s.threshold;
      comp.ratio.value = s.ratio;
      comp.knee.value = s.knee;
      comp.attack.value = s.attack;
      comp.release.value = s.release;
      gain.gain.value = Math.pow(10, s.makeup / 20);
    },
  };
}

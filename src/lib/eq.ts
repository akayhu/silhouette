/**
 * 等化器：低音、中音、高音三段各調 -12～+12 dB。
 * 用瀏覽器內建的濾波器（低頻架 200Hz、中頻 1kHz、高頻架 3.5kHz），預覽和匯出用同一組設定。
 */
export interface Eq {
  low: number;
  mid: number;
  high: number;
}

export const EQ_LIMIT = 12;

const clamp = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(EQ_LIMIT, Math.max(-EQ_LIMIT, Math.round(v * 2) / 2)) : 0);

/** 整理：每段收斂到 ±12 dB（0.5 為單位）；全部是 0 就當作沒有設定 */
export function normalizeEq(raw: unknown): Eq | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const e = raw as Partial<Eq>;
  const eq = { low: clamp(e.low), mid: clamp(e.mid), high: clamp(e.high) };
  return eq.low || eq.mid || eq.high ? eq : undefined;
}

export const EQ_PRESETS: { id: string; label: string; eq: Eq }[] = [
  { id: 'voice', label: '人聲清晰', eq: { low: -3, mid: 3, high: 2 } },
  { id: 'bass', label: '重低音', eq: { low: 7, mid: -1, high: 0 } },
  { id: 'soft', label: '柔和不刺耳', eq: { low: 1, mid: 0, high: -5 } },
  { id: 'phone', label: '悶一點（隔牆）', eq: { low: 2, mid: -2, high: -10 } },
];

/** 三個濾波器的頻率；測試和畫圖共用 */
export const EQ_BANDS = { low: 200, mid: 1000, high: 3500 } as const;

export interface EqChain {
  input: AudioNode;
  output: AudioNode;
  set: (eq: Eq | undefined) => void;
}

export function createEqChain(ctx: BaseAudioContext): EqChain {
  const low = ctx.createBiquadFilter();
  low.type = 'lowshelf';
  low.frequency.value = EQ_BANDS.low;
  const mid = ctx.createBiquadFilter();
  mid.type = 'peaking';
  mid.frequency.value = EQ_BANDS.mid;
  mid.Q.value = 0.9;
  const high = ctx.createBiquadFilter();
  high.type = 'highshelf';
  high.frequency.value = EQ_BANDS.high;
  low.connect(mid).connect(high);
  return {
    input: low,
    output: high,
    set: (eq) => {
      const e = normalizeEq(eq);
      low.gain.value = e?.low ?? 0;
      mid.gain.value = e?.mid ?? 0;
      high.gain.value = e?.high ?? 0;
    },
  };
}

/** 色塊與黑場：純色或漸層的空白片段，用來當轉場停頓、開場片頭底色、字幕卡的底 */
export type BlockKind = 'solid' | 'gradient';

export interface BlockSpec {
  kind: BlockKind;
  color: string;
  /** 漸層的第二個顏色 */
  color2: string;
  /** 漸層角度（度），0 = 由上往下 */
  angle: number;
  seconds: number;
}

export const BLOCK_MIN = 0.5;
export const BLOCK_MAX = 60;

export const BLOCK_PRESETS: { label: string; spec: Omit<BlockSpec, 'seconds'> }[] = [
  { label: '黑場', spec: { kind: 'solid', color: '#000000', color2: '#000000', angle: 0 } },
  { label: '白場', spec: { kind: 'solid', color: '#ffffff', color2: '#ffffff', angle: 0 } },
  { label: '暖陽', spec: { kind: 'gradient', color: '#ff9a3c', color2: '#ff3c6e', angle: 135 } },
  { label: '海灣', spec: { kind: 'gradient', color: '#2f7bff', color2: '#22c1c3', angle: 135 } },
  { label: '夜紫', spec: { kind: 'gradient', color: '#2b1055', color2: '#7597de', angle: 160 } },
];

const HEX = /^#[0-9a-f]{6}$/i;

export const cleanHex = (v: unknown, fallback: string) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : fallback);
export const clampSeconds = (v: number) => (Number.isFinite(v) ? Math.min(BLOCK_MAX, Math.max(BLOCK_MIN, Math.round(v * 10) / 10)) : 3);

export function blockName(spec: Pick<BlockSpec, 'kind' | 'color' | 'color2'>): string {
  const preset = BLOCK_PRESETS.find((p) => p.spec.kind === spec.kind && p.spec.color === spec.color && (spec.kind === 'solid' || p.spec.color2 === spec.color2));
  if (preset) return preset.label;
  return spec.kind === 'solid' ? `色塊 ${spec.color.toUpperCase()}` : `漸層 ${spec.color.toUpperCase()}→${spec.color2.toUpperCase()}`;
}

/** 漸層的起點與終點（畫布座標，0~1 的比例），角度 0 = 由上往下、90 = 由左往右 */
export function gradientLine(angle: number): { x0: number; y0: number; x1: number; y1: number } {
  const a = (angle * Math.PI) / 180;
  const dx = Math.sin(a) / 2;
  const dy = Math.cos(a) / 2;
  return { x0: 0.5 - dx, y0: 0.5 - dy, x1: 0.5 + dx, y1: 0.5 + dy };
}

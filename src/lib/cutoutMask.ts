/** 人物去背的資料轉換（純運算） */
export const MASK_SIZE = 256;

/** RGBA 像素 → 模型輸入（RGB 分開排列、0～1） */
export function toInput(rgba: ArrayLike<number>, size = MASK_SIZE): Float32Array {
  const n = size * size;
  const out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    out[i] = rgba[i * 4] / 255;
    out[n + i] = rgba[i * 4 + 1] / 255;
    out[2 * n + i] = rgba[i * 4 + 2] / 255;
  }
  return out;
}

/**
 * 模型輸出（每個像素是人的程度 0～1）→ 透明度。把很低的值歸零、很高的拉滿，
 * 角落那些半透明的殘影會乾淨很多，邊緣仍保留一點漸層。
 */
export function toAlpha(mask: ArrayLike<number>): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(mask.length * 4);
  for (let i = 0; i < mask.length; i++) {
    const p = Math.min(1, Math.max(0, (mask[i] - 0.3) / 0.45));
    rgba[i * 4 + 3] = p * p * (3 - 2 * p) * 255;
  }
  return rgba;
}

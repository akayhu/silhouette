/** 多素材色彩統一：量每支素材的平均亮度與色偏，算出各自該調多少才會跟大家接近 */
export interface ColorStat {
  luma: number;
  /** 紅減藍，0–255；正值偏暖 */
  warm: number;
}

export function statOf(h: { r: Uint32Array; g: Uint32Array; b: Uint32Array; l: Uint32Array }): ColorStat {
  const mean = (c: Uint32Array) => {
    let n = 0;
    let s = 0;
    for (let i = 0; i < c.length; i++) {
      n += c[i];
      s += c[i] * i;
    }
    return n ? s / n : 0;
  };
  return { luma: mean(h.l), warm: mean(h.r) - mean(h.b) };
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};
const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));

export interface Adjust {
  brightness: number;
  temperature: number;
}

/** 以所有素材的中位數為基準；差距太小（亮度 4%、色溫 6 以內）就不動 */
export function unifyAdjust(stats: ColorStat[], strength = 0.8): Adjust[] {
  const tl = median(stats.map((s) => s.luma));
  const tw = median(stats.map((s) => s.warm));
  return stats.map((s) => {
    const dl = ((tl - s.luma) / 255) * 100 * strength;
    const dw = ((tw - s.warm) / 255) * 100 * strength * 1.6;
    return { brightness: Math.abs(dl) < 4 ? 0 : Math.round(clamp(dl, 30)), temperature: Math.abs(dw) < 6 ? 0 : Math.round(clamp(dw, 30)) };
  });
}

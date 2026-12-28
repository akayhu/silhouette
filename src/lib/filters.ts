import { exposureFactor, grainScale, tintValue, vignetteInner } from './filterExtra.ts';
import { scaleAdjust } from './adjustKit.ts';
/**
 * 濾鏡：全部是自訂的色彩參數組合（亮度、對比、飽和、色溫、暗角、顆粒…），
 * 不使用任何第三方圖片或 LUT，沒有版權問題。
 * 預覽與匯出共用同一套繪製流程。
 */

export type FilterId =
  | 'none' | 'fresh' | 'warm' | 'japan' | 'vintage' | 'film' | 'mono' | 'punchy'
  | 'cool' | 'food' | 'night' | 'pastel' | 'summer' | 'autumn' | 'midnight'
  | 'noir' | 'teal' | 'golden' | 'sakura' | 'matcha' | 'street'
  | 'cream' | 'cyber' | 'forest' | 'dusk' | 'polaroid' | 'arctic' | 'mocha' | 'neon' | 'clear'
  | 'cinema' | 'bleach' | 'warmfilm' | 'coolfilm' | 'softskin' | 'logfix' | 'duoblue' | 'duorose' | 'duogreen' | 'faded';

export interface FilterParams {
  brightness: number; // 1 = 原樣
  contrast: number;
  saturate: number;
  sepia: number; // 0–1
  grayscale: number; // 0–1
  hue: number; // 度
  temperature: number; // -100（冷）～ 100（暖）
  tint: number; // 0–100，粉紫色調
  fade: number; // 0–1，提亮暗部（霧面感）
  vignette: number; // 0–1
  grain: number; // 0–1
  /** 暗角範圍、顆粒粗細（滑桿原值，0 = 預設） */
  vignetteSize: number;
  grainSize: number;
}

/** 片段上儲存的濾鏡設定：預設濾鏡＋強度＋微調 */
export interface ClipFilter {
  preset: FilterId;
  intensity: number; // 0–1
  brightness: number; // -50～50（%）
  contrast: number;
  saturation: number;
  temperature: number; // -50～50
  vignette: number; // 0～100
  grain: number; // 0～100
  /** 匯入的調色檔（.cube）id 與套用強度 0～1；沒有 = 不套用 */
  lut?: string;
  lutAmount?: number;
  /** 色彩曲線（亮度、紅、綠、藍）；沒有 = 不調整 */
  curves?: import('./colorCurves').ColorCurves;
  /** 選色調整（只動某個顏色的色相、飽和度、明度） */
  hsl?: import('./colorBands').HslBands;
  /** 三向色輪（陰影、中間調、亮部各推一個顏色和明暗） */
  wheels?: import('./colorWheels').ColorWheels;
  /** 膚色保護 0～100：套濾鏡時膚色保留原本顏色的程度 */
  skin?: number;
  /** 色調 -50～50（負＝偏綠、正＝偏洋紅） */
  tint?: number;
  /** 曝光 -100～100（±2 級） */
  exposure?: number;
  /** 亮部、陰影 -100～100 */
  highlights?: number;
  shadows?: number;
  /** 暗角範圍 -50～50、顆粒粗細 0～100 */
  vignetteSize?: number;
  grainSize?: number;
  /** 銳化 0～100；沒有 = 不銳化 */
  sharpen?: number;
  /** 濾鏡強度隨時間變化（時間是素材秒數，倍數 0～1，乘在強度上） */
  intensityEnv?: import('./volumeEnv').VolPoint[];
  /** 質感強度 0～100（預設 100）：只調顆粒、暗角、霧面這幾項跟著濾鏡強度的程度，顏色不受影響 */
  texture?: number;
  /** 第二層濾鏡與強度 0～1（疊在主濾鏡上）；沒有 = 不疊 */
  preset2?: FilterId;
  intensity2?: number;
  /** 調整分頁新增：色相 -45～45（度）、霧面 0～100、黑點／白點 -100～100、去霧／自然飽和度 -100～100、清晰度 0～100 */
  hueShift?: number;
  fadeAdj?: number;
  blackPoint?: number;
  whitePoint?: number;
  dehaze?: number;
  vibrance?: number;
  clarity?: number;
  /** 所有調整滑桿的整體倍率 0～200（預設 100） */
  adjustScale?: number;
  /** 整體強度是否連曲線、選色、色輪一起縮放 */
  scaleLook?: boolean;
  /** 曲線強度（0～200，預設 100）：只縮放曲線的影響 */
  curveScale?: number;
  /** 選色強度（0～200，預設 100）：只縮放選色的影響 */
  hslScale?: number;
  /** 調整滑桿隨時間變化的關鍵影格（時間是素材秒數） */
  adjustKf?: import('./adjustKit').AdjustKf;
  /** 局部調整：只在漸層範圍內多調曝光、對比、飽和度（只有主軌片段會畫出來） */
  local?: import('./adjustKit').LocalAdjust;
}

export const DEFAULT_CLIP_FILTER: ClipFilter = {
  preset: 'none',
  intensity: 1,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  vignette: 0,
  grain: 0,
};

/** 屬於「質感」的幾項：質感強度只影響這些 */
const TEXTURE_KEYS = new Set<keyof FilterParams>(['fade', 'vignette', 'grain']);
const NEUTRAL: FilterParams = { brightness: 1, contrast: 1, saturate: 1, sepia: 0, grayscale: 0, hue: 0, temperature: 0, tint: 0, fade: 0, vignette: 0, grain: 0, vignetteSize: 0, grainSize: 0 };

export const FILTER_PRESETS: { id: FilterId; name: string; params: Partial<FilterParams> }[] = [
  { id: 'none', name: '原圖', params: {} },
  { id: 'fresh', name: '清新', params: { brightness: 1.06, contrast: 0.98, saturate: 1.12, temperature: -12, fade: 0.05 } },
  { id: 'warm', name: '暖陽', params: { brightness: 1.04, saturate: 1.1, temperature: 30, vignette: 0.15 } },
  { id: 'japan', name: '日系', params: { brightness: 1.1, contrast: 0.88, saturate: 0.85, temperature: -6, fade: 0.16 } },
  { id: 'vintage', name: '復古', params: { sepia: 0.35, contrast: 1.05, saturate: 0.85, fade: 0.12, grain: 0.3, vignette: 0.3 } },
  { id: 'film', name: '膠片', params: { contrast: 1.1, saturate: 0.95, temperature: 10, grain: 0.4, fade: 0.08, vignette: 0.2 } },
  { id: 'mono', name: '黑白', params: { grayscale: 1, contrast: 1.15 } },
  { id: 'punchy', name: '高對比', params: { contrast: 1.25, saturate: 1.2 } },
  { id: 'cool', name: '冷調', params: { temperature: -28, contrast: 1.1, saturate: 0.9 } },
  { id: 'food', name: '美食', params: { saturate: 1.3, temperature: 18, brightness: 1.05, contrast: 1.05 } },
  { id: 'night', name: '夜景', params: { contrast: 1.15, saturate: 1.15, temperature: -16, vignette: 0.3 } },
  { id: 'pastel', name: '粉嫩', params: { brightness: 1.08, saturate: 0.9, tint: 30, fade: 0.12 } },
  { id: 'summer', name: '夏日', params: { saturate: 1.25, brightness: 1.05, hue: -5, temperature: 6 } },
  { id: 'autumn', name: '秋意', params: { sepia: 0.2, temperature: 24, saturate: 1.05 } },
  { id: 'midnight', name: '午夜藍', params: { temperature: -40, contrast: 1.05, saturate: 0.8, vignette: 0.2 } },
  { id: 'noir', name: '黑色電影', params: { grayscale: 0.92, contrast: 1.3, vignette: 0.4, grain: 0.25 } },
  { id: 'teal', name: '藍調', params: { temperature: -35, contrast: 1.12, saturate: 1.15 } },
  { id: 'golden', name: '黃金時刻', params: { temperature: 45, brightness: 1.08, fade: 0.1, vignette: 0.1 } },
  { id: 'sakura', name: '櫻花', params: { tint: 45, brightness: 1.1, saturate: 0.95 } },
  { id: 'matcha', name: '抹茶', params: { hue: -22, saturate: 0.85, temperature: 8, brightness: 1.02 } },
  { id: 'street', name: '街拍', params: { contrast: 1.2, saturate: 0.85, grain: 0.35, vignette: 0.25 } },
  { id: 'cream', name: '奶油', params: { brightness: 1.1, contrast: 0.92, saturate: 0.88, tint: 18, fade: 0.14 } },
  { id: 'cyber', name: '賽博', params: { temperature: -45, saturate: 1.35, contrast: 1.2, hue: 6 } },
  { id: 'forest', name: '森林', params: { hue: -14, saturate: 1.1, contrast: 1.08, temperature: -4 } },
  { id: 'dusk', name: '黃昏', params: { temperature: 38, saturate: 1.15, contrast: 0.95, vignette: 0.2, fade: 0.06 } },
  { id: 'polaroid', name: '拍立得', params: { sepia: 0.18, contrast: 0.9, saturate: 0.8, fade: 0.2, vignette: 0.35, grain: 0.3 } },
  { id: 'arctic', name: '極地', params: { temperature: -55, brightness: 1.05, saturate: 0.75, contrast: 1.05 } },
  { id: 'mocha', name: '摩卡', params: { sepia: 0.25, temperature: 20, contrast: 1.1, saturate: 0.9 } },
  { id: 'neon', name: '霓虹夜', params: { saturate: 1.4, contrast: 1.25, temperature: -20, vignette: 0.3 } },
  { id: 'clear', name: '透徹', params: { contrast: 1.12, saturate: 1.08 } },
  { id: 'cinema', name: '電影感', params: { contrast: 1.18, saturate: 0.9, temperature: -8, vignette: 0.25, fade: 0.05, grain: 0.12 } },
  { id: 'bleach', name: '漂白旁路', params: { contrast: 1.35, saturate: 0.55, brightness: 1.02, grain: 0.2, vignette: 0.2 } },
  { id: 'warmfilm', name: '暖調底片', params: { sepia: 0.12, temperature: 22, contrast: 1.08, saturate: 1.1, grain: 0.35, fade: 0.06, vignette: 0.15 } },
  { id: 'coolfilm', name: '冷調底片', params: { temperature: -20, tint: -12, contrast: 1.06, saturate: 0.95, grain: 0.35, fade: 0.08, vignette: 0.15 } },
  { id: 'softskin', name: '柔膚', params: { brightness: 1.07, contrast: 0.94, saturate: 0.95, temperature: 8, tint: 10, fade: 0.06 } },
  { id: 'logfix', name: 'LOG 還原', params: { contrast: 1.3, saturate: 1.35, brightness: 0.96 } },
  { id: 'duoblue', name: '單色藍調', params: { sepia: 1, hue: 180, contrast: 1.1, saturate: 0.9 } },
  { id: 'duorose', name: '單色玫瑰', params: { sepia: 1, hue: -35, contrast: 1.08, saturate: 0.9 } },
  { id: 'duogreen', name: '單色青綠', params: { sepia: 1, hue: 95, contrast: 1.08, saturate: 0.85 } },
  { id: 'faded', name: '霧灰', params: { contrast: 0.9, saturate: 0.78, fade: 0.25, brightness: 1.03 } },
];

const presetById = new Map(FILTER_PRESETS.map((p) => [p.id, p]));

/** 把預設濾鏡（依強度內插）和手動微調合併成最終參數 */
export function resolveFilter(raw: ClipFilter | undefined): FilterParams | null {
  if (!raw) return null;
  const f = scaleAdjust(raw);
  const preset = { ...NEUTRAL, ...(presetById.get(f.preset)?.params ?? {}) };
  const k = f.intensity;
  const tk = Math.min(1, Math.max(0, (f.texture ?? 100) / 100));
  const second = f.preset2 && f.preset2 !== 'none' ? { ...NEUTRAL, ...(presetById.get(f.preset2)?.params ?? {}) } : null;
  const k2 = Math.min(1, Math.max(0, f.intensity2 ?? 0.5));
  const layer = (src: FilterParams, key: keyof FilterParams, kk: number) => NEUTRAL[key] + (src[key] - NEUTRAL[key]) * (TEXTURE_KEYS.has(key) ? kk * tk : kk);
  const MULT = new Set<keyof FilterParams>(['brightness', 'contrast', 'saturate']);
  const lerp = (key: keyof FilterParams) => {
    const a = layer(preset, key, k);
    if (!second) return a;
    const b = layer(second, key, k2);
    if (MULT.has(key)) return a * b;
    const sum = a + b - NEUTRAL[key];
    return key === 'sepia' || key === 'grayscale' || key === 'vignette' || key === 'grain' || key === 'fade' ? Math.min(1, sum) : sum;
  };
  const p: FilterParams = {
    brightness: lerp('brightness') * (1 + f.brightness / 100) * exposureFactor(f.exposure),
    contrast: lerp('contrast') * (1 + f.contrast / 100),
    saturate: lerp('saturate') * (1 + f.saturation / 100) * (1 + Math.max(-1, Math.min(1, (f.dehaze ?? 0) / 100)) * 0.12),
    sepia: lerp('sepia'),
    grayscale: lerp('grayscale'),
    hue: lerp('hue') + Math.max(-45, Math.min(45, f.hueShift ?? 0)),
    temperature: lerp('temperature') + f.temperature,
    tint: lerp('tint') + tintValue(f.tint),
    fade: Math.min(1, lerp('fade') + Math.max(0, Math.min(100, f.fadeAdj ?? 0)) / 200),
    vignette: Math.min(1, lerp('vignette') + f.vignette / 100),
    grain: Math.min(1, lerp('grain') + f.grain / 100),
    vignetteSize: f.vignetteSize ?? 0,
    grainSize: f.grainSize ?? 0,
  };
  const isNeutral = (Object.keys(NEUTRAL) as (keyof FilterParams)[]).every((key) => Math.abs(p[key] - NEUTRAL[key]) < 0.001);
  return isNeutral ? null : p;
}

/** canvas 的 CSS 濾鏡字串（亮度、對比、飽和、褐色、灰階、色相） */
export function filterCss(p: FilterParams | null) {
  if (!p) return '';
  const parts: string[] = [];
  if (p.brightness !== 1) parts.push(`brightness(${p.brightness.toFixed(3)})`);
  if (p.contrast !== 1) parts.push(`contrast(${p.contrast.toFixed(3)})`);
  if (p.saturate !== 1) parts.push(`saturate(${p.saturate.toFixed(3)})`);
  if (p.sepia) parts.push(`sepia(${p.sepia.toFixed(3)})`);
  if (p.grayscale) parts.push(`grayscale(${p.grayscale.toFixed(3)})`);
  if (p.hue) parts.push(`hue-rotate(${p.hue.toFixed(1)}deg)`);
  return parts.join(' ');
}

let grainTile: HTMLCanvasElement | null = null;
function grain() {
  if (grainTile) return grainTile;
  grainTile = document.createElement('canvas');
  grainTile.width = grainTile.height = 160;
  const g = grainTile.getContext('2d')!;
  const img = g.createImageData(160, 160);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 128 + (Math.random() - 0.5) * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return grainTile;
}

/** CSS 濾鏡做不到的部分：色溫、色調、霧面、暗角、顆粒，以疊加層畫在影像範圍內 */
export function drawFilterOverlays(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, p: FilterParams | null, time = 0) {
  if (!p) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  if (p.temperature) {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = Math.min(1, Math.abs(p.temperature) / 70);
    ctx.fillStyle = p.temperature > 0 ? '#ff9a3c' : '#3c8cff';
    ctx.fillRect(x, y, w, h);
  }
  if (p.tint) {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = Math.min(1, Math.abs(p.tint) / 80);
    ctx.fillStyle = p.tint > 0 ? '#ff6fae' : '#4fd37e';
    ctx.fillRect(x, y, w, h);
  }
  if (p.fade) {
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = Math.min(1, p.fade * 2);
    ctx.fillStyle = 'rgb(70,70,78)';
    ctx.fillRect(x, y, w, h);
  }
  if (p.grain) {
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = p.grain * 0.45;
    const pattern = ctx.createPattern(grain(), 'repeat')!;
    // 每格畫面錯開位置，顆粒才會「動」起來
    const off = Math.floor(time * 24) * 37;
    pattern.setTransform(new DOMMatrix().translate(off % 160, (off * 3) % 160).scale(grainScale(p.grainSize)));
    ctx.fillStyle = pattern;
    ctx.fillRect(x, y, w, h);
  }
  if (p.vignette) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const r = Math.hypot(w, h) / 2;
    const grad = ctx.createRadialGradient(cx, cy, r * vignetteInner(p.vignetteSize), cx, cy, r);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${(p.vignette * 0.75).toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
}

/** 在小畫布上套用濾鏡，給濾鏡選單當縮圖（和實際效果一致） */
export function filterThumbnail(source: CanvasImageSource, sw: number, sh: number, f: ClipFilter, size = 96) {
  const c = document.createElement('canvas');
  const scale = size / Math.max(sw, sh);
  c.width = Math.max(1, Math.round(sw * scale));
  c.height = Math.max(1, Math.round(sh * scale));
  const ctx = c.getContext('2d')!;
  const p = resolveFilter(f);
  ctx.filter = filterCss(p) || 'none';
  ctx.drawImage(source, 0, 0, c.width, c.height);
  ctx.filter = 'none';
  drawFilterOverlays(ctx, 0, 0, c.width, c.height, p);
  return c.toDataURL('image/jpeg', 0.8);
}

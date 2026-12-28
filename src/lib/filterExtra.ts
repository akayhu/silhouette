/** 濾鏡的幾組純計算：曝光、亮部／陰影、色調、暗角範圍與顆粒粗細、選擇性貼上、留色、新片段繼承專案預設濾鏡。只放計算，不碰畫布 */
import type { ClipFilter } from './filters';
import type { ColorCurves, CurvePt } from './colorCurves';
import type { BandId, HslBands } from './colorBands';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 曝光 -100～100 → 亮度倍數（±2 級，每級 2 倍） */
export const exposureFactor = (v: number | undefined) => Math.pow(2, clamp(v ?? 0, -100, 100) / 50);

/** 色調 -50～50（負＝綠、正＝洋紅）→ 疊加層用的值（約 ±75） */
export const tintValue = (v: number | undefined) => clamp(v ?? 0, -50, 50) * 1.5;

/** 暗角內圈半徑（占對角線一半的比例）：預設 0.45，範圍滑桿 -50～50 往內或往外 */
export const vignetteInner = (size: number | undefined) => clamp(0.45 + clamp(size ?? 0, -50, 50) * 0.008, 0.1, 0.85);
/** 顆粒的放大倍數：0～100 → 1～3 倍 */
export const grainScale = (size: number | undefined) => 1 + clamp(size ?? 0, 0, 100) / 50;

// ---------- 亮部／陰影 ----------

const evalCurve = (pts: CurvePt[] | undefined, x: number) => {
  if (!pts || pts.length < 2) return x;
  if (x <= pts[0].x) return pts[0].y;
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i].x) {
      const a = pts[i - 1], b = pts[i];
      return a.y + ((b.y - a.y) * (x - a.x)) / Math.max(1e-6, b.x - a.x);
    }
  }
  return pts[pts.length - 1].y;
};
const bump = (x: number, center: number, width: number) => Math.exp(-(((x - center) / width) ** 2));
const AMP = 0.16;
const XS = [0, 0.12, 0.25, 0.4, 0.5, 0.6, 0.75, 0.88, 1];

/**
 * 把亮部、陰影滑桿（-100～100）疊進亮度曲線：陰影＋提亮暗部、亮部－壓回過曝。
 * 沒有調整就原樣回傳 curves；兩端（純黑、純白）固定不動。
 */
export function withTonal(curves: ColorCurves | undefined, highlights: number | undefined, shadows: number | undefined, extra?: { blackPoint?: number; whitePoint?: number; dehaze?: number }): ColorCurves | undefined {
  const h = clamp(highlights ?? 0, -100, 100) / 100;
  const s = clamp(shadows ?? 0, -100, 100) / 100;
  const bp = clamp(extra?.blackPoint ?? 0, -100, 100) / 100;
  const wp = clamp(extra?.whitePoint ?? 0, -100, 100) / 100;
  const dz = clamp(extra?.dehaze ?? 0, -100, 100) / 100;
  if (!h && !s && !bp && !wp && !dz) return curves;
  const ends = !!(bp || wp);
  // 黑點／白點需要多一點靠近兩端的取樣點；曲線最多 10 個點
  const xs = ends ? [0, 0.05, 0.14, 0.28, 0.42, 0.56, 0.7, 0.84, 0.94, 1] : XS;
  // 黑點：正＝更多暗部壓成純黑；負＝黑色抬灰。白點：正＝更多亮部拉成純白；負＝白色壓灰
  const lowIn = Math.max(0, bp) * 0.2, lowOut = Math.max(0, -bp) * 0.15;
  const highIn = 1 - Math.max(0, wp) * 0.2, highOut = 1 - Math.max(0, -wp) * 0.15;
  const pts: CurvePt[] = xs.map((x) => {
    const base = evalCurve(curves?.master, x);
    const d = AMP * (h * bump(x, 0.78, 0.2) + s * bump(x, 0.22, 0.2)) + dz * (-0.08 * bump(x, 0.25, 0.22) + 0.04 * bump(x, 0.8, 0.2));
    let y = clamp(base + d, 0, 1);
    if (ends) y = lowOut + clamp((y - lowIn) / Math.max(0.05, highIn - lowIn), 0, 1) * (highOut - lowOut);
    return { x, y: !ends && (x === 0 || x === 1) ? x : clamp(y, 0, 1) };
  });
  return { ...curves, master: pts };
}

// ---------- 判斷與貼上 ----------

/** 這個濾鏡有沒有任何調整（拿來決定「套用到全部」要不要先確認） */
export function hasLook(f: ClipFilter | undefined): boolean {
  if (!f) return false;
  if (f.preset !== 'none' || f.lut || f.curves || f.hsl || f.wheels || f.sharpen) return true;
  if (f.adjustScale !== undefined && f.adjustScale !== 100) return true;
  if (f.adjustKf || f.local) return true;
  return (['brightness', 'contrast', 'saturation', 'temperature', 'vignette', 'grain', 'tint', 'exposure', 'highlights', 'shadows', 'vignetteSize', 'grainSize', 'hueShift', 'fadeAdj', 'blackPoint', 'whitePoint', 'dehaze', 'vibrance', 'clarity'] as const).some((k) => !!f[k]);
}

export type LookPart = 'preset' | 'adjust' | 'curves' | 'hsl' | 'wheels' | 'lut';
export const LOOK_PARTS: { id: LookPart; label: string }[] = [
  { id: 'preset', label: '預設濾鏡與強度' },
  { id: 'adjust', label: '微調（亮度、色溫、暗角…）' },
  { id: 'curves', label: '色彩曲線' },
  { id: 'hsl', label: '選色' },
  { id: 'wheels', label: '三向色輪' },
  { id: 'lut', label: '調色檔（.cube）' },
];
const ADJUST_KEYS = ['brightness', 'contrast', 'saturation', 'temperature', 'vignette', 'grain', 'sharpen', 'tint', 'exposure', 'highlights', 'shadows', 'vignetteSize', 'grainSize', 'hueShift', 'fadeAdj', 'blackPoint', 'whitePoint', 'dehaze', 'vibrance', 'clarity'] as const;

/** 只把選到的幾項從 src 貼進 dst，沒選的維持 dst 原樣；src 沒有的項目會把 dst 那項清掉（貼「沒有曲線」就是清掉曲線） */
export function pickLook(src: ClipFilter, dst: ClipFilter | undefined, parts: Set<LookPart>): ClipFilter {
  const out: ClipFilter = { ...(dst ?? { preset: 'none', intensity: 1, brightness: 0, contrast: 0, saturation: 0, temperature: 0, vignette: 0, grain: 0 }) };
  if (parts.has('preset')) {
    out.preset = src.preset;
    out.intensity = src.intensity;
    for (const k of ['texture', 'preset2', 'intensity2'] as const) {
      if (src[k] !== undefined) (out as unknown as Record<string, unknown>)[k] = src[k];
      else delete out[k];
    }
    if (src.intensityEnv) out.intensityEnv = src.intensityEnv;
    else delete out.intensityEnv;
  }
  if (parts.has('adjust')) {
    for (const k of ADJUST_KEYS) {
      if (src[k] !== undefined) (out as unknown as Record<string, unknown>)[k] = src[k];
      else if (!['brightness', 'contrast', 'saturation', 'temperature', 'vignette', 'grain'].includes(k)) delete (out as unknown as Record<string, unknown>)[k];
    }
  }
  if (parts.has('adjust')) {
    for (const k of ['adjustScale', 'scaleLook', 'adjustKf', 'local'] as const) {
      if (src[k] !== undefined) (out as unknown as Record<string, unknown>)[k] = structuredClone(src[k]);
      else delete out[k];
    }
  }
  for (const k of ['curves', 'hsl', 'wheels'] as const) {
    if (!parts.has(k)) continue;
    if (src[k]) (out as unknown as Record<string, unknown>)[k] = structuredClone(src[k]);
    else delete out[k];
  }
  if (parts.has('curves')) { if (src.curveScale !== undefined) out.curveScale = src.curveScale; else delete out.curveScale; }
  if (parts.has('hsl')) { if (src.hslScale !== undefined) out.hslScale = src.hslScale; else delete out.hslScale; }
  if (parts.has('lut')) {
    if (src.lut) { out.lut = src.lut; out.lutAmount = src.lutAmount; }
    else { delete out.lut; delete out.lutAmount; }
  }
  return out;
}

// ---------- 留色 ----------

/** 只留一種顏色：其餘色帶飽和度壓到 -100；被留的色帶飽和度回到 0（保留其他調整）。band 是 null 就取消留色 */
export function keepColor(band: BandId | null, all: BandId[], hsl: HslBands | undefined): HslBands | undefined {
  const next: HslBands = { ...hsl };
  for (const id of all) {
    const cur = next[id] ?? { h: 0, s: 0, l: 0 };
    const s = band !== null && id !== band ? -100 : 0;
    if (cur.h || cur.l || s) next[id] = { ...cur, s };
    else delete next[id];
  }
  return Object.keys(next).length ? next : undefined;
}
/** 目前是不是留色狀態：回傳被留的色帶，否則 null */
export function keptColor(all: BandId[], hsl: HslBands | undefined): BandId | null {
  if (!hsl) return null;
  const free = all.filter((id) => (hsl[id]?.s ?? 0) > -100);
  return free.length === 1 && all.length > 1 ? free[0] : null;
}

// ---------- 專案預設濾鏡 ----------

interface WithFilter { id: string; mediaId: string; filter?: ClipFilter }
/** 新加入、而且是之前專案沒用過的素材，自動套上專案預設濾鏡（已經自己有濾鏡的不動） */
export function inheritFilter<T extends WithFilter>(prev: T[], next: T[], def: ClipFilter | undefined): T[] {
  if (!def || prev === next) return next;
  const seen = new Set(prev.map((c) => c.id));
  const media = new Set(prev.map((c) => c.mediaId));
  let changed = false;
  const out = next.map((c) => {
    if (seen.has(c.id) || c.filter || media.has(c.mediaId)) return c;
    changed = true;
    return { ...c, filter: structuredClone(def) };
  });
  return changed ? out : next;
}

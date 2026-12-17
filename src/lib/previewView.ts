/** 預覽檢視用的純函式：安全區、背景、音量表、逐格、截圖檔名、記住偏好 */

// ---------- 平台安全區 ----------
export type PlatformId = 'generic' | 'tiktok' | 'reels' | 'shorts';
export interface ZoneRect { x: number; y: number; w: number; h: number; label: string }

/** 各平台介面會蓋住畫面的區域（佔畫面的比例）。這是大約的值，平台改版就會變；只適用 9:16 */
const ZONES: Record<Exclude<PlatformId, 'generic'>, ZoneRect[]> = {
  tiktok: [
    { x: 0, y: 0, w: 1, h: 0.09, label: '頂部頻道列' },
    { x: 0, y: 0.78, w: 1, h: 0.22, label: '標題與音樂' },
    { x: 0.84, y: 0.48, w: 0.16, h: 0.3, label: '右側按鈕' },
  ],
  reels: [
    { x: 0, y: 0, w: 1, h: 0.08, label: '頂部' },
    { x: 0, y: 0.83, w: 1, h: 0.17, label: '說明與音樂' },
    { x: 0.86, y: 0.5, w: 0.14, h: 0.3, label: '右側按鈕' },
  ],
  shorts: [
    { x: 0, y: 0, w: 1, h: 0.08, label: '頂部' },
    { x: 0, y: 0.8, w: 1, h: 0.2, label: '標題與頻道' },
    { x: 0.85, y: 0.45, w: 0.15, h: 0.35, label: '右側按鈕' },
  ],
};

export const PLATFORMS: { id: PlatformId; label: string }[] = [
  { id: 'generic', label: '通用安全框' },
  { id: 'tiktok', label: '抖音／TikTok' },
  { id: 'reels', label: 'Instagram Reels' },
  { id: 'shorts', label: 'YouTube Shorts' },
];

export const validPlatform = (v: unknown): PlatformId => (PLATFORMS.some((p) => p.id === v) ? (v as PlatformId) : 'generic');

/** 要畫的遮蓋區；不是直式或選通用時沒有 */
export function zoneRects(platform: PlatformId, aspect: string): ZoneRect[] {
  if (platform === 'generic' || aspect !== '9:16') return [];
  return ZONES[platform];
}

/** 一段文字（字幕框）會不會被平台介面蓋到：y 是字幕中心（0–1），h 是高度比例 */
export function overlapsZone(rects: ZoneRect[], cx: number, cy: number, w: number, h: number): ZoneRect | null {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  return rects.find((r) => x0 < r.x + r.w && x1 > r.x && y0 < r.y + r.h && y1 > r.y) ?? null;
}

// ---------- 預覽背景 ----------
export type BgId = 'default' | 'black' | 'white' | 'gray';
export const BACKGROUNDS: { id: BgId; label: string; color?: string }[] = [
  { id: 'default', label: '預設' },
  { id: 'black', label: '黑', color: '#000' },
  { id: 'white', label: '白', color: '#fff' },
  { id: 'gray', label: '灰', color: '#808080' },
];
export const validBg = (v: unknown): BgId => (BACKGROUNDS.some((b) => b.id === v) ? (v as BgId) : 'default');
export const bgColor = (id: BgId) => BACKGROUNDS.find((b) => b.id === id)?.color;

// ---------- 音量表 ----------
export const METER_FLOOR_DB = -60;
/** 線性峰值轉 dB（0 以下的當作靜音） */
export const peakToDb = (peak: number) => (peak <= 1e-6 ? -Infinity : 20 * Math.log10(peak));
/** dB 轉成條的長度（0–1）：-60 dB 以下是 0，0 dB 是 1 */
export const meterFill = (db: number) => (Number.isFinite(db) ? Math.min(1, Math.max(0, (db - METER_FLOOR_DB) / -METER_FLOOR_DB)) : 0);
/** 峰值幾乎頂到 0 dB 就算爆音風險 */
export const isClipping = (peak: number) => peak >= 0.99;
/** 峰值保持：新值比較大就更新，否則慢慢掉（每秒掉的線性量） */
export function holdPeak(prev: number, now: number, dt: number, decayPerSec = 0.6): number {
  return Math.max(now, prev - decayPerSec * dt, 0);
}

// ---------- 逐格 ----------
/** 往前／往後一格，貼齊格線並夾在影片長度內 */
export function stepFrame(time: number, dir: -1 | 1, fps: number, duration: number): number {
  const f = Math.round(time * fps) + dir;
  return Math.min(duration, Math.max(0, f / fps));
}

// ---------- 截圖 ----------
export function screenshotName(project: string, time: number): string {
  const clean = project.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '') || '預覽';
  const m = Math.floor(time / 60);
  const s = time - m * 60;
  return `${clean}-${String(m).padStart(2, '0')}m${s.toFixed(2).padStart(5, '0')}s.png`;
}

// ---------- 記住偏好 ----------
export interface PreviewPrefs { platform: PlatformId; bg: BgId; meter: boolean }
export const PREVIEW_PREFS_KEY = 'pianke:preview-view';
export const DEFAULT_PREVIEW_PREFS: PreviewPrefs = { platform: 'generic', bg: 'default', meter: false };
export function parsePreviewPrefs(raw: string | null): PreviewPrefs {
  if (!raw) return DEFAULT_PREVIEW_PREFS;
  try {
    const v = JSON.parse(raw) as Partial<PreviewPrefs>;
    return { platform: validPlatform(v.platform), bg: validBg(v.bg), meter: v.meter === true };
  } catch {
    return DEFAULT_PREVIEW_PREFS;
  }
}

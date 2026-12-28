/** 濾鏡與調色的輔助：分類搜尋、我的濾鏡、白平衡、曝光檢查、膚色判斷、匯出 .cube。純資料運算 */
import type { ClipFilter } from './filters';
import type { ColorCurves, CurvePt } from './colorCurves';

export const FILTER_CATEGORIES: { id: string; label: string; presets: string[] }[] = [
  { id: 'portrait', label: '人像', presets: ['fresh', 'japan', 'pastel', 'sakura', 'cream', 'clear', 'warm', 'softskin'] },
  { id: 'food', label: '美食', presets: ['food', 'warm', 'golden', 'mocha', 'clear'] },
  { id: 'scenery', label: '風景', presets: ['summer', 'forest', 'autumn', 'dusk', 'golden', 'arctic', 'teal', 'matcha', 'cool'] },
  { id: 'night', label: '夜景', presets: ['night', 'midnight', 'cyber', 'neon', 'teal'] },
  { id: 'retro', label: '復古', presets: ['vintage', 'film', 'polaroid', 'noir', 'mono', 'street', 'mocha', 'warmfilm', 'coolfilm', 'faded'] },
  { id: 'cinema', label: '電影', presets: ['cinema', 'bleach', 'logfix', 'teal', 'noir', 'warmfilm', 'coolfilm'] },
  { id: 'duotone', label: '單色調', presets: ['duoblue', 'duorose', 'duogreen', 'mono', 'noir'] },
  { id: 'mono', label: '黑白', presets: ['mono', 'noir'] },
];

export function filterList<T extends { id: string; name: string }>(list: T[], query: string, category: string): T[] {
  const q = query.trim().toLowerCase();
  if (q) return list.filter((p) => p.name.toLowerCase().includes(q) || p.id.includes(q));
  const found = FILTER_CATEGORIES.find((c) => c.id === category);
  return found ? list.filter((p) => p.id === 'none' || found.presets.includes(p.id)) : list;
}

// ---------- 我的濾鏡 ----------
export interface Look {
  id: string;
  name: string;
  /** 資料夾名稱；沒有 = 未分類 */
  folder?: string;
  filter: ClipFilter;
}

/** 存起來的是顏色設定；隨時間變化的強度曲線綁在原本的素材上，不一起存 */
export function makeLook(id: string, name: string, filter: ClipFilter): Look {
  const { intensityEnv: _env, ...rest } = filter;
  return { id, name: name.trim().slice(0, 20) || '我的濾鏡', filter: structuredClone(rest) };
}

export function parseLooks(raw: string | null): Look[] {
  try {
    const list = JSON.parse(raw ?? '[]') as Look[];
    if (!Array.isArray(list)) return [];
    const nums = ['intensity', 'brightness', 'contrast', 'saturation', 'temperature', 'vignette', 'grain'] as const;
    return list.filter((l) => l && typeof l.id === 'string' && typeof l.name === 'string' && typeof l.filter?.preset === 'string' && nums.every((k) => Number.isFinite(l.filter[k]))).slice(0, 40).map((l) => (typeof l.folder === 'string' && l.folder.trim() ? { ...l, folder: l.folder.trim().slice(0, 12) } : { id: l.id, name: l.name, filter: l.filter }));
  } catch {
    return [];
  }
}

// ---------- 白平衡 ----------
/** 點到的顏色應該是灰白色：讓紅、綠、藍三條曲線把它拉成同樣的亮度。太暗或爆掉的點回傳 null */
export function whiteBalance(rgb: [number, number, number], curves?: ColorCurves): ColorCurves | null {
  const [r, g, b] = rgb.map((v) => v / 255);
  if (Math.max(r, g, b) > 0.99 || Math.min(r, g, b) < 0.08) return null;
  const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const curve = (from: number): CurvePt[] => [
    { x: 0, y: 0 },
    { x: Math.round(from * 1000) / 1000, y: Math.round(gray * 1000) / 1000 },
    { x: 1, y: 1 },
  ];
  return { ...curves, r: curve(r), g: curve(g), b: curve(b) };
}

// ---------- 曝光與偏色 ----------
export type ColorIssue = 'dark' | 'bright' | 'cast';
export const ISSUE_LABELS: Record<ColorIssue, string> = { dark: '太暗', bright: '過亮', cast: '偏色' };

interface Hist {
  r: ArrayLike<number>;
  g: ArrayLike<number>;
  b: ArrayLike<number>;
  l: ArrayLike<number>;
}

const meanOf = (h: ArrayLike<number>) => {
  let n = 0, sum = 0;
  for (let i = 0; i < h.length; i++) {
    n += h[i];
    sum += h[i] * (i / (h.length - 1));
  }
  return n ? sum / n : 0;
};

export function colorIssues(h: Hist): ColorIssue[] {
  const total = Array.from(h.l).reduce((a, b) => a + b, 0);
  if (!total) return [];
  const light = meanOf(h.l);
  const blown = Array.from(h.l).slice(Math.floor(h.l.length * 0.97)).reduce((a, b) => a + b, 0) / total;
  const out: ColorIssue[] = [];
  if (light < 0.24) out.push('dark');
  else if (light > 0.76 || blown > 0.15) out.push('bright');
  const means = [meanOf(h.r), meanOf(h.g), meanOf(h.b)];
  if (Math.max(...means) - Math.min(...means) > 0.13) out.push('cast');
  return out;
}

// ---------- 膚色 ----------
/** 這個顏色像不像皮膚，0～1（用色度判斷，跟明暗關係小；邊界漸層避免鋸齒） */
export function skinWeight(r: number, g: number, b: number): number {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  const d = Math.hypot((cb - 105) / 22, (cr - 154) / 19);
  const w = Math.min(1, Math.max(0, (1.35 - d) / 0.55));
  return y < 40 ? w * Math.max(0, (y - 20) / 20) : w;
}

// ---------- 匯出 .cube ----------
/** 每一格輸入顏色排成一張圖（寬 n×n、高 n），拿去走一次調色流程就能得到對照表 */
export function identityPixels(n: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(n * n * n * 4);
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        const at = (g * n * n + b * n + r) * 4;
        data[at] = Math.round((r * 255) / (n - 1));
        data[at + 1] = Math.round((g * 255) / (n - 1));
        data[at + 2] = Math.round((b * 255) / (n - 1));
        data[at + 3] = 255;
      }
  return data;
}

/** 調過色的同一張圖轉成 .cube 文字（紅色變化最快） */
export function cubeText(pixels: ArrayLike<number>, n: number, title: string): string {
  const lines = [`TITLE "${title.replace(/["\n\r]/g, '')}"`, `LUT_3D_SIZE ${n}`];
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        const at = (g * n * n + b * n + r) * 4;
        lines.push([0, 1, 2].map((k) => (pixels[at + k] / 255).toFixed(6)).join(' '));
      }
  return lines.join('\n') + '\n';
}

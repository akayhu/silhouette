import { create } from 'zustand';

/**
 * 預覽解析度：電腦比較慢、素材很大時，把預覽畫布縮小（算圖的畫素變少），拖曳和播放會更順。
 * 只影響編輯時的預覽，匯出一律用匯出視窗選的解析度。記在這台瀏覽器。
 */
export const PREVIEW_SIDES = [
  { side: 540, label: '高', hint: '最清楚（預設）' },
  { side: 360, label: '中', hint: '畫面較小，比較順' },
  { side: 270, label: '低', hint: '最順，適合比較慢的電腦' },
] as const;

const KEY = 'pianke:preview-side';
export const DEFAULT_SIDE = 540;

/** 讀到不認得的值就用預設 */
export const validSide = (v: unknown): number => (PREVIEW_SIDES.some((p) => p.side === v) ? (v as number) : DEFAULT_SIDE);

/** 下一個畫質（高→中→低→高） */
export const nextSide = (side: number): number => {
  const i = PREVIEW_SIDES.findIndex((p) => p.side === side);
  return PREVIEW_SIDES[(i + 1) % PREVIEW_SIDES.length].side;
};

function load(): number {
  try {
    return validSide(Number(localStorage.getItem(KEY)));
  } catch {
    return DEFAULT_SIDE;
  }
}

export const usePreviewQuality = create<{ side: number; set: (side: number) => void }>((set) => ({
  side: load(),
  set: (side) => {
    const next = validSide(side);
    try {
      localStorage.setItem(KEY, String(next));
    } catch {
      /* 存不了就只在這次有效 */
    }
    set({ side: next });
  },
}));

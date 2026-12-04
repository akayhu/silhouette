/**
 * 字幕安全區：各平台在畫面上下、右側會蓋上標題、按鈕、進度條，字幕放在那裡會被擋住。
 * 比例是估計值（各平台會改版），給的是「保守安全」的範圍，不是官方數字。
 */
export interface SafeZone { top: number; bottom: number; left: number; right: number }
export const SAFE_ZONES: Record<string, { label: string; zone: SafeZone }> = {
  tiktok: { label: '抖音／TikTok', zone: { top: 0.12, bottom: 0.22, left: 0.05, right: 0.15 } },
  reels: { label: 'Instagram Reels', zone: { top: 0.1, bottom: 0.2, left: 0.05, right: 0.14 } },
  shorts: { label: 'YouTube Shorts', zone: { top: 0.1, bottom: 0.18, left: 0.05, right: 0.14 } },
  xhs: { label: '小紅書', zone: { top: 0.1, bottom: 0.2, left: 0.05, right: 0.1 } },
  youtube: { label: 'YouTube 長片', zone: { top: 0.05, bottom: 0.1, left: 0.05, right: 0.05 } },
};

export interface SafeCap { id: string; text: string; role?: string; style: { size: number; y: number; x?: number; lineHeight?: number } }

/** 估計字幕占的高度（畫布高度的比例）。size 以短邊 1080 為基準 */
export function captionHeightRatio(c: SafeCap, W: number, H: number): number {
  const px = c.style.size * (Math.min(W, H) / 1080);
  const perLine = Math.max(4, Math.floor((W * 0.9) / px));
  const lines = c.text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil([...l].length / perLine)), 0);
  return (lines * px * (c.style.lineHeight ?? 1.28) + px * 0.44) / H;
}

export interface SafeIssue { id: string; side: 'top' | 'bottom' | 'right'; fixY: number }

/** 找出會被擋住的字幕，並算出移進安全區的 y（0–1，字幕中心） */
export function checkSafeZone(captions: SafeCap[], zone: SafeZone, W: number, H: number): SafeIssue[] {
  const out: SafeIssue[] = [];
  for (const c of captions) {
    if (c.role) continue;
    const h = captionHeightRatio(c, W, H);
    const top = c.style.y - h / 2;
    const bottom = c.style.y + h / 2;
    const minY = zone.top + h / 2;
    const maxY = 1 - zone.bottom - h / 2;
    const fix = Math.min(Math.max(c.style.y, minY), Math.max(minY, maxY));
    if (top < zone.top - 1e-3) out.push({ id: c.id, side: 'top', fixY: fix });
    else if (bottom > 1 - zone.bottom + 1e-3) out.push({ id: c.id, side: 'bottom', fixY: fix });
    else if ((c.style.x ?? 0.5) > 1 - zone.right - 0.1) out.push({ id: c.id, side: 'right', fixY: c.style.y });
  }
  return out;
}

export function moveToSafe<T extends SafeCap>(captions: T[], issues: SafeIssue[]): { captions: T[]; moved: number } {
  const by = new Map(issues.map((i) => [i.id, i]));
  let moved = 0;
  const next = captions.map((c) => {
    const i = by.get(c.id);
    if (!i) return c;
    const style = { ...c.style, y: Math.round(i.fixY * 1000) / 1000, ...(i.side === 'right' ? { x: 0.5 } : {}) };
    moved++;
    return { ...c, style };
  });
  return { captions: next, moved };
}

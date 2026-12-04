/** 平台預設：常見的建議長度、比例與剪法。長度是業界常見的建議，各平台的實際上限會調整，以平台公告為準 */
import type { PaceStyle } from './autoPlan.ts';

export interface Platform {
  id: string;
  label: string;
  aspect: '9:16' | '16:9' | '1:1';
  /** 建議的長度（秒）；null 不限 */
  target: number | null;
  /** 超過就提醒偏長（秒） */
  soft: number | null;
  style: PaceStyle;
  hook: boolean;
}

export const PLATFORMS: Platform[] = [
  { id: 'tiktok', label: '抖音／TikTok', aspect: '9:16', target: 45, soft: 60, style: 'fast', hook: true },
  { id: 'reels', label: 'Instagram Reels', aspect: '9:16', target: 45, soft: 90, style: 'fast', hook: true },
  { id: 'shorts', label: 'YouTube Shorts', aspect: '9:16', target: 50, soft: 60, style: 'product', hook: true },
  { id: 'xhs', label: '小紅書', aspect: '9:16', target: 60, soft: 90, style: 'vlog', hook: false },
  { id: 'youtube', label: 'YouTube 長片', aspect: '16:9', target: null, soft: null, style: 'calm', hook: false },
];

export const platformOf = (id: string | null | undefined) => PLATFORMS.find((p) => p.id === id);

/** 長度或比例不太適合這個平台時的提醒；沒問題回傳空陣列 */
export function platformWarnings(p: Platform, duration: number, aspect: string): string[] {
  const out: string[] = [];
  if (p.soft !== null && duration > p.soft) out.push(`目前 ${Math.round(duration)} 秒，${p.label} 建議 ${p.soft} 秒內，偏長容易被滑掉`);
  if (aspect !== p.aspect) out.push(`${p.label} 常用 ${p.aspect}，目前是 ${aspect}`);
  return out;
}

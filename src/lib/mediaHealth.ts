/** 素材體檢：匯入後標出常見會造成麻煩的狀況（純判斷；讀檔在 mediaProbe.ts） */
export interface Health {
  /** 影片有沒有音軌；讀不出來就不填 */
  audio?: boolean;
  /** 是不是可變幀率（VFR） */
  vfr?: boolean;
  fps?: number;
}
export interface HealthFlag { id: 'lowres' | 'orientation' | 'noaudio' | 'vfr'; label: string; hint: string }

export function healthFlags(m: { kind: 'video' | 'image' | 'audio'; width?: number; height?: number; health?: Health }, aspect: string): HealthFlag[] {
  const flags: HealthFlag[] = [];
  const { width: w, height: h, health } = m;
  if (m.kind !== 'audio' && w && h) {
    if (Math.min(w, h) < 480) flags.push({ id: 'lowres', label: '解析度偏低', hint: `${w}×${h}，放大到 1080 會變糊` });
    if (aspect === '9:16' && w > h * 1.2) flags.push({ id: 'orientation', label: '橫式素材', hint: '放進直式專案會被裁切或留黑邊，可用「填滿」或調整位置' });
    else if (aspect === '16:9' && h > w * 1.2) flags.push({ id: 'orientation', label: '直式素材', hint: '放進橫式專案左右會留黑邊，可用「填滿」或加背景' });
  }
  if (m.kind === 'video' && health?.audio === false) flags.push({ id: 'noaudio', label: '沒有聲音', hint: '這支影片沒有音軌' });
  if (m.kind === 'video' && health?.vfr) flags.push({ id: 'vfr', label: '可變幀率', hint: '手機錄影常見；剪輯時可能聲畫慢慢錯開，建議先轉成固定 30 fps' });
  return flags;
}

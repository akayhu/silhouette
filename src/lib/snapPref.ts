/** 時間軸吸附開關：存在這台裝置，預設開 */
const KEY = 'silhouette.snap';
const listeners = new Set<() => void>();
let on: boolean | null = null;

export function getSnapOn(): boolean {
  if (on === null) {
    try {
      on = localStorage.getItem(KEY) !== 'off';
    } catch {
      on = true;
    }
  }
  return on;
}

export function setSnapOn(v: boolean) {
  on = v;
  try {
    localStorage.setItem(KEY, v ? 'on' : 'off');
  } catch {
    /* 無痕模式存不了就只在這次有效 */
  }
  listeners.forEach((l) => l());
}

export function subscribeSnap(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

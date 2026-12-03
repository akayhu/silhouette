/**
 * 時間的顯示格式：秒（00:12.50）或時間碼（00:00:12:15，時:分:秒:格）。
 * 只改顯示，不影響資料；記在這台瀏覽器。
 */
export type TimeMode = 'seconds' | 'timecode';

export const TIMECODE_FPS = 30;
const KEY = 'pianke:time-mode';

let mode: TimeMode = (() => {
  try {
    return localStorage.getItem(KEY) === 'timecode' ? 'timecode' : 'seconds';
  } catch {
    return 'seconds';
  }
})();
const listeners = new Set<() => void>();

export const getTimeMode = () => mode;
export function setTimeMode(next: TimeMode) {
  if (next === mode) return;
  mode = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* 存不了就只在這次有效 */
  }
  listeners.forEach((fn) => fn());
}
export const subscribeTimeMode = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));

/** 時間碼：00:00:12:15。格數用四捨五入前先取整數秒，避免 59.99 秒進位成 60 格 */
export function timecode(sec: number, fps = TIMECODE_FPS): string {
  const total = Math.max(0, Math.round(sec * fps));
  const frames = total % fps;
  const s = Math.floor(total / fps);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}:${p(frames)}`;
}

export function formatTime(sec: number, withFrames = false) {
  // 精確顯示（含小數）時，使用者可以改成時間碼；只到秒的顯示（時間尺、長度）維持不變
  if (withFrames && getTimeMode() === 'timecode') return timecode(sec);
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  const whole = Math.floor(rest);
  const base = `${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}`;
  if (!withFrames) return base;
  return `${base}.${String(Math.floor((rest - whole) * 100)).padStart(2, '0')}`;
}

export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('zh-TW', { year: 'numeric', month: 'long', day: 'numeric' });
}

export function relativeTime(iso: string) {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return '剛剛';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分鐘前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小時前`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} 天前`;
  return formatDate(iso);
}

export const uid = () => Math.random().toString(36).slice(2, 10);

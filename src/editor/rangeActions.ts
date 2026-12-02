import { MIN_RANGE, normalizeRange, removeRange } from '../lib/range';
import { ensureUnlocked } from './locks';
import { useEditor } from './store';

type Toast = (text: string, tone?: 'info' | 'success' | 'error') => void;

/** 把播放頭設成入點：已有出點就保留，沒有就一路到影片結尾 */
export function setIn() {
  const { time, data, range, setRange } = useEditor.getState();
  const end = range && range.end > time + MIN_RANGE ? range.end : data.duration;
  setRange(normalizeRange(time, end, data.duration));
}

/** 把播放頭設成出點：已有入點就保留，沒有就從影片開頭算起 */
export function setOut() {
  const { time, data, range, setRange } = useEditor.getState();
  const start = range && range.start < time - MIN_RANGE ? range.start : 0;
  setRange(normalizeRange(start, time, data.duration));
}

export const clearRange = () => useEditor.getState().setRange(null);

/** 剪掉入點到出點之間的這一段（後面的內容往前補，可復原） */
export function deleteRange(toast: Toast) {
  const { data, range, commit, setRange } = useEditor.getState();
  if (!range) return;
  if (!ensureUnlocked('main')) return;
  commit((d) => removeRange(d, range));
  setRange(null);
  toast(`已剪掉 ${(range.end - range.start).toFixed(1)} 秒，可以按復原回來`, 'success');
  void data;
}

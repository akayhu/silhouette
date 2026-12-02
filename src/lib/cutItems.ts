/** 智能口播的剪除清單：每一段停頓／口誤都能勾選、試聽剪掉之後的接縫 */

export interface CutItem {
  id: string;
  /** 時間軸上的起訖（秒） */
  start: number;
  end: number;
  kind: 'silence' | 'filler';
}

type Span = { start: number; end: number };

/** 這些範圍實際會被剪掉幾秒（重疊的只算一次） */
export function mergedSeconds(items: Span[]): number {
  let total = 0;
  let cur: Span | null = null;
  for (const s of [...items].sort((a, b) => a.start - b.start)) {
    if (cur && s.start <= cur.end) cur = { start: cur.start, end: Math.max(cur.end, s.end) };
    else {
      if (cur) total += cur.end - cur.start;
      cur = { ...s };
    }
  }
  return total + (cur ? cur.end - cur.start : 0);
}

/**
 * 試聽剪掉之後的接縫：播「剪掉之前的 context 秒」再接「剪掉之後的 context 秒」，中間的停頓直接跳過。
 * 靠近片頭／片尾時前後段會縮短；沒有長度的段落不回傳。
 */
export function seamPreview(item: Span, total: number, context = 0.8): [number, number][] {
  const before: [number, number] = [Math.max(0, item.start - context), item.start];
  const after: [number, number] = [item.end, Math.min(total, item.end + context)];
  return [before, after].filter(([a, b]) => b - a > 0.05);
}

/** 勾選的項目依時間排序（套用剪輯和計算秒數用） */
export const checkedSpans = (items: CutItem[], checked: Set<string>): [number, number][] =>
  items
    .filter((i) => checked.has(i.id))
    .sort((a, b) => a.start - b.start)
    .map((i) => [i.start, i.end]);

/**
 * 逐字比對找重講：同一句話講到一半重來時，字幕常在不同位置換行，整句比對認不出來。
 * 這裡把逐字時間接成一串字，找「一段話在短時間內又從頭講一次」，建議剪掉前面那次。
 * 只列出來讓使用者確認，不自動剪（排比句、刻意重複也會長得像重講）。
 */

export interface RepeatSegment {
  words?: { start: number; end: number; text: string }[];
}

export interface Repeat {
  start: number;
  end: number;
  /** 建議剪掉的字 */
  text: string;
}

/** 緊接著重複（口吃式的「我覺得我覺得」）只要幾個字 */
const MIN_ADJACENT = 3;
/** 中間隔了別的話，要重複比較長才算 */
const MIN_APART = 6;
/** 重講通常很快就開始 */
const MAX_SECONDS = 15;
/** 中間停這麼久，多半是前面那次已經講完、在等回應，之後再提起不算重講 */
const MAX_PAUSE = 3;
/** 連續的重講併成一段的上限；太長的一段使用者難以判斷，分開列 */
const MAX_MERGED = 8;

const NOISE = /[\s，。！？、；：,.!?;:…~～「」『』（）()\-]/;

interface Char {
  c: string;
  start: number;
  end: number;
}

function findIn(chars: Char[]): Repeat[] {
  const out: Repeat[] = [];
  let i = 0;
  while (i < chars.length) {
    let found = 0;
    for (let j = i + 1; j < chars.length && chars[j].start - chars[i].start <= MAX_SECONDS; j++) {
      if (chars[j].start - chars[j - 1].end > MAX_PAUSE) break;
      let n = 0;
      while (j + n < chars.length && chars[i + n].c === chars[j + n].c) n++;
      const adjacent = j - i <= n + 1;
      // 「哈哈哈哈」「對對對對」這種同一個字連發不是重講
      if (n >= (adjacent ? MIN_ADJACENT : MIN_APART) && new Set(chars.slice(i, i + n).map((x) => x.c)).size > 1) {
        found = j;
        break;
      }
    }
    if (!found) {
      i++;
      continue;
    }
    const last = out[out.length - 1];
    const piece = { start: chars[i].start, end: chars[found].start, text: chars.slice(i, found).map((x) => x.c).join('') };
    if (last && piece.start - last.end < 0.3 && piece.end - last.start <= MAX_MERGED) {
      last.end = piece.end;
      last.text += piece.text;
    } else out.push(piece);
    i = found;
  }
  return out.filter((r) => r.end > r.start);
}

export function findRepeats(segments: RepeatSegment[]): Repeat[] {
  const out: Repeat[] = [];
  let chars: Char[] = [];
  const flush = () => {
    out.push(...findIn(chars));
    chars = [];
  };
  for (const seg of segments) {
    // 沒有逐字時間的句子沒辦法剪在中間，當作分隔
    if (!seg.words?.length) {
      flush();
      continue;
    }
    for (const w of seg.words) {
      const letters = [...w.text].filter((c) => !NOISE.test(c));
      const step = (w.end - w.start) / (letters.length || 1);
      letters.forEach((c, k) => chars.push({ c, start: w.start + k * step, end: w.start + (k + 1) * step }));
    }
  }
  flush();
  return out;
}

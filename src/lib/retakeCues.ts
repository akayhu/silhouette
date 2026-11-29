import { isQuestion } from './retakeDetect';

/**
 * 重拍指導偵測：拍攝時鏡頭外的人常插話指導（「你講……好了」「重來」「再一次」），
 * 這時講錯的那次和指導本身都該剪掉，但重講時換了說法，比對相似度抓不到。
 * 只列出「可能」的範圍讓使用者聽過再決定，不自動剪（正常對話也可能出現這些詞）。
 */

export interface CueSegment {
  start: number;
  end: number;
  text: string;
  /** 逐字時間；有的話指導語可以精確切在句子中間 */
  words?: { start: number; end: number; text: string }[];
}

export interface RetakeCue {
  start: number;
  end: number;
  /** 觸發的指導語 */
  cue: string;
  /** 這段範圍裡講的話 */
  text: string;
}

const CUE = /重來|重講|重拍|重新(?:講|說|來|拍)|再(?:來)?一(?:次|遍)(?!感謝|謝謝|提醒|強調|說明|歡迎)|再(?:講|說|拍)一(?:次|遍)|你(?:就)?(?:講|說|念).{0,14}(?:好了|就好)|(?<!如果|假如|像是)你(?:就)?(?:會|要|可以|先)(?:說|講)(?![到的])|你(?:講|說)啊|從頭(?:講|來|說|開始)|講錯了|說錯了|這(?:段|句)(?:不要|不算|剪掉)|剛(?:剛|才)那(?:個|句|段)(?:不要|不算)|\bNG\b/i;

/** 指導語常卡在一句字幕中間，依逐字時間把它前後切開，才不會連重講的內容一起圈進去 */
function splitAtCue(seg: CueSegment): CueSegment[] {
  const hit = seg.words?.length ? seg.text.match(CUE) : null;
  if (!hit) return [seg];
  const from = hit.index!;
  const to = from + hit[0].length;
  const groups: NonNullable<CueSegment['words']>[] = [[], [], []];
  let at = 0;
  for (const w of seg.words!) {
    groups[at < from ? 0 : at < to ? 1 : 2].push(w);
    at += w.text.length;
  }
  return groups
    .filter((g) => g.length)
    .map((g) => ({ start: g[0].start, end: g[g.length - 1].end, text: g.map((w) => w.text).join(''), words: g }));
}

/** 往前找講錯的那次：停頓超過這麼久就視為另一段話 */
const MAX_GAP = 1.5;
/** 一段最多往回涵蓋幾秒，避免把前面正常的內容整段圈進來 */
const MAX_SPAN = 15;

export function findRetakeCues(input: CueSegment[]): RetakeCue[] {
  const segments = input.flatMap(splitAtCue);
  const ranges: { from: number; to: number; cue: string }[] = [];
  for (let i = 0; i < segments.length; i++) {
    const hit = segments[i].text.match(CUE);
    if (!hit) continue;
    let from = i;
    // 往前併入緊接著的句子（講錯的那次），遇到提問就停：提問通常要保留
    while (from > 0) {
      const prev = segments[from - 1];
      if (isQuestion(prev.text) || segments[from].start - prev.end > MAX_GAP || segments[i].end - prev.start > MAX_SPAN) break;
      from--;
    }
    const last = ranges[ranges.length - 1];
    if (last && from <= last.to + 1) {
      last.to = i;
      last.from = Math.min(last.from, from);
    } else ranges.push({ from, to: i, cue: hit[0] });
  }
  return ranges.map(({ from, to, cue }) => ({
    start: segments[from].start,
    end: segments[to].end,
    cue,
    text: segments.slice(from, to + 1).map((s) => s.text).join(''),
  }));
}

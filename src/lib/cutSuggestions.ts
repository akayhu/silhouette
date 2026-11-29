/** 把「指導語」和「逐字重複」兩種偵測合成一份建議清單，重疊的併成一段 */
import { findRepeats } from './repeatPhrases';
import { findRetakeCues, type CueSegment } from './retakeCues';

export interface CutSuggestion {
  start: number;
  end: number;
  reasons: string[];
  text: string;
}

export function suggestCuts(segments: CueSegment[]): CutSuggestion[] {
  const all = [
    ...findRepeats(segments).map((r) => ({ start: r.start, end: r.end, reasons: ['重講'], text: r.text })),
    ...findRetakeCues(segments).map((c) => ({ start: c.start, end: c.end, reasons: ['指導語'], text: c.text })),
  ].sort((a, b) => a.start - b.start);
  const out: CutSuggestion[] = [];
  for (const s of all) {
    const last = out[out.length - 1];
    if (last && s.start < last.end - 0.01) {
      if (s.end > last.end) {
        last.end = s.end;
        last.text = s.start <= last.start + 0.01 ? s.text : last.text;
      }
      last.reasons = [...new Set([...last.reasons, ...s.reasons])];
    } else out.push({ ...s });
  }
  // 併段後的文字依最終範圍重新取
  const words = segments.flatMap((s) => s.words ?? [{ start: s.start, end: s.end, text: s.text }]);
  return out.map((s) => ({ ...s, text: words.filter((w) => w.start >= s.start - 0.01 && w.start < s.end - 0.01).map((w) => w.text).join('') || s.text }));
}

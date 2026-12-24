/** 智慧建議：偵測規則（純資料、不讀畫面）、敏感度、忽略清單、依重要性排序。畫面像素的偵測在 hookCheck／shotSimilarity */
import type { AudioClip, Caption } from './types';

// ---------- 敏感度 ----------
export type Sensitivity = 'strict' | 'normal' | 'loose';
export const SENS_LABELS: Record<Sensitivity, string> = { strict: '嚴格', normal: '標準', loose: '寬鬆' };
export interface Thresholds {
  /** 後面片段的開場動態要是開場的幾倍才提示換開場 */
  weakRatio: number;
  /** 相鄰畫面色彩差異在這個值以內算很像（0–255 色階，越大越容易判相似） */
  similar: number;
  /** 字幕空檔超過幾秒才提示 */
  gapSec: number;
  /** 每秒幾個字以上算太快 */
  maxCps: number;
  /** 一句超過幾個字算太長 */
  maxChars: number;
}
export const THRESHOLDS: Record<Sensitivity, Thresholds> = {
  strict: { weakRatio: 1.3, similar: 16, gapSec: 4, maxCps: 8, maxChars: 18 },
  normal: { weakRatio: 1.6, similar: 12, gapSec: 6, maxCps: 10, maxChars: 24 },
  loose: { weakRatio: 2.0, similar: 8, gapSec: 10, maxCps: 13, maxChars: 32 },
};
export const validSens = (v: unknown): Sensitivity => (v === 'strict' || v === 'loose' ? v : 'normal');

// ---------- 建議 ----------
export type SuggestionKind = 'opening' | 'similar' | 'gap' | 'caption-long' | 'caption-fast' | 'music-loud' | 'ending' | 'too-long';
export type Severity = 'high' | 'mid' | 'low';
/** 一鍵處理的動作；資料放在 data，由畫面端套用到專案 */
export type Fix =
  | { type: 'opening'; clipId: string }
  | { type: 'transition'; nextId: string }
  | { type: 'cut'; from: number; to: number }
  | { type: 'split'; captionId: string; at: number }
  | { type: 'extend'; captionId: string; end: number }
  | { type: 'music-volume'; audioIds: string[]; volume: number }
  | { type: 'duck-on' }
  | { type: 'fade-out'; audioId: string; seconds: number };

export interface Suggestion {
  /** 穩定的代號：同一件事重算後還是同一個，忽略清單才認得 */
  key: string;
  kind: SuggestionKind;
  severity: Severity;
  title: string;
  detail: string;
  /** 判斷依據（數字），讓使用者自己判斷 */
  evidence?: string;
  /** 跳到時間軸哪裡（秒） */
  at?: number;
  fix?: Fix;
  fixLabel?: string;
}

const RANK: Record<Severity, number> = { high: 0, mid: 1, low: 2 };
/** 重要的排前面，同重要性依時間 */
export const sortSuggestions = (list: Suggestion[]) => [...list].sort((a, b) => RANK[a.severity] - RANK[b.severity] || (a.at ?? 1e9) - (b.at ?? 1e9));
export const splitDismissed = (list: Suggestion[], dismissed: Set<string>) => ({
  active: list.filter((s) => !dismissed.has(s.key)),
  ignored: list.filter((s) => dismissed.has(s.key)),
});
/** 讀回來的忽略清單：只收字串、限制數量 */
export const cleanDismissed = (raw: unknown): string[] => (Array.isArray(raw) ? [...new Set(raw.filter((x): x is string => typeof x === 'string' && x.length < 80))].slice(0, 300) : []);

const chars = (t: string) => [...t.replace(/\s+/g, '')].length;
const sec = (n: number) => `${n.toFixed(1)} 秒`;

// ---------- 字幕：太長、太快、空檔 ----------
/** 在文字裡找離中間最近的標點或空白當拆句點；回傳切在第幾個字之後（1 到 length-1），找不到就切正中間 */
export function splitPoint(text: string): number {
  const cs = [...text];
  if (cs.length < 2) return 0;
  const mid = cs.length / 2;
  let best = -1;
  for (let i = 1; i < cs.length; i++) {
    if (/[，,。.！!？?；;、\s]/.test(cs[i - 1]) && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
  }
  return best > 0 ? best : Math.round(mid);
}

export function captionSuggestions(captions: Caption[], t: Thresholds): Suggestion[] {
  const lines = captions.filter((c) => !c.role).sort((a, b) => a.start - b.start);
  const out: Suggestion[] = [];
  lines.forEach((c, i) => {
    const n = chars(c.text);
    const dur = Math.max(0.01, c.end - c.start);
    const label = c.text.length > 10 ? `${c.text.slice(0, 10)}…` : c.text;
    if (n > t.maxChars) {
      const at = c.start + (dur * splitPoint(c.text)) / [...c.text].length;
      out.push({ key: `caption-long:${c.id}`, kind: 'caption-long', severity: 'mid', title: '有一句字幕太長', detail: `「${label}」一句 ${n} 個字，畫面上要擠成好幾行。拆成兩句比較好讀。`, evidence: `${n} 字，上限約 ${t.maxChars} 字`, at: c.start, fix: { type: 'split', captionId: c.id, at }, fixLabel: '拆成兩句' });
    } else if (n / dur > t.maxCps && n >= 4) {
      const next = lines[i + 1];
      const room = next ? next.start - c.start : dur + 1;
      const want = c.start + n / (t.maxCps * 0.7); // 延長到比上限舒服一點的速度
      const end = Math.min(want, c.start + room - 0.05);
      if (end > c.end + 0.1) out.push({ key: `caption-fast:${c.id}`, kind: 'caption-fast', severity: 'mid', title: '有一句字幕閃太快', detail: `「${label}」${n} 個字只停 ${sec(dur)}，來不及讀完。`, evidence: `每秒 ${(n / dur).toFixed(1)} 字，上限約 ${t.maxCps} 字`, at: c.start, fix: { type: 'extend', captionId: c.id, end }, fixLabel: `延長到 ${sec(end - c.start)}` });
      else out.push({ key: `caption-fast:${c.id}`, kind: 'caption-fast', severity: 'low', title: '有一句字幕閃太快', detail: `「${label}」${n} 個字只停 ${sec(dur)}，後面緊接著下一句，沒有空間可以延長。`, evidence: `每秒 ${(n / dur).toFixed(1)} 字`, at: c.start });
    }
  });
  return out;
}

/** 字幕與字幕之間空了很久：可能是沉默、空拍或單純沒有講話。至少要有 3 句字幕才判斷（沒字幕的影片不當作有空檔） */
export function gapSuggestions(captions: Caption[], total: number, t: Thresholds): Suggestion[] {
  const lines = captions.filter((c) => !c.role).sort((a, b) => a.start - b.start);
  if (lines.length < 3) return [];
  const out: Suggestion[] = [];
  for (let i = 1; i < lines.length; i++) {
    const from = lines[i - 1].end;
    const to = Math.min(lines[i].start, total);
    if (to - from >= t.gapSec) {
      // 留 0.3 秒前後的換氣，不剪到頭
      const a = from + 0.3;
      const b = to - 0.3;
      out.push({ key: `gap:${Math.round(from)}`, kind: 'gap', severity: 'mid', title: '字幕之間空了一大段', detail: `${sec(to - from)}都沒有字幕，可能是沉默或空拍。確定沒有重要畫面的話可以剪掉（前後各留 0.3 秒）。`, evidence: `空檔 ${from.toFixed(1)}–${to.toFixed(1)} 秒，門檻 ${t.gapSec} 秒`, at: from, fix: { type: 'cut', from: a, to: b }, fixLabel: `剪掉 ${sec(b - a)}` });
    }
  }
  return out;
}

// ---------- 配樂：太大聲、結尾沒收 ----------
export interface AudioInfo {
  clip: AudioClip;
  category: 'music' | 'voice' | 'sfx';
}
export function audioSuggestions(audio: AudioInfo[], total: number, hasSpeech: boolean, duckOff: boolean): Suggestion[] {
  const out: Suggestion[] = [];
  const music = audio.filter((a) => a.category === 'music').map((a) => a.clip);
  const loud = music.filter((c) => c.volume > 0.6);
  if (hasSpeech && duckOff && music.some((c) => c.volume > 0.35)) {
    out.push({ key: 'music-loud:duck', kind: 'music-loud', severity: 'high', title: '配樂沒有在講話時壓低', detail: '專案有人聲字幕，但「配樂閃避」是關掉的，配樂可能蓋過說話。', evidence: `配樂音量 ${Math.round(Math.max(...music.map((c) => c.volume)) * 100)}%，閃避已關閉`, fix: { type: 'duck-on' }, fixLabel: '開啟配樂閃避' });
  } else if (hasSpeech && loud.length) {
    out.push({ key: 'music-loud:volume', kind: 'music-loud', severity: 'mid', title: '配樂音量偏大', detail: '有人聲字幕，配樂音量超過 60%，即使有閃避，說話之間也容易太吵。', evidence: `配樂音量 ${Math.round(Math.max(...loud.map((c) => c.volume)) * 100)}%`, fix: { type: 'music-volume', audioIds: loud.map((c) => c.id), volume: 0.3 }, fixLabel: '降到 30%' });
  }
  if (total > 3) {
    const last = music.filter((c) => c.start + (c.out - c.in) / (c.speed ?? 1) >= total - 0.05).sort((a, b) => b.start - a.start)[0];
    if (last && (last.fadeOut ?? 0) < 0.5) {
      const len = (last.out - last.in) / (last.speed ?? 1);
      out.push({ key: `ending:${last.id}`, kind: 'ending', severity: 'low', title: '結尾配樂突然停', detail: '配樂一直放到影片最後一刻才切掉，沒有淡出，聽起來像被剪斷。', evidence: `淡出 ${(last.fadeOut ?? 0).toFixed(1)} 秒`, at: Math.max(0, total - 2), fix: { type: 'fade-out', audioId: last.id, seconds: Math.min(2, Math.max(0.5, len / 3)) }, fixLabel: '加 2 秒淡出' });
    }
  }
  return out;
}

/** 直式影片太長的提醒（只是提醒，各平台規定不同，投放前請自行確認） */
export function lengthSuggestion(total: number, aspect: string): Suggestion[] {
  if (aspect !== '9:16' || total <= 90) return [];
  return [{ key: 'too-long', kind: 'too-long', severity: 'low', title: '直式影片偏長', detail: '超過 90 秒。部分短影音平台（例如 Instagram Reels）的上限約在這個長度，各平台規定不同，投放前請確認。可以用下方「精彩片段」切出較短的版本。', evidence: `全長 ${Math.round(total)} 秒` }];
}

/** 字幕有沒有實際內容：只有「嗯、啊、那個」這種語助詞不算 */
export const meaningfulCaption = (text: string) => {
  const t = text.replace(/[\s，,。.！!？?、…~～]/g, '').replace(/嗯|啊|呃|哦|喔|欸|那個|就是|然後/g, '');
  return [...t].length >= 3;
};

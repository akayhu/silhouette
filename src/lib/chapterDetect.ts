/** 自動章節：依字幕內容找話題轉換的地方（比對前後幾句的用字重疊，重疊突然變少就是換話題），再各取一個名字 */

export interface CaptionLite {
  start: number;
  end: number;
  text: string;
}

export interface DetectedChapter {
  time: number;
  title: string;
}

const WINDOW = 4;
const MIN_CHAPTER = 20;
const MAX_TITLE = 12;

/** 字幕文字切成連續兩個字的組合（中文沒有空白，用雙字當詞的近似） */
function grams(text: string): Map<string, number> {
  const t = text.replace(/[\s，。！？、；：,.!?;:"'「」『』（）()]/g, '');
  const m = new Map<string, number>();
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [k, v] of a) {
    na += v * v;
    dot += v * (b.get(k) ?? 0);
  }
  for (const v of b.values()) nb += v * v;
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

const merge = (list: Map<string, number>[]) => {
  const out = new Map<string, number>();
  for (const m of list) for (const [k, v] of m) out.set(k, (out.get(k) ?? 0) + v);
  return out;
};

/** 章節名稱：該章前幾句裡最短又有內容的一句（太長截斷） */
export function chapterTitle(texts: string[]): string {
  const clean = texts.map((t) => t.trim().replace(/[，,。.！!？?、；;：:\s]+$/, '')).filter((t) => t.length >= 3);
  if (!clean.length) return '';
  const pick = clean.slice(0, 3).reduce((best, t) => (Math.abs(t.length - 8) < Math.abs(best.length - 8) ? t : best));
  return pick.length > MAX_TITLE ? pick.slice(0, MAX_TITLE) : pick;
}

/**
 * 找章節。每章至少 minChapter 秒、最多 maxChapters 章；第一章固定從 0 開始。
 * 字幕太少（不到 12 句）或整支太短時回傳空陣列。
 */
export function detectChapters(captions: CaptionLite[], opts: { minChapter?: number; maxChapters?: number } = {}): DetectedChapter[] {
  const minChapter = opts.minChapter ?? MIN_CHAPTER;
  const maxChapters = opts.maxChapters ?? 8;
  const caps = captions.filter((c) => c.text.trim()).sort((a, b) => a.start - b.start);
  if (caps.length < 12) return [];
  const g = caps.map((c) => grams(c.text));
  // 每個「句與句之間」的相似度：前後各 WINDOW 句
  const sims: { i: number; sim: number }[] = [];
  for (let i = WINDOW; i <= caps.length - WINDOW; i++) {
    sims.push({ i, sim: cosine(merge(g.slice(i - WINDOW, i)), merge(g.slice(i, i + WINDOW))) });
  }
  if (!sims.length) return [];
  const m = sims.reduce((n, s) => n + s.sim, 0) / sims.length;
  const sd = Math.sqrt(sims.reduce((n, s) => n + (s.sim - m) ** 2, 0) / sims.length);
  const threshold = m - 0.5 * sd;
  // 相似度的低點（比左右都低、並低於門檻），由最低的開始選，章節之間要隔夠久
  const valleys = sims
    .filter((s, k) => s.sim < threshold && (k === 0 || s.sim <= sims[k - 1].sim) && (k === sims.length - 1 || s.sim <= sims[k + 1].sim))
    .sort((a, b) => a.sim - b.sim);
  const starts: number[] = [0];
  const times = (idx: number) => caps[idx].start;
  for (const v of valleys) {
    if (starts.length >= maxChapters) break;
    const t = times(v.i);
    if (t < minChapter) continue;
    if (starts.every((s) => Math.abs(caps[s].start - t) >= minChapter)) starts.push(v.i);
  }
  const order = [...new Set(starts)].sort((a, b) => a - b);
  if (order.length < 2) return [];
  return order.map((idx, k) => {
    const end = order[k + 1] ?? caps.length;
    return { time: k === 0 ? 0 : Math.round(caps[idx].start * 10) / 10, title: chapterTitle(caps.slice(idx, end).map((c) => c.text)) || `章節 ${k + 1}` };
  });
}

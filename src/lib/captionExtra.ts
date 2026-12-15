/**
 * 字幕的幾組純計算：辨識語言、匯出內容（原文／翻譯）、匯入 ASS／LRC、出場動畫、近似字校正、避開人臉。
 * 不放任何 UI 或模型，方便單獨測試。
 */
import { captionHeightRatio, type SafeCap } from './captionSafe.ts';

// ---------- 辨識語言 ----------

export const ASR_LANGS = [
  { id: 'chinese', label: '中文' },
  { id: 'english', label: '英文' },
  { id: 'japanese', label: '日文' },
  { id: 'korean', label: '韓文' },
  { id: 'auto', label: '自動偵測' },
] as const;
export type AsrLang = (typeof ASR_LANGS)[number]['id'];

export const parseLang = (raw: string | null | undefined): AsrLang => (ASR_LANGS.some((l) => l.id === raw) ? (raw as AsrLang) : 'chinese');

const CJK = /[一-鿿]/g;
const KANA_HANGUL = /[぀-ヿ가-힯]/;
/** 中日文字比拉丁字母多就算 CJK 文字 */
export function isCjkText(text: string): boolean {
  const cjk = (text.match(CJK) ?? []).length + (text.match(/[぀-ヿ]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  return cjk > 0 && cjk >= latin;
}

/** 這個語言的詞之間用空白分開（英文、韓文），組句時要補空白 */
export const isSpaced = (lang: AsrLang, sample: string) => lang === 'english' || lang === 'korean' || (lang === 'auto' && !isCjkText(sample));
/** 一句字幕最多幾個字元：中日文 16、韓文 24、英文 42 */
export const maxCharsFor = (lang: AsrLang, sample: string) => (lang === 'english' || (lang === 'auto' && !isCjkText(sample)) ? 42 : lang === 'korean' ? 24 : 16);
/** 簡體轉繁體只對中文做；自動偵測時，有日文假名或韓文就不轉 */
export const needsTraditional = (lang: AsrLang, text: string) => lang === 'chinese' || (lang === 'auto' && /[一-鿿]/.test(text) && !KANA_HANGUL.test(text));

/** 字幕是中文就翻成英文，是外語就翻成中文 */
export const translateTargetFor = (text: string): 'en' | 'zh' => (isCjkText(text) ? 'en' : 'zh');

// ---------- 匯出內容 ----------

export type SubtitleContent = 'both' | 'original' | 'translation';
export const CONTENT_LABELS: Record<SubtitleContent, string> = { both: '原文＋翻譯', original: '只有原文', translation: '只有翻譯' };

/** 依選擇決定這句匯出什麼；只要翻譯但這句沒翻譯就回傳 null（略過） */
export function captionOutText(c: { text: string; translation?: string }, mode: SubtitleContent): string | null {
  const t = c.translation?.trim();
  if (mode === 'original') return c.text.trim();
  if (mode === 'translation') return t || null;
  return t ? `${c.text.trim()}\n${t}` : c.text.trim();
}

// ---------- 匯入 ASS、LRC ----------

export interface Cue {
  start: number;
  end: number;
  text: string;
}

const assTime = (s: string) => {
  const m = /^(\d+):(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(s.trim());
  if (!m) return NaN;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + (m[4] ? Number(m[4].padEnd(3, '0')) / 1000 : 0);
};

/** ASS／SSA：只取 Dialogue 的開始、結束和文字，樣式與特效標記會去掉 */
export function parseAss(source: string): { cues: Cue[]; warnings: string[] } {
  const lines = source.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  let fields: string[] = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
  let inEvents = false;
  const cues: Cue[] = [];
  const warnings = new Set<string>();
  for (const raw of lines) {
    const line = raw.trim();
    if (/^\[.+\]$/.test(line)) {
      inEvents = /^\[events\]$/i.test(line);
      continue;
    }
    if (!inEvents) continue;
    if (/^format:/i.test(line)) {
      fields = line.slice(7).split(',').map((f) => f.trim().toLowerCase());
      continue;
    }
    if (!/^dialogue:/i.test(line)) continue;
    const body = line.slice(9).trim();
    const parts = body.split(',');
    const textAt = fields.indexOf('text');
    const parsed = [...parts.slice(0, textAt), parts.slice(textAt).join(',')];
    const start = assTime(parsed[fields.indexOf('start')] ?? '');
    const end = assTime(parsed[fields.indexOf('end')] ?? '');
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const text = parsed[textAt]
      .replace(/\{[^}]*\}/g, '')
      .replace(/\\[Nn]/g, '\n')
      .replace(/\\h/g, ' ')
      .trim();
    if (!text) continue;
    if (/\{[^}]*\\/.test(parsed[textAt])) warnings.add('ASS 的字型、顏色、位置和動畫標記不會匯入，匯入後可在編輯器調整樣式。');
    cues.push({ start, end, text });
  }
  if (!cues.length) throw new Error('沒有在 ASS 檔裡找到可匯入的字幕。');
  return { cues: cues.sort((a, b) => a.start - b.start), warnings: [...warnings] };
}

/** LRC 歌詞：[mm:ss.xx]一行；結束時間用下一句的開始，最後一句顯示 3 秒，單句最長 8 秒 */
export function parseLrc(source: string): { cues: Cue[]; warnings: string[] } {
  const stamps: { t: number; text: string }[] = [];
  for (const raw of source.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n')) {
    const tags = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    if (!tags.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').replace(/<\d+:\d+(?:[.:]\d+)?>/g, '').trim();
    if (!text) continue;
    for (const m of tags) stamps.push({ t: Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number(m[3].padEnd(3, '0').slice(0, 3)) / 1000 : 0), text });
  }
  if (!stamps.length) throw new Error('沒有在 LRC 檔裡找到可匯入的歌詞。');
  stamps.sort((a, b) => a.t - b.t);
  const cues = stamps.map((s, i) => ({ start: s.t, end: Math.min(s.t + 8, stamps[i + 1]?.t ?? s.t + 3), text: s.text })).filter((c) => c.end - c.start > 0.05);
  return { cues, warnings: ['LRC 沒有結束時間，每句顯示到下一句開始（最長 8 秒）。'] };
}

// ---------- 出場動畫 ----------

export type OutAnim = 'none' | 'fade' | 'pop' | 'slide' | 'typewriter' | 'karaoke';
const OUT_SEC = 0.28;
/** 出場：remaining 是離字幕結束還有幾秒；回傳要乘上的透明度、縮放，以及往下位移（字級倍數） */
export function animOut(kind: OutAnim | undefined, remaining: number): { alpha: number; zoom: number; dy: number } {
  const p = Math.max(0, Math.min(1, remaining / OUT_SEC));
  if (kind === 'fade') return { alpha: p, zoom: 1, dy: 0 };
  if (kind === 'pop') return { alpha: p, zoom: 0.55 + 0.45 * p, dy: 0 };
  if (kind === 'slide') return { alpha: p, zoom: 1, dy: (1 - p) * 0.8 };
  return { alpha: 1, zoom: 1, dy: 0 };
}

// ---------- 近似字校正 ----------

/** 把句子裡「只差一個字」的專有名詞換成字典裡的正確寫法（至少 3 個字才比對，避免亂換） */
export function fuzzyFix(text: string, terms: string[]): { text: string; changed: number } {
  const list = [...new Set(terms.map((t) => t.trim()).filter((t) => [...t].length >= 3 && !/\s/.test(t)))];
  if (!list.length) return { text, changed: 0 };
  const chars = [...text];
  let changed = 0;
  for (const term of list) {
    const t = [...term];
    for (let i = 0; i + t.length <= chars.length; i++) {
      const win = chars.slice(i, i + t.length);
      let diff = 0;
      for (let k = 0; k < t.length && diff < 2; k++) if (win[k] !== t[k]) diff++;
      if (diff === 1) {
        chars.splice(i, t.length, ...t);
        changed++;
        i += t.length - 1;
      }
    }
  }
  return { text: chars.join(''), changed };
}

// ---------- 避開人臉 ----------

export interface FaceBox {
  /** 0–1，相對整個畫面 */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 字幕（中心 y、高度比例 h）有沒有蓋到任何一張臉 */
export const hitsFace = (y: number, h: number, faces: FaceBox[]) => faces.some((f) => y - h / 2 < f.y + f.h && y + h / 2 > f.y);

/**
 * 蓋到臉的字幕，挪到臉的上方或下方（空間夠的那邊，優先維持原本在上半或下半）。
 * 兩邊都放不下就不動，回傳在 skipped 裡。
 */
export function moveAwayFromFaces<T extends SafeCap>(captions: T[], facesOf: (id: string) => FaceBox[], W: number, H: number, margin = 0.02): { captions: T[]; moved: number; skipped: string[] } {
  let moved = 0;
  const skipped: string[] = [];
  const next = captions.map((c) => {
    const faces = facesOf(c.id);
    if (c.role || !faces.length) return c;
    const h = captionHeightRatio(c, W, H);
    if (!hitsFace(c.style.y, h, faces)) return c;
    const top = Math.min(...faces.map((f) => f.y));
    const bottom = Math.max(...faces.map((f) => f.y + f.h));
    const above = top - margin - h / 2;
    const below = bottom + margin + h / 2;
    const okAbove = above - h / 2 >= 0.02;
    const okBelow = below + h / 2 <= 0.98;
    const preferAbove = c.style.y < 0.5;
    const y = preferAbove ? (okAbove ? above : okBelow ? below : null) : okBelow ? below : okAbove ? above : null;
    if (y == null) {
      skipped.push(c.id);
      return c;
    }
    moved++;
    return { ...c, style: { ...c.style, y: Math.round(y * 1000) / 1000 } };
  });
  return { captions: next, moved, skipped };
}

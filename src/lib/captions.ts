import type { Caption, CaptionStyle, CaptionWord, ProjectData } from './types';
import { uid } from './format';
/** 匯出字幕時要原文、翻譯或兩者（和 captionExtra.captionOutText 同一個規則，這裡不 import 是因為測試要單獨編譯這支檔） */
export type SubtitleContent = 'both' | 'original' | 'translation';

export interface CaptionRule { from: string; to: string; word?: boolean; ignoreCase?: boolean; edge?: 'start' | 'end'; off?: boolean }
export interface CaptionCue { start: number; end: number; text: string }
const ms = (value: number) => Math.round(value * 1000) / 1000;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * 字幕目前可用的逐字時間；文字被改過、或字幕被拖離原本的聲音時回傳 null（只能整句剪）。
 * 只改錯字、字數不變（例如「敷衍」改成「副業」）時仍然有效，顯示改過的文字、沿用原本的時間。
 */
export function captionWords(c: Caption): CaptionWord[] | null {
  const words = c.words;
  if (!words?.length) return null;
  if (words[0].start < c.start - 0.35 || words[words.length - 1].end > c.end + 0.35) return null;
  const chars = [...c.text];
  if (chars.length !== words.reduce((n, w) => n + [...w.text].length, 0)) return null;
  let i = 0;
  return words.map((w) => {
    const n = [...w.text].length;
    const text = chars.slice(i, i + n).join('');
    i += n;
    return { ...w, text };
  });
}

/**
 * 只重新辨識某幾段時：把中心點落在這些範圍裡的一般字幕換成新字幕，其他字幕與花字都保留。
 * 沒給 ranges 代表整條重做：一般字幕全部換掉，花字保留。
 */
export function replaceCaptionsInRanges(captions: Caption[], next: Caption[], ranges?: [number, number][]) {
  const inside = (c: Caption) => {
    if (c.role) return false;
    if (!ranges) return true;
    const mid = (c.start + c.end) / 2;
    return ranges.some(([a, b]) => mid >= a && mid < b);
  };
  return orderedCaptions([...captions.filter((c) => !inside(c)), ...next]);
}

export const orderedCaptions = (captions: Caption[]) => [...captions].sort((a, b) => a.start - b.start || a.end - b.end);
export const matchesCaption = (caption: Caption, query: string, matchCase: boolean) => matchCase ? caption.text.includes(query) : new RegExp(escape(query), 'iu').test(caption.text);

export function replaceCaptionText(captions: Caption[], ids: Set<string>, find: string, replacement: string, matchCase = false) {
  if (!find) throw new Error('請先輸入搜尋文字。');
  const pattern = new RegExp(escape(find), matchCase ? 'gu' : 'giu');
  let occurrences = 0, changed = 0;
  const next = captions.map((caption) => {
    if (!ids.has(caption.id)) return caption;
    const text = caption.text.replace(pattern, () => { occurrences++; return replacement; });
    if (text === caption.text) return caption;
    changed++; return { ...caption, text };
  });
  return { captions: changed ? next : captions, occurrences, changed };
}

export function shiftCaptions(captions: Caption[], ids: Set<string>, offset: number) {
  if (!Number.isFinite(offset)) throw new Error('請輸入有效的平移秒數。');
  if (!offset || !ids.size) return captions;
  const target = captions.filter((c) => ids.has(c.id));
  if (target.some((c) => ms(c.start + offset) < 0)) throw new Error('平移後有字幕早於 0 秒；請調整秒數，所有字幕均未修改。');
  if (target.some((c) => ms(c.end + offset) > 359999.999)) throw new Error('平移後超過 99 小時，所有字幕均未修改。');
  return captions.map((c) => ids.has(c.id) ? { ...c, start: ms(c.start + offset), end: ms(c.end + offset) } : c);
}

export function mergeCaptions(captions: Caption[], ids: Set<string>) {
  const selected = orderedCaptions(captions.filter((c) => ids.has(c.id)));
  if (selected.length < 2) throw new Error('請至少勾選兩句字幕。');
  if (selected.some((c) => c.role !== selected[0].role)) throw new Error('請分開合併一般字幕與花字。');
  const sameRole = orderedCaptions(captions.filter((c) => c.role === selected[0].role));
  const positions = selected.map((c) => sameRole.findIndex((x) => x.id === c.id));
  if (positions.some((p, i) => i > 0 && p !== positions[i - 1] + 1)) throw new Error('只能合併相鄰字幕，請一併勾選中間的句子。');
  const first = selected[0];
  // 合併後多了換行，逐字時間對不上，改成整句時間
  const translations = selected.map((c) => c.translation?.trim()).filter(Boolean);
  // 每句翻譯都還對得上原文，合併後的翻譯也算新的
  const fresh = selected.every((c) => c.translationOf === undefined || c.translationOf === c.text);
  const text = selected.map((c) => c.text.trim()).join('\n');
  const merged = {
    ...first,
    end: Math.max(...selected.map((c) => c.end)),
    text,
    translationOf: fresh && first.translationOf !== undefined ? text : first.translationOf,
    words: undefined,
    translation: translations.length ? translations.join(' ') : first.translation,
  };
  return { captions: captions.flatMap((c) => c.id === first.id ? [merged] : ids.has(c.id) ? [] : [c]), id: first.id };
}

const segments = (text: string) => [...new Intl.Segmenter('zh-Hant', { granularity: 'grapheme' }).segment(text)];
export function splitCaptionText(caption: Caption, caret: number, time?: number): [Caption, Caption] {
  const parts = segments(caption.text);
  const index = parts.findIndex((p) => p.index === caret);
  if (index <= 0 || caret >= caption.text.length) throw new Error('請將文字游標放在句子中間再拆句。');
  const left = caption.text.slice(0, caret).trim(), right = caption.text.slice(caret).trim();
  if (!left || !right) throw new Error('拆句後的兩句都需要有文字。');
  // 有逐字時間：切在那個字實際說出的時間點，兩邊各自帶走自己的字
  const words = captionWords(caption);
  const split = words && left + right === caption.text ? splitWords(words, [...left].length) : null;
  const at = ms(split?.at ?? time ?? caption.start + (caption.end - caption.start) * index / parts.length);
  if (at - caption.start < 0.1 - 1e-8 || caption.end - at < 0.1 - 1e-8) throw new Error('拆句後每句至少需保留 0.1 秒，請先延長字幕或調整拆句位置。');
  // 翻譯沒辦法跟著拆，留在前一句（後一句不重複顯示），可以再重新翻譯
  // 部分文字樣式的位置會對不上，拆句後兩邊都不帶
  const second = { ...caption, spans: undefined, id: uid(), start: at, text: right, style: structuredClone(caption.style), translation: caption.translation === undefined ? undefined : '' };
  if (split) return [{ ...caption, spans: undefined, end: at, text: left, words: split.left }, { ...second, words: split.right }];
  return [{ ...caption, spans: undefined, end: at, text: left, words: undefined }, { ...second, words: undefined }];
}

/** 在第 n 個字之後切開逐字時間；切在一個多字詞中間時，依字數比例分配時間 */
function splitWords(words: CaptionWord[], n: number) {
  const left: CaptionWord[] = [];
  const right: CaptionWord[] = [];
  let count = 0;
  let at = words[0].start;
  for (const w of words) {
    const chars = [...w.text];
    if (count + chars.length <= n) {
      left.push(w);
      at = w.end;
    } else if (count >= n) right.push(w);
    else {
      const k = n - count;
      const mid = w.start + ((w.end - w.start) * k) / chars.length;
      left.push({ text: chars.slice(0, k).join(''), start: w.start, end: mid });
      right.push({ text: chars.slice(k).join(''), start: mid, end: w.end });
      at = mid;
    }
    count += chars.length;
  }
  // 兩個字之間有停頓就切在停頓中間
  if (right.length && left.length) at = (left[left.length - 1].end + right[0].start) / 2;
  return { left, right, at };
}
export function splitCaptionByTime(caption: Caption, time: number) {
  const parts = segments(caption.text);
  if (parts.length < 2 || time <= caption.start || time >= caption.end) throw new Error('此處無法拆句。');
  // 有逐字時間：切在離播放頭最近的字與字之間
  const words = captionWords(caption);
  if (words && words.length > 1) {
    let best = 1;
    let chars = [...words[0].text].length;
    let pos = chars;
    for (let i = 1; i < words.length; i++) {
      const gap = (words[i - 1].end + words[i].start) / 2;
      const bestGap = (words[best - 1].end + words[best].start) / 2;
      if (Math.abs(gap - time) < Math.abs(bestGap - time)) {
        best = i;
        pos = chars;
      }
      chars += [...words[i].text].length;
    }
    const caret = [...caption.text].slice(0, pos).join('').length;
    return splitCaptionText(caption, caret);
  }
  const index = Math.max(1, Math.min(parts.length - 1, Math.round((time - caption.start) / (caption.end - caption.start) * parts.length)));
  return splitCaptionText(caption, parts[index].index, time);
}

export function parseCaptionRules(text: string): CaptionRule[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length > 100) throw new Error('每個專案最多可儲存 100 筆校正詞。');
  const seen = new Set<string>();
  return lines.map((line, i) => {
    const at = line.indexOf('=>');
    if (at < 1) throw new Error(`第 ${i + 1} 筆請使用「錯字 => 正確文字」。`);
    const from = line.slice(0, at).trim(), to = line.slice(at + 2).trim();
    if (!from || from.length > 128 || to.length > 512) throw new Error(`第 ${i + 1} 筆校正詞長度無效。`);
    if (seen.has(from)) throw new Error(`校正詞「${from}」重複，請保留一筆。`);
    seen.add(from); return { from, to };
  });
}
export function applyCaptionRules(captions: Caption[], ids: Set<string>, rules: CaptionRule[]) {
  if (!rules.length) return { captions, changed: 0 };
  const dictionary = new Map(rules.map((r) => [r.from, r.to]));
  if ([...dictionary.keys()].some((s) => !s)) throw new Error('校正詞不能為空白。');
  const pattern = new RegExp([...dictionary.keys()].sort((a, b) => b.length - a.length).map(escape).join('|'), 'gu');
  let changed = 0;
  const next = captions.map((c) => {
    if (!ids.has(c.id)) return c;
    const text = c.text.replace(pattern, (word) => dictionary.get(word)!);
    if (text === c.text) return c;
    changed++; return { ...c, text };
  });
  return { captions: changed ? next : captions, changed };
}

export function formatCaptionTime(time: number, separator = '.') {
  const value = Math.round(time * 1000);
  const hours = Math.floor(value / 3600000), minutes = Math.floor(value / 60000) % 60, seconds = Math.floor(value / 1000) % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}${separator}${String(value % 1000).padStart(3, '0')}`;
}
export function parseCaptionTime(text: string): number {
  const match = text.trim().match(/^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/);
  if (!match) throw new Error('時間格式需為 00:01.250 或 00:00:01.250。');
  const value = Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000;
  if (!Number.isFinite(value) || value > 359999.999) throw new Error('時間超出範圍（最多 99 小時）。');
  return value;
}
export function parseEditTime(text: string) {
  if (/^\d+(?:\.\d{1,3})?$/.test(text.trim())) {
    const time = Number(text); if (Number.isFinite(time) && time <= 359999.999) return time;
  }
  return parseCaptionTime(text);
}
function plainText(text: string) {
  return text.replace(/<\/?(?:b|i|u|c(?:\.[\w-]+)*|v|lang|ruby|rt)(?:[ \t][^>\n]*)?>/gi, '')
    .replace(/<(?:\d{2,}:)?\d{2}:\d{2}\.\d{3}>/g, '')
    .replace(/&(?:amp|lt|gt|nbsp|lrm|rlm|#\d+|#x[\da-f]+);/gi, (entity) => {
      const named: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': ' ', '&lrm;': '\u200e', '&rlm;': '\u200f' };
      if (named[entity.toLowerCase()]) return named[entity.toLowerCase()];
      const code = /^&#x/i.test(entity) ? parseInt(entity.slice(3, -1), 16) : parseInt(entity.slice(2, -1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : entity;
    }).trim();
}
export function parseSubtitles(source: string): { cues: CaptionCue[]; warnings: string[] } {
  if (source.length > 2_000_000) throw new Error('字幕檔過大，請使用 2 MB 以內的檔案。');
  const normalized = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) throw new Error('字幕檔沒有內容。');
  const blocks = normalized.split(/\n[ \t]*\n/);
  const vtt = /^WEBVTT(?:[ \t]|\n|$)/.test(normalized);
  if (vtt) {
    if (blocks[0].includes('-->')) throw new Error('WebVTT 檔頭與第一句之間需要空行。');
    blocks.shift();
  }
  const cues: CaptionCue[] = []; const warnings = new Set<string>();
  for (const [i, block] of blocks.entries()) {
    const lines = block.split('\n');
    if (vtt && /^(?:NOTE(?:[ \t].*)?|STYLE|REGION)$/.test(lines[0])) {
      if (/^(?:STYLE|REGION)$/.test(lines[0])) warnings.add('原檔的版面與 CSS 樣式不會匯入。');
      continue;
    }
    const index = lines[0].includes('-->') ? 0 : 1;
    const match = lines[index]?.match(/^(\S+)\s+-->\s+(\S+)(?:[ \t]+(.+))?$/);
    if (!match) throw new Error(`第 ${i + 1} 個字幕區塊的時間格式無效，未匯入任何字幕。`);
    let start: number, end: number;
    try { start = parseCaptionTime(match[1]); end = parseCaptionTime(match[2]); }
    catch { throw new Error(`第 ${i + 1} 個字幕區塊的時間無效，未匯入任何字幕。`); }
    if (end <= start) throw new Error(`第 ${i + 1} 個字幕區塊的結束時間需晚於開始時間。`);
    const payload = lines.slice(index + 1).join('\n');
    const text = plainText(payload);
    if (!text) throw new Error(`第 ${i + 1} 個字幕區塊沒有文字。`);
    if (text !== payload.trim() || match[3]) warnings.add('字幕標記、說話者標籤與位置設定會轉成純文字；匯入後可在編輯器調整樣式。');
    cues.push({ start, end, text });
    if (cues.length > 10000) throw new Error('單次最多可匯入 10,000 句字幕。');
  }
  if (!cues.length) throw new Error('沒有找到可匯入的字幕。');
  return { cues: cues.sort((a, b) => a.start - b.start), warnings: [...warnings] };
}
export function importCaptionCues(data: ProjectData, cues: CaptionCue[], mode: 'append' | 'replace', style: CaptionStyle) {
  if (data.locks?.caption) throw new Error('字幕軌已鎖定，請先解鎖。');
  const imported: Caption[] = cues.map((cue) => ({ ...cue, id: uid(), style: structuredClone(style) }));
  return { ...data, captions: [...(mode === 'append' ? data.captions : data.captions.filter((c) => c.role)), ...imported] };
}
export function serializeSubtitles(all: Caption[], format: 'srt' | 'vtt', content: SubtitleContent = 'both') {
  // 只匯出翻譯時，沒有翻譯的句子略過
  const captions = content === 'translation' ? all.filter((c) => c.translation?.trim()) : all;
  if (!captions.length) throw new Error(content === 'translation' ? '目前範圍沒有翻譯可以匯出。' : '目前範圍沒有可匯出的字幕。');
  const lines = orderedCaptions(captions).map((c, i) => {
    if (!Number.isFinite(c.start) || !Number.isFinite(c.end) || c.start < 0 || c.end <= c.start || c.end > 359999.999) throw new Error(`第 ${i + 1} 句的時間無效，請調整後再匯出。`);
    if (!c.text.trim()) throw new Error(`第 ${i + 1} 句沒有文字，請修改或刪除後再匯出。`);
    // 雙語字幕：翻譯放在原文下一行
    const tr = c.translation?.trim();
    const full = content === 'original' || !tr ? c.text.trim() : content === 'translation' ? tr : `${c.text.trim()}\n${tr}`;
    const text = full.replace(/\r\n?/g, '\n').replace(/\n[ \t]*\n+/g, '\n')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const start = Math.round(c.start * 1000) / 1000, end = Math.max(Math.round(c.end * 1000) / 1000, start + 0.001);
    const sep = format === 'srt' ? ',' : '.';
    return `${i + 1}\n${formatCaptionTime(start, sep)} --> ${formatCaptionTime(end, sep)}\n${text}`;
  });
  return (format === 'vtt' ? 'WEBVTT\n\n' : '') + lines.join('\n\n') + '\n';
}

// ---------- ASS（保留樣式的字幕檔）與逐字稿 ----------

/** '#rrggbb' 轉成 ASS 的顏色寫法 &HAABBGGRR（AA 是透明度，00＝不透明） */
export function assColor(hex: string | null | undefined, alpha = 0, fallback = '#ffffff'): string {
  const m = /^#?([0-9a-f]{6})/i.exec(hex ?? '') ?? /^#?([0-9a-f]{6})/i.exec(fallback)!;
  const [r, g, b] = [m[1].slice(0, 2), m[1].slice(2, 4), m[1].slice(4, 6)];
  return `&H${alpha.toString(16).toUpperCase().padStart(2, '0')}${b}${g}${r}`.toUpperCase();
}

/** ASS 的時間：H:MM:SS.cc（百分之一秒） */
export function assTime(t: number): string {
  const cs = Math.max(0, Math.round(t * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor(cs / 6000) % 60;
  const s = Math.floor(cs / 100) % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
}

const assText = (s: string) => s.replace(/\r\n?/g, '\n').replace(/\{/g, '(').replace(/\}/g, ')').replace(/\n+/g, '\\N');

/**
 * 匯成 ASS：字型、大小、顏色、描邊、底色、位置都會帶上，剪映、Aegisub、VLC 等能直接讀。
 * 動畫（打字機、卡拉 OK 等）和花字特效不會帶；width、height 是畫面尺寸（短邊 1080）。
 */
export function serializeAss(captions: Caption[], width: number, height: number): string {
  if (!captions.length) throw new Error('目前範圍沒有可匯出的字幕。');
  const list = orderedCaptions(captions);
  const styles = new Map<string, { name: string; s: CaptionStyle }>();
  const nameOf = (s: CaptionStyle) => {
    const key = JSON.stringify([s.font, s.size, s.color, s.stroke, s.background, s.bold, !!s.shadow]);
    let hit = styles.get(key);
    if (!hit) styles.set(key, (hit = { name: `S${styles.size + 1}`, s }));
    return hit.name;
  };
  const events = list.map((c, i) => {
    if (!Number.isFinite(c.start) || !Number.isFinite(c.end) || c.end <= c.start) throw new Error(`第 ${i + 1} 句的時間無效，請調整後再匯出。`);
    if (!c.text.trim()) throw new Error(`第 ${i + 1} 句沒有文字，請修改或刪除後再匯出。`);
    const style = nameOf(c.style);
    const x = Math.round((c.style.x ?? 0.5) * width);
    const y = Math.round(c.style.y * height);
    const second = c.translation?.trim() ? `\\N{\\fs${Math.round(c.style.size * 0.72 * (c.translationScale ?? 1))}}${assText(c.translation.trim())}` : '';
    return `Dialogue: 0,${assTime(c.start)},${assTime(c.end)},${style},,0,0,0,,{\\an5\\pos(${x},${y})}${assText(c.text.trim())}${second}`;
  });
  const styleLines = [...styles.values()].map(({ name, s }) => {
    const outline = Math.min(8, Math.max(1, Math.round(s.size * 0.07)));
    const box = !!s.background;
    // 有底色用「不透明方框」，沒有就用描邊
    return `Style: ${name},${s.font},${Math.round(s.size)},${assColor(s.color)},${assColor(s.color)},${assColor(box ? s.background : s.stroke, 0, '#000000')},${assColor(box ? s.background : '#000000', box ? 0x40 : 0x80, '#000000')},${s.bold ? -1 : 0},0,0,0,100,100,0,0,${box ? 3 : 1},${box ? 6 : outline},${s.shadow ? 2 : 0},5,20,20,20,1`;
  });
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...styleLines,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events,
    '',
  ].join('\n');
}

/** 逐字稿純文字：一句一行；withTime 時每行前面加 [時:分:秒]，有翻譯的接在下一行 */
export function serializeTranscript(captions: Caption[], withTime: boolean): string {
  if (!captions.length) throw new Error('目前範圍沒有可匯出的字幕。');
  const stamp = (t: number) => {
    const s = Math.max(0, Math.floor(t));
    return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  return (
    orderedCaptions(captions)
      .filter((c) => c.text.trim())
      .map((c) => {
        const line = c.text.trim().replace(/\s*\n+\s*/g, ' ');
        const tr = c.translation?.trim() ? `\n${withTime ? '           ' : ''}${c.translation.trim().replace(/\s*\n+\s*/g, ' ')}` : '';
        return `${withTime ? `[${stamp(c.start)}] ` : ''}${line}${tr}`;
      })
      .join('\n') + '\n'
  );
}

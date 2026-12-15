/** AI 工具的幾組純計算：辨識時間預估、翻譯分組與長度檢查、多語言翻譯切換、可疑字幕標記、工作紀錄。不碰瀏覽器 API，方便單獨測試 */
import type { Caption } from './types.ts';

// ---------- 辨識時間預估 ----------
/** 各模型處理 1 秒影片大約要幾秒（瀏覽器本機運算，依電腦差很多，只是粗估） */
const SPEED: Record<string, number> = { 'onnx-community/whisper-base': 0.35, 'onnx-community/whisper-small': 1 };
const SIZE_MB: Record<string, number> = { 'onnx-community/whisper-base': 80, 'onnx-community/whisper-small': 250 };

export function estimateAsr(seconds: number, model: string): { low: number; high: number; mb: number } {
  const f = SPEED[model] ?? 0.6;
  const s = Math.max(0, seconds) * f;
  return { low: s * 0.6, high: s * 1.6, mb: SIZE_MB[model] ?? 100 };
}

const mins = (s: number) => (s < 60 ? '不到 1 分鐘' : `${Math.round(s / 60)} 分鐘`);
export function describeEstimate(seconds: number, model: string, downloaded: boolean | null): string {
  const e = estimateAsr(seconds, model);
  const time = e.high < 60 ? '不到 1 分鐘' : `約 ${mins(e.low).replace('不到 1 分鐘', '1 分鐘')}～${mins(e.high)}`;
  const dl = downloaded === true ? '模型已下載' : downloaded === false ? `第一次要下載約 ${e.mb} MB` : `模型約 ${e.mb} MB（第一次要下載）`;
  return `預估辨識${time}（粗估，依電腦而定）；${dl}。`;
}

// ---------- 翻譯：短句併入鄰句、長度檢查 ----------
const letters = (t: string) => [...t.replace(/[\s\p{P}\p{S}]/gu, '')].length;
export interface TranslationGroup { ids: string[]; text: string }

/** 3 個字以下的短句（「好」「對啊」）單獨翻會翻不完整：併進前一句（沒有前一句就併進後一句）一起翻 */
export function groupForTranslation(list: { id: string; text: string }[], shortMax = 3): TranslationGroup[] {
  const groups: TranslationGroup[] = [];
  let carry: { id: string; text: string }[] = [];
  list.forEach((c, i) => {
    const text = c.text.replace(/\n/g, ' ').trim();
    if (letters(text) <= shortMax && i < list.length - 1 && !groups.length) return void carry.push({ id: c.id, text });
    if (letters(text) <= shortMax && groups.length) {
      const g = groups[groups.length - 1];
      g.ids.push(c.id);
      g.text += ' ' + text;
      return;
    }
    groups.push({ ids: [...carry.map((x) => x.id), c.id], text: [...carry.map((x) => x.text), text].join(' ') });
    carry = [];
  });
  if (carry.length) groups.push({ ids: carry.map((x) => x.id), text: carry.map((x) => x.text).join(' ') });
  return groups;
}

/** 一組翻譯結果放回各句：全部放在組裡的第一句，其他併入的句子不顯示翻譯 */
export function spreadTranslation(g: TranslationGroup, out: string): Map<string, string> {
  return new Map(g.ids.map((id, i) => [id, i === 0 ? out : '']));
}

/** 翻譯一行大約塞得下幾個字（字幕會自動換行，超過兩行就容易蓋到畫面） */
export const translationLimit = (text: string) => (/[㐀-鿿]/.test(text) ? 30 : 70);
export const isLongTranslation = (c: Pick<Caption, 'translation'>) => !!c.translation && letters(c.translation) > 0 && [...c.translation.trim()].length > translationLimit(c.translation);
/** 這句翻譯要縮到幾成才塞得下（0.6～1，每 0.05 一階） */
export function fitScale(translation: string): number {
  const n = [...translation.trim()].length;
  if (n <= translationLimit(translation)) return 1;
  return Math.max(0.6, Math.floor((translationLimit(translation) / n) * 20) / 20);
}

// ---------- 多語言翻譯 ----------
type Tr = Pick<Caption, 'text' | 'translation' | 'translationOf' | 'translationLang' | 'translationStash' | 'translationScale'>;

/** 寫入新翻譯；原本顯示的另一種語言收進 stash，之後可以切回去 */
export function setTranslation<T extends Tr>(c: T, lang: string, text: string): T {
  const stash = { ...(c.translationStash ?? {}) };
  if (c.translation?.trim() && c.translationLang && c.translationLang !== lang) stash[c.translationLang] = { text: c.translation, of: c.translationOf ?? c.text };
  delete stash[lang];
  const { translationScale: _s, ...rest } = c;
  return { ...rest, translation: text, translationOf: c.text, translationLang: lang, ...(Object.keys(stash).length ? { translationStash: stash } : { translationStash: undefined }) } as T;
}

/** 把顯示的翻譯換成另一種已經翻過的語言；沒有這種語言就原樣回傳 */
export function switchTranslation<T extends Tr>(c: T, lang: string): T {
  const hit = c.translationStash?.[lang];
  if (!hit || c.translationLang === lang) return c;
  const stash = { ...c.translationStash };
  delete stash[lang];
  if (c.translation?.trim() && c.translationLang) stash[c.translationLang] = { text: c.translation, of: c.translationOf ?? c.text };
  const { translationScale: _s, ...rest } = c;
  return { ...rest, translation: hit.text, translationOf: hit.of, translationLang: lang, translationStash: Object.keys(stash).length ? stash : undefined } as T;
}

/** 這批字幕裡有哪些語言的翻譯可以顯示（目前顯示的 + 收起來的），附句數 */
export function translationLangs(list: Tr[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of list) {
    if (c.translation?.trim() && c.translationLang) out.set(c.translationLang, (out.get(c.translationLang) ?? 0) + 1);
    for (const k of Object.keys(c.translationStash ?? {})) out.set(k, (out.get(k) ?? 0) + 1);
  }
  return out;
}

// ---------- 辨識結果：可疑句 ----------
export interface Suspect { id: string; reason: string }
/** 速度不合理的句子：每秒超過 9 個字（可能是辨識黏在一起）、很長卻只念很短、或太短的碎句 */
export function suspiciousCaptions(list: Pick<Caption, 'id' | 'start' | 'end' | 'text'>[]): Suspect[] {
  const out: Suspect[] = [];
  for (const c of list) {
    const dur = c.end - c.start;
    const n = letters(c.text);
    if (!n) out.push({ id: c.id, reason: '沒有文字' });
    else if (dur < 0.35 && n > 2) out.push({ id: c.id, reason: '時間太短' });
    else if (n / Math.max(dur, 0.01) > 9) out.push({ id: c.id, reason: '念得太快，可能辨識黏在一起' });
    else if (dur > 4 && n / dur < 0.8) out.push({ id: c.id, reason: '字很少卻佔很久，可能是雜音' });
    else if (n <= 1 && dur >= 0.35) out.push({ id: c.id, reason: '只有一個字' });
  }
  return out;
}

// ---------- 自動剪輯：分類開關 ----------
export const EFFECT_PARTS = ['motion', 'transitions', 'captions', 'stickers'] as const;
export type EffectPart = (typeof EFFECT_PARTS)[number];
export function withoutParts<T extends Record<EffectPart, boolean>>(opts: T, off: Set<EffectPart>): T {
  const next = { ...opts };
  for (const k of off) next[k] = false as T[EffectPart];
  return next;
}

// ---------- 工作紀錄 ----------
export interface AiLogEntry<D = unknown> { id: string; label: string; detail: string; at: number; before: D }
export function pushLog<D>(list: AiLogEntry<D>[], entry: AiLogEntry<D>, max = 8): AiLogEntry<D>[] {
  return [entry, ...list].slice(0, max);
}

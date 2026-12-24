/**
 * 校正字典（純計算，沒有外部相依）：每筆規則可選整詞、不分大小寫、句首／句尾、停用；
 * 逐行容錯解析、命中統計、改前改後預覽、全域＋專案合併、CSV 匯出入、從使用者的修改學習。
 */
export interface DictRule { from: string; to: string; word?: boolean; ignoreCase?: boolean; edge?: 'start' | 'end'; off?: boolean }
export const MAX_RULES = 100;
const FLAG_NAMES: [string, (r: DictRule) => boolean, (r: DictRule) => void][] = [
  ['整詞', (r) => r.word === true, (r) => { r.word = true; }],
  ['全字不拆', (r) => r.word === false, (r) => { r.word = false; }],
  ['忽略大小寫', (r) => !!r.ignoreCase, (r) => { r.ignoreCase = true; }],
  ['句首', (r) => r.edge === 'start', (r) => { r.edge = 'start'; }],
  ['句尾', (r) => r.edge === 'end', (r) => { r.edge = 'end'; }],
  ['停用', (r) => !!r.off, (r) => { r.off = true; }],
];

/* ---------- 文字格式：錯字 => 正確 ||整詞,忽略大小寫 ---------- */
export const serializeRules = (rules: DictRule[]): string =>
  rules.map((r) => {
    const flags = FLAG_NAMES.filter(([, has]) => has(r)).map(([n]) => n);
    return `${r.from} => ${r.to}${flags.length ? ` ||${flags.join(',')}` : ''}`;
  }).join('\n');

export interface RuleError { line: number; message: string }
/** 逐行解析：壞的行記下是第幾行、其他正確的行照留 */
export function parseRulesLenient(text: string): { rules: DictRule[]; errors: RuleError[] } {
  const rules: DictRule[] = [];
  const errors: RuleError[] = [];
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) return;
    const line = i + 1;
    const at = raw.indexOf('=>');
    if (at < 1 || !raw.slice(0, at).trim()) return void errors.push({ line, message: '請寫成「錯字 => 正確文字」' });
    const from = raw.slice(0, at).trim();
    let rest = raw.slice(at + 2);
    const rule: DictRule = { from, to: '' };
    const f = rest.lastIndexOf('||');
    if (f >= 0) {
      const names = rest.slice(f + 2).split(/[,，\s]+/).filter(Boolean);
      if (names.every((n) => FLAG_NAMES.some(([fn]) => fn === n))) {
        for (const n of names) FLAG_NAMES.find(([fn]) => fn === n)![2](rule);
        rest = rest.slice(0, f);
      }
    }
    rule.to = rest.trim();
    if (from.length > 128 || rule.to.length > 512) return void errors.push({ line, message: '太長（錯字最多 128 字、正確文字最多 512 字）' });
    const key = ruleKey(rule);
    if (seen.has(key)) return void errors.push({ line, message: `「${from}」重複了，只留第一筆` });
    if (rules.length >= MAX_RULES) return void errors.push({ line, message: `最多 ${MAX_RULES} 筆，這行沒有收` });
    seen.add(key);
    rules.push(rule);
  });
  return { rules, errors };
}
export const ruleKey = (r: DictRule): string => `${r.ignoreCase ? r.from.toLowerCase() : r.from}|${r.edge ?? ''}`;

/** 表格編輯用：回傳每一列的問題（沒問題就沒有那一格） */
export function validateRows(rows: DictRule[]): Record<number, string> {
  const out: Record<number, string> = {};
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    if (!r.from.trim()) out[i] = '錯字不能空白';
    else if (r.from.length > 128 || r.to.length > 512) out[i] = '太長';
    else if (seen.has(ruleKey(r))) out[i] = '這個錯字重複了';
    else if (i >= MAX_RULES) out[i] = `最多 ${MAX_RULES} 筆`;
    seen.add(ruleKey(r));
  });
  return out;
}

/* ---------- 比對 ---------- */
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ASCII_WORD = /^[\x20-\x7e]*[A-Za-z0-9][\x20-\x7e]*$/;
/** 只含英數字與符號的詞預設整詞比對（避免改到別的單字中間）；可用 word:false 關掉 */
export const isWholeWord = (r: DictRule): boolean => (r.word ?? ASCII_WORD.test(r.from));
function regexOf(r: DictRule): RegExp {
  let src = esc(r.from);
  if (isWholeWord(r)) {
    const first = /[A-Za-z0-9]/.test(r.from[0]) ? '(?<![A-Za-z0-9])' : '';
    const last = /[A-Za-z0-9]/.test(r.from[r.from.length - 1]) ? '(?![A-Za-z0-9])' : '';
    src = first + src + last;
  }
  if (r.edge === 'start') src = '^' + src;
  if (r.edge === 'end') src = src + '$';
  return new RegExp(src, r.ignoreCase ? 'giu' : 'gu');
}
export interface RuleMatch { start: number; end: number; rule: number; to: string }
/** 找出要改的位置：同一處先到先贏、同位置長的優先、彼此不重疊 */
export function findMatches(text: string, rules: DictRule[]): RuleMatch[] {
  const all: RuleMatch[] = [];
  rules.forEach((r, i) => {
    if (r.off || !r.from) return;
    for (const m of text.matchAll(regexOf(r))) if (m[0].length) all.push({ start: m.index!, end: m.index! + m[0].length, rule: i, to: r.to });
  });
  all.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start) || a.rule - b.rule);
  const out: RuleMatch[] = [];
  let edge = 0;
  for (const m of all) if (m.start >= edge) { out.push(m); edge = m.end; }
  return out;
}
export function applyToText(text: string, rules: DictRule[]): string {
  const ms = findMatches(text, rules);
  if (!ms.length) return text;
  let out = '', at = 0;
  for (const m of ms) { out += text.slice(at, m.start) + m.to; at = m.end; }
  return out + text.slice(at);
}

type Cap = { id: string; text: string; role?: string };
export function applyRulesToCaptions<C extends Cap>(captions: C[], ids: Set<string> | undefined, rules: DictRule[], only?: Set<string>): { captions: C[]; changed: number } {
  if (!rules.some((r) => !r.off && r.from)) return { captions, changed: 0 };
  let changed = 0;
  const next = captions.map((c) => {
    if (c.role || (ids && !ids.has(c.id)) || (only && !only.has(c.id))) return c;
    const text = applyToText(c.text, rules);
    if (text === c.text) return c;
    changed++;
    return { ...c, text };
  });
  return { captions: changed ? next : captions, changed };
}
/** 每筆規則在這些字幕裡命中幾處（和實際套用的結果一致） */
export function ruleHits(captions: Cap[], rules: DictRule[]): number[] {
  const hits = rules.map(() => 0);
  for (const c of captions) if (!c.role) for (const m of findMatches(c.text, rules)) hits[m.rule]++;
  return hits;
}
export interface DictPreview { id: string; before: string; after: string; marks: [number, number][] }
export function previewRules(captions: Cap[], ids: Set<string> | undefined, rules: DictRule[]): DictPreview[] {
  const out: DictPreview[] = [];
  for (const c of captions) {
    if (c.role || (ids && !ids.has(c.id))) continue;
    const ms = findMatches(c.text, rules);
    if (ms.length) out.push({ id: c.id, before: c.text, after: applyToText(c.text, rules), marks: ms.map((m) => [m.start, m.end]) });
  }
  return out;
}

/* ---------- 全域＋專案 ---------- */
/** 專案優先：同一個錯字專案有就蓋掉全域的 */
export function mergeRules(project: DictRule[] | undefined, global: DictRule[] | undefined): DictRule[] {
  const p = project ?? [];
  const keys = new Set(p.map(ruleKey));
  return [...p, ...(global ?? []).filter((g) => !keys.has(ruleKey(g)))];
}
export const GLOBAL_DICT_KEY = 'silhouette.captionDictGlobal';
export function parseStoredRules(raw: string | null): DictRule[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    if (!Array.isArray(v)) return [];
    return v.filter((r) => r && typeof r.from === 'string' && r.from && typeof r.to === 'string').slice(0, MAX_RULES).map((r) => {
      const o: DictRule = { from: r.from, to: r.to };
      if (typeof r.word === 'boolean') o.word = r.word;
      if (r.ignoreCase === true) o.ignoreCase = true;
      if (r.edge === 'start' || r.edge === 'end') o.edge = r.edge;
      if (r.off === true) o.off = true;
      return o;
    });
  } catch { return []; }
}
export function readGlobalRules(): DictRule[] {
  try { return typeof localStorage === 'undefined' ? [] : parseStoredRules(localStorage.getItem(GLOBAL_DICT_KEY)); } catch { return []; }
}
export function writeGlobalRules(rules: DictRule[]): void {
  try { localStorage.setItem(GLOBAL_DICT_KEY, JSON.stringify(rules)); } catch { /* 存不了就算了 */ }
}

/* ---------- CSV / 文字匯出入 ---------- */
const q = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
export const CSV_HEAD = '錯字,正確,整詞,忽略大小寫,位置,停用';
export function exportCsv(rules: DictRule[]): string {
  return [CSV_HEAD, ...rules.map((r) => [r.from, r.to, r.word === undefined ? '' : r.word ? '是' : '否', r.ignoreCase ? '是' : '', r.edge === 'start' ? '句首' : r.edge === 'end' ? '句尾' : '', r.off ? '是' : ''].map(q).join(','))].join('\n');
}
function splitCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((c) => c.trim())) rows.push(row); row = []; }
    else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}
/** 讀匯入檔：CSV（有表頭）或「錯字 => 正確」文字都行；已有的錯字略過 */
export function importRules(text: string, existing: DictRule[]): { added: DictRule[]; skipped: number; errors: RuleError[] } {
  const clean = text.replace(/^\uFEFF/, '');
  if (!clean.trim()) throw new Error('檔案是空的。');
  const keys = new Set(existing.map(ruleKey));
  const parsed: DictRule[] = [];
  let errors: RuleError[] = [];
  if (clean.includes('=>')) {
    const r = parseRulesLenient(clean);
    parsed.push(...r.rules); errors = r.errors;
  } else {
    const rows = splitCsv(clean);
    const start = rows[0]?.[0]?.trim() === '錯字' ? 1 : 0;
    rows.slice(start).forEach((c, i) => {
      const from = (c[0] ?? '').trim();
      if (!from || c.length < 2) return void errors.push({ line: i + 1 + start, message: '至少要有「錯字,正確」兩欄' });
      const r: DictRule = { from, to: (c[1] ?? '').trim() };
      if (c[2]?.trim() === '是') r.word = true; else if (c[2]?.trim() === '否') r.word = false;
      if (c[3]?.trim() === '是') r.ignoreCase = true;
      if (c[4]?.trim() === '句首') r.edge = 'start'; else if (c[4]?.trim() === '句尾') r.edge = 'end';
      if (c[5]?.trim() === '是') r.off = true;
      parsed.push(r);
    });
  }
  const added: DictRule[] = [];
  let skipped = 0;
  for (const r of parsed) {
    if (keys.has(ruleKey(r)) || existing.length + added.length >= MAX_RULES || r.from.length > 128 || r.to.length > 512) { skipped++; continue; }
    keys.add(ruleKey(r)); added.push(r);
  }
  if (!added.length && !skipped && errors.length) throw new Error('讀不出任何一筆，請用「錯字,正確」兩欄的 CSV，或每行「錯字 => 正確」。');
  return { added, skipped, errors };
}

/* ---------- 從使用者的修改學習 ---------- */
export interface Suggestion { from: string; to: string; count: number }
/** 比較改前改後，取中間不同的那一段；太長、純標點空白、整句重寫的不算 */
export function diffMiddle(before: string, after: string): { from: string; to: string } | null {
  if (before === after) return null;
  const a = [...before], b = [...after];
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const from = a.slice(p, a.length - s).join(''), to = b.slice(p, b.length - s).join('');
  if (!from.trim() || from.length > 12 || to.length > 12) return null;
  if (!/[\p{L}\p{N}]/u.test(from) || (to && !/[\p{L}\p{N}]/u.test(to))) return null;
  return { from, to };
}
/** 彙整多句的修改，同樣的「錯→對」合併計次；字典裡已經有的不再建議；多的排前面 */
export function suggestRules(edits: { before: string; after: string }[], existing: DictRule[]): Suggestion[] {
  const have = new Set(existing.map((r) => r.from));
  const map = new Map<string, Suggestion>();
  for (const e of edits) {
    const d = diffMiddle(e.before, e.after);
    if (!d || have.has(d.from) || !d.to) continue;
    const k = d.from + '\u0000' + d.to;
    const cur = map.get(k);
    if (cur) cur.count++; else map.set(k, { ...d, count: 1 });
  }
  return [...map.values()].sort((x, y) => y.count - x.count || x.from.localeCompare(y.from)).slice(0, 20);
}

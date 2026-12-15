/** 配音的幾組純計算：響度統一、接縫淡化、放置位置、讀音字典檢查與常用讀音。不碰 Web Audio，方便單獨測試 */
import type { ReadRule } from './voiceScript.ts';

// ---------- 響度與接縫 ----------
/** 有聲部分的 RMS：低於峰值 5% 的當成空白不算，避免句子前後的靜音拉低數字 */
export function activeRms(x: ArrayLike<number>): number {
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  if (peak < 1e-4) return 0;
  const gate = peak * 0.05;
  let sum = 0, n = 0;
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) >= gate) { sum += x[i] * x[i]; n++; }
  return n ? Math.sqrt(sum / n) : 0;
}

/** 每句調到相同的有聲 RMS（預設 -20 dBFS）；增益限制在 0.25～4 倍，並避免削波。全靜音的句子不動 */
export function normalizeParts(parts: Float32Array[], targetDb = -20): Float32Array[] {
  const target = 10 ** (targetDb / 20);
  return parts.map((p) => {
    const rms = activeRms(p);
    if (!rms) return p;
    let peak = 0;
    for (let i = 0; i < p.length; i++) peak = Math.max(peak, Math.abs(p[i]));
    const gain = Math.min(4, Math.max(0.25, target / rms), 0.98 / peak);
    if (Math.abs(gain - 1) < 0.02) return p;
    return p.map((v) => v * gain);
  });
}

/** 每句頭尾各淡 ms 毫秒（直接燒進聲音，句與句接起來不會有爆音）；比一半長度還長的句子最多淡一半 */
export function fadeParts(parts: Float32Array[], sr: number, ms = 30): Float32Array[] {
  return parts.map((p) => {
    const n = Math.min(Math.round((ms / 1000) * sr), p.length >> 1);
    if (n < 2) return p;
    const out = p.slice();
    for (let i = 0; i < n; i++) {
      const g = i / n;
      out[i] *= g;
      out[out.length - 1 - i] *= g;
    }
    return out;
  });
}

export interface PartOptions { normalize: boolean; fade: boolean }
export function processParts(parts: Float32Array[], sr: number, opt: PartOptions): Float32Array[] {
  let out = parts;
  if (opt.normalize) out = normalizeParts(out);
  if (opt.fade) out = fadeParts(out, sr);
  return out;
}

// ---------- 放置位置 ----------
export interface Span { start: number; end: number }
export type PlaceMode = 'playhead' | 'after' | 'free';
export const PLACE_LABELS: Record<PlaceMode, string> = { playhead: '播放頭', after: '接在最後一段人聲後面', free: '避開已有的人聲' };

/** 新配音（長 length 秒）要從哪裡開始。spans 是音訊軌上已有的人聲 */
export function placeStart(mode: PlaceMode, time: number, length: number, spans: Span[]): number {
  const sorted = [...spans].filter((s) => s.end > s.start).sort((a, b) => a.start - b.start);
  if (mode === 'playhead' || !sorted.length) return time;
  if (mode === 'after') return Math.max(time, sorted[sorted.length - 1].end);
  let at = time;
  for (const s of sorted) {
    if (s.end <= at) continue;
    if (s.start >= at + length) break;
    at = s.end;
  }
  return Math.ceil(at * 1000 - 1e-6) / 1000 + 0;
}

/** 放在 start、長 length 會撞到幾段已有的人聲 */
export const overlapCount = (spans: Span[], start: number, length: number) => spans.filter((s) => s.start < start + length - 1e-6 && s.end > start + 1e-6).length;

// ---------- 讀音字典 ----------
export interface RuleIssue { line: number; text: string; reason: string }
/** 逐行檢查字典：沒有 =>、原文或念法是空的、重複的原文、念法裡又包含別條規則的原文（看起來像要連鎖，但實際只換一次） */
export function checkReadRules(text: string): { rules: ReadRule[]; issues: RuleIssue[] } {
  const rules: ReadRule[] = [];
  const issues: RuleIssue[] = [];
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const at = line.indexOf('=>');
    if (at < 0) return void issues.push({ line: i + 1, text: line, reason: '少了「=>」，這行不會生效' });
    const from = line.slice(0, at).trim();
    const to = line.slice(at + 2).trim();
    if (!from) return void issues.push({ line: i + 1, text: line, reason: '原文是空的' });
    if (!to) return void issues.push({ line: i + 1, text: line, reason: '念法是空的' });
    if (seen.has(from)) return void issues.push({ line: i + 1, text: line, reason: `「${from}」前面已經有一條，這行會被略過` });
    seen.add(from);
    rules.push({ from, to });
  });
  for (const r of rules) {
    const other = rules.find((o) => o !== r && r.to.includes(o.from));
    if (other) issues.push({ line: 0, text: `${r.from} => ${r.to}`, reason: `念法裡的「${other.from}」不會再被換一次（每個字只換一次）` });
  }
  return { rules, issues };
}

/** 常用讀音起手式：這些念法是常見的諧音，實際聽起來取決於所選的聲音，可自行改 */
export const COMMON_READINGS = ['iPhone => 愛風', 'AI => 欸唉', 'App => 欸噗', 'Wi-Fi => 歪髮', 'CP值 => 西匹值', '3C => 三西', 'USB => 優愛斯逼', 'LINE => 賴'];

/** 把 add 裡原文還沒出現的行加到字典後面，回傳新字典文字與新增了幾行 */
export function mergeReadings(text: string, add: string[]): { text: string; added: number } {
  const have = new Set(checkReadRules(text).rules.map((r) => r.from));
  const fresh = add.filter((l) => {
    const from = l.slice(0, l.indexOf('=>')).trim();
    return from && !have.has(from);
  });
  if (!fresh.length) return { text, added: 0 };
  return { text: [text.trimEnd(), ...fresh].filter(Boolean).join('\n'), added: fresh.length };
}

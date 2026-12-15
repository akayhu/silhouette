import { splitSentences } from './sentences.ts';

/**
 * 朗讀稿處理：停頓、換聲音、逐句語速、讀音字典、數字念法，以及配音和字幕的對齊。
 * 稿子裡的標記：
 *   【男】【女】…   後面的句子換成對應的聲音（名稱自取，最多 8 字，在面板上對應到真正的聲音）
 *   [停0.5]        前一句念完後停 0.5 秒（也可寫全形［停0.5］）
 *   ／ 或 " / "    等於 [停0.5]
 *   [速1.2]        後面的句子語速 1.2 倍（0.5～2）
 */
export interface ScriptItem {
  /** 送去朗讀的文字（已套用讀音字典與數字念法時由呼叫端處理） */
  speak: string;
  /** 字幕顯示的文字 */
  display: string;
  tag: string | null;
  rate: number;
  /** 這句的音量倍數（[量0.8] 標記，0.1～2，預設 1） */
  volume: number;
  /** 這句後面要停多久（秒）；null = 沒有指定，用預設間隔 */
  pause: number | null;
}

const TOKEN = /【([^】]{1,8})】|[[［]停\s*(\d+(?:\.\d+)?)\s*[\]］]|[[［]速\s*(\d+(?:\.\d+)?)\s*[\]］]|[[［]量\s*(\d+(?:\.\d+)?)\s*[\]］]|／|\s\/\s/g;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function parseScript(text: string): ScriptItem[] {
  const items: ScriptItem[] = [];
  let tag: string | null = null;
  let rate = 1;
  let volume = 1;
  let buf = '';
  const flush = () => {
    for (const s of splitSentences(buf)) items.push({ speak: s.speak, display: s.display, tag, rate, volume, pause: null });
    buf = '';
  };
  const pause = (sec: number) => {
    flush();
    const last = items[items.length - 1];
    if (last) last.pause = Math.max(last.pause ?? 0, clamp(sec, 0, 10));
  };
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    buf += text.slice(at, m.index);
    at = m.index! + m[0].length;
    if (m[1] !== undefined) { flush(); tag = m[1]; }
    else if (m[2] !== undefined) pause(Number(m[2]));
    else if (m[3] !== undefined) { flush(); rate = clamp(Number(m[3]), 0.5, 2); }
    else if (m[4] !== undefined) { flush(); volume = clamp(Number(m[4]), 0.1, 2); }
    else pause(0.5);
  }
  buf += text.slice(at);
  flush();
  return items;
}

/** 稿子裡用到的聲音標籤（照出現順序，不重複） */
export const scriptTags = (items: ScriptItem[]) => [...new Set(items.map((i) => i.tag).filter((t): t is string => !!t))];

// ---------- 數字念法 ----------
const D = '零一二三四五六七八九';
/** 0～兆以下的整數念法：350→三百五十、105→一百零五、200→兩百、12→十二 */
export function numToCn(n: number): string {
  if (!Number.isFinite(n) || n < 0) return String(n);
  n = Math.floor(n);
  if (n < 10) return D[n];
  const big = (x: number, two: boolean): string => {
    // x < 10000
    const units: [number, string][] = [[1000, '千'], [100, '百'], [10, '十']];
    let out = '', rest = x, zero = false, started = false;
    for (const [u, name] of units) {
      const d = Math.floor(rest / u);
      rest %= u;
      if (d) {
        if (zero) out += '零';
        out += d === 1 && u === 10 && !started ? '十' : (d === 2 && u >= 100 && two ? '兩' : D[d]) + name;
        zero = false; started = true;
      } else if (started) zero = true;
    }
    if (rest) { if (zero) out += '零'; out += D[rest]; }
    return out;
  };
  if (n < 10000) return big(n, true);
  const parts: [number, string][] = [[1e12, '兆'], [1e8, '億'], [1e4, '萬']];
  let out = '', rest = n, zero = false, started = false;
  for (const [u, name] of parts) {
    const d = Math.floor(rest / u);
    rest %= u;
    if (d) { out += (zero ? '零' : '') + (d === 2 && started === false && name === '萬' ? '兩' : numToCn(d)) + name; zero = false; started = true; }
    else if (started) zero = true;
  }
  if (rest) out += (zero || (started && rest < 1000) ? '零' : '') + big(rest, true);
  return out;
}
const digits = (s: string) => [...s].map((c) => D[Number(c)] ?? c).join('');

/** 把阿拉伯數字換成念法：350元→三百五十元、3/15→三月十五日、5%→百分之五、12:30→十二點三十分、2026年→二零二六年 */
export function readNumbers(text: string): string {
  return text
    .replace(/(\d{1,2}):(\d{2})/g, (_m, h: string, mi: string) => `${numToCn(Number(h))}點${mi === '00' ? '整' : numToCn(Number(mi)) + '分'}`)
    .replace(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/g, (m, a: string, b: string) => (Number(a) >= 1 && Number(a) <= 12 && Number(b) >= 1 && Number(b) <= 31 ? `${numToCn(Number(a))}月${numToCn(Number(b))}日` : m))
    .replace(/(\d{4})(?=年)/g, (_m, y: string) => digits(y))
    .replace(/(\d+(?:\.\d+)?)\s*[%％]/g, (_m, v: string) => `百分之${readDecimal(v)}`)
    .replace(/\d[\d-]{6,}\d/g, (m) => digits(m.replace(/-/g, '')))
    .replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g, (m) => readDecimal(m.replace(/,/g, '')));
}
function readDecimal(v: string): string {
  const [i, f] = v.split('.');
  return numToCn(Number(i)) + (f ? '點' + digits(f) : '');
}

// ---------- 讀音字典 ----------
export interface ReadRule { from: string; to: string }
/** 每行「原文 => 念法」，最長的先換 */
export function parseReadRules(text: string): ReadRule[] {
  return text.split(/\r?\n/).map((l) => { const at = l.indexOf('=>'); return at > 0 ? { from: l.slice(0, at).trim(), to: l.slice(at + 2).trim() } : null; }).filter((r): r is ReadRule => !!r && !!r.from).slice(0, 100);
}
export function applyReading(text: string, rules: ReadRule[], numbers: boolean): string {
  // 一次掃過：換出來的念法不會再被後面的規則換一次（A=>B、B=>C 時 A 只會變 B）
  const list = [...rules].filter((r) => r.from).sort((a, b) => b.from.length - a.from.length);
  let out = text;
  if (list.length) {
    const map = new Map(list.map((r) => [r.from, r.to]));
    out = text.replace(new RegExp(list.map((r) => r.from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g'), (m) => map.get(m) ?? m);
  }
  return numbers ? readNumbers(out) : out;
}

// ---------- 配音對齊字幕 ----------
export interface VoiceClip { id: string; start: number; in: number; out: number; speed?: number }
export interface CapSpan { start: number; end: number }
/**
 * 配音比字幕長就加快（最多 1.15 倍）。只處理起點跟某句字幕開頭差不到 0.1 秒的配音片段；
 * 加快到上限還是放不下的列在 stillLong。比字幕短的不動。
 */
export function fitToCaptions(clips: VoiceClip[], caps: CapSpan[], maxSpeed = 1.15): { speeds: Map<string, number>; stillLong: string[] } {
  const speeds = new Map<string, number>();
  const stillLong: string[] = [];
  for (const c of clips) {
    const cap = caps.find((x) => Math.abs(x.start - c.start) < 0.1);
    if (!cap) continue;
    const target = cap.end - cap.start;
    const base = c.out - c.in;
    if (target <= 0.2 || base / (c.speed ?? 1) <= target * 1.02) continue;
    const need = base / target;
    const speed = Math.round(Math.min(maxSpeed, need) * 100) / 100;
    speeds.set(c.id, speed);
    if (need > maxSpeed + 0.005) stillLong.push(c.id);
  }
  return { speeds, stillLong };
}

// ---------- 把一段時間從音訊片段裡挖掉（分句重錄用） ----------
export interface CutClip extends VoiceClip { mediaId: string }
/** 在 [a,b] 範圍內挖掉 clips 裡 voiceMedia 的聲音：片段被切成前後兩段，中間空出來給新錄的 */
export function cutAudioRange<T extends CutClip>(clips: T[], voiceMedia: Set<string>, a: number, b: number, newId: () => string): { clips: T[]; cut: number } {
  let cut = 0;
  const out: T[] = [];
  for (const c of clips) {
    const sp = c.speed ?? 1;
    const end = c.start + (c.out - c.in) / sp;
    if (!voiceMedia.has(c.mediaId) || end <= a + 0.02 || c.start >= b - 0.02) { out.push(c); continue; }
    cut++;
    if (c.start < a - 0.05) out.push({ ...c, out: c.in + (a - c.start) * sp });
    if (end > b + 0.05) out.push({ ...c, id: c.start < a - 0.05 ? newId() : c.id, start: b, in: c.in + (b - c.start) * sp });
  }
  return { clips: out, cut };
}

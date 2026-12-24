import type { MediaItem, TransitionType } from './types';

/**
 * 混剪規劃（純計算）：多支素材分析完之後，怎麼排順序、每支留哪幾段、留多久，
 * 都在這裡算。分析（讀影片、辨識語音）在 mixEdit.ts，這裡只吃分析結果，所以改設定可以即時重算。
 */
export type Range = [number, number];
export type MixMode = 'speech' | 'motion' | 'full';

export interface MixSource {
  id: string;
  name: string;
  duration: number;
  /** 拍攝（檔案修改）時間，毫秒 */
  taken: number | null;
  mode: MixMode;
  /** 有人說話時：要留的說話段（素材秒數）與重要度 0–1 */
  speech: { keeps: Range[]; score: number } | null;
  /** 畫面動態：每格間隔與每格的動態分數 */
  motion: { dt: number; scores: number[] } | null;
  quality: { dark: boolean; blur: boolean; shaky: boolean };
  /** 8×8 灰階縮圖，找相似素材用 */
  sig: number[] | null;
  /** 0–1，越高越值得留 */
  importance: number;
  /** 照片：不分析，固定長度顯示 */
  photo?: boolean;
  error?: string;
}

export type MixStyleId = 'custom' | 'travel' | 'food' | 'event' | 'unbox';
export interface MixStyle {
  label: string;
  hint: string;
  perClip: number;
  pieces: 1 | 2 | 3;
  transition: TransitionType | 'none';
  opening: boolean;
  ending: boolean;
  dateCards: boolean;
  order: 'selected' | 'time' | 'name';
}

export const MIX_STYLES: Record<MixStyleId, MixStyle> = {
  custom: { label: '自己調', hint: '照下面的設定', perClip: 6, pieces: 1, transition: 'fade', opening: false, ending: false, dateCards: false, order: 'selected' },
  travel: { label: '旅遊', hint: '依拍攝時間，每支取兩個精彩點，最美的放開頭，最安靜的收尾，分日加日期卡', perClip: 6, pieces: 2, transition: 'fade', opening: true, ending: true, dateCards: true, order: 'time' },
  food: { label: '美食', hint: '每支短短一口，節奏快，轉場乾脆', perClip: 3, pieces: 1, transition: 'zoom', opening: true, ending: false, dateCards: false, order: 'selected' },
  event: { label: '活動紀錄', hint: '依拍攝時間，講話的段落多留一點，分日加日期卡', perClip: 8, pieces: 1, transition: 'fade', opening: false, ending: true, dateCards: true, order: 'time' },
  unbox: { label: '開箱', hint: '依選取順序，講話為主，轉場輕', perClip: 10, pieces: 1, transition: 'fade', opening: false, ending: false, dateCards: false, order: 'selected' },
};

export interface MixSettings {
  order: 'selected' | 'time' | 'name';
  perClip: number;
  targetSec: number | null;
  pieces: 1 | 2 | 3;
  opening: boolean;
  ending: boolean;
  dateCards: boolean;
  dedupe: boolean;
  dropBad: boolean;
  transition: TransitionType | 'none';
  /** 0 = 目前設定；1、2 換一組挑段與開場 */
  seed: number;
  /** 配樂的一個單位（秒，例如兩拍），每支長度對齊它；null = 不對拍 */
  beatSec: number | null;
  /** 每張照片顯示幾秒 */
  photoSec: number;
}

export const DEFAULT_MIX: MixSettings = { order: 'selected', perClip: 6, targetSec: null, pieces: 1, opening: false, ending: false, dateCards: false, dedupe: true, dropBad: true, transition: 'fade', seed: 0, beatSec: null, photoSec: 2.5 };

export const settingsOfStyle = (id: MixStyleId, base: MixSettings = DEFAULT_MIX): MixSettings => {
  const s = MIX_STYLES[id];
  return { ...base, perClip: s.perClip, pieces: s.pieces, transition: s.transition, opening: s.opening, ending: s.ending, dateCards: s.dateCards, order: s.order, seed: 0 };
};

// ---------- 候選段落 ----------

/** 依序保留說話段，累積到上限 */
export function capRanges(ranges: Range[], cap: number): Range[] {
  const out: Range[] = [];
  let total = 0;
  for (const [a, b] of ranges) {
    if (total >= cap - 0.05) break;
    const len = Math.min(b - a, cap - total);
    if (len < 0.15) continue;
    out.push([a, a + len]);
    total += len;
  }
  return out.length ? out : ranges.length ? [ranges[0]] : [];
}

/** 動態最大的幾個不重疊視窗，分數高的在前 */
export function topWindows(motion: { dt: number; scores: number[] }, len: number, count: number, duration: number): Range[] {
  const { dt, scores } = motion;
  const winN = Math.max(1, Math.round(len / dt));
  const sums: number[] = [];
  let sum = 0;
  for (let i = 0; i < scores.length; i++) {
    sum += scores[i];
    if (i >= winN) sum -= scores[i - winN];
    sums[i] = i >= winN - 1 ? sum : -1;
  }
  const taken: Range[] = [];
  const out: Range[] = [];
  const order = sums.map((s, i) => [s, i] as const).filter(([s]) => s >= 0).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    const start = Math.max(0, Math.min(duration - len, (i - winN + 1) * dt));
    const r: Range = [start, Math.min(duration, start + len)];
    if (taken.some(([a, b]) => r[0] < b && r[1] > a)) continue;
    taken.push(r);
    out.push(r);
    if (out.length >= count) break;
  }
  return out;
}

/** 這支素材要留 seconds 秒時的幾種挑法（第 0 個最推薦），每種是依時間排好的幾段 */
export function alternatives(src: MixSource, seconds: number, pieces: 1 | 2 | 3): Range[][] {
  const dur = src.duration;
  if (dur <= seconds + 0.3) return [[[0, dur]]];
  if (src.mode === 'speech' && src.speech?.keeps.length) {
    const k = src.speech.keeps;
    const total = k.reduce((n, [a, b]) => n + b - a, 0);
    const out = [capRanges(k, seconds)];
    if (total > seconds + 0.5) {
      // 從後面往前取、從中間取
      const rev = capRanges([...k].reverse().map(([a, b]) => [a, b] as Range), seconds).reverse();
      out.push(rev);
      const mid = capRanges(k.slice(Math.floor(k.length / 3)), seconds);
      out.push(mid);
    }
    return dedupeAlts(out);
  }
  if (src.motion) {
    const each = Math.max(0.8, seconds / pieces);
    const wins = topWindows(src.motion, each, pieces * 3, dur);
    const out: Range[][] = [];
    for (let s = 0; s < 3; s++) {
      const pick = wins.slice(s, s + pieces);
      if (pick.length === 0) break;
      if (pick.length < pieces && s > 0) break;
      out.push(pick.sort((a, b) => a[0] - b[0]));
    }
    if (out.length) return dedupeAlts(out);
  }
  return [[[0, Math.min(dur, seconds)]], [[Math.max(0, (dur - seconds) / 2), Math.min(dur, (dur + seconds) / 2)]]];
}

const dedupeAlts = (alts: Range[][]) => alts.filter((a, i) => alts.findIndex((b) => JSON.stringify(b) === JSON.stringify(a)) === i);

/** 把幾段調整成總長 len：多了從尾端裁，少了往後（再往前）延伸 */
export function fitRanges(ranges: Range[], len: number, duration: number): Range[] {
  if (!ranges.length) return ranges;
  let out = ranges.map((r) => [...r] as Range);
  let total = out.reduce((n, [a, b]) => n + b - a, 0);
  if (total > len + 0.01) {
    const trimmed: Range[] = [];
    let left = len;
    for (const [a, b] of out) {
      if (left <= 0.05) break;
      const l = Math.min(b - a, left);
      trimmed.push([a, a + l]);
      left -= l;
    }
    return trimmed;
  }
  let need = len - total;
  const last = out[out.length - 1];
  const room = Math.max(0, duration - last[1]);
  const grow = Math.min(room, need);
  last[1] += grow;
  need -= grow;
  if (need > 0.01) {
    const first = out[0];
    const back = Math.min(first[0], need);
    first[0] -= back;
  }
  out = out.filter(([a, b]) => b - a > 0.05);
  return out;
}

// ---------- 秒數分配、排序、開場收尾 ----------

/** 依權重把 total 秒分給每支，每支限制在 [min,max]；多出來或不夠的重新分 */
export function allocate(weights: number[], total: number, min = 1.5, max = 15): number[] {
  const n = weights.length;
  if (!n) return [];
  const out = new Array<number>(n).fill(0);
  const fixed = new Array<boolean>(n).fill(false);
  let left = total;
  for (let round = 0; round < n + 1; round++) {
    const free = weights.map((w, i) => (fixed[i] ? 0 : Math.max(w, 0.05)));
    const sum = free.reduce((a, b) => a + b, 0);
    if (!sum) break;
    let changed = false;
    for (let i = 0; i < n; i++) {
      if (fixed[i]) continue;
      const v = (free[i] / sum) * left;
      if (v < min || v > max) {
        out[i] = v < min ? min : max;
        fixed[i] = true;
        left -= out[i];
        changed = true;
      }
    }
    if (!changed) {
      for (let i = 0; i < n; i++) if (!fixed[i]) out[i] = (free[i] / sum) * left;
      break;
    }
  }
  return out.map((v) => Math.round(v * 10) / 10);
}

export function orderSources(srcs: MixSource[], order: MixSettings['order']): MixSource[] {
  const list = [...srcs];
  if (order === 'name') return list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant', { numeric: true }));
  if (order === 'time') return list.map((s, i) => ({ s, i })).sort((a, b) => (a.s.taken ?? Infinity) - (b.s.taken ?? Infinity) || a.i - b.i).map((x) => x.s);
  return list;
}

/** 最精彩的放開頭，最安靜的放結尾（至少 3 支才動）。seed 1 以上改選第二名 */
export function arrange(list: MixSource[], opts: { opening: boolean; ending: boolean; seed?: number }): MixSource[] {
  if (list.length < 3) return list;
  let out = [...list];
  const rank = (a: MixSource[]) => [...a].sort((x, y) => y.importance - x.importance);
  if (opts.opening) {
    const r = rank(out);
    const pick = r[Math.min(opts.seed ? 1 : 0, r.length - 1)];
    out = [pick, ...out.filter((s) => s !== pick)];
  }
  if (opts.ending) {
    const calm = [...out.slice(1)].sort((x, y) => x.importance - y.importance)[0];
    if (calm) out = [...out.filter((s) => s !== calm), calm];
  }
  return out;
}

// ---------- 相似與品質 ----------

export function similarity(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  const ma = a.reduce((x, y) => x + y, 0) / n;
  const mb = b.reduce((x, y) => x + y, 0) / n;
  if (Math.abs(ma - mb) > 25) return 0;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : 1;
}

/** 重要度高的先留，後面太像的丟掉 */
export function dedupeSources(srcs: MixSource[], threshold = 0.92): { kept: MixSource[]; dropped: { id: string; of: string }[] } {
  const ranked = [...srcs].sort((a, b) => b.importance - a.importance);
  const kept: MixSource[] = [];
  const dropped: { id: string; of: string }[] = [];
  for (const s of ranked) {
    const twin = s.sig ? kept.find((k) => k.sig && similarity(s.sig!, k.sig) >= threshold) : undefined;
    if (twin) dropped.push({ id: s.id, of: twin.id });
    else kept.push(s);
  }
  const keepIds = new Set(kept.map((k) => k.id));
  return { kept: srcs.filter((s) => keepIds.has(s.id)), dropped };
}

export const isBad = (s: MixSource) => s.quality.dark || s.quality.blur || s.quality.shaky;
export const flagsOf = (s: MixSource) => [s.quality.dark && '太暗', s.quality.blur && '模糊', s.quality.shaky && '畫面很晃'].filter(Boolean) as string[];

// ---------- 日期卡 ----------

const md = (t: number) => `${new Date(t).getMonth() + 1}/${new Date(t).getDate()}`;
const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

/** 每個拍攝日的第一支給一張日期卡：多天用「Day 1　3/12」，只有一天就只標日期 */
export function dateLabels(list: MixSource[]): Map<string, string> {
  const out = new Map<string, string>();
  const days: string[] = [];
  for (const s of list) {
    if (s.taken === null) continue;
    const k = dayKey(s.taken);
    if (!days.includes(k)) {
      days.push(k);
      out.set(s.id, '');
    }
  }
  const multi = days.length > 1;
  let n = 0;
  for (const s of list) {
    if (!out.has(s.id) || s.taken === null) continue;
    n++;
    out.set(s.id, multi ? `Day ${n}　${md(s.taken)}` : md(s.taken));
  }
  return out;
}

// ---------- 整份計畫 ----------

export interface MixState {
  /** 使用者拖曳排好的順序（素材 id）；有的話就不再自動排序與開場收尾 */
  order?: string[];
  /** 每支換用第幾種挑法 */
  alt?: Record<string, number>;
  excluded?: string[];
  /** 被自動丟掉的素材，使用者按「加回來」 */
  forced?: string[];
  /** 使用者手動指定的段落（素材秒數），蓋過自動挑法 */
  manual?: Record<string, Range>;
  /** 每支自己的轉場、速度、聲音（沒設定的跟隨整體） */
  per?: Record<string, ItemTune>;
}

export type ItemAudio = 'keep' | 'half' | 'mute';
export interface ItemTune {
  /** 接到前一支的轉場；沒設定 = 跟隨整體 */
  transition?: TransitionType | 'none';
  speed?: number;
  audio?: ItemAudio;
}
export const ITEM_SPEEDS = [0.5, 1, 1.5, 2] as const;
export const AUDIO_LABELS: Record<ItemAudio, string> = { keep: '保留原聲', half: '原聲減半', mute: '靜音' };
/** 改某一支的設定；改回預設的欄位就拿掉，整支都是預設就不留 */
export function setTune(st: MixState, id: string, patch: Partial<Record<keyof ItemTune, ItemTune[keyof ItemTune] | null>>): MixState {
  const cur: Record<string, unknown> = { ...(st.per?.[id] ?? {}), ...patch };
  for (const k of Object.keys(cur)) if (cur[k] === null || cur[k] === undefined || (k === 'speed' && cur[k] === 1)) delete cur[k];
  if (typeof cur.speed === 'number') cur.speed = Math.min(4, Math.max(0.25, cur.speed));
  const per = { ...(st.per ?? {}) };
  if (Object.keys(cur).length) per[id] = cur as ItemTune;
  else delete per[id];
  return { ...st, per };
}

export interface PlanItem {
  id: string;
  name: string;
  mode: MixMode;
  ranges: Range[];
  seconds: number;
  altCount: number;
  alt: number;
  flags: string[];
  label?: string;
  photo?: boolean;
  manual?: boolean;
  duration: number;
  /** 這一支自己的轉場、速度、聲音設定 */
  tune?: ItemTune;
  /** 為什麼這樣挑，給使用者看 */
  reason: string;
  /** 放進時間軸之後的長度（算過速度） */
  outSeconds: number;
}

export interface MixPlan {
  items: PlanItem[];
  dropped: { id: string; name: string; reason: 'dup' | 'bad'; of?: string }[];
  total: number;
}

export function buildPlan(all: MixSource[], s: MixSettings, st: MixState = {}): MixPlan {
  const byId = new Map(all.map((x) => [x.id, x]));
  const excluded = new Set(st.excluded ?? []);
  const forced = new Set(st.forced ?? []);
  const dropped: MixPlan['dropped'] = [];
  let pool = all.filter((x) => !excluded.has(x.id));
  if (s.dropBad && pool.some((x) => !isBad(x))) {
    pool = pool.filter((x) => {
      if (isBad(x) && !forced.has(x.id)) {
        dropped.push({ id: x.id, name: x.name, reason: 'bad' });
        return false;
      }
      return true;
    });
  }
  if (s.dedupe && pool.length > 2) {
    const r = dedupeSources(pool);
    const gone = new Map(r.dropped.map((d) => [d.id, d.of]));
    pool = pool.filter((x) => {
      if (gone.has(x.id) && !forced.has(x.id)) {
        dropped.push({ id: x.id, name: x.name, reason: 'dup', of: byId.get(gone.get(x.id)!)?.name });
        return false;
      }
      return true;
    });
  }
  let list: MixSource[];
  if (st.order?.length) {
    const rank = new Map(st.order.map((id, i) => [id, i]));
    list = [...pool].sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9));
  } else {
    list = arrange(orderSources(pool, s.order), { opening: s.opening, ending: s.ending, seed: s.seed });
  }
  // 照片固定長度；目標總長度扣掉照片之後才分給影片
  const vids = list.filter((x) => !x.photo);
  const photoTotal = (list.length - vids.length) * s.photoSec;
  const alloc = s.targetSec ? allocate(vids.map((x) => 0.3 + x.importance), Math.max(vids.length * 1.5, s.targetSec - photoTotal)) : null;
  const secs = new Map(vids.map((x, i) => [x.id, alloc ? alloc[i] : s.perClip]));
  const labels = s.dateCards ? dateLabels(list) : new Map<string, string>();
  const snap = (v: number) => (s.beatSec && s.beatSec > 0.2 ? Math.max(s.beatSec, Math.round(v / s.beatSec) * s.beatSec) : v);
  const items = list.map<PlanItem>((x) => {
    const man = st.manual?.[x.id];
    const tune = st.per?.[x.id];
    const speed = tune?.speed ?? 1;
    const base = { id: x.id, name: x.name, flags: flagsOf(x), label: labels.get(x.id) || undefined, duration: x.duration, tune };
    const place = (idx: number) => (!st.order?.length && s.opening && idx === 0 ? '放在開頭（最值得看的）' : !st.order?.length && s.ending && idx === list.length - 1 ? '放在結尾（最安靜的）' : '');
    const tail = (extra: string[]) => extra.filter(Boolean).join('，');
    const idxOf = list.indexOf(x);
    if (x.photo) {
      const len = man ? Math.max(0.5, man[1] - man[0]) : snap(s.photoSec);
      return { ...base, mode: 'full', ranges: [[0, len]], seconds: len, outSeconds: len / speed, altCount: 1, alt: 0, photo: true, manual: !!man, reason: tail([man ? '你手動指定長度' : '照片固定長度', place(idxOf)]) };
    }
    const seconds = snap(Math.min(secs.get(x.id) ?? s.perClip, x.duration));
    const alts = alternatives(x, seconds, s.pieces);
    const alt = (((st.alt?.[x.id] ?? 0) + s.seed) % alts.length + alts.length) % alts.length;
    const ranges = man ? [clampRange(man, x.duration)] : fitRanges(alts[alt], Math.min(seconds, x.duration), x.duration);
    const seconds2 = ranges.reduce((n, [a, b]) => n + b - a, 0);
    const why = man ? '你手動指定的段落' : x.mode === 'speech' ? '有人說話，留下說話的段落' : x.mode === 'full' ? '很短，整支保留' : x.motion ? `畫面動態最強的${ranges.length > 1 ? ` ${ranges.length} 段` : '一段'}` : '整支取前段';
    return { ...base, mode: x.mode, ranges, seconds: seconds2, outSeconds: seconds2 / speed, altCount: alts.length, alt, manual: !!man, reason: tail([why, s.beatSec && !man ? '長度對齊配樂拍點' : '', place(idxOf)]) };
  });
  return { items, dropped, total: items.reduce((n, x) => n + x.outSeconds, 0) };
}

export function mixVariants(all: MixSource[], s: MixSettings, st: MixState = {}): { label: string; settings: MixSettings; plan: MixPlan }[] {
  return [
    { label: '目前設定', seed: 0 },
    { label: '換一組挑段', seed: 1 },
    { label: '再換一組', seed: 2 },
  ].map((v) => {
    const settings = { ...s, seed: v.seed };
    return { label: v.label, settings, plan: buildPlan(all, settings, st) };
  });
}

// ---------- 手動微調、照片、配樂循環 ----------

/** 把使用者輸入的段落限制在素材範圍內，至少 0.5 秒 */
export function clampRange([a, b]: Range, duration: number, min = 0.5): Range {
  const len = Math.min(Math.max(b - a, min), duration);
  const start = Math.max(0, Math.min(a, duration - len));
  return [start, start + len];
}

/** 照片當作一支不用分析的素材：固定長度，不比對相似度也不判斷畫質 */
export function photoSource(m: Pick<MediaItem, 'id' | 'name' | 'taken'>, seconds: number): MixSource {
  return { id: m.id, name: m.name, duration: seconds, taken: m.taken ?? null, mode: 'full', speech: null, motion: null, quality: { dark: false, blur: false, shaky: false }, sig: null, importance: 0.35, photo: true };
}

/**
 * 配樂比混剪短時重複播放：每一輪都從第一拍（offset）開始，湊滿 length 秒。
 * 回傳每一段在混剪內的起點（at）與音樂的 in/out。
 */
export function musicSegments(length: number, musicDuration: number, offset: number): { at: number; in: number; out: number }[] {
  const unit = musicDuration - offset;
  if (unit < 1 || length <= 0) return [];
  const out: { at: number; in: number; out: number }[] = [];
  let at = 0;
  while (at < length - 0.05 && out.length < 60) {
    const len = Math.min(unit, length - at);
    out.push({ at, in: offset, out: offset + len });
    at += len;
  }
  return out;
}

export interface PlanSummary {
  total: number;
  /** 實際會有幾個轉場（第一支沒有，每支設「不加」的也不算） */
  transitions: number;
  dropped: number;
  warnings: string[];
}
/** 計畫頂端的總覽：總長、轉場數、略過幾支，以及跟目標差很多時的提醒 */
export function planSummary(plan: MixPlan, s: Pick<MixSettings, 'targetSec' | 'transition'>): PlanSummary {
  const transitions = plan.items.filter((it, i) => i > 0 && (it.tune?.transition ?? s.transition) !== 'none').length;
  const warnings: string[] = [];
  if (s.targetSec && plan.items.length) {
    const diff = plan.total - s.targetSec;
    if (Math.abs(diff) > Math.max(3, s.targetSec * 0.15)) warnings.push(`比目標 ${s.targetSec} 秒${diff > 0 ? '長' : '短'}了約 ${Math.round(Math.abs(diff))} 秒（每支的速度與微調會改變總長）`);
  }
  const fast = plan.items.filter((it) => (it.tune?.speed ?? 1) > 1).length;
  if (fast) warnings.push(`有 ${fast} 支加快，講話的聲音會變調，要保留講話請維持原速`);
  if (plan.dropped.length) warnings.push(`有 ${plan.dropped.length} 支沒有用到（太像或畫質不佳），可以在下面加回來`);
  return { total: plan.total, transitions, dropped: plan.dropped.length, warnings };
}

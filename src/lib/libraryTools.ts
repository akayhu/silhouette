/** 素材庫進階工具：找重複、合併、集合篩選、預設入出點、整批匯出清單（純函式） */
import type { MediaItem } from './types';

// ---------- 找重複 ----------
export interface DupGroup {
  key: string;
  items: MediaItem[];
  /** 建議保留哪一個：用得最多的，一樣多就留最早加入的 */
  keep: string;
}

const dupKey = (m: MediaItem): string | null => {
  if (m.origin === 'stem' || m.sticker || m.builtin) return null;
  if (m.local?.size) return `f|${m.kind}|${m.local.fileName}|${m.local.size}|${Math.round(m.duration * 10)}`;
  // 沒有原檔資訊（例如擷取的畫面、舊專案）：名稱、長度、尺寸都一樣才算
  if (m.duration > 0 || m.width) return `n|${m.kind}|${m.name}|${Math.round(m.duration * 10)}|${m.width ?? 0}x${m.height ?? 0}`;
  return null;
};

export function findDuplicateGroups(list: MediaItem[], uses: Map<string, number>): DupGroup[] {
  const map = new Map<string, MediaItem[]>();
  for (const m of list) {
    const k = dupKey(m);
    if (k) map.set(k, [...(map.get(k) ?? []), m]);
  }
  return [...map]
    .filter(([, items]) => items.length > 1)
    .map(([key, items]) => {
      const keep = [...items].sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0) || (a.added ?? 0) - (b.added ?? 0))[0].id;
      return { key, items, keep };
    });
}

interface MergeData {
  media: MediaItem[];
  clips: { mediaId: string }[];
  audio: { mediaId: string }[];
  overlays: { mediaId: string }[];
  stickers: { mediaId?: string }[];
  scenes?: { of: string }[];
  backdrop?: { mediaId?: string };
  cover?: { mediaId?: string };
}

/** 合併重複：用到被丟掉那份的地方，全部改接到保留的那份，再把多的移除。keeps：丟掉的 id → 保留的 id */
export function mergeDuplicates<T extends MergeData>(d: T, keeps: Map<string, string>): T {
  const to = (id: string) => keeps.get(id) ?? id;
  const fix = <X extends { mediaId: string }>(x: X): X => (keeps.has(x.mediaId) ? { ...x, mediaId: to(x.mediaId) } : x);
  return {
    ...d,
    media: d.media.filter((m) => !keeps.has(m.id)),
    clips: d.clips.map(fix),
    audio: d.audio.map(fix),
    overlays: d.overlays.map(fix),
    stickers: d.stickers.map((k) => (k.mediaId && keeps.has(k.mediaId) ? { ...k, mediaId: to(k.mediaId) } : k)),
    // 被丟掉那份的場景分段屬於它自己的畫面，一起拿掉
    scenes: d.scenes?.filter((s) => !keeps.has(s.of)),
    backdrop: d.backdrop?.mediaId && keeps.has(d.backdrop.mediaId) ? { ...d.backdrop, mediaId: to(d.backdrop.mediaId) } : d.backdrop,
    cover: d.cover?.mediaId && keeps.has(d.cover.mediaId) ? { ...d.cover, mediaId: to(d.cover.mediaId) } : d.cover,
  };
}

/** 從重複群組算出「丟掉 → 保留」的對照；choice 可以覆蓋建議（群組 key → 要保留的 id） */
export function keepMap(groups: DupGroup[], choice: Record<string, string> = {}): Map<string, string> {
  const out = new Map<string, string>();
  for (const g of groups) {
    const keep = g.items.some((m) => m.id === choice[g.key]) ? choice[g.key] : g.keep;
    for (const m of g.items) if (m.id !== keep) out.set(m.id, keep);
  }
  return out;
}

// ---------- 集合篩選 ----------
export type Collection = 'all' | 'recent' | 'many' | 'fav' | 'missing';
export const COLLECTIONS: { id: Collection; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'recent', label: '最近加入' },
  { id: 'many', label: '常用（3 次以上）' },
  { id: 'fav', label: '收藏' },
  { id: 'missing', label: '缺檔' },
];
export const RECENT_DAYS = 7;
export const MANY_USES = 3;

export function inCollection(m: MediaItem, c: Collection, ctx: { uses: Map<string, number>; now: number; missing: (m: MediaItem) => boolean }): boolean {
  switch (c) {
    case 'recent':
      return !!m.added && ctx.now - m.added <= RECENT_DAYS * 86_400_000;
    case 'many':
      return (ctx.uses.get(m.id) ?? 0) >= MANY_USES;
    case 'fav':
      return !!m.fav;
    case 'missing':
      return ctx.missing(m);
    default:
      return true;
  }
}

// ---------- 預設入點與出點 ----------
export interface DefaultRange {
  in: number;
  out: number;
}
/** 整理成合法的範圍：落在素材長度內、至少 0.1 秒；等於整段就不用記 */
export function cleanRange(r: DefaultRange | undefined, duration: number): DefaultRange | undefined {
  if (!r || !Number.isFinite(r.in) || !Number.isFinite(r.out) || duration <= 0) return undefined;
  const a = Math.max(0, Math.min(r.in, duration - 0.1));
  const b = Math.min(duration, Math.max(r.out, a + 0.1));
  if (a < 0.05 && b > duration - 0.05) return undefined;
  return { in: a, out: b };
}
/** 插入時用的範圍：呼叫端指定的優先，其次素材記住的預設；圖片不用 */
export const rangeFor = (m: Pick<MediaItem, 'kind' | 'duration' | 'defaultRange'>, explicit?: DefaultRange): DefaultRange | undefined =>
  m.kind === 'image' ? undefined : explicit ?? cleanRange(m.defaultRange, m.duration);

// ---------- 比較後的整理 ----------
export const SPARE_TAG = '備用';
/** 選了「用這個」：它加星，另一個標成備用 */
export function applyComparePick(list: MediaItem[], winner: string, loser: string): MediaItem[] {
  return list.map((m) => {
    if (m.id === winner) return { ...m, fav: true, tags: (m.tags ?? []).filter((t) => t !== SPARE_TAG) };
    if (m.id === loser) {
      const tags = m.tags ?? [];
      const { fav: _f, ...rest } = m;
      return { ...rest, tags: tags.includes(SPARE_TAG) || tags.length >= 8 ? tags : [...tags, SPARE_TAG] };
    }
    return m;
  });
}

// ---------- 匯出清單 ----------
const csvCell = (v: unknown) => {
  let s = v == null ? '' : String(v);
  // 避免在試算表裡被當成公式執行
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const KIND: Record<string, string> = { video: '影片', image: '圖片', audio: '音訊' };

export function mediaListCsv(list: MediaItem[], uses: Map<string, number>, missing: (m: MediaItem) => boolean): string {
  const head = ['名稱', '類型', '長度（秒）', '寬', '高', '資料夾', '標籤', '收藏', '時間軸使用次數', '檔案大小（位元組）', '狀態', '備註'];
  const rows = list.map((m) => [
    m.name,
    KIND[m.kind] ?? m.kind,
    m.kind === 'image' ? '' : Math.round(m.duration * 100) / 100,
    m.width ?? '',
    m.height ?? '',
    m.folder ?? '',
    (m.tags ?? []).join(' '),
    m.fav ? '是' : '',
    uses.get(m.id) ?? 0,
    m.local?.size ?? '',
    missing(m) ? '缺檔' : '',
    m.note ?? '',
  ]);
  // 開頭的 BOM 讓 Excel 正確辨識中文
  return '\ufeff' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

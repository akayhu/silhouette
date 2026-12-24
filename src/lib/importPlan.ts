/** 加入素材的流程用到的純函式：並行處理、空間檢查、失敗彙總、完成摘要、自動分資料夾 */

// ---------- 並行處理 ----------
export type Settled<R> = { status: 'done'; value: R } | { status: 'failed'; error: unknown } | { status: 'skipped' };

/**
 * 同時最多處理 limit 個。signal 中止後不再開始新的（進行中的會做完），沒開始的標成 skipped。
 * onOrdered 會依原本的順序呼叫（前面的做完才輪到後面的），所以「第一個檔案放上時間軸」這類順序相依的事不會亂。
 */
export async function runPool<T, R>(
  items: T[],
  worker: (item: T, index: number) => Promise<R>,
  opts: { limit: number; signal?: AbortSignal; onOrdered?: (index: number, result: Settled<R>) => void },
): Promise<Settled<R>[]> {
  const results: (Settled<R> | undefined)[] = new Array(items.length).fill(undefined);
  let next = 0;
  let released = 0;
  const release = () => {
    while (released < items.length && results[released]) opts.onOrdered?.(released, results[released]!), released++;
  };
  const runner = async () => {
    for (;;) {
      if (opts.signal?.aborted) return;
      const i = next++;
      if (i >= items.length) return;
      try {
        results[i] = { status: 'done', value: await worker(items[i], i) };
      } catch (error) {
        results[i] = { status: 'failed', error };
      }
      release();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.limit, items.length)) }, runner));
  for (let i = 0; i < items.length; i++) results[i] ??= { status: 'skipped' };
  release();
  return results as Settled<R>[];
}

const MB = 1024 * 1024;
const GB = 1024 * MB;

/** 檔案越大同時處理越少，避免吃光記憶體 */
export function pickConcurrency(sizes: number[]): number {
  const max = Math.max(0, ...sizes);
  const total = sizes.reduce((a, b) => a + b, 0);
  if (max > GB) return 1;
  if (max > 300 * MB || total > 3 * GB) return 2;
  return 3;
}

// ---------- 空間 ----------
export function bytesText(n: number): string {
  if (n >= GB) return `${(n / GB).toFixed(1)} GB`;
  if (n >= MB) return `${Math.round(n / MB)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

export interface SpaceCheck { ok: boolean; need: number; free: number }
/** 這批檔案加進來，這台裝置的瀏覽器空間夠不夠；抓不到用量資訊就當作夠（真的不夠時存檔會失敗並提示） */
export function checkSpace(total: number, usage: { used: number; quota: number } | null): SpaceCheck {
  if (!usage) return { ok: true, need: total, free: Infinity };
  const free = Math.max(0, usage.quota - usage.used);
  const margin = Math.max(50 * MB, total * 0.1);
  return { ok: total + margin <= free, need: total, free };
}

// ---------- 結果彙總 ----------
export interface BatchReport {
  added: number;
  reused: number;
  failed: { name: string; message: string }[];
  skipped: number;
  bytes: number;
}
export const emptyReport = (): BatchReport => ({ added: 0, reused: 0, failed: [], skipped: 0, bytes: 0 });

export function summarizeBatch(r: BatchReport): string {
  const parts = [r.added && `新增 ${r.added} 個`, r.reused && `沿用 ${r.reused} 個`, r.failed.length && `失敗 ${r.failed.length} 個`, r.skipped && `略過 ${r.skipped} 個（已取消）`].filter(Boolean);
  if (!parts.length) return '沒有加入任何檔案';
  return parts.join('、') + (r.bytes ? `，共 ${bytesText(r.bytes)}` : '');
}

/** 相同原因的失敗併成一組，多的排前面 */
export function groupErrors(failed: { name: string; message: string }[]): { message: string; names: string[] }[] {
  const map = new Map<string, string[]>();
  // 錯誤說明裡常帶著檔名（「讀不了「a.txt」…」），先換掉，原因一樣的才會併在一起
  for (const f of failed) {
    const key = f.message.split(`「${f.name}」`).join('「這個檔案」').split(f.name).join('這個檔案');
    map.set(key, [...(map.get(key) ?? []), f.name]);
  }
  return [...map.entries()].map(([message, names]) => ({ message, names })).sort((a, b) => b.names.length - a.names.length);
}

// ---------- 自動分資料夾 ----------
export type FolderMode = 'none' | 'date' | 'type';
export const FOLDER_MODES: { id: FolderMode; label: string }[] = [
  { id: 'none', label: '不分' },
  { id: 'date', label: '依拍攝日期' },
  { id: 'type', label: '依類型' },
];
export const validFolderMode = (v: unknown): FolderMode => (FOLDER_MODES.some((m) => m.id === v) ? (v as FolderMode) : 'none');

const KIND_FOLDER = { video: '影片', image: '圖片', audio: '音訊' } as const;
const pad = (n: number) => String(n).padStart(2, '0');

export function autoFolder(mode: FolderMode, info: { kind: 'video' | 'image' | 'audio'; taken?: number; added?: number }): string | null {
  if (mode === 'type') return KIND_FOLDER[info.kind];
  if (mode === 'date') {
    const t = info.taken ?? info.added;
    if (!t) return '未知日期';
    const d = new Date(t);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  return null;
}

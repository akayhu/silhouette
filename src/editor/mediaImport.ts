/** 加入檔案的共用流程：讀不了給說明、重複的先問、拖放和貼上放到時間軸 */
import { create } from 'zustand';
import { uid } from '../lib/format';
import { readLocalFile, storageUsage } from '../lib/localMedia';
import { kindOf } from '../lib/media';
import { sampleRanges, unreadableHint } from '../lib/mediaFiles';
import type { MediaItem } from '../lib/types';
import { autoFolder, checkSpace, emptyReport, pickConcurrency, runPool, validFolderMode, type BatchReport, type FolderMode } from '../lib/importPlan';
import { useEditor } from './store';

export interface ImportEntry { file: File; folder?: string | null }

export const useImports = create<{
  busy: { key: string; name: string; progress: number }[];
  ask: { fileName: string; existing: string; answer: (v: 'reuse' | 'add') => void } | null;
  /** 空間可能不夠時的確認 */
  space: { need: number; free: number; answer: (go: boolean) => void } | null;
  /** 這一批正在跑：可以取消剩下的 */
  running: { total: number; abort: () => void } | null;
  /** 一批處理完的結果（多個檔案、或有失敗時顯示），和可以重試的失敗檔案 */
  result: { report: BatchReport; retry: ImportEntry[] } | null;
}>(() => ({ busy: [], ask: null, space: null, running: null, result: null }));

/** 自動分資料夾的選擇，記在這台瀏覽器 */
const FOLDER_KEY = 'pianke:auto-folder';
export const getFolderMode = (): FolderMode => {
  try {
    return validFolderMode(localStorage.getItem(FOLDER_KEY));
  } catch {
    return 'none';
  }
};
export const setFolderMode = (m: FolderMode) => {
  try {
    localStorage.setItem(FOLDER_KEY, m);
  } catch {
    /* 只在這次有效 */
  }
};

/** 處理中的檔案會顯示在畫面上；work 可以回報進度（0–1，分段估計，不是逐位元組） */
export async function withBusy<T>(name: string, work: (progress: (p: number) => void) => Promise<T>): Promise<T> {
  const key = uid();
  useImports.setState((s) => ({ busy: [...s.busy, { key, name, progress: 0.05 }] }));
  const progress = (p: number) => useImports.setState((s) => ({ busy: s.busy.map((b) => (b.key === key ? { ...b, progress: p } : b)) }));
  try {
    return await work(progress);
  } finally {
    useImports.setState((s) => ({ busy: s.busy.filter((b) => b.key !== key) }));
  }
}

async function sameContent(a: Blob, b: Blob) {
  for (const [from, to] of sampleRanges(a.size)) {
    const [x, y] = await Promise.all([a.slice(from, to).arrayBuffer(), b.slice(from, to).arrayBuffer()]);
    const u = new Uint8Array(x);
    const v = new Uint8Array(y);
    if (u.length !== v.length || u.some((n, i) => n !== v[i])) return false;
  }
  return true;
}

/** 素材庫裡的同一個檔案：比內容（改過檔名也認得出）；存檔讀不到時才比檔名和大小 */
export async function findSame(file: File): Promise<MediaItem | undefined> {
  for (const m of useEditor.getState().data.media) {
    if (m.origin === 'stem' || m.local?.size !== file.size) continue;
    const stored = await readLocalFile(m.id);
    if (stored ? await sameContent(stored.blob, file) : m.local.fileName === file.name) return m;
  }
}

let asking: Promise<unknown> = Promise.resolve();
function askDuplicate(fileName: string, existing: string) {
  const next = asking.then(
    () =>
      new Promise<'reuse' | 'add'>((resolve) => {
        useImports.setState({
          ask: {
            fileName,
            existing,
            answer: (v) => {
              useImports.setState({ ask: null });
              resolve(v);
            },
          },
        });
      }),
  );
  asking = next;
  return next;
}

/** 回傳素材庫裡的素材（新加的或沿用的）；讀不了會丟出帶說明的錯誤 */
export async function importOrReuse(file: File, add: (file: File) => Promise<MediaItem>): Promise<{ media: MediaItem; reused: boolean }> {
  if (!kindOf(file)) throw new Error(unreadableHint(file.name, file.type));
  const same = await findSame(file);
  if (same && (await askDuplicate(file.name, same.name)) === 'reuse') return { media: same, reused: true };
  return { media: await add(file), reused: false };
}

let spaceAsking: Promise<unknown> = Promise.resolve();
function askSpace(need: number, free: number) {
  const next = spaceAsking.then(() => new Promise<boolean>((resolve) => useImports.setState({ space: { need, free, answer: (go) => (useImports.setState({ space: null }), resolve(go)) } })));
  spaceAsking = next;
  return next;
}

/**
 * 一批檔案加進素材庫：先檢查空間、同時處理幾個、可以取消剩下的、失敗彙總成一份結果。
 * onItem 依檔案原本的順序呼叫（不會因為後面的先做完而亂掉）。
 */
export async function importBatch(
  entries: ImportEntry[],
  add: (file: File) => Promise<MediaItem>,
  onItem?: (entry: ImportEntry, media: MediaItem, reused: boolean) => void,
): Promise<BatchReport> {
  const report = emptyReport();
  if (!entries.length) return report;
  const total = entries.reduce((a, e) => a + e.file.size, 0);
  const space = checkSpace(total, await storageUsage());
  if (!space.ok && !(await askSpace(space.need, space.free))) {
    report.skipped = entries.length;
    useImports.setState({ result: { report, retry: [] } });
    return report;
  }
  const ac = new AbortController();
  useImports.setState({ running: { total: entries.length, abort: () => ac.abort() }, result: null });
  const mode = getFolderMode();
  try {
    const results = await runPool(
      entries,
      async (entry) => {
        const r = await importOrReuse(entry.file, add);
        if (!r.reused) {
          const folder = entry.folder ?? autoFolder(mode, { kind: r.media.kind, taken: r.media.taken, added: r.media.added });
          if (folder) useEditor.getState().commit((d) => ({ ...d, media: d.media.map((x) => (x.id === r.media.id ? { ...x, folder } : x)) }));
        }
        return r;
      },
      {
        limit: pickConcurrency(entries.map((e) => e.file.size)),
        signal: ac.signal,
        onOrdered: (i, res) => {
          if (res.status === 'done') onItem?.(entries[i], res.value.media, res.value.reused);
        },
      },
    );
    const retry: ImportEntry[] = [];
    results.forEach((res, i) => {
      if (res.status === 'done') {
        if (res.value.reused) report.reused++;
        else (report.added++, (report.bytes += entries[i].file.size));
      } else if (res.status === 'failed') {
        report.failed.push({ name: entries[i].file.name, message: (res.error as Error)?.message ?? '無法加入' });
        retry.push(entries[i]);
      } else report.skipped++;
    });
    // 只有一個檔案而且成功時不另外跳摘要
    if (entries.length > 1 || report.failed.length || report.skipped) useImports.setState({ result: { report, retry } });
    return report;
  } finally {
    useImports.setState({ running: null });
  }
}

/** 重試上次失敗的檔案（只加進素材庫，不自動放上時間軸） */
export function retryFailed() {
  const r = useImports.getState().result;
  if (!r?.retry.length) return;
  useImports.setState({ result: null });
  void importBatch(r.retry, (f) => import('./panels/MediaPanel').then((m) => m.importMediaFile(f)));
}

/** 加入檔案的共用流程：讀不了給說明、重複的先問、拖放和貼上放到時間軸 */
import { create } from 'zustand';
import { uid } from '../lib/format';
import { readLocalFile } from '../lib/localMedia';
import { kindOf } from '../lib/media';
import { sampleRanges, unreadableHint } from '../lib/mediaFiles';
import type { MediaItem } from '../lib/types';
import { useEditor } from './store';

export const useImports = create<{
  busy: { key: string; name: string }[];
  ask: { fileName: string; existing: string; answer: (v: 'reuse' | 'add') => void } | null;
}>(() => ({ busy: [], ask: null }));

/** 處理中的檔案會顯示在畫面上 */
export async function withBusy<T>(name: string, work: () => Promise<T>): Promise<T> {
  const key = uid();
  useImports.setState((s) => ({ busy: [...s.busy, { key, name }] }));
  try {
    return await work();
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

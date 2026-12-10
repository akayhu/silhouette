import { hashOf, isDuplicate, MAX_SNAPSHOTS, toPrune, type Snapshot } from './historyCore';
import { uid } from './format';
import type { ProjectData } from './types';

/**
 * 專案版本歷史：存在這台電腦的瀏覽器（IndexedDB `pianke-history`），不上傳。
 * 每個專案最多保留 20 份；自動存檔會先被淘汰。
 */
function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('pianke-history', 1);
    open.onupgradeneeded = () => {
      const s = open.result.createObjectStore('snapshots', { keyPath: 'id' });
      s.createIndex('projectId', 'projectId');
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('snapshots', mode);
      const request = run(tx.objectStore('snapshots'));
      tx.oncomplete = () => (db.close(), resolve(request.result));
      tx.onerror = tx.onabort = () => (db.close(), reject(tx.error));
    };
  });
}

export async function listSnapshots(projectId: string): Promise<Snapshot[]> {
  const rows = await store('readonly', (s) => s.index('projectId').getAll(projectId) as IDBRequest<Snapshot[]>).catch(() => [] as Snapshot[]);
  return rows.sort((a, b) => b.at - a.at);
}

/** 存一份目前的版本；和最新一份一模一樣就略過。回傳是否真的存了 */
export async function addSnapshot(projectId: string, label: string, data: ProjectData): Promise<boolean> {
  const json = JSON.stringify(data);
  const hash = hashOf(json);
  const existing = await listSnapshots(projectId);
  if (isDuplicate(existing[0], hash)) return false;
  const mainClips = data.clips.length;
  const snap: Snapshot = { id: uid() + uid(), projectId, label, at: Date.now(), data: JSON.parse(json), clips: mainClips, duration: data.duration, hash };
  await store('readwrite', (s) => s.put(snap));
  const drop = toPrune([snap, ...existing], MAX_SNAPSHOTS);
  for (const id of drop) await store('readwrite', (s) => s.delete(id)).catch(() => {});
  return true;
}

/** 所有專案的版本紀錄（清空間前要確認哪些素材還被版本用到）；讀不到就丟出錯誤 */
export const allSnapshots = () => store('readonly', (s) => s.getAll() as IDBRequest<Snapshot[]>);

export const removeSnapshot = (id: string) => store('readwrite', (s) => s.delete(id));

export async function clearSnapshots(projectId: string) {
  for (const s of await listSnapshots(projectId)) await removeSnapshot(s.id).catch(() => {});
}

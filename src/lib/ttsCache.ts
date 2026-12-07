/** 配音快取：同樣的文字、聲音、語速不重複合成。存在這台裝置的瀏覽器裡（IndexedDB），最多保留 300 句 */
const MAX = 300;
function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('pianke-tts-cache', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('s', { keyPath: 'key' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
const done = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

export async function getCached(key: string): Promise<Blob | null> {
  try {
    const d = await db();
    const row = await done<{ blob: Blob } | undefined>(d.transaction('s').objectStore('s').get(key));
    d.close();
    return row?.blob ?? null;
  } catch { return null; }
}
export async function cachedKeys(): Promise<Set<string>> {
  try {
    const d = await db();
    const keys = await done<IDBValidKey[]>(d.transaction('s').objectStore('s').getAllKeys());
    d.close();
    return new Set(keys.map(String));
  } catch { return new Set(); }
}
export async function putCached(key: string, blob: Blob): Promise<void> {
  try {
    const d = await db();
    await done(d.transaction('s', 'readwrite').objectStore('s').put({ key, blob, at: Date.now() }));
    const rows = await done<{ key: string; at: number }[]>(d.transaction('s').objectStore('s').getAll());
    if (rows.length > MAX) {
      const store = d.transaction('s', 'readwrite').objectStore('s');
      for (const r of rows.sort((a, b) => a.at - b.at).slice(0, rows.length - MAX)) store.delete(r.key);
    }
    d.close();
  } catch { /* 存不了就當沒有快取 */ }
}

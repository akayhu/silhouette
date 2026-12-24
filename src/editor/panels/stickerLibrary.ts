/** 我的貼紙：圖片存在這台裝置的 IndexedDB，跨專案重複使用；加到影片時才複製成專案素材 */
import { uid } from '../../lib/format';
import { saveLocalFile } from '../../lib/localMedia';
import type { MediaItem } from '../../lib/types';
import { useEditor } from '../store';

export interface OwnSticker {
  id: string;
  name: string;
  blob: Blob;
  width: number;
  height: number;
  at: number;
}

const MAX_SIDE = 640;
export const MAX_OWN = 60;

function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('pianke-stickers', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('stickers', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('stickers', mode);
      const req = work(tx.objectStore('stickers'));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const listOwn = async () => ((await run('readonly', (s) => s.getAll())) as OwnSticker[]).sort((a, b) => b.at - a.at);
export const removeOwn = (id: string) => run('readwrite', (s) => s.delete(id));

/** 縮到長邊 640 以內、存成 PNG（保留透明背景） */
export async function addOwn(file: File): Promise<OwnSticker> {
  const bitmap = await createImageBitmap(file);
  const k = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * k));
  canvas.height = Math.max(1, Math.round(bitmap.height * k));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('圖片轉檔失敗'))), 'image/png'));
  const item: OwnSticker = { id: uid(), name: file.name.replace(/\.[^.]+$/, '').slice(0, 20) || '我的貼紙', blob, width: canvas.width, height: canvas.height, at: Date.now() };
  await run('readwrite', (s) => s.put(item));
  return item;
}

/** 已經畫好的圖（例如自訂文字標籤）直接存進我的貼紙 */
export async function addOwnBlob(blob: Blob, name: string, width: number, height: number): Promise<OwnSticker> {
  const item: OwnSticker = { id: uid(), name: name.slice(0, 20) || '我的標籤', blob, width, height, at: Date.now() };
  await run('readwrite', (s) => s.put(item));
  return item;
}

/** 專案裡代表這張貼紙的素材（已經有就重複使用） */
export async function ownMedia(own: OwnSticker): Promise<MediaItem> {
  const prefix = `stk-${own.id}-`;
  const found = useEditor.getState().data.media.find((m) => m.id.startsWith(prefix));
  if (found) return found;
  const id = prefix + uid();
  const { url, local } = await saveLocalFile(id, own.blob, `${own.name}.png`);
  return { id, name: own.name, kind: 'image', url, local, origin: 'upload', sticker: true, duration: 5, width: own.width, height: own.height };
}

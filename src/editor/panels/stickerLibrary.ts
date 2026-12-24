/** 我的貼紙：圖片存在這台裝置的 IndexedDB，跨專案重複使用；加到影片時才複製成專案素材 */
import { uid } from '../../lib/format';
import { cleanFolder, cleanName, cleanProcess, DEFAULT_PROCESS, processedSize, trimBox, type BundleSticker, type ProcessOpts } from '../../lib/ownKit';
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
  /** 資料夾、用過幾次、上次用的時間 */
  folder?: string;
  used?: number;
  usedAt?: number;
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

/** 讀取、改欄位後寫回（改名、搬資料夾、記錄使用次數） */
export async function updateOwn(id: string, patch: Partial<Pick<OwnSticker, 'name' | 'folder' | 'used' | 'usedAt'>>): Promise<void> {
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('stickers', 'readwrite');
      const store = tx.objectStore('stickers');
      const get = store.get(id);
      get.onsuccess = () => {
        const cur = get.result as OwnSticker | undefined;
        if (!cur) return;
        const next = { ...cur, ...patch };
        if (!next.folder) delete next.folder;
        store.put(next);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** 裁透明邊、加白邊、圓角、縮小；回傳處理好的畫布 */
export function processToCanvas(bitmap: CanvasImageSource & { width: number; height: number }, raw: Partial<ProcessOpts>): HTMLCanvasElement {
  const o = cleanProcess(raw);
  const src = document.createElement('canvas');
  src.width = Math.max(1, bitmap.width);
  src.height = Math.max(1, bitmap.height);
  const sg = src.getContext('2d', { willReadFrequently: true })!;
  sg.drawImage(bitmap, 0, 0);
  let box = { x: 0, y: 0, w: src.width, h: src.height };
  if (o.trim) box = trimBox(sg.getImageData(0, 0, src.width, src.height).data, src.width, src.height) ?? box;
  const size = processedSize(box, o);
  const cw = Math.max(1, size.w - size.pad * 2), ch = Math.max(1, size.h - size.pad * 2);
  const out = document.createElement('canvas');
  out.width = size.w;
  out.height = size.h;
  const g = out.getContext('2d')!;
  if (size.pad > 0) {
    // 白邊：把圖形染白，往四周 24 個方向各畫一次，再把原圖蓋上去
    const white = document.createElement('canvas');
    white.width = cw; white.height = ch;
    const wg = white.getContext('2d')!;
    wg.drawImage(src, box.x, box.y, box.w, box.h, 0, 0, cw, ch);
    wg.globalCompositeOperation = 'source-in';
    wg.fillStyle = '#fff';
    wg.fillRect(0, 0, cw, ch);
    for (let a = 0; a < 24; a++) {
      const r = (a / 24) * Math.PI * 2;
      g.drawImage(white, size.pad + Math.cos(r) * size.pad, size.pad + Math.sin(r) * size.pad);
    }
  }
  g.drawImage(src, box.x, box.y, box.w, box.h, size.pad, size.pad, cw, ch);
  if (o.round <= 0) return out;
  const round = document.createElement('canvas');
  round.width = out.width; round.height = out.height;
  const rg = round.getContext('2d')!;
  rg.beginPath();
  rg.roundRect(0, 0, out.width, out.height, (Math.min(out.width, out.height) * o.round) / 100);
  rg.clip();
  rg.drawImage(out, 0, 0);
  return round;
}
const toBlob = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('圖片轉檔失敗'))), 'image/png'));
/** 預覽用：處理後的小圖網址（用完要自己 revoke） */
export async function previewOwn(file: File, o: Partial<ProcessOpts>): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try { return URL.createObjectURL(await toBlob(processToCanvas(bitmap, o))); } finally { bitmap.close(); }
}

/** 縮到長邊 640 以內（可選裁邊、白邊、圓角）、存成 PNG（保留透明背景）；GIF 只會存第一格 */
export async function addOwn(file: File, process: Partial<ProcessOpts> = DEFAULT_PROCESS): Promise<OwnSticker> {
  const bitmap = await createImageBitmap(file);
  const canvas = processToCanvas(bitmap, process);
  bitmap.close();
  const blob = await toBlob(canvas);
  const item: OwnSticker = { id: uid(), name: cleanName(file.name.replace(/\.[^.]+$/, '')), blob, width: canvas.width, height: canvas.height, at: Date.now() };
  await run('readwrite', (s) => s.put(item));
  return item;
}

const blobToBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] ?? ''); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
export async function exportOwnStickers(): Promise<BundleSticker[]> {
  const list = await listOwn();
  return Promise.all(list.map(async (o) => ({ id: o.id, name: o.name, ...(o.folder ? { folder: o.folder } : {}), width: o.width, height: o.height, data: await blobToBase64(o.blob) })));
}
/** 匯入：每張都換新編號，回傳 舊編號 → 新編號 */
export async function importOwnStickers(list: BundleSticker[]): Promise<Record<string, string>> {
  const map: Record<string, string> = {};
  for (const s of list) {
    const bin = atob(s.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const item: OwnSticker = { id: uid(), name: cleanName(s.name), ...(s.folder ? { folder: cleanFolder(s.folder) } : {}), blob: new Blob([bytes], { type: 'image/png' }), width: s.width, height: s.height, at: Date.now() };
    await run('readwrite', (st) => st.put(item));
    map[s.id] = item.id;
  }
  return map;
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

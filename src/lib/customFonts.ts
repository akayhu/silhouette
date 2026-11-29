/** 使用者匯入的字型：只存在這台瀏覽器（所有專案共用），不上傳 */

export interface CustomFont {
  family: string;
  label: string;
}

export const MAX_FONT_BYTES = 20 * 1024 * 1024;
const FONT_FILE = /\.(ttf|otf|woff2?)$/i;

/** 檔名 → 字型代號。引號和反斜線會弄壞畫布的字型字串，拿掉 */
export function familyFor(fileName: string): CustomFont {
  const label = fileName.replace(FONT_FILE, '').replace(/["'\\,;]/g, '').trim() || '自訂字型';
  return { family: `自訂 ${label}`, label };
}

export function checkFontFile(file: { name: string; size: number }): string | null {
  if (!FONT_FILE.test(file.name)) return '只支援 TTF、OTF、WOFF、WOFF2 字型檔';
  if (file.size > MAX_FONT_BYTES) return '字型檔太大（上限 20 MB）';
  return null;
}

interface Stored extends CustomFont {
  blob: Blob;
}

function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('pianke-fonts', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('fonts', { keyPath: 'family' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('fonts', mode);
      const request = run(tx.objectStore('fonts'));
      tx.oncomplete = () => (db.close(), resolve(request.result));
      tx.onerror = tx.onabort = () => (db.close(), reject(tx.error));
    };
  });
}

const faces = new Map<string, FontFace>();

async function register({ family, blob }: Stored) {
  if (faces.has(family)) return;
  const face = new FontFace(family, await blob.arrayBuffer());
  await face.load();
  document.fonts.add(face);
  faces.set(family, face);
}

let loading: Promise<CustomFont[]> | null = null;
const listeners = new Set<(fonts: CustomFont[]) => void>();

async function readAll(): Promise<CustomFont[]> {
  const all = (await store('readonly', (s) => s.getAll() as IDBRequest<Stored[]>)) ?? [];
  const ok: CustomFont[] = [];
  for (const font of all) {
    try {
      await register(font);
      ok.push({ family: font.family, label: font.label });
    } catch {
      /* 壞掉的字型檔略過 */
    }
  }
  return ok;
}

/** 載入並註冊所有自訂字型（只做一次）；匯出前呼叫確保畫面用得到 */
export const loadCustomFonts = () => (loading ??= readAll().catch(() => []));

export function onFontsChange(listener: (fonts: CustomFont[]) => void) {
  listeners.add(listener);
  void loadCustomFonts().then(listener);
  return () => void listeners.delete(listener);
}

async function refresh() {
  loading = null;
  const fonts = await loadCustomFonts();
  listeners.forEach((l) => l(fonts));
}

/** 專案內容裡有用到的自訂字型（打包專案檔用） */
export async function readFontFiles(projectJson: string): Promise<Stored[]> {
  const all = (await store('readonly', (s) => s.getAll() as IDBRequest<Stored[]>).catch(() => [])) ?? [];
  return all.filter((f) => projectJson.includes(JSON.stringify(f.family).slice(1, -1)));
}

export async function addCustomFont(file: File): Promise<CustomFont> {
  const problem = checkFontFile(file);
  if (problem) throw new Error(problem);
  const font = familyFor(file.name);
  const stored: Stored = { ...font, blob: file };
  const old = faces.get(font.family);
  if (old) (document.fonts.delete(old), faces.delete(font.family));
  try {
    await register(stored);
  } catch {
    throw new Error('這個字型檔瀏覽器讀不了');
  }
  await store('readwrite', (s) => s.put(stored));
  await refresh();
  return font;
}

export async function removeCustomFont(family: string) {
  await store('readwrite', (s) => s.delete(family));
  const face = faces.get(family);
  if (face) (document.fonts.delete(face), faces.delete(family));
  await refresh();
}

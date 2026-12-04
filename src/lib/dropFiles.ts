/** 拖進來的東西可能含資料夾：把裡面的檔案全部讀出來，並記下它們屬於哪個資料夾（第一層名稱） */
export interface DroppedFile {
  file: File;
  folder: string | null;
}

interface Entry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (ok: (f: File) => void, err: (e: unknown) => void) => void;
  createReader?: () => { readEntries: (ok: (e: Entry[]) => void, err: (e: unknown) => void) => void };
}

const MAX_FILES = 500;

async function walk(entry: Entry, folder: string | null, out: DroppedFile[]): Promise<void> {
  if (out.length >= MAX_FILES) return;
  if (entry.isFile && entry.file) {
    const file = await new Promise<File>((ok, err) => entry.file!(ok, err));
    out.push({ file, folder });
  } else if (entry.isDirectory && entry.createReader) {
    const top = folder ?? (entry.name.trim().replace(/\s+/g, ' ').slice(0, 16) || null);
    const reader = entry.createReader();
    for (;;) {
      const batch = await new Promise<Entry[]>((ok, err) => reader.readEntries(ok, err));
      if (!batch.length) break;
      for (const e of batch) await walk(e, top, out);
    }
  }
}

/** 一般檔案 folder 為 null；資料夾裡的檔案用最上層資料夾名稱 */
export async function readDropped(dt: DataTransfer): Promise<DroppedFile[]> {
  const items = Array.from(dt.items ?? []);
  const entries = items.map((i) => (i as DataTransferItem & { webkitGetAsEntry?: () => Entry | null }).webkitGetAsEntry?.() ?? null);
  if (!entries.length || entries.every((e) => !e)) return Array.from(dt.files).map((file) => ({ file, folder: null }));
  const out: DroppedFile[] = [];
  for (const e of entries) if (e) await walk(e, null, out);
  return out;
}

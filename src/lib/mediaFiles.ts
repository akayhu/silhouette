/** 素材檔案的判斷：讀不了時怎麼辦、重新提供時怎麼配對、哪些存著的檔案可以清掉 */

/** 讀不了的檔案：說原因和轉檔方法 */
export function unreadableHint(name: string, type = ''): string {
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  const head = `讀不了「${name}」。`;
  if (ext === 'heic' || ext === 'heif' || /heic|heif/.test(type)) {
    return head + '這是 iPhone 的 HEIC 照片，多數瀏覽器打不開。用「預覽程式」或「照片」輸出成 JPEG 再加入；以後拍照可以在 iPhone「設定 → 相機 → 格式」選「最相容」。';
  }
  if (['mkv', 'avi', 'wmv', 'flv', 'mpg', 'mpeg', 'ts', 'mts', 'm2ts', 'vob', 'rmvb'].includes(ext)) {
    return head + `瀏覽器不支援 ${ext.toUpperCase()} 這種封裝。用 HandBrake（免費）轉成 MP4（H.264＋AAC）再加入。`;
  }
  if (['mov', 'mp4', 'm4v'].includes(ext)) {
    return head + '影片編碼可能是這個瀏覽器不支援的（例如 HEVC 或 ProRes），或檔案不完整。轉成 H.264 的 MP4 再加入。';
  }
  if (['tif', 'tiff', 'psd', 'raw', 'cr2', 'cr3', 'nef', 'arw', 'dng', 'ai'].includes(ext)) {
    return head + '圖片請先輸出成 JPEG 或 PNG。';
  }
  if (['wma', 'aiff', 'aif', 'amr', 'ape', 'mid', 'midi'].includes(ext)) {
    return head + '音訊請先轉成 MP3、M4A 或 WAV。';
  }
  return head + '支援的格式：MP4、WebM、MOV（H.264）影片，JPEG、PNG、WebP、GIF 圖片，MP3、M4A、WAV 音訊。';
}

export interface RelinkTarget {
  id: string;
  local: { fileName: string; size: number };
}
export interface RelinkPair {
  id: string;
  file: number;
}
export interface RelinkGuess extends RelinkPair {
  /** renamed：大小一樣、檔名不同；changed：檔名一樣、大小不同 */
  why: 'renamed' | 'changed';
}

/** 檔名和大小都一樣的直接接上；只對到一項的列出來讓使用者確認。每個檔案只配給一個素材 */
export function planRelink(missing: RelinkTarget[], files: { name: string; size: number }[]) {
  const free = new Set(files.map((_, i) => i));
  const done = new Set<string>();
  const sure: RelinkPair[] = [];
  const unsure: RelinkGuess[] = [];
  const pass = (test: (m: RelinkTarget, f: { name: string; size: number }) => boolean, take: (id: string, file: number) => void) => {
    for (const m of missing) {
      if (done.has(m.id)) continue;
      const i = [...free].find((i) => test(m, files[i]));
      if (i === undefined) continue;
      free.delete(i);
      done.add(m.id);
      take(m.id, i);
    }
  };
  pass((m, f) => f.name === m.local.fileName && f.size === m.local.size, (id, file) => sure.push({ id, file }));
  pass((m, f) => f.size === m.local.size, (id, file) => unsure.push({ id, file, why: 'renamed' }));
  pass((m, f) => f.name === m.local.fileName, (id, file) => unsure.push({ id, file, why: 'changed' }));
  return { sure, unsure };
}

/** 比對兩個同大小的檔案是不是同一個：取頭、中、尾各一小段 */
export function sampleRanges(size: number, chunk = 65536): [number, number][] {
  if (size <= chunk * 3) return [[0, size]];
  const mid = Math.floor((size - chunk) / 2);
  return [[0, chunk], [mid, mid + chunk], [size - chunk, size]];
}

export interface StoredInfo {
  key: string;
  name: string;
  size: number;
  savedAt: number;
}
export interface Removable {
  id: string;
  name: string;
  bytes: number;
}

/** 剛存進來的檔案可能還沒寫進任何專案（例如另一個分頁正在匯入），先不列 */
export const FRESH_MS = 10 * 60_000;

/**
 * 哪些存著的檔案可以清掉。live：目前所有專案、草稿、常用清單的內容；history：版本紀錄和復原紀錄。
 * 素材 id 出現在 live 就保留；只出現在 history 的另外列（刪了那些版本會要求重新提供素材）。
 */
export function classifyStored(files: StoredInfo[], live: string, history: string, now: number) {
  const groups = new Map<string, Removable & { savedAt: number }>();
  for (const f of files) {
    const proxy = f.key.startsWith('proxy:');
    const id = proxy ? f.key.slice(6) : f.key;
    const g = groups.get(id) ?? { id, name: '', bytes: 0, savedAt: 0 };
    g.bytes += f.size;
    g.savedAt = Math.max(g.savedAt, f.savedAt);
    if (!proxy) g.name = f.name;
    groups.set(id, g);
  }
  const unused: Removable[] = [];
  const old: Removable[] = [];
  for (const { savedAt, ...g } of groups.values()) {
    if (live.includes(g.id)) continue;
    const item = { ...g, name: g.name || '預覽用的小檔' };
    if (history.includes(g.id)) old.push(item);
    else if (now - savedAt >= FRESH_MS) unused.push(item);
  }
  const bySize = (a: Removable, b: Removable) => b.bytes - a.bytes;
  return { unused: unused.sort(bySize), history: old.sort(bySize) };
}

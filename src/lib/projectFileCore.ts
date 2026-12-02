import type { ProjectData } from './types';

/**
 * 專案檔（.pianke）：把專案內容、素材檔和用到的自訂字型打包成一個檔案，讓使用者自己保存或搬到另一台電腦。
 * 格式：標記 8 位元組 + 目錄長度 4 位元組 + 目錄（JSON）+ 各個檔案依序接在後面。
 * 打包和讀取都只切割檔案，不把整個素材讀進記憶體。
 */
export const MAGIC = 'PIANKE1\n';
export const EXTENSION = '.pianke';
const MAX_MANIFEST = 20 * 1024 * 1024;
const ASPECTS = ['9:16', '16:9', '1:1'];
const LISTS = ['media', 'clips', 'audio', 'captions', 'stickers', 'overlays', 'markers'] as const;

export interface PackedFile {
  id: string;
  name: string;
  type: string;
  size: number;
}
export interface PackedFont {
  family: string;
  label: string;
  size: number;
}
export interface Manifest {
  version: 1;
  name: string;
  thumbnail: string | null;
  data: ProjectData;
  files: PackedFile[];
  fonts: PackedFont[];
}

/** blobs 的順序：先素材（對應 files），再字型（對應 fonts） */
export function pack(manifest: Manifest, blobs: Blob[]): Blob {
  const header = new TextEncoder().encode(JSON.stringify(manifest));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, header.length, true);
  return new Blob([MAGIC, length, header, ...blobs], { type: 'application/octet-stream' });
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const safeId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,80}$/.test(v);
const dataImage = (v: unknown): v is string => typeof v === 'string' && v.startsWith('data:image/');

/**
 * 專案檔可能來自別人，內容不能照單全收：素材網址只留本機素材和內建配樂，
 * 其他網址一律清掉（避免打開專案就連到外部網站）。
 */
export function cleanData(raw: unknown): ProjectData {
  if (!isObject(raw) || !ASPECTS.includes(raw.aspect as string)) throw new Error('專案檔的內容不完整');
  const data: Record<string, unknown> = { ...raw };
  for (const key of LISTS) {
    const list = data[key] ?? (key === 'markers' ? [] : undefined);
    if (!Array.isArray(list) || !list.every(isObject)) throw new Error('專案檔的內容不完整');
    data[key] = list;
  }
  data.duration = Number.isFinite(data.duration) ? data.duration : 0;
  data.media = (data.media as Record<string, unknown>[]).map((m) => {
    if (!safeId(m.id)) throw new Error('專案檔的內容不完整');
    const url = typeof m.url === 'string' && m.url.startsWith('/music/') && !m.url.includes('..') ? m.url : '';
    const out: Record<string, unknown> = { ...m, url: m.local ? `local:${m.id}` : url };
    if (!dataImage(out.thumb)) delete out.thumb;
    delete out.proxy;
    return out;
  });
  return data as unknown as ProjectData;
}

export async function unpack(file: Blob): Promise<{ manifest: Manifest; files: Blob[]; fonts: Blob[] }> {
  const start = MAGIC.length + 4;
  const head = new Uint8Array(await file.slice(0, start).arrayBuffer());
  if (head.length < start || new TextDecoder().decode(head.subarray(0, MAGIC.length)) !== MAGIC) throw new Error('這不是片刻剪趣的專案檔');
  const size = new DataView(head.buffer).getUint32(MAGIC.length, true);
  if (size > MAX_MANIFEST || start + size > file.size) throw new Error('專案檔損壞或不完整');
  let raw: unknown;
  try {
    raw = JSON.parse(await file.slice(start, start + size).text());
  } catch {
    throw new Error('專案檔損壞或不完整');
  }
  if (!isObject(raw) || raw.version !== 1 || !Array.isArray(raw.files) || !Array.isArray(raw.fonts)) throw new Error('這個專案檔的版本不支援');
  const files = raw.files as PackedFile[];
  const fonts = raw.fonts as PackedFont[];
  const sizeOk = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;
  if (!files.every((f) => isObject(f) && safeId(f.id) && sizeOk(f.size) && typeof f.name === 'string' && typeof f.type === 'string')) throw new Error('專案檔損壞或不完整');
  if (!fonts.every((f) => isObject(f) && sizeOk(f.size) && typeof f.label === 'string' && typeof f.family === 'string')) throw new Error('專案檔損壞或不完整');
  let offset = start + size;
  const take = (n: number, type = '') => {
    const part = file.slice(offset, offset + n, type);
    offset += n;
    return part;
  };
  const fileBlobs = files.map((f) => take(f.size, f.type));
  const fontBlobs = fonts.map((f) => take(f.size));
  if (offset !== file.size) throw new Error('專案檔損壞或不完整（大小不符，可能沒有下載完整）');
  const manifest: Manifest = {
    version: 1,
    name: String(raw.name ?? '').slice(0, 100) || '匯入的專案',
    thumbnail: dataImage(raw.thumbnail) ? raw.thumbnail : null,
    data: cleanData(raw.data),
    files,
    fonts,
  };
  return { manifest, files: fileBlobs, fonts: fontBlobs };
}

/** 專案名稱 → 檔名（去掉檔案系統不允許的字元） */
export const projectFileName = (name: string) => `${name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim() || '專案'}${EXTENSION}`;

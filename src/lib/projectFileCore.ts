import { normalizeFix } from './cutoutFix.ts';
import { normalizeEnv } from './volumeEnv.ts';
import { normalizeCurves } from './colorCurves.ts';
import { normalizeHsl } from './colorBands.ts';
import { normalizeWheels } from './colorWheels.ts';
import { normalizeEq } from './eq.ts';
import { normalizeComp } from './compressor.ts';
import { normalizeTrack } from './tracking.ts';
import { cleanMarkerExtras } from './chapters.ts';
import { normalizeFrame } from './overlayFrame.ts';
import { normalizeFolder } from './mediaOrganize.ts';
import { cleanScenes } from './sceneDetect.ts';
import { normalizeSpans } from './captionSpans.ts';
import { normalizeTone } from './tone.ts';
import { normalizeSeam } from './seam.ts';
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
/** 打包進去的調色檔：size 是 LUT 邊長，位元組數固定是 size³×4 */
export interface PackedLut {
  id: string;
  name: string;
  size: number;
}
export interface Manifest {
  version: 1;
  name: string;
  thumbnail: string | null;
  data: ProjectData;
  files: PackedFile[];
  fonts: PackedFont[];
  luts: PackedLut[];
}

/** 調色檔的位元組數 */
export const lutBytes = (size: number) => size ** 3 * 4;

/** blobs 的順序：先素材（對應 files），再字型（對應 fonts），最後調色檔（對應 luts） */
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
  if (data.groupNames !== undefined) {
    const names = isObject(data.groupNames) ? Object.entries(data.groupNames).filter(([, v]) => typeof v === 'string') : [];
    data.groupNames = names.length ? Object.fromEntries(names.map(([k, v]) => [k, (v as string).slice(0, 30)])) : undefined;
  }
  // 片段的調色檔只能是本機調色檔 id；強度收斂到 0～1
  const cleanFilter = (c: Record<string, unknown>) => {
    const out = { ...cleanEnv(cleanFix(cleanStab(c))) };
    if (out.group !== undefined && typeof out.group !== 'string') delete out.group;
    if (out.cutoutBlur !== undefined) {
      const v = typeof out.cutoutBlur === 'number' && Number.isFinite(out.cutoutBlur) ? Math.round(Math.min(100, Math.max(0, out.cutoutBlur))) : 0;
      if (v) out.cutoutBlur = v;
      else delete out.cutoutBlur;
    }
    let f = out.filter;
    if (isObject(f) && (f.curves !== undefined || f.hsl !== undefined || f.wheels !== undefined || f.intensityEnv !== undefined || f.sharpen !== undefined)) {
      const { curves, hsl, wheels, intensityEnv, sharpen, ...others } = f;
      const cleanWheels = normalizeWheels(wheels);
      const cleanCurves = normalizeCurves(curves);
      const cleanHsl = normalizeHsl(hsl);
      const cleanEnvPts = normalizeEnv(intensityEnv);
      const sharp = typeof sharpen === 'number' && Number.isFinite(sharpen) ? Math.min(100, Math.max(0, sharpen)) : 0;
      f = { ...others, ...(cleanCurves ? { curves: cleanCurves } : {}), ...(cleanHsl ? { hsl: cleanHsl } : {}), ...(cleanWheels ? { wheels: cleanWheels } : {}), ...(cleanEnvPts ? { intensityEnv: cleanEnvPts } : {}), ...(sharp ? { sharpen: sharp } : {}) };
      out.filter = f;
    }
    if (!isObject(f) || f.lut === undefined) return out;
    const { lut, lutAmount, ...rest } = f;
    const amount = typeof lutAmount === 'number' && Number.isFinite(lutAmount) ? Math.min(1, Math.max(0, lutAmount)) : 1;
    return { ...out, filter: safeId(lut) ? { ...rest, lut, lutAmount: amount } : rest };
  };
  data.clips = (data.clips as Record<string, unknown>[]).map(cleanFilter);
  if (data.seam !== undefined) {
    const seam = normalizeSeam(data.seam);
    if (seam) data.seam = seam;
    else delete data.seam;
  }
  data.captions = (data.captions as Record<string, unknown>[]).map((c) => {
    if (c.spans === undefined) return c;
    const { spans, ...rest } = c;
    const clean = normalizeSpans(spans, typeof c.text === 'string' ? [...c.text].length : 0);
    return clean ? { ...rest, spans: clean } : rest;
  });
  data.overlays = (data.overlays as Record<string, unknown>[]).map(cleanFilter).map((o) => {
    if (o.frame === undefined) return o;
    const { frame, ...rest } = o;
    const clean = normalizeFrame(frame);
    return clean ? { ...rest, frame: clean } : rest;
  });
  const cleanTone = (x: Record<string, unknown>) => {
    if (x.tone === undefined) return x;
    const { tone, ...rest } = x;
    const clean = normalizeTone(tone);
    return clean ? { ...rest, tone: clean } : rest;
  };
  data.clips = (data.clips as Record<string, unknown>[]).map(cleanTone);
  data.audio = (data.audio as Record<string, unknown>[]).map(cleanEnv).map(cleanTone).map((a) => ((a.fadeShape === undefined || ['smooth', 'slow', 'fast'].includes(a.fadeShape as string)) ? a : (({ fadeShape: _f, ...rest }) => rest)(a)));
  data.stickers = (data.stickers as Record<string, unknown>[]).map((s) => {
    if (s.track === undefined) return s;
    const track = normalizeTrack(s.track);
    const { track: _drop, ...rest } = s;
    return track ? { ...rest, track } : rest;
  });
  data.markers = (data.markers as Record<string, unknown>[]).map((m) => {
    const { color: _c, note: _n, ...rest } = m;
    return { ...rest, ...cleanMarkerExtras(m) };
  });
  data.media = (data.media as Record<string, unknown>[]).map((m) => {
    if (!safeId(m.id)) throw new Error('專案檔的內容不完整');
    const url = typeof m.url === 'string' && m.url.startsWith('/music/') && !m.url.includes('..') ? m.url : '';
    const out: Record<string, unknown> = { ...m, url: m.local ? `local:${m.id}` : url };
    if (!dataImage(out.thumb)) delete out.thumb;
    delete out.proxy;
    if (out.cat !== undefined && !['music', 'voice', 'sfx'].includes(out.cat as string)) delete out.cat;
    if (out.reverseOf !== undefined && !safeId(out.reverseOf)) delete out.reverseOf;
    if (out.tags !== undefined) {
      const tags = Array.isArray(out.tags) ? out.tags.filter((t): t is string => typeof t === 'string').map((t) => t.slice(0, 12)).slice(0, 8) : [];
      if (tags.length) out.tags = tags;
      else delete out.tags;
    }
    if (out.fav !== true) delete out.fav;
    const folder = normalizeFolder(out.folder);
    if (folder) out.folder = folder;
    else delete out.folder;
    if (typeof out.added !== 'number' || !Number.isFinite(out.added)) delete out.added;
    const extras = cleanMarkerExtras({ color: out.color, note: out.note });
    delete out.color;
    delete out.note;
    Object.assign(out, extras);
    if (typeof out.builtin !== 'string') delete out.builtin;
    else out.builtin = (out.builtin as string).slice(0, 20);
    return out;
  });
  if (data.scenes !== undefined) {
    const scenes = cleanScenes(data.scenes, new Set((data.media as Record<string, unknown>[]).map((m) => m.id as string)));
    if (scenes.length) data.scenes = scenes;
    else delete data.scenes;
  }
  return data as unknown as ProjectData;
}

/** 去背修飾的筆劃：數字收斂到合理範圍，格式不對就丟掉 */
function cleanEnv(c: Record<string, unknown>): Record<string, unknown> {
  if (c.volEnv === undefined && c.eq === undefined && c.comp === undefined) return c;
  const env = normalizeEnv(c.volEnv);
  const eq = normalizeEq(c.eq);
  const comp = normalizeComp(c.comp);
  const { volEnv: _drop, eq: _eq, comp: _comp, ...rest } = c;
  return { ...rest, ...(env ? { volEnv: env } : {}), ...(eq ? { eq } : {}), ...(comp ? { comp } : {}) };
}

function cleanFix(c: Record<string, unknown>): Record<string, unknown> {
  if (c.cutoutFix === undefined) return c;
  const fixed = normalizeFix(c.cutoutFix as never);
  const { cutoutFix: _drop, ...rest } = c;
  return fixed ? { ...rest, cutoutFix: fixed } : rest;
}

/** 防手震的補償資料：格式不對或大得離譜就丟掉，不影響片段本身 */
function cleanStab(c: Record<string, unknown>): Record<string, unknown> {
  const s = c.stab;
  if (s === undefined) return c;
  const nums = (v: unknown) => Array.isArray(v) && v.length > 0 && v.length <= 20000 && v.every((x) => typeof x === 'number' && Number.isFinite(x));
  if (isObject(s) && safeId(s.mediaId) && nums(s.dx) && nums(s.dy) && (s.dx as number[]).length === (s.dy as number[]).length && typeof s.fps === 'number' && s.fps > 0 && typeof s.from === 'number') return c;
  const { stab: _drop, ...rest } = c;
  return rest;
}

export async function unpack(file: Blob): Promise<{ manifest: Manifest; files: Blob[]; fonts: Blob[]; luts: Blob[] }> {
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
  // 舊版專案檔沒有調色檔欄位
  const luts = (Array.isArray(raw.luts) ? raw.luts : []) as PackedLut[];
  const sizeOk = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;
  if (!files.every((f) => isObject(f) && safeId(f.id) && sizeOk(f.size) && typeof f.name === 'string' && typeof f.type === 'string')) throw new Error('專案檔損壞或不完整');
  if (!fonts.every((f) => isObject(f) && sizeOk(f.size) && typeof f.label === 'string' && typeof f.family === 'string')) throw new Error('專案檔損壞或不完整');
  if (!luts.every((l) => isObject(l) && safeId(l.id) && typeof l.name === 'string' && Number.isInteger(l.size) && l.size >= 2 && l.size <= 65)) throw new Error('專案檔損壞或不完整');
  let offset = start + size;
  const take = (n: number, type = '') => {
    const part = file.slice(offset, offset + n, type);
    offset += n;
    return part;
  };
  const fileBlobs = files.map((f) => take(f.size, f.type));
  const fontBlobs = fonts.map((f) => take(f.size));
  const lutBlobs = luts.map((l) => take(lutBytes(l.size)));
  if (offset !== file.size) throw new Error('專案檔損壞或不完整（大小不符，可能沒有下載完整）');
  const manifest: Manifest = {
    version: 1,
    name: String(raw.name ?? '').slice(0, 100) || '匯入的專案',
    thumbnail: dataImage(raw.thumbnail) ? raw.thumbnail : null,
    data: cleanData(raw.data),
    files,
    fonts,
    luts,
  };
  return { manifest, files: fileBlobs, fonts: fontBlobs, luts: lutBlobs };
}

/** 專案名稱 → 檔名（去掉檔案系統不允許的字元） */
export const projectFileName = (name: string) => `${name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim() || '專案'}${EXTENSION}`;

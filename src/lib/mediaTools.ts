/** 素材庫的批次工具：批次改名、分組方式、全部替換、下載檔名（純函數，不碰畫面） */
import type { MediaItem, ProjectData } from './types';
import { replaceClipMedia } from './replaceMedia.ts';
import { resOf, shapeOf } from './mediaFilter.ts';

export interface RenameOptions {
  prefix?: string;
  suffix?: string;
  find?: string;
  replace?: string;
  /** 加流水號：從幾號開始、補幾位 */
  number?: { start: number; pad: number } | null;
}

const MAX_NAME = 80;

/** 一次幫多個素材改名：先取代、再加前後綴、最後加流水號。名字太長會截斷，結果空的就維持原名 */
export function batchRename(names: string[], o: RenameOptions): string[] {
  return names.map((name, i) => {
    let n = name;
    if (o.find) n = n.split(o.find).join(o.replace ?? '');
    n = `${o.prefix ?? ''}${n}${o.suffix ?? ''}`;
    if (o.number) n = `${n} ${String(Math.max(0, Math.floor(o.number.start)) + i).padStart(Math.min(6, Math.max(1, Math.floor(o.number.pad))), '0')}`;
    n = n.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
    return n || name;
  });
}

export type Orientation = 'portrait' | 'landscape' | 'square';
export const ORIENTATION_LABELS: Record<Orientation, string> = { portrait: '直式', landscape: '橫式', square: '正方形' };
export const orientationOf = shapeOf;

export type ResClass = '4k' | 'hd' | 'sd';
export const RES_LABELS: Record<ResClass, string> = { '4k': '4K 以上', hd: '720p～1080p', sd: '低於 720p' };
export const resClassOf = resOf;

export type GroupMode = 'folder' | 'type' | 'orientation' | 'date' | 'origin';
export const GROUP_LABELS: Record<GroupMode, string> = { folder: '資料夾', type: '類型', orientation: '方向', date: '加入日期', origin: '來源' };

export interface MediaGroup {
  /** 摺疊用的鍵；null 代表「沒有分組」的那一組 */
  key: string | null;
  label: string;
  items: MediaItem[];
  /** 只有資料夾分組才有：真正的資料夾名稱（可以解散） */
  folder?: string;
}

const KIND_LABEL = { video: '影片', image: '圖片', audio: '音訊' } as const;

function originLabel(m: MediaItem): string {
  if (m.builtin) return '內建素材';
  if (m.origin === 'tts') return '朗讀配音';
  if (m.origin === 'record') return '錄製';
  if (m.origin === 'library') return '音樂庫';
  return '上傳';
}

function dateLabel(added: number | undefined, now: number): string {
  if (!added) return '更早';
  const day = 86400000;
  const start = new Date(now).setHours(0, 0, 0, 0);
  if (added >= start) return '今天';
  if (added >= start - day) return '昨天';
  if (added >= start - 6 * day) return '最近 7 天';
  return '更早';
}

const DATE_ORDER = ['今天', '昨天', '最近 7 天', '更早'];

/** 依選的方式分組；每組內保持傳入的順序。資料夾分組時沒放資料夾的在最前面 */
export function groupMedia(list: MediaItem[], mode: GroupMode, now = Date.now()): MediaGroup[] {
  if (mode === 'folder') {
    const names = [...new Set(list.map((m) => m.folder).filter((f): f is string => !!f))].sort((a, b) => a.localeCompare(b, 'zh-TW'));
    const out: MediaGroup[] = [{ key: null, label: '未分類', items: list.filter((m) => !m.folder) }];
    for (const f of names) out.push({ key: f, label: f, folder: f, items: list.filter((m) => m.folder === f) });
    return out.filter((g) => g.items.length > 0 || g.key === null);
  }
  const label = (m: MediaItem) =>
    mode === 'type' ? KIND_LABEL[m.kind] : mode === 'orientation' ? (orientationOf(m) ? ORIENTATION_LABELS[orientationOf(m)!] : '沒有畫面') : mode === 'origin' ? originLabel(m) : dateLabel(m.added, now);
  const order = mode === 'type' ? Object.values(KIND_LABEL) : mode === 'orientation' ? [...Object.values(ORIENTATION_LABELS), '沒有畫面'] : mode === 'date' ? DATE_ORDER : [];
  const map = new Map<string, MediaItem[]>();
  for (const m of list) map.set(label(m), [...(map.get(label(m)) ?? []), m]);
  const keys = [...map.keys()].sort((a, b) => (order.indexOf(a) === -1 ? 99 : order.indexOf(a)) - (order.indexOf(b) === -1 ? 99 : order.indexOf(b)) || a.localeCompare(b, 'zh-TW'));
  return keys.map((k) => ({ key: k, label: k, items: map.get(k)! }));
}

/**
 * 把時間軸上所有用到 from 的片段（主軌、疊加、音訊）換成 next。
 * 每一段的裁切、位置、效果都照 replaceClipMedia 的規則保留；種類不同（影片換音訊）不能換，回傳 null。
 */
export function replaceEverywhere(d: ProjectData, from: MediaItem, next: MediaItem): { data: ProjectData; count: number } | null {
  if (from.id === next.id || !next.url) return null;
  if ((from.kind === 'audio') !== (next.kind === 'audio')) return null;
  let data = d;
  let count = 0;
  if (next.kind === 'audio') {
    data = {
      ...d,
      audio: d.audio.map((a) => {
        if (a.mediaId !== from.id) return a;
        count++;
        const out = Math.min(a.out, Math.max(a.in + 0.1, next.duration));
        return { ...a, mediaId: next.id, out, in: Math.min(a.in, out - 0.1) };
      }),
    };
  } else {
    for (const c of d.clips.filter((x) => x.mediaId === from.id)) {
      const r = replaceClipMedia(data, 'clip', c.id, next);
      if (r) (data = r), count++;
    }
    for (const o of d.overlays.filter((x) => x.mediaId === from.id)) {
      const r = replaceClipMedia(data, 'overlay', o.id, next);
      if (r) (data = r), count++;
    }
  }
  return count ? { data, count } : null;
}

/** 拖進來的資料夾路徑（webkitRelativePath）的第一層名稱；單一檔案沒有 */
export function folderOfPath(rel: string | undefined): string | null {
  if (!rel || !rel.includes('/')) return null;
  const top = rel.split('/')[0].trim().replace(/\s+/g, ' ').slice(0, 16);
  return top || null;
}

/** 下載原檔的檔名：優先用原始檔名，沒有就用素材名稱加上副檔名 */
export function downloadName(m: Pick<MediaItem, 'name' | 'local' | 'kind'>, mime = ''): string {
  if (m.local?.fileName) return m.local.fileName;
  const ext = mime.split('/')[1]?.split(';')[0] || (m.kind === 'image' ? 'png' : m.kind === 'video' ? 'mp4' : 'mp3');
  return `${m.name.replace(/[\\/:*?"<>|]+/g, '_')}.${ext}`;
}

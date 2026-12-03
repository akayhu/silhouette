/**
 * 跨專案複製貼上：複製的內容連同用到的素材資料暫存在這台電腦的瀏覽器裡（localStorage），
 * 到另一個專案貼上時，缺少的素材會一起補進素材庫。
 * 素材檔本身存在這台裝置的 IndexedDB（用素材 id 找），所以只能在同一台電腦、同一個瀏覽器使用，不會上傳。
 */
import type { Copied } from './clipboard';
import type { MediaItem, ProjectData } from './types';

export const CLIP_KEY = 'silhouette.clipboard';
const VERSION = 1;

export interface ClipBundle {
  v: number;
  copied: Copied;
  media: MediaItem[];
  savedAt: number;
}

/** 項目裡用到的素材 id（片段、人聲分離檔、倒轉檔、音訊、疊加、貼紙…），整包掃過去 */
export function referencedMediaIds(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => referencedMediaIds(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if ((k === 'mediaId' || k === 'imageId') && typeof v === 'string') out.add(v);
      else referencedMediaIds(v, out);
    }
  }
  return out;
}

/** 組成要暫存的內容：只帶用到的素材，而且不帶這次開啟才有效的 blob 網址 */
export function makeBundle(copied: Copied, media: MediaItem[], now = Date.now()): ClipBundle {
  const ids = referencedMediaIds(copied);
  const used = media.filter((m) => ids.has(m.id)).map((m) => ({ ...m, url: m.url.startsWith('blob:') ? '' : m.url }));
  return { v: VERSION, copied, media: used, savedAt: now };
}

/** 讀回來；格式不對（被改過、版本不同）就當作沒有 */
export function parseBundle(raw: string | null): ClipBundle | null {
  if (!raw) return null;
  try {
    const b = JSON.parse(raw) as ClipBundle;
    if (!b || b.v !== VERSION || !b.copied || !Array.isArray(b.media)) return null;
    const c = b.copied;
    if (![c.clips, c.audio, c.captions, c.stickers, c.overlays].every(Array.isArray)) return null;
    return b;
  } catch {
    return null;
  }
}

/** 這個專案的素材庫還沒有、但貼上的內容會用到的素材 */
export function missingMedia(data: ProjectData, bundle: ClipBundle): MediaItem[] {
  const have = new Set(data.media.map((m) => m.id));
  const needed = referencedMediaIds(bundle.copied);
  return bundle.media.filter((m) => needed.has(m.id) && !have.has(m.id));
}

export function saveBundle(bundle: ClipBundle, storage: Pick<Storage, 'setItem'> = localStorage): boolean {
  try {
    storage.setItem(CLIP_KEY, JSON.stringify(bundle));
    return true;
  } catch {
    return false; // 容量不夠或無痕模式：只能在同一個專案裡貼上
  }
}

export function loadBundle(storage: Pick<Storage, 'getItem'> = localStorage): ClipBundle | null {
  try {
    return parseBundle(storage.getItem(CLIP_KEY));
  } catch {
    return null;
  }
}

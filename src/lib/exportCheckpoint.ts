/**
 * 匯出接續：逐格匯出時，每隔幾秒把已經編好的畫面存到這台電腦的瀏覽器，
 * 中斷（取消、當掉、關掉分頁）之後，專案和匯出設定都沒改的話，可以從存下的地方接著編，不用從頭來。
 * 只存編好的影像資料，聲音每次重新混、重新編（很快）。
 */

export interface StoredChunk {
  type: 'key' | 'delta';
  timestamp: number;
  duration: number;
  data: ArrayBuffer;
  /** 只有第一筆有：封裝成 MP4 需要的編碼資訊 */
  meta?: { codec: string; description?: ArrayBuffer; codedWidth?: number; codedHeight?: number; colorSpace?: Record<string, unknown> };
}

export interface CheckpointInfo {
  fingerprint: string;
  /** 已經安全存下的格數（下次從這一格開始） */
  frames: number;
  total: number;
  fps: number;
  codec: string;
  savedAt: number;
}

/** 存太多會塞滿瀏覽器空間，超過就不再存新的（這次匯出照常完成，只是不能接續） */
export const MAX_CHECKPOINT_BYTES = 1.5 * 1024 ** 3;

const DB = 'pianke-export';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('info');
      req.result.createObjectStore('chunks');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(stores: string[], mode: IDBTransactionMode, run: (s: Record<string, IDBObjectStore>) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    const objects = Object.fromEntries(stores.map((s) => [s, t.objectStore(s)]));
    const request = run(objects);
    t.oncomplete = () => (db.close(), resolve(request ? request.result : undefined));
    t.onerror = t.onabort = () => (db.close(), reject(t.error));
  });
}

const chunkRange = (projectId: string) => IDBKeyRange.bound(`${projectId}:`, `${projectId}:￿`);
const chunkKey = (projectId: string, n: number) => `${projectId}:${String(n).padStart(9, '0')}`;

/** SHA-256（沒有 crypto.subtle 時退而求其次用簡單雜湊；只用來比對「專案和設定有沒有改」） */
export async function fingerprintOf(text: string): Promise<string> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
    return `x${text.length}-${h}`;
  }
}

export const toStored = (chunk: EncodedVideoChunk, meta: EncodedVideoChunkMetadata | undefined): StoredChunk => {
  const data = new ArrayBuffer(chunk.byteLength);
  chunk.copyTo(data);
  const d = meta?.decoderConfig;
  let description: ArrayBuffer | undefined;
  if (d?.description) description = (ArrayBuffer.isView(d.description) ? new Uint8Array(d.description.buffer, d.description.byteOffset, d.description.byteLength).slice().buffer : (d.description as ArrayBuffer).slice(0)) as ArrayBuffer;
  return {
    type: chunk.type,
    timestamp: chunk.timestamp,
    duration: chunk.duration ?? 0,
    data,
    ...(d ? { meta: { codec: d.codec, description, codedWidth: d.codedWidth, codedHeight: d.codedHeight, colorSpace: d.colorSpace ? JSON.parse(JSON.stringify(d.colorSpace)) : undefined } } : {}),
  };
};

/** 還原成封裝需要的物件 */
export const fromStored = (c: StoredChunk): { chunk: EncodedVideoChunk; meta?: EncodedVideoChunkMetadata } => ({
  chunk: new EncodedVideoChunk({ type: c.type, timestamp: c.timestamp, duration: c.duration, data: c.data }),
  meta: c.meta ? { decoderConfig: { codec: c.meta.codec, description: c.meta.description, codedWidth: c.meta.codedWidth, codedHeight: c.meta.codedHeight, colorSpace: c.meta.colorSpace } } : undefined,
});

export const exportCheckpoints = {
  /** 這個專案有沒有可以接續的紀錄 */
  async peek(projectId: string): Promise<CheckpointInfo | null> {
    try {
      return ((await tx(['info'], 'readonly', (s) => s.info.get(projectId))) as CheckpointInfo | undefined) ?? null;
    } catch {
      return null;
    }
  },

  /** 開始一次新的匯出：清掉舊的，寫下這次的資訊 */
  async begin(projectId: string, info: Omit<CheckpointInfo, 'frames' | 'savedAt'>) {
    try {
      await tx(['info', 'chunks'], 'readwrite', (s) => {
        s.chunks.delete(chunkRange(projectId));
        s.info.put({ ...info, frames: 0, savedAt: Date.now() }, projectId);
      });
    } catch {
      /* 存不了就沒有接續功能，匯出照常 */
    }
  },

  /** 追加編好的影像資料；framesSafe 是這些資料涵蓋到第幾格（不含） */
  async append(projectId: string, startIndex: number, chunks: StoredChunk[], framesSafe: number): Promise<boolean> {
    try {
      await tx(['info', 'chunks'], 'readwrite', (s) => {
        chunks.forEach((c, i) => s.chunks.put(c, chunkKey(projectId, startIndex + i)));
        const req = s.info.get(projectId);
        req.onsuccess = () => req.result && s.info.put({ ...req.result, frames: framesSafe, savedAt: Date.now() }, projectId);
      });
      return true;
    } catch {
      return false;
    }
  },

  /** 讀回已存下的資料；專案或設定改過（指紋不同）就回傳 null */
  async load(projectId: string, fingerprint: string, codec: string): Promise<{ info: CheckpointInfo; chunks: StoredChunk[] } | null> {
    try {
      const info = await this.peek(projectId);
      if (!info || info.fingerprint !== fingerprint || info.codec !== codec || info.frames <= 0) return null;
      const chunks = (await tx(['chunks'], 'readonly', (s) => s.chunks.getAll(chunkRange(projectId)))) as StoredChunk[] | undefined;
      return chunks?.length ? { info, chunks } : null;
    } catch {
      return null;
    }
  },

  async clear(projectId: string) {
    try {
      await tx(['info', 'chunks'], 'readwrite', (s) => {
        s.info.delete(projectId);
        s.chunks.delete(chunkRange(projectId));
      });
    } catch {
      /* 清不掉也沒關係，下次匯出會覆蓋 */
    }
  },
};

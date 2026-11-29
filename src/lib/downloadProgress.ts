/**
 * 語音模型下載進度。模型分成好幾個檔案，小設定檔一下就下載完，
 * 如果拿「目前看過的檔案」算百分比，大檔還沒開始就會顯示 100%。
 * 這裡只算模型權重檔（佔幾乎全部大小）：有任何一個大小還不知道就先不往上跳，
 * 而且最多到 99%，真正可以用了由呼叫端切換成「辨識中」。
 */

export interface DownloadEvent {
  status: string;
  file?: string;
  loaded?: number;
  total?: number;
  /** progress_total 事件附上的「這次要載入的所有檔案」 */
  files?: Record<string, { loaded: number; total: number }>;
}

const WEIGHTS = /\.onnx(?:_data(?:_\d+)?)?$/;

/** 回傳一個接收下載事件的函式，每次回傳目前要顯示的百分比（只增不減） */
export function createDownloadTracker() {
  const weights = new Map<string, { loaded: number; total: number }>();
  let shown = 0;
  return (e: DownloadEvent): number => {
    // 事先知道的清單：只補還沒看過的檔案，不覆蓋實際下載量
    for (const [file, size] of Object.entries(e.files ?? {})) {
      if (WEIGHTS.test(file) && !weights.get(file)?.total) weights.set(file, { loaded: size.loaded || 0, total: size.total || 0 });
    }
    if (e.file && WEIGHTS.test(e.file)) {
      const prev = weights.get(e.file) ?? { loaded: 0, total: 0 };
      if (e.status === 'initiate') weights.set(e.file, prev);
      if (e.status === 'progress') weights.set(e.file, { loaded: e.loaded ?? 0, total: e.total || prev.total });
      if (e.status === 'done') weights.set(e.file, { loaded: prev.total, total: prev.total });
    }
    let loaded = 0;
    let total = 0;
    for (const w of weights.values()) {
      if (!w.total) return shown;
      loaded += Math.min(w.loaded, w.total);
      total += w.total;
    }
    if (total) shown = Math.max(shown, Math.min(99, (loaded / total) * 100));
    return shown;
  };
}

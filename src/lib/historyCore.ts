/** 專案版本歷史的純邏輯（儲存在 IndexedDB 的部分在 history.ts） */

export interface Snapshot {
  id: string;
  projectId: string;
  /** 例如「匯出前」「智能口播前」「自動存檔」或使用者取的名字 */
  label: string;
  at: number;
  /** persistableData 之後的專案資料（素材網址換成本機識別碼） */
  data: unknown;
  /** 摘要：主軌片段數與總長，列表上顯示用 */
  clips: number;
  duration: number;
  /** 內容指紋，用來略過和上一份一模一樣的版本 */
  hash: string;
}

export const MAX_SNAPSHOTS = 20;

/** 簡單的字串雜湊（djb2）：不是安全用途，只用來比較兩份資料是不是一樣 */
export function hashOf(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return `${text.length}:${(h >>> 0).toString(36)}`;
}

/** 和最新一份內容一樣就不用再存 */
export const isDuplicate = (latest: Pick<Snapshot, 'hash'> | undefined, hash: string) => !!latest && latest.hash === hash;

/**
 * 超過上限時，刪掉最舊的；手動存的（有取名、不是系統標籤）比自動的更晚被刪。
 * list 由新到舊排好。
 */
export function toPrune(list: Pick<Snapshot, 'id' | 'label'>[], max = MAX_SNAPSHOTS): string[] {
  if (list.length <= max) return [];
  const isAuto = (s: Pick<Snapshot, 'label'>) => s.label === '自動存檔';
  const drop: string[] = [];
  let excess = list.length - max;
  for (let i = list.length - 1; i >= 0 && excess > 0; i--) {
    if (isAuto(list[i])) (drop.push(list[i].id), excess--);
  }
  for (let i = list.length - 1; i >= 0 && excess > 0; i--) {
    if (!drop.includes(list[i].id)) (drop.push(list[i].id), excess--);
  }
  return drop;
}

/** 「3 分鐘前」「昨天 14:05」這類顯示 */
export function whenText(at: number, now = Date.now()): string {
  const sec = Math.max(0, Math.floor((now - at) / 1000));
  if (sec < 45) return '剛剛';
  if (sec < 3600) return `${Math.max(1, Math.floor(sec / 60))} 分鐘前`;
  const d = new Date(at);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const today = new Date(now);
  const sameDay = d.toDateString() === today.toDateString();
  if (sameDay) return `今天 ${hm}`;
  const y = new Date(now - 86400_000);
  if (d.toDateString() === y.toDateString()) return `昨天 ${hm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

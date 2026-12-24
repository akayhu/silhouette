import { useEffect, useMemo, useState } from 'react';
import { Button, Modal } from '../components/ui';
import { kindOf } from '../lib/media';
import { FOLDER_MODES, bytesText, checkSpace, type FolderMode } from '../lib/importPlan';
import { storageUsage } from '../lib/localMedia';
import { findSame, getFolderMode, setFolderMode } from './mediaImport';

const KIND = { video: '影片', image: '圖片', audio: '音訊' } as const;

/** 選了多個檔案後，先列出來讓你確認：取消勾選不要的、看哪些已經在素材庫、看空間夠不夠 */
export function ImportReview({ files, onCancel, onConfirm }: { files: File[]; onCancel: () => void; onConfirm: (picked: File[]) => void }) {
  const [on, setOn] = useState<Set<number>>(() => new Set(files.map((_, i) => i)));
  const [dups, setDups] = useState<Map<number, string>>(new Map());
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null);
  const [mode, setMode] = useState<FolderMode>(getFolderMode);
  useEffect(() => {
    let dead = false;
    void storageUsage().then((u) => !dead && setUsage(u));
    void (async () => {
      for (let i = 0; i < files.length; i++) {
        const same = await findSame(files[i]).catch(() => undefined);
        if (dead) return;
        if (same) setDups((d) => new Map(d).set(i, same.name));
      }
    })();
    return () => {
      dead = true;
    };
  }, [files]);
  const picked = useMemo(() => files.filter((_, i) => on.has(i)), [files, on]);
  const total = picked.reduce((a, f) => a + f.size, 0);
  const space = checkSpace(total, usage);
  const toggle = (i: number) => setOn((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n; });
  return (
    <Modal open onClose={onCancel} width="max-w-lg">
      <h2 className="text-lg font-extrabold">要加入這 {files.length} 個檔案嗎？</h2>
      <div className="mt-2 flex items-center justify-between text-xs">
        <span className="text-ink-soft">已選 {picked.length} 個，共 {bytesText(total)}</span>
        <span className="flex gap-2 font-bold text-brand">
          <button type="button" onClick={() => setOn(new Set(files.map((_, i) => i)))}>全選</button>
          <button type="button" onClick={() => setOn(new Set())}>全不選</button>
        </span>
      </div>
      <ul className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-line" data-testid="review-list">
        {files.map((f, i) => (
          <li key={i} className="flex items-center gap-2 border-b border-line/60 px-3 py-1.5 text-xs last:border-0">
            <input type="checkbox" className="accent-brand" checked={on.has(i)} onChange={() => toggle(i)} aria-label={`加入 ${f.name}`} />
            <span className="min-w-0 flex-1 truncate font-semibold">{f.name}</span>
            {dups.has(i) && <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800" title={`和素材庫的「${dups.get(i)}」內容相同`}>已在素材庫</span>}
            <span className="shrink-0 text-ink-mute">{KIND[kindOf(f) ?? 'video']}</span>
            <span className="w-14 shrink-0 text-right text-ink-mute tabular-nums">{bytesText(f.size)}</span>
          </li>
        ))}
      </ul>
      {!space.ok && <p role="alert" className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">這批要 {bytesText(space.need)}，但這台裝置的瀏覽器大概只剩 {bytesText(space.free)}，可能存不完。可以少選一些，或先到「上傳」分頁按「釋放空間」。</p>}
      <label className="mt-3 flex items-center gap-2 text-xs font-semibold">
        自動分資料夾
        <select value={mode} onChange={(e) => { setMode(e.target.value as FolderMode); setFolderMode(e.target.value as FolderMode); }} data-testid="review-folder-mode" className="h-8 rounded-lg border border-line bg-surface px-2 text-xs">
          {FOLDER_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        <span className="font-normal text-ink-mute">（整個資料夾拖進來時，照原本的資料夾名稱）</span>
      </label>
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onCancel} data-testid="review-cancel">取消</Button>
        <Button disabled={!picked.length} onClick={() => onConfirm(picked)} data-testid="review-go">加入 {picked.length} 個</Button>
      </div>
    </Modal>
  );
}

import { Loader2 } from 'lucide-react';
import { Button, Modal } from '../components/ui';
import { useImports } from './mediaImport';

/** 正在加入的檔案，和重複檔案的詢問；拖放、貼上、面板上傳共用 */
export function ImportStatus() {
  const busy = useImports((s) => s.busy);
  const ask = useImports((s) => s.ask);
  return (
    <>
      {busy.length > 0 && (
        <div className="pointer-events-none fixed bottom-4 left-4 z-[70] w-64 rounded-2xl border border-line bg-surface p-3 shadow-card" role="status" data-testid="import-status">
          <div className="text-xs font-bold">正在加入 {busy.length} 個檔案</div>
          <ul className="mt-1.5 space-y-1">
            {busy.slice(0, 5).map((b) => (
              <li key={b.key} className="flex items-center gap-1.5 text-[11px] text-ink-soft">
                <Loader2 className="size-3.5 shrink-0 animate-spin text-brand" />
                <span className="truncate">{b.name}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Modal open={!!ask} onClose={() => ask?.answer('reuse')}>
        <h2 className="text-lg font-bold">這個檔案已經在素材庫了</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          「{ask?.fileName}」和素材庫裡的「{ask?.existing}」內容相同。沿用現有的就不會多佔一份空間。
        </p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => ask?.answer('add')} data-testid="dup-add">還是再加一份</Button>
          <Button onClick={() => ask?.answer('reuse')} data-testid="dup-reuse">沿用現有的</Button>
        </div>
      </Modal>
    </>
  );
}

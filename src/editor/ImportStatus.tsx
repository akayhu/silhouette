import { useEffect } from 'react';
import { Loader2, X } from 'lucide-react';
import { Button, Modal } from '../components/ui';
import { bytesText, groupErrors, summarizeBatch } from '../lib/importPlan';
import { retryFailed, useImports } from './mediaImport';

/** 正在加入的檔案（含進度與取消）、空間不夠的確認、重複檔案的詢問、一批處理完的結果；拖放、貼上、面板上傳共用 */
export function ImportStatus() {
  const busy = useImports((s) => s.busy);
  const ask = useImports((s) => s.ask);
  const space = useImports((s) => s.space);
  const running = useImports((s) => s.running);
  const result = useImports((s) => s.result);
  // 處理到一半離開頁面會掉檔案，先問一聲
  useEffect(() => {
    if (!busy.length) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy.length]);
  const groups = result ? groupErrors(result.report.failed) : [];
  return (
    <>
      {busy.length > 0 && (
        <div className="fixed bottom-4 left-4 z-[70] w-72 rounded-2xl border border-line bg-surface p-3 shadow-card" role="status" data-testid="import-status">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold">正在加入 {busy.length} 個檔案</div>
            {running && running.total > 1 && (
              <button type="button" onClick={() => running.abort()} className="text-[11px] font-bold text-brand hover:underline" title="進行中的會先做完，還沒開始的不再處理" data-testid="import-cancel">
                取消剩下的
              </button>
            )}
          </div>
          <ul className="mt-1.5 space-y-1.5">
            {busy.slice(0, 5).map((b) => (
              <li key={b.key} className="text-[11px] text-ink-soft">
                <div className="flex items-center gap-1.5">
                  <Loader2 className="size-3.5 shrink-0 animate-spin text-brand" />
                  <span className="truncate">{b.name}</span>
                </div>
                <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-sunken">
                  <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${Math.round(b.progress * 100)}%` }} data-testid="import-progress" />
                </div>
              </li>
            ))}
          </ul>
          {busy.length > 5 && <div className="mt-1 text-[10px] text-ink-mute">還有 {busy.length - 5} 個…</div>}
        </div>
      )}
      {result && busy.length === 0 && (
        <div className="fixed bottom-4 left-4 z-[70] w-80 rounded-2xl border border-line bg-surface p-3 shadow-card" role="status" data-testid="import-result">
          <div className="flex items-start justify-between gap-2">
            <div className="text-xs font-bold">{summarizeBatch(result.report)}</div>
            <button type="button" aria-label="關閉" onClick={() => useImports.setState({ result: null })} className="text-ink-mute hover:text-ink"><X className="size-3.5" /></button>
          </div>
          {groups.length > 0 && (
            <ul className="mt-2 max-h-40 space-y-1.5 overflow-y-auto text-[11px]" data-testid="import-errors">
              {groups.map((g) => (
                <li key={g.message} className="rounded-lg bg-red-50 px-2 py-1.5 text-red-800">
                  <div className="font-semibold">{g.names.length > 1 ? `${g.names.length} 個檔案：` : ''}{g.names.slice(0, 3).join('、')}{g.names.length > 3 ? '…' : ''}</div>
                  <div className="mt-0.5 leading-relaxed">{g.message}</div>
                </li>
              ))}
            </ul>
          )}
          {result.retry.length > 0 && (
            <button type="button" onClick={retryFailed} data-testid="import-retry" className="mt-2 w-full rounded-lg border border-line py-1.5 text-xs font-bold hover:border-brand hover:text-brand">
              重試失敗的 {result.retry.length} 個
            </button>
          )}
        </div>
      )}
      <Modal open={!!space} onClose={() => space?.answer(false)}>
        <h2 className="text-lg font-bold">這台裝置的空間可能不夠</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          這批檔案要 {space ? bytesText(space.need) : ''}，瀏覽器大概只剩 {space && Number.isFinite(space.free) ? bytesText(space.free) : ''}。繼續的話可能有幾個存不進去（會列在結果裡可以重試）；也可以先取消，到「上傳」分頁按「釋放空間」。
        </p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => space?.answer(false)} data-testid="space-cancel">取消</Button>
          <Button onClick={() => space?.answer(true)} data-testid="space-go">還是繼續</Button>
        </div>
      </Modal>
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

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button, Modal, useToast } from '../../components/ui';
import { findRemovable } from '../../lib/freeSpace';
import { deleteLocalFiles } from '../../lib/localMedia';
import type { Removable } from '../../lib/mediaFiles';
import { sizeText } from '../../lib/mediaOrganize';
import { useEditor } from '../store';
import { patchMedia } from './MediaPanel';

/** 釋放空間：把沒有任何專案在用的素材檔從這台裝置刪掉 */
export function FreeSpaceDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [found, setFound] = useState<{ unused: Removable[]; history: Removable[] } | null>(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const { projectId, data, past, future } = useEditor.getState();
    findRemovable({ projectId: projectId!, data, past, future })
      .then((r) => {
        setFound(r);
        setPicked(new Set(r.unused.map((x) => x.id)));
      })
      .catch((e) => setError((e as Error).message || '讀不到專案資料'));
  }, []);

  const all = found ? [...found.unused, ...found.history] : [];
  const chosen = all.filter((x) => picked.has(x.id));
  const bytes = chosen.reduce((n, x) => n + x.bytes, 0);

  const remove = async () => {
    setDeleting(true);
    const ids = chosen.map((x) => x.id);
    await deleteLocalFiles(ids);
    // 復原紀錄裡如果還有它們，改成「需重新提供」
    patchMedia(new Map(ids.map((id) => [id, { url: '' }])));
    toast(`已刪掉 ${ids.length} 個檔案，空出約 ${sizeText(bytes)}`, 'success');
    onDone();
    onClose();
  };

  const group = (title: string, hint: string, items: Removable[]) =>
    items.length > 0 && (
      <div className="mt-3">
        <label className="flex items-center gap-2 text-xs font-extrabold">
          <input
            type="checkbox"
            className="accent-brand"
            checked={items.every((x) => picked.has(x.id))}
            onChange={(e) => setPicked((s) => new Set(e.target.checked ? [...s, ...items.map((x) => x.id)] : [...s].filter((id) => !items.some((x) => x.id === id))))}
          />
          {title}（{items.length}）
        </label>
        <p className="mt-0.5 pl-6 text-[11px] leading-relaxed text-ink-mute">{hint}</p>
        <ul className="mt-1.5 max-h-32 space-y-1 overflow-auto rounded-xl bg-sunken p-3 text-xs text-ink-soft">
          {items.map((x) => (
            <li key={x.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                className="accent-brand"
                aria-label={`刪除 ${x.name}`}
                checked={picked.has(x.id)}
                onChange={() => setPicked((s) => new Set(s.has(x.id) ? [...s].filter((id) => id !== x.id) : [...s, x.id]))}
              />
              <span className="min-w-0 flex-1 truncate">{x.name}</span>
              <span className="shrink-0 tabular-nums text-ink-mute">{sizeText(x.bytes)}</span>
            </li>
          ))}
        </ul>
      </div>
    );

  return (
    <Modal open onClose={onClose}>
      <h2 className="text-lg font-bold">釋放空間</h2>
      <div data-testid="free-space">
        {error ? (
          <p className="mt-2 text-sm text-ink-soft">沒辦法確認哪些檔案還在用，所以什麼都不刪。{error}</p>
        ) : !found ? (
          <p className="mt-3 flex items-center gap-2 text-sm text-ink-soft"><Loader2 className="size-4 animate-spin" /> 檢查每個專案用到的素材…</p>
        ) : all.length === 0 ? (
          <p className="mt-2 text-sm text-ink-soft">沒有可以清掉的檔案，存著的素材都還有專案在用。</p>
        ) : (
          <>
            {group('沒有任何專案在用', '你帳號的專案、草稿、我的常用都沒有用到。', found.unused)}
            {group('只剩版本紀錄或復原用得到', '刪掉之後，回到那些版本時會要求重新提供素材。', found.history)}
            <p className="mt-3 text-[11px] leading-relaxed text-ink-mute">刪掉就找不回來，原始檔案不受影響。如果同一個瀏覽器還有別的帳號在用，清單裡也可能有他們的素材。</p>
          </>
        )}
      </div>
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onClose}>{all.length ? '先不要' : '關閉'}</Button>
        {all.length > 0 && (
          <Button variant="danger" data-testid="confirm-free" disabled={!chosen.length || deleting} onClick={() => void remove()}>
            永久刪除 {chosen.length} 個（{sizeText(bytes)}）
          </Button>
        )}
      </div>
    </Modal>
  );
}

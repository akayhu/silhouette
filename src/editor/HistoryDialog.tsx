import { useCallback, useEffect, useState } from 'react';
import { History, RotateCcw, Trash2 } from 'lucide-react';
import { Button, Modal, useToast } from '../components/ui';
import { addSnapshot, listSnapshots, removeSnapshot } from '../lib/history';
import { whenText, type Snapshot } from '../lib/historyCore';
import { formatTime } from '../lib/format';
import { hydrateLocalMedia, persistableData } from '../lib/localMedia';
import type { ProjectData } from '../lib/types';
import { useEditor } from './store';

/**
 * 版本歷史：匯出前、AI 剪輯前、每 10 分鐘（有變動時）會自動存一份，也能手動存並取名。
 * 還原會把專案換成那一份，同樣可以用復原回到還原前。只存在這台電腦的瀏覽器。
 */
export function HistoryDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const projectId = useEditor((s) => s.projectId);
  const [list, setList] = useState<Snapshot[] | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    if (projectId) void listSnapshots(projectId).then(setList);
  }, [projectId]);
  useEffect(refresh, [refresh]);

  const saveNow = async () => {
    const { projectId: pid, data } = useEditor.getState();
    if (!pid) return;
    setBusy(true);
    try {
      const saved = await addSnapshot(pid, name.trim().slice(0, 30) || '手動存檔', persistableData(data));
      toast(saved ? '已存下目前的版本' : '目前的內容和最新一份一樣，不用再存', saved ? 'success' : 'info');
      setName('');
      refresh();
    } catch {
      toast('這個瀏覽器不能存版本歷史（可能是無痕模式）', 'error');
    } finally {
      setBusy(false);
    }
  };

  const restore = async (snap: Snapshot) => {
    setBusy(true);
    try {
      const data = await hydrateLocalMedia(snap.data as ProjectData);
      useEditor.getState().commit(() => data);
      toast(`已還原「${snap.label}」，不滿意可以按復原回到還原前`, 'success');
      onClose();
    } catch {
      toast('還原失敗，這份版本可能已損毀', 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (snap: Snapshot) => {
    await removeSnapshot(snap.id).catch(() => {});
    refresh();
  };

  return (
    <Modal open onClose={onClose} width="max-w-xl">
      <h2 className="flex items-center gap-2 text-xl font-extrabold">
        <History className="size-5" /> 版本歷史
      </h2>
      <p className="mt-1 text-sm text-ink-soft">匯出前、套用 AI 剪輯前，以及每 10 分鐘（內容有變動時）會自動存一份。最多保留 20 份，只存在這台電腦的瀏覽器，不會上傳。</p>
      <div className="mt-4 flex gap-2">
        <input
          aria-label="版本名稱"
          className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-brand"
          placeholder="取個名字，例如：字幕校對完"
          value={name}
          maxLength={30}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void saveNow()}
        />
        <Button onClick={() => void saveNow()} disabled={busy}>存目前版本</Button>
      </div>
      {list === null ? (
        <p className="mt-6 py-6 text-center text-sm text-ink-mute">讀取中…</p>
      ) : list.length === 0 ? (
        <p className="mt-6 py-6 text-center text-sm text-ink-mute">還沒有存過版本</p>
      ) : (
        <ul className="mt-4 max-h-80 space-y-1.5 overflow-y-auto pr-1" aria-label="版本清單">
          {list.map((s) => (
            <li key={s.id} data-testid="history-item" className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <div className="truncate font-bold">{s.label}</div>
                <div className="text-[11px] text-ink-mute">
                  {whenText(s.at)}・{s.clips} 段・{formatTime(s.duration)}
                </div>
              </div>
              <button type="button" disabled={busy} onClick={() => void restore(s)} className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-brand hover:bg-brand-soft disabled:opacity-50" title="把專案換成這一份（可復原）">
                <RotateCcw className="size-3.5" /> 還原
              </button>
              <button type="button" onClick={() => void remove(s)} className="rounded-lg p-1.5 text-ink-mute hover:bg-red-50 hover:text-red-600" aria-label={`刪除版本 ${s.label}`}>
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

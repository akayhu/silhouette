import { groupClips, runOf, ungroup } from '../lib/clipGroup';
import { ensureUnlocked } from './locks';
import { useEditor } from './store';

type Toast = (text: string, tone?: 'info' | 'success' | 'error') => void;

/** 把選取的主軌片段組成複合片段 */
export function groupSelection(toast: Toast) {
  const { data, selected, commit, setSelected } = useEditor.getState();
  if (!ensureUnlocked('main')) return;
  const ids = selected.filter((s) => s.type === 'clip').map((s) => s.id);
  const result = groupClips(data, ids);
  if (result.error) return toast(result.error, 'info');
  commit(() => result.data);
  setSelected(selected.filter((s) => s.type === 'clip'));
  toast(`已組成「${result.data.groupNames?.[result.id!]}」，拖曳任一段整組一起移動`, 'success');
}

/** 解散選取片段所屬的複合片段 */
export function ungroupSelection(toast: Toast) {
  const { data, selected, commit } = useEditor.getState();
  if (!ensureUnlocked('main')) return;
  const groups = new Set(selected.flatMap((s) => (s.type === 'clip' ? [runOf(data.clips, s.id)?.id] : [])).filter(Boolean) as string[]);
  if (!groups.size) return toast('選取的片段不在複合片段裡', 'info');
  commit((d) => [...groups].reduce((acc, g) => ungroup(acc, g), d));
  toast('已解散複合片段，各段保留原本的設定', 'success');
}

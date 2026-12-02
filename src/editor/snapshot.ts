import { addSnapshot } from '../lib/history';
import { persistableData } from '../lib/localMedia';
import { useEditor } from './store';

/** 存一份目前專案的版本（匯出前、套用 AI 剪輯前…）；失敗不影響操作 */
export async function snapshotNow(label: string): Promise<boolean> {
  const { projectId, data } = useEditor.getState();
  if (!projectId || !data.clips.length) return false;
  try {
    return await addSnapshot(projectId, label, persistableData(data));
  } catch {
    return false;
  }
}

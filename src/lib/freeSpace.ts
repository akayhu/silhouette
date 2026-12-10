/** 找出這台裝置上沒有任何專案在用的素材檔 */
import { api } from './api';
import { allSnapshots } from './history';
import { listStored } from './localMedia';
import { classifyStored } from './mediaFiles';
import { allDrafts } from './projectDrafts';
import type { ProjectData } from './types';

/**
 * 任何一項讀不到就整個放棄（丟出錯誤），不猜。
 * 目前這個專案用編輯器裡的內容判斷（伺服器上的可能還沒存到最新）；復原紀錄算在「只剩版本用得到」。
 */
export async function findRemovable(current: { projectId: string; data: ProjectData; past: ProjectData[]; future: ProjectData[] }) {
  const { projects } = await api.projects();
  const others = await Promise.all(projects.filter((p) => p.id !== current.projectId).map((p) => api.project(p.id).then((r) => r.project.data)));
  const drafts = (await allDrafts()).filter((d) => d.projectId !== current.projectId).map((d) => d.data);
  // 常用清單、範本、緊急草稿都在 localStorage：整份算進「還在用」
  const settings = Object.keys(localStorage)
    .filter((k) => !k.includes(current.projectId))
    .map((k) => localStorage.getItem(k) ?? '');
  const live = JSON.stringify([others, drafts, current.data]) + settings.join('\n');
  const history = JSON.stringify([await allSnapshots(), current.past, current.future]);
  return classifyStored(await listStored(), live, history, Date.now());
}

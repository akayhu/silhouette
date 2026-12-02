/**
 * 複合片段：把相鄰的幾段主軌片段綁成一組，當成一個單位選取、移動、變速、複製。
 * 資料上只是每個成員帶同一個 group id；「一組」＝主軌上連續、group 相同的片段。
 * 組內各段保留自己的裁切、特效和轉場，之後想單獨調整，解散即可（或拖兩端的把手只調單段）。
 */
import { uid } from './format.ts';
import type { ProjectData, VideoClip } from './types';

export interface GroupRun {
  id: string;
  /** 依主軌順序排列的成員 id */
  ids: string[];
  /** 在 clips 陣列裡的起訖位置（含） */
  from: number;
  to: number;
}

export const MIN_SPEED = 0.25;
export const MAX_SPEED = 16;

/** 主軌上所有複合片段（連續、group 相同、至少兩段） */
export function groupRuns(clips: Pick<VideoClip, 'id' | 'group'>[]): GroupRun[] {
  const runs: GroupRun[] = [];
  let i = 0;
  while (i < clips.length) {
    const g = clips[i].group;
    let j = i;
    while (g && j + 1 < clips.length && clips[j + 1].group === g) j++;
    if (g && j > i) runs.push({ id: g, ids: clips.slice(i, j + 1).map((c) => c.id), from: i, to: j });
    i = j + 1;
  }
  return runs;
}

export const runOf = (clips: Pick<VideoClip, 'id' | 'group'>[], clipId: string): GroupRun | null => groupRuns(clips).find((r) => r.ids.includes(clipId)) ?? null;

/** 這些片段剛好組成某一個完整的複合片段（解散、改名、整體操作用） */
export function wholeRun(clips: Pick<VideoClip, 'id' | 'group'>[], ids: string[]): GroupRun | null {
  const set = new Set(ids);
  return groupRuns(clips).find((r) => r.ids.length === set.size && r.ids.every((id) => set.has(id))) ?? null;
}

/** 把選取的主軌片段組成複合片段；片段必須相鄰。回傳錯誤原因時不改動資料 */
export function groupClips(d: ProjectData, ids: string[]): { data: ProjectData; id?: string; error?: string } {
  const set = new Set(ids);
  const idx = d.clips.flatMap((c, i) => (set.has(c.id) ? [i] : []));
  if (idx.length < 2) return { data: d, error: '至少要選 2 段主軌片段' };
  if (idx[idx.length - 1] - idx[0] + 1 !== idx.length) return { data: d, error: '只能把相鄰的片段組成複合片段，中間夾著其他片段時請先調整順序' };
  const id = uid();
  const taken = new Set(Object.values(d.groupNames ?? {}));
  let n = groupRuns(d.clips).length + 1;
  while (taken.has(`複合片段 ${n}`)) n++;
  const clips = d.clips.map((c) => (set.has(c.id) ? { ...c, group: id } : c));
  return { data: prune({ ...d, clips, groupNames: { ...d.groupNames, [id]: `複合片段 ${n}` } }), id };
}

/** 拿掉沒有任何片段使用的名稱（解散、刪除後留下的） */
function prune(d: ProjectData): ProjectData {
  if (!d.groupNames) return d;
  const used = new Set(groupRuns(d.clips).map((r) => r.id));
  const names = Object.fromEntries(Object.entries(d.groupNames).filter(([id]) => used.has(id)));
  return { ...d, groupNames: Object.keys(names).length ? names : undefined };
}

export function ungroup(d: ProjectData, groupId: string): ProjectData {
  return prune({ ...d, clips: d.clips.map((c) => (c.group === groupId ? { ...c, group: undefined } : c)) });
}

export function renameGroup(d: ProjectData, groupId: string, name: string): ProjectData {
  const clean = name.trim().slice(0, 30);
  return { ...d, groupNames: { ...d.groupNames, [groupId]: clean || '複合片段' } };
}

/** 整組移到新位置：to 是「排在它前面的其他片段有幾段」 */
export function moveGroup(d: ProjectData, ids: string[], to: number): ProjectData {
  const set = new Set(ids);
  const members = d.clips.filter((c) => set.has(c.id));
  const rest = d.clips.filter((c) => !set.has(c.id));
  const at = Math.max(0, Math.min(rest.length, to));
  const clips = [...rest.slice(0, at), ...members, ...rest.slice(at)];
  return clips.every((c, i) => c === d.clips[i]) ? d : { ...d, clips };
}

/** 整組變速：每一段的速度乘上倍率（曲線變速的片段不動，避免破壞曲線） */
export function scaleSpeed(d: ProjectData, ids: string[], factor: number): ProjectData {
  const set = new Set(ids);
  return {
    ...d,
    clips: d.clips.map((c) => (set.has(c.id) && !c.curve ? { ...c, speed: Math.min(MAX_SPEED, Math.max(MIN_SPEED, Math.round(c.speed * factor * 100) / 100)) } : c)),
  };
}

/** 複製貼上時，被複製的組換成新的 group id（不然會跟原本那組併在一起）；回傳換好的片段和要補的名稱 */
export function regroupCopies(copies: VideoClip[], names: Record<string, string> | undefined): { clips: VideoClip[]; names: Record<string, string> } {
  const map = new Map<string, string>();
  const added: Record<string, string> = {};
  const clips = copies.map((c) => {
    if (!c.group) return c;
    let g = map.get(c.group);
    if (!g) {
      g = uid();
      map.set(c.group, g);
      added[g] = names?.[c.group] ?? '複合片段';
    }
    return { ...c, group: g };
  });
  return { clips, names: added };
}

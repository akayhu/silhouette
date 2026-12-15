/**
 * AI 工具的工作和分析結果放在元件外面：切分頁不中斷、回來還看得到進度和結果。
 * 一次只跑一個（辨識和翻譯本來就共用瀏覽器的運算資源）。換專案時全部清掉。
 */
import { create } from 'zustand';
import { parseCutSettings, type CutSettings } from '../../lib/aiTools';
import type { AutoEffectOptions, AutoEffectPlan, AutoEffectRun } from '../../lib/autoEffects';
import type { BrollDensity } from '../../lib/autoBroll';
import type { CutItem } from '../../lib/cutItems';
import type { Caption, ProjectData } from '../../lib/types';
import { pushLog, type AiLogEntry, type EffectPart } from '../../lib/aiExtra';
import { uid } from '../../lib/format';

export type AiJobKey = 'effects' | 'captions' | 'script' | 'bilingual' | 'cut';

interface AiJob {
  busy: AiJobKey | null;
  status: string;
  controller: AbortController | null;
}

export const useAiJob = create<AiJob>(() => ({ busy: null, status: '', controller: null }));

const idle: AiJob = { busy: null, status: '', controller: null };

export async function runAiJob(key: AiJobKey, label: string, work: (signal: AbortSignal, status: (text: string) => void) => Promise<void>, onError: (message: string) => void) {
  if (useAiJob.getState().busy) return;
  const controller = new AbortController();
  useAiJob.setState({ busy: key, status: label, controller });
  // 取消後舊工作可能還在收尾，不能蓋掉下一個工作的進度
  const status = (text: string) => {
    if (useAiJob.getState().controller === controller) useAiJob.setState({ status: text });
  };
  try {
    await work(controller.signal, status);
  } catch (e) {
    if (!controller.signal.aborted) onError((e as Error).message);
  } finally {
    if (useAiJob.getState().controller === controller) useAiJob.setState(idle);
  }
}

export function cancelAiJob() {
  useAiJob.getState().controller?.abort();
  useAiJob.setState(idle);
}

export const CUT_SETTINGS_KEY = 'silhouette:ai-cut-settings';
const scriptKey = (project: string) => `silhouette:ai-script:${project}`;

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* 存不了就只留在這次 */
  }
};

interface AiState {
  project: string | null;
  effectOpts: AutoEffectOptions | null;
  effectPlan: { base: ProjectData; opts: AutoEffectOptions; result: AutoEffectPlan; cache: NonNullable<AutoEffectRun['cache']>; skip: Set<string>; off: Set<EffectPart> } | null;
  cutSettings: CutSettings;
  found: { key: string; fillerCheck: boolean; items: CutItem[]; checked: Set<string> } | null;
  script: string;
  /** 講稿對時後建議檢查的字幕 id */
  weak: string[];
  broll: { density: BrollDensity; len: number };
  /** 辨識好但還沒套用的字幕：逐句勾選要不要 */
  /** 最近的 AI 工作（套用前的專案留在這次開啟期間，可以還原） */
  log: AiLogEntry<ProjectData>[];
  captionPreview: { key: string; out: Caption[]; ranges?: [number, number][]; picked: Set<string>; note: string } | null;
}

export const useAiState = create<AiState>(() => ({
  project: null,
  effectOpts: null,
  effectPlan: null,
  cutSettings: parseCutSettings(read(CUT_SETTINGS_KEY)),
  found: null,
  script: '',
  weak: [],
  broll: { density: 'normal', len: 3 },
  captionPreview: null,
  log: [],
}));

/** 記一筆已套用的 AI 工作，before 是套用前的專案 */
export function logAi(label: string, detail: string, before: ProjectData) {
  useAiState.setState((s) => ({ log: pushLog(s.log, { id: uid(), label, detail, at: Date.now(), before }) }));
}

export function openAiProject(project: string | null) {
  if (useAiState.getState().project === project) return;
  cancelAiJob();
  useAiState.setState({ project, effectOpts: null, effectPlan: null, found: null, captionPreview: null, log: [], weak: [], script: project ? read(scriptKey(project)) ?? '' : '' });
}

export function setScript(script: string) {
  useAiState.setState({ script });
  const { project } = useAiState.getState();
  if (project) write(scriptKey(project), script);
}

export function setCutSettings(patch: Partial<CutSettings>) {
  const cutSettings = { ...useAiState.getState().cutSettings, ...patch };
  // 設定變了，舊的分析結果不算數
  useAiState.setState({ cutSettings, found: null });
  write(CUT_SETTINGS_KEY, JSON.stringify(cutSettings));
}

/**
 * 智能剪輯的工作和結果放在元件外面：切分頁不中斷、回來還看得到進度和結果，可以取消。
 * 一次只跑一個；換專案時全部清掉。
 */
import { create } from 'zustand';
import { cutKey } from '../../lib/aiTools';
import { api, ApiError } from '../../lib/api';
import { loadPrefs } from '../../lib/autoPrefs';
import { planAutoEffects, type AutoEffectRun } from '../../lib/autoEffects';
import { nextAutoProgress, type AutoProgress } from '../../lib/autoProgress';
import { coverSize, defaultCover, renderCover } from '../../lib/cover';
import { exportVideo } from '../../lib/exportVideo';
import { sliceProject } from '../../lib/highlightClip';
import { findHighlights, type HighlightCandidate } from '../../lib/highlightDetect';
import { persistableData } from '../../lib/localMedia';
import { reframeTo } from '../../lib/reframeAll';
import { runSmartEdit, type SmartEditResult } from '../../lib/smartEdit';
import { applyOnto, editKey, parseParts, prefKeeps, type SmartPart, type SmartParts } from '../../lib/smartParts';
import type { SmartTemplate } from '../../lib/templates';
import { aspectSize } from '../../lib/timeline';
import type { LibraryTrack, ProjectData } from '../../lib/types';
import { notify } from '../../components/ui';
import { useEditor } from '../store';

const PARTS_KEY = 'silhouette:smart-parts';
const read = () => {
  try {
    return localStorage.getItem(PARTS_KEY);
  } catch {
    return null;
  }
};

interface Preview {
  base: string;
  cuts: [number, number][];
  /** 取消勾選（要保留）的段落 */
  keep: Set<string>;
  cache: NonNullable<AutoEffectRun['cache']>;
}

interface SmartState {
  project: string | null;
  /** 正在跑什麼；null 是沒有工作 */
  status: string | null;
  controller: AbortController | null;
  progress: AutoProgress | null;
  done: { tpl: SmartTemplate; counts: SmartEditResult['counts']; auto?: string[] } | null;
  candidates: { tpl: SmartTemplate; result: SmartEditResult; base: ProjectData }[] | null;
  preview: Preview | null;
  parts: SmartParts;
  highlights: { key: string; items: { candidate: HighlightCandidate; thumb: string }[]; picked: Set<number> } | null;
  highlightSec: number;
  vertical: boolean;
  highlightBusy: string | null;
  highlightAbort: AbortController | null;
  projects: { id: string; name: string }[];
  files: { name: string; url: string; size: number }[];
}

const empty = {
  status: null,
  controller: null,
  progress: null,
  done: null,
  candidates: null,
  preview: null,
  highlights: null,
  highlightBusy: null,
  highlightAbort: null,
  projects: [],
  files: [],
};

export const useSmart = create<SmartState>(() => ({ project: null, parts: parseParts(read()), highlightSec: 20, vertical: false, ...empty }));

export function openSmartProject(project: string | null) {
  const s = useSmart.getState();
  if (s.project === project) return;
  s.controller?.abort();
  s.highlightAbort?.abort();
  s.files.forEach((f) => URL.revokeObjectURL(f.url));
  useSmart.setState({ project, ...empty });
}

export function togglePart(part: SmartPart) {
  const parts = { ...useSmart.getState().parts, [part]: !useSmart.getState().parts[part] };
  useSmart.setState({ parts, candidates: null });
  try {
    localStorage.setItem(PARTS_KEY, JSON.stringify(parts));
  } catch {
    /* 存不了就只記這次 */
  }
}

/** 偏好（上傳自動剪輯記住的強度、風格、哪類不剪）和預覽裡取消的段落 */
function runOptions(signal: AbortSignal, base: ProjectData): AutoEffectRun {
  const prefs = loadPrefs();
  const preview = useSmart.getState().preview;
  const same = preview && preview.base === editKey(base) ? preview : null;
  return { signal, cache: same?.cache ?? new Map(), keep: same?.keep, replan: (a) => prefKeeps(a, prefs) };
}

async function job(label: string, work: (signal: AbortSignal, base: ProjectData, status: (text: string) => void) => Promise<void>, failure: string) {
  if (useSmart.getState().status) return;
  const base = useEditor.getState().data;
  if (!base.clips.length) return notify('主軌上還沒有影片', 'error');
  const controller = new AbortController();
  useSmart.setState({ status: label, controller, done: null, candidates: null });
  const live = () => useSmart.getState().controller === controller;
  try {
    await work(controller.signal, base, (text) => {
      if (live()) useSmart.setState((s) => ({ status: text, progress: s.progress && nextAutoProgress(s.progress, text) }));
    });
  } catch (e) {
    if (!controller.signal.aborted) notify(`${failure}：${(e as Error).message}`, 'error');
  } finally {
    if (live()) useSmart.setState({ status: null, controller: null, progress: null });
  }
}

export function cancelSmart() {
  useSmart.getState().controller?.abort();
  useSmart.setState({ status: null, controller: null, progress: null });
}

/** 回傳 false 代表分析期間專案被改過，沒有套用 */
function apply(tpl: SmartTemplate, result: SmartEditResult, base: ProjectData, auto?: string[]) {
  const next = applyOnto(base, useEditor.getState().data, result.data);
  if (!next) {
    notify('分析之後專案有改過，為了不蓋掉你的修改沒有套用，請再跑一次', 'info');
    useSmart.setState({ candidates: null });
    return false;
  }
  useEditor.getState().commit(() => next);
  useSmart.setState({ done: { tpl, counts: result.counts, auto }, candidates: null, preview: null });
  notify(auto ? `已一鍵自動剪輯，挑了「${tpl.name}」模板` : `已套用「${tpl.name}」模板`, 'success');
  return true;
}

export const applyCandidate = (i: number) => {
  const c = useSmart.getState().candidates?.[i];
  if (c) apply(c.tpl, c.result, c.base);
};

export function runAuto(library: LibraryTrack[], opts: { regenerateCaptions: boolean; broll: boolean }) {
  return job(
    '分析影片內容',
    async (signal, base, status) => {
      useSmart.setState({ progress: { step: 0, detail: '分析影片內容' } });
      const result = await runSmartEdit(base, 'auto', library, { ...opts, parts: useSmart.getState().parts, run: runOptions(signal, base) }, status);
      signal.throwIfAborted();
      apply(result.template, result, base, result.matched);
    },
    '一鍵自動剪輯失敗',
  );
}

export function runTemplates(templates: SmartTemplate[], library: LibraryTrack[], regenerateCaptions: boolean) {
  return job(
    '分析影片內容',
    async (signal, base, status) => {
      // 同一份辨識結果給每個模板用，語音只辨識一次
      const run = runOptions(signal, base);
      const results: { tpl: SmartTemplate; result: SmartEditResult; base: ProjectData }[] = [];
      for (const tpl of templates) {
        if (templates.length > 1) status(`分析「${tpl.name}」`);
        results.push({ tpl, base, result: await runSmartEdit(base, tpl, library, { regenerateCaptions, parts: useSmart.getState().parts, run }, status) });
        signal.throwIfAborted();
      }
      if (results.length === 1) apply(results[0].tpl, results[0].result, base);
      else useSmart.setState({ candidates: results });
    },
    '智能剪輯失敗',
  );
}

export function previewCuts() {
  return job(
    '找要剪掉的段落',
    async (signal, base, status) => {
      useSmart.setState({ preview: null });
      const run = runOptions(signal, base);
      const plan = await planAutoEffects(base, { intensity: 'normal', cut: true, subtitles: false, motion: false, transitions: false, captions: false, stickers: false }, status, run);
      signal.throwIfAborted();
      if (!plan.cuts.length) return notify('沒有找到要剪的空拍或口誤', 'info');
      useSmart.setState({ preview: { base: editKey(base), cuts: plan.cuts, keep: new Set(), cache: run.cache! } });
    },
    '分析失敗',
  );
}

export function toggleCut(cut: [number, number]) {
  useSmart.setState((s) => {
    if (!s.preview) return {};
    const keep = new Set(s.preview.keep);
    if (!keep.delete(cutKey(cut))) keep.add(cutKey(cut));
    return { preview: { ...s.preview, keep }, candidates: null };
  });
}

// ---------- 精彩片段 ----------

export const highlightKey = (d: ProjectData) => d.clips.map((c) => `${c.id}:${c.mediaId}:${c.in}:${c.out}:${c.speed}`).join('|');

export async function findHighlightClips() {
  if (useSmart.getState().highlightBusy) return;
  const base = useEditor.getState().data;
  const sec = useSmart.getState().highlightSec;
  const project = useSmart.getState().project;
  const stale = () => highlightKey(useEditor.getState().data) !== highlightKey(base) || useSmart.getState().project !== project;
  useSmart.setState({ highlightBusy: '分析畫面中…', highlights: null });
  try {
    const result = await findHighlights(base, 3, sec);
    if (stale()) return notify('分析期間片段有變動，請再試一次', 'info');
    if (!result.length) return notify(`沒有找到突出的片段。影片要超過 ${sec * 1.5} 秒才找得出 ${sec} 秒的片段`, 'info');
    // 縮圖依序畫（不平行）：好幾個 Engine 同時搶同一段影片解碼容易來不及就緒
    const { width, height } = coverSize(base);
    const tw = 96;
    const th = Math.max(1, Math.round((tw * height) / width));
    const items: { candidate: HighlightCandidate; thumb: string }[] = [];
    for (const candidate of result) {
      const canvas = await renderCover(base, { ...defaultCover(), time: candidate.start }, tw, th);
      items.push({ candidate, thumb: canvas.toDataURL('image/jpeg', 0.75) });
    }
    if (stale()) return;
    useSmart.getState().files.forEach((f) => URL.revokeObjectURL(f.url));
    useSmart.setState({ highlights: { key: highlightKey(base), items, picked: new Set(items.map((_, i) => i)) }, projects: [], files: [] });
  } catch (e) {
    notify('找精彩片段失敗：' + (e as Error).message, 'error');
  } finally {
    useSmart.setState({ highlightBusy: null });
  }
}

const pickedList = () => {
  const h = useSmart.getState().highlights;
  return h ? h.items.filter((_, i) => h.picked.has(i)).map((x) => x.candidate) : [];
};
const clipName = (c: HighlightCandidate, n: number) => `${useEditor.getState().name || '未命名專案'}-${c.title?.trim() || `精彩片段${n}`}`.slice(0, 100);

/** 切出一段；要轉直式的話依畫面重點重新構圖 */
async function cutOut(base: ProjectData, c: HighlightCandidate) {
  const sliced = sliceProject(base, c.start, c.end);
  if (!useSmart.getState().vertical || sliced.aspect === '9:16') return sliced;
  return (await reframeTo(sliced, '9:16'))(sliced).data;
}

export async function makeHighlightProjects(onUpgrade: (done: number) => void) {
  const list = pickedList();
  if (!list.length) return notify('先勾選要處理的片段', 'info');
  const base = useEditor.getState().data;
  useSmart.setState({ projects: [] });
  let done = 0;
  try {
    for (const [i, c] of list.entries()) {
      useSmart.setState({ highlightBusy: `建立專案 ${i + 1}/${list.length}` });
      const name = clipName(c, i + 1);
      const data = await cutOut(base, c);
      const { project } = await api.createProject({ name, aspect: data.aspect });
      await api.updateProject(project.id, { data: persistableData(data) });
      useSmart.setState((s) => ({ projects: [...s.projects, { id: project.id, name }] }));
      done++;
    }
    notify(`已建立 ${done} 個新專案`, 'success');
  } catch (e) {
    if (e instanceof ApiError && e.code === 'UPGRADE_REQUIRED') onUpgrade(done);
    else notify('建立專案失敗：' + (e as Error).message, 'error');
  } finally {
    useSmart.setState({ highlightBusy: null });
  }
}

export async function exportHighlights(isPro: boolean) {
  const list = pickedList();
  if (!list.length) return notify('先勾選要處理的片段', 'info');
  const base = useEditor.getState().data;
  const quality = isPro ? 1080 : 720;
  const controller = new AbortController();
  useSmart.getState().files.forEach((f) => URL.revokeObjectURL(f.url));
  useSmart.setState({ highlightAbort: controller, files: [] });
  try {
    for (const [i, c] of list.entries()) {
      const label = `匯出 ${i + 1}/${list.length}`;
      const say = (text: string) => !controller.signal.aborted && useSmart.setState({ highlightBusy: text });
      say(label);
      const data = await cutOut(base, c);
      controller.signal.throwIfAborted();
      const canvas = document.createElement('canvas');
      const { width, height } = aspectSize(data.aspect, quality);
      canvas.width = width;
      canvas.height = height;
      const out = await exportVideo(canvas, data, {
        signal: controller.signal,
        quality,
        watermark: !isPro,
        onStage: (s) => say(`${label}：${s}`),
        onProgress: (p) => say(`${label}：${Math.round(p * 100)}%`),
      });
      const url = URL.createObjectURL(out.blob);
      useSmart.setState((s) => ({ files: [...s.files, { name: `${clipName(c, i + 1)}.${out.ext}`, url, size: out.blob.size }] }));
    }
    notify(`已匯出 ${list.length} 支短片`, 'success');
  } catch (e) {
    if (!controller.signal.aborted) notify('匯出失敗：' + (e as Error).message, 'error');
  } finally {
    useSmart.setState({ highlightAbort: null, highlightBusy: null });
  }
}

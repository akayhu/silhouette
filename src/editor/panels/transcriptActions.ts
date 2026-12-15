/** 文字剪輯裡「選好字之後」的動作：消音、嗶聲、強調、另存短片、章節標記，以及搬移與救回用的時間軸操作 */
import { api } from '../../lib/api';
import { uid } from '../../lib/format';
import { sliceProject } from '../../lib/highlightClip';
import { persistableData, saveLocalFile } from '../../lib/localMedia';
import { audioPeaks } from '../../lib/media';
import { cutTranscript, layoutMain, patchRanges, splitMainAt, totalDuration } from '../../lib/timeline';
import { beepSamples, dingSamples, type Range, type TimelineOps } from '../../lib/transcriptEdit';
import { complement, speedMap } from '../../lib/transcriptTools';
import type { MediaItem, ProjectData } from '../../lib/types';
import { encodeWav } from '../../lib/wav';
import { useEditor } from '../store';

export const timelineOps: TimelineOps = { layout: layoutMain, split: splitMainAt };

const SR = 24000;
const BEEP_NAME = '嗶聲';
const DING_NAME = '強調音';

/** 提示音只做一次，存在這台裝置，之後重複使用 */
export async function toneMedia(name: string, samples: () => Float32Array): Promise<MediaItem> {
  const found = useEditor.getState().data.media.find((m) => m.name === name && m.cat === 'sfx');
  if (found) return found;
  const data = samples();
  const blob = encodeWav(data, data, SR);
  const id = uid();
  const peaks = await audioPeaks(new File([blob], `${name}.wav`, { type: 'audio/wav' }));
  const { url, local } = await saveLocalFile(id, blob, `${name}.wav`);
  return { id, name, kind: 'audio', url, local, origin: 'upload', cat: 'sfx', duration: data.length / SR, peaks };
}
export const withMedia = (d: ProjectData, m: MediaItem) => (d.media.some((x) => x.id === m.id) ? d : { ...d, media: [...d.media, m] });

/** 把範圍內的影片原聲關掉；beep=true 再蓋上嗶聲。回傳實際處理幾段 */
export async function muteSelection(ranges: Range[], beep: boolean): Promise<number> {
  const tone = beep ? await toneMedia(BEEP_NAME, () => beepSamples(10, SR)) : null;
  let done = 0;
  useEditor.getState().commit((d) => {
    let x = patchRanges(d, ranges, (c) => {
      done++;
      return { ...c, volume: 0 };
    });
    if (tone && done) {
      x = withMedia(x, tone);
      x = { ...x, audio: [...x.audio, ...ranges.map(([a, b]) => ({ id: uid(), mediaId: tone.id, start: a, in: 0, out: Math.min(10, b - a), volume: 1, fadeIn: 0.01, fadeOut: 0.01 }))] };
    }
    return x;
  });
  return done;
}

/** 強調：那幾個字的畫面特寫推近；sound=true 再加一聲提示音 */
export async function emphasize(ranges: Range[], sound: boolean): Promise<number> {
  const tone = sound ? await toneMedia(DING_NAME, () => dingSamples(SR)) : null;
  let done = 0;
  useEditor.getState().commit((d) => {
    let x = patchRanges(d, ranges, (c) => {
      done++;
      return { ...c, motion: 'punch' as const };
    });
    if (tone && done) {
      x = withMedia(x, tone);
      x = { ...x, audio: [...x.audio, ...ranges.map(([a]) => ({ id: uid(), mediaId: tone.id, start: a, in: 0, out: tone.duration, volume: 0.8 }))] };
    }
    return x;
  });
  return done;
}

/** 只留下選取的段落，另外開成一個新專案（原專案不動） */
export async function saveAsClip(ranges: Range[], name: string): Promise<{ id: string; name: string }> {
  const d = useEditor.getState().data;
  const from = ranges[0][0];
  const to = Math.min(totalDuration(d), ranges[ranges.length - 1][1]);
  let out = sliceProject(d, from, to);
  const gaps = complement(ranges.map(([a, b]) => [a - from, b - from] as Range), to - from);
  if (gaps.length) out = cutTranscript(out, gaps);
  const { project } = await api.createProject({ name, aspect: d.aspect });
  await api.updateProject(project.id, { data: persistableData({ ...out, cutLog: undefined, duration: totalDuration(out) }) });
  return { id: project.id, name };
}

/** 在時間點加章節標記；附近已經有章節就改它的名稱 */
export function addChapter(time: number, label: string) {
  useEditor.getState().commit((d) => {
    const near = d.markers.find((m) => m.chapter && Math.abs(m.time - time) < 0.5);
    return { ...d, markers: near ? d.markers.map((m) => (m.id === near.id ? { ...m, label } : m)) : [...d.markers, { id: uid(), time, label, chapter: true }] };
  });
}

/**
 * 選取的範圍改成 factor 倍速（<1 慢、>1 快）。主軌、字幕（含逐字時間）、章節標記會跟著移動；
 * 音訊、貼紙、疊加只移動起點，不會跟著拉長或縮短（例如整條背景音樂的長度不變）。
 */
export function speedSelection(ranges: Range[], factor: number): number {
  let done = 0;
  useEditor.getState().commit((d) => {
    let x = patchRanges(d, ranges, (c) => {
      done++;
      return { ...c, speed: Math.round(c.speed * factor * 1000) / 1000 };
    });
    if (!done) return d;
    const m = (t: number) => Math.round(speedMap(t, ranges, factor) * 1000) / 1000;
    x = {
      ...x,
      captions: x.captions.map((c) => ({ ...c, start: m(c.start), end: m(c.end), ...(c.words ? { words: c.words.map((w) => ({ ...w, start: m(w.start), end: m(w.end) })) } : {}) })),
      markers: x.markers.map((k) => ({ ...k, time: m(k.time) })),
      audio: x.audio.map((a) => ({ ...a, start: m(a.start) })),
      stickers: x.stickers.map((s) => ({ ...s, start: m(s.start) })),
      overlays: x.overlays.map((o) => ({ ...o, start: m(o.start) })),
    };
    return x;
  });
  return done;
}

/** 一次把幾個片段插到主軌的某個時間點，後面的字幕、聲音、貼紙、疊加跟著往後 */
import { layoutMain, mainDuration, mainInsertIndex, MIN_CLIP, splitMainAt } from './timeline';
import { insertMainClips } from './clipboard';
import type { ProjectData, VideoClip } from './types';

/**
 * playhead：播放頭在某段中間就把那段切開、插在中間。
 * drop：拖放的位置，插在最接近的片段交界，不切開。
 */
export function placeMain(d: ProjectData, clips: VideoClip[], at: number, mode: 'playhead' | 'drop'): ProjectData {
  if (!clips.length) return d;
  if (mode === 'drop') return insertMainClips(d, mainInsertIndex(d.clips, at), clips);
  if (at >= mainDuration(d.clips) - 0.001) return insertMainClips(d, d.clips.length, clips);
  const hit = layoutMain(d.clips).find((c) => at < c.end - 0.001)!;
  const nearStart = at - hit.start < MIN_CLIP;
  const nearEnd = hit.end - at < MIN_CLIP;
  const base = nearStart || nearEnd ? d : splitMainAt(d, at);
  return insertMainClips(base, nearStart ? hit.index : hit.index + 1, clips);
}

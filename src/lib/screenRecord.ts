/** 螢幕錄影、鏡頭錄影：用瀏覽器內建的 MediaRecorder，錄好的檔案直接存在這台電腦 */
export type RecordSource = 'screen' | 'camera' | 'audio';

/** 優先選 MP4（有寫長度、相容性好），沒有再用 WebM */
const MIMES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

const AUDIO_MIMES = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];

export function pickRecordingMime(isSupported: (mime: string) => boolean, source: RecordSource = 'screen'): string | null {
  return (source === 'audio' ? AUDIO_MIMES : MIMES).find((m) => isSupported(m)) ?? null;
}

export const recordingExt = (mime: string) => (mime.startsWith('video/mp4') ? 'mp4' : mime.startsWith('audio/mp4') ? 'm4a' : 'webm');

/** 檔名：螢幕錄影 20261203-1405.mp4 */
export function recordingName(source: RecordSource, at: Date, mime: string): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${at.getFullYear()}${p(at.getMonth() + 1)}${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}`;
  return `${source === 'screen' ? '螢幕錄影' : source === 'audio' ? '錄音' : '鏡頭錄影'} ${stamp}.${recordingExt(mime)}`;
}

/** 錄影時間顯示：65 秒 → 1:05 */
export const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec) % 60).padStart(2, '0')}`;

export const MAX_RECORD_SECONDS = 30 * 60;

export const canRecord = (source: RecordSource) =>
  typeof MediaRecorder !== 'undefined' &&
  !!navigator.mediaDevices &&
  (source === 'screen' ? typeof navigator.mediaDevices.getDisplayMedia === 'function' : typeof navigator.mediaDevices.getUserMedia === 'function');

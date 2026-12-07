/** 正在生成的語音工作放在元件外面：切到別的面板不中斷，回來還看得到進度。一次只跑一個 */
import { create } from 'zustand';
import type { TtsProgress } from '../../lib/tts';

interface VoiceJob {
  busy: string | null;
  progress: TtsProgress | null;
  controller: AbortController | null;
}

export const useVoiceJob = create<VoiceJob>(() => ({ busy: null, progress: null, controller: null }));

export const setVoiceProgress = (progress: TtsProgress) => useVoiceJob.setState({ progress });

export async function runVoiceJob(key: string, work: (signal: AbortSignal) => Promise<void>, onError: (message: string) => void) {
  if (useVoiceJob.getState().busy) return;
  const controller = new AbortController();
  useVoiceJob.setState({ busy: key, progress: null, controller });
  try {
    await work(controller.signal);
  } catch (e) {
    if (!controller.signal.aborted) onError((e as Error).message);
  } finally {
    if (useVoiceJob.getState().controller === controller) useVoiceJob.setState({ busy: null, progress: null, controller: null });
  }
}

export function cancelVoiceJob() {
  useVoiceJob.getState().controller?.abort();
  useVoiceJob.setState({ busy: null, progress: null, controller: null });
}

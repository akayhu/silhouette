import { Loader2, MicVocal, X } from 'lucide-react';
import { create } from 'zustand';
import { Button, useToast } from '../components/ui';
import { uid } from '../lib/format';
import { saveLocalFile } from '../lib/localMedia';
import { separateVocals, type SeparateProgress } from '../lib/separate';
import type { MediaItem, VideoClip } from '../lib/types';
import { estimateMinutes, MAX_SEPARATE_SECONDS, vocalsCover } from '../lib/vocals';
import { Section } from './Inspector';
import { ensureUnlocked } from './locks';
import { useEditor } from './store';

/** 正在跑的分離工作放在元件外面，換選別的片段不會中斷。一次只跑一個 */
const useJob = create<{ job: { clipId: string; progress: SeparateProgress; controller: AbortController } | null }>(() => ({ job: null }));

const LABEL: Record<SeparateProgress['phase'], string> = { read: '讀取聲音', download: '下載分離模型', preparing: '準備模型', separate: '分離人聲' };

async function run(clip: VideoClip, media: MediaItem, toast: ReturnType<typeof useToast>) {
  const controller = new AbortController();
  const projectId = useEditor.getState().projectId;
  const set = (progress: SeparateProgress) => useJob.setState({ job: { clipId: clip.id, progress, controller } });
  set({ phase: 'read' });
  try {
    const from = clip.in;
    const to = clip.out;
    const wav = await separateVocals(media.url, from, to, (p) => !controller.signal.aborted && set(p), controller.signal);
    const id = uid();
    const name = `${media.name}（只剩人聲）`;
    const saved = await saveLocalFile(id, wav, `${name}.wav`);
    // 分析期間換了專案或片段被刪掉就不套用
    const state = useEditor.getState();
    if (state.projectId !== projectId || !state.data.clips.some((c) => c.id === clip.id)) return;
    const stem: MediaItem = { id, name, kind: 'audio', url: saved.url, duration: to - from, origin: 'stem', local: saved.local };
    state.commit((d) => ({
      ...d,
      media: [...d.media, stem],
      clips: d.clips.map((c) => (c.id === clip.id ? { ...c, vocals: { mediaId: id, from, to } } : c)),
    }));
    toast('已去掉背景音樂，播放聽聽看；不滿意可以切回原聲', 'success');
  } catch (e) {
    if (!controller.signal.aborted) toast((e as Error).message, 'error');
  } finally {
    if (useJob.getState().job?.controller === controller) useJob.setState({ job: null });
  }
}

/** 影片片段屬性：去掉原影片的背景音樂，只留人聲（Demucs，在瀏覽器裡執行） */
export function VocalsSection({ clip, media }: { clip: VideoClip; media: MediaItem }) {
  const toast = useToast();
  const job = useJob((s) => s.job);
  const stem = useEditor((s) => s.data.media.find((m) => m.id === clip.vocals?.mediaId));
  if (media.kind !== 'video') return null;
  if (clip.vocals?.ai) {
    return (
      <Section title="背景音樂">
        <p className="text-[11px] leading-relaxed text-ink-mute">這段目前用 AI 降噪後的聲音。要改回來或重新去背景音樂，先到「降噪」拿掉 AI 降噪。</p>
      </Section>
    );
  }
  const seconds = clip.out - clip.in;
  const gpu = 'gpu' in navigator;
  const mine = job?.clipId === clip.id ? job : null;
  const ready = !!clip.vocals && !!stem?.url && vocalsCover(clip);
  const tooLong = seconds > MAX_SEPARATE_SECONDS;

  const toggle = (on: boolean) => {
    if (!ensureUnlocked('main')) return;
    useEditor.getState().commit((d) => ({ ...d, clips: d.clips.map((c) => (c.id === clip.id && c.vocals ? { ...c, vocals: { ...c.vocals, off: !on } } : c)) }));
  };

  return (
    <Section title="背景音樂">
      {ready && (
        <label className="mb-2 flex items-center gap-2 text-xs font-bold">
          <input type="checkbox" className="accent-brand" checked={!clip.vocals!.off} onChange={(e) => toggle(e.target.checked)} />
          只留人聲（取消勾選聽原聲）
        </label>
      )}
      {clip.vocals && !ready && (
        <p className="mb-2 text-[11px] leading-relaxed font-semibold text-coral">
          {stem?.url ? '片段拉長超出了分離過的範圍，目前播放原聲，請重新分離。' : '這台裝置沒有分離結果，目前播放原聲，請重新分離。'}
        </p>
      )}
      {mine ? (
        <div>
          <div className="flex items-center gap-2 text-xs font-bold">
            <Loader2 className="size-3.5 animate-spin" />
            <span className="flex-1" aria-live="polite">
              {LABEL[mine.progress.phase]}
              {mine.progress.progress !== undefined && ` ${Math.round(mine.progress.progress)}%`}
            </span>
            <Button variant="secondary" size="sm" onClick={() => (mine.controller.abort(), useJob.setState({ job: null }))}>
              <X className="size-3.5" /> 取消
            </Button>
          </div>
          <p className="mt-1.5 text-[11px] text-ink-mute">請讓這個分頁保持開著。</p>
        </div>
      ) : (
        <Button variant="secondary" className="w-full" disabled={!!job || tooLong} onClick={() => ensureUnlocked('main') && void run(clip, media, toast)}>
          <MicVocal className="size-4" /> {clip.vocals ? '重新分離' : '去掉背景音樂'}
        </Button>
      )}
      <p className="mt-1.5 text-[11px] leading-relaxed text-ink-mute">
        {tooLong
          ? `一次最多處理 ${MAX_SEPARATE_SECONDS / 60} 分鐘，請先把片段分割短一點。`
          : `用 AI 分離出人聲，在你的瀏覽器裡執行。這段約需 ${estimateMinutes(seconds, gpu)} 分鐘；第一次要下載約 181 MB 的模型。`}
        {!gpu && !tooLong && ' 這個瀏覽器沒有顯示卡加速，會比較慢。'}
      </p>
    </Section>
  );
}

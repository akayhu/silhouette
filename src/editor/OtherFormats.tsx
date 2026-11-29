import { useRef, useState } from 'react';
import { FileAudio, ImagePlay, Loader2 } from 'lucide-react';
import { Button, useToast } from '../components/ui';
import { exportAudioOnly, exportGif, GIF_MAX_SECONDS } from '../lib/exportOther';
import { formatTime } from '../lib/format';
const formatSize = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;
import { useEditor } from './store';

function download(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
}

/** 匯出視窗裡的其他格式：只要聲音、或一小段 GIF */
export function OtherFormats({ watermark }: { watermark: boolean }) {
  const toast = useToast();
  const time = useEditor((s) => s.time);
  const duration = useEditor((s) => s.data.duration);
  const [busy, setBusy] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const from = time < duration - 0.5 ? time : 0;
  const fileName = (ext: string) => `${(useEditor.getState().name || '影片').replace(/[\\/:*?"<>|]+/g, '_')}.${ext}`;

  const run = async (label: string, job: (signal: AbortSignal) => Promise<{ blob: Blob; ext: string }>) => {
    controller.current = new AbortController();
    setBusy(label);
    try {
      const { blob, ext } = await job(controller.current.signal);
      download(blob, fileName(ext));
      toast(`已下載 ${ext.toUpperCase()}（${formatSize(blob.size)}）`, 'success');
    } catch (e) {
      if (!controller.current.signal.aborted) toast((e as Error).message || '匯出失敗', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mt-4 border-t border-line pt-3">
      <div className="mb-2 text-xs font-extrabold text-ink-soft">其他格式</div>
      {busy ? (
        <div className="flex items-center gap-2 text-xs font-bold">
          <Loader2 className="size-3.5 animate-spin" />
          <span className="flex-1" aria-live="polite">{busy}</span>
          <Button variant="secondary" size="sm" onClick={() => controller.current?.abort()}>取消</Button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" size="sm" onClick={() => run('混合聲音中…', (signal) => exportAudioOnly(useEditor.getState().data, signal))}>
            <FileAudio className="size-3.5" /> 只匯出聲音
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => run('製作 GIF 中…', async (signal) => ({ ...(await exportGif(useEditor.getState().data, from, watermark, (p) => setBusy(`製作 GIF 中 ${Math.round(p)}%`), signal)), ext: 'gif' }))}
          >
            <ImagePlay className="size-3.5" /> 匯出 GIF
          </Button>
        </div>
      )}
      <p className="mt-1.5 text-[11px] text-ink-mute">GIF 從播放頭（{formatTime(from)}）開始最多 {GIF_MAX_SECONDS} 秒、小尺寸、沒有聲音。</p>
    </div>
  );
}

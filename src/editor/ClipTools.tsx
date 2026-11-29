import { useState } from 'react';
import { AudioLines, FlipHorizontal2, FlipVertical2, Loader2 } from 'lucide-react';
import { Button, useToast } from '../components/ui';
import { uid } from '../lib/format';
import { saveLocalFile } from '../lib/localMedia';
import { readRange } from '../lib/separate';
import type { ClipTransform, MediaItem, VideoClip } from '../lib/types';
import { layoutMain } from '../lib/timeline';
import { vocalsMedia } from '../lib/vocals';
import { encodeWav } from '../lib/wav';
import { ensureUnlocked } from './locks';
import { useEditor } from './store';

/** 水平／垂直翻轉（前鏡頭拍的左右相反時用） */
export function FlipButtons({ transform, onChange }: { transform: ClipTransform; onChange: (patch: Partial<ClipTransform>) => void }) {
  const style = (on: boolean | undefined) =>
    `flex items-center justify-center gap-1.5 rounded-xl border-2 py-2 text-xs font-bold transition ${on ? 'border-brand bg-brand-soft text-brand' : 'border-line text-ink-soft hover:border-brand/40'}`;
  return (
    <div className="mt-3 grid grid-cols-2 gap-1.5">
      <button className={style(transform.flipX)} aria-pressed={!!transform.flipX} onClick={() => onChange({ flipX: !transform.flipX })}>
        <FlipHorizontal2 className="size-3.5" /> 水平翻轉
      </button>
      <button className={style(transform.flipY)} aria-pressed={!!transform.flipY} onClick={() => onChange({ flipY: !transform.flipY })}>
        <FlipVertical2 className="size-3.5" /> 垂直翻轉
      </button>
    </div>
  );
}

/** 把影片片段的聲音拆成音訊軌上的獨立片段，原片段靜音。可以單獨移動、淡出、清理人聲 */
export function DetachAudio({ clip, media }: { clip: VideoClip; media: MediaItem }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const detach = async () => {
    if (!ensureUnlocked('main', 'audio-voice')) return;
    setBusy(true);
    try {
      const { data, projectId } = useEditor.getState();
      // 去掉背景音樂的片段，拆出來的也是只剩人聲的那份
      const stem = vocalsMedia(clip, data.media);
      const shift = stem ? clip.vocals!.from : 0;
      const buffer = await readRange((stem ?? media).url, clip.in - shift, clip.out - shift);
      const wav = encodeWav(buffer.getChannelData(0), buffer.getChannelData(1), buffer.sampleRate);
      const id = uid();
      const name = `${media.name}（原聲）`;
      const saved = await saveLocalFile(id, wav, `${name}.wav`);
      const state = useEditor.getState();
      const placed = layoutMain(state.data.clips).find((c) => c.id === clip.id);
      if (state.projectId !== projectId || !placed) return;
      // 分析期間片段被裁剪過就不套用，避免聲音和畫面對不上
      if (placed.in !== clip.in || placed.out !== clip.out || placed.speed !== clip.speed) return toast('片段剛剛有改過，請再按一次', 'info');
      const item: MediaItem = { id, name, kind: 'audio', url: saved.url, duration: buffer.duration, origin: 'record', local: saved.local };
      const audioId = uid();
      state.commit((d) => ({
        ...d,
        media: [...d.media, item],
        clips: d.clips.map((c) => (c.id === clip.id ? { ...c, volume: 0 } : c)),
        audio: [
          ...d.audio,
          { id: audioId, mediaId: id, start: placed.start, in: 0, out: buffer.duration, volume: clip.volume || 1, speed: clip.speed, denoise: clip.denoise },
        ],
      }));
      state.select({ type: 'audio', id: audioId });
      toast('聲音已拆到音訊軌，原片段已靜音；不要的話按 ⌘Z 復原', 'success');
    } catch (e) {
      toast((e as Error).message || '拆不出這段聲音', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button variant="secondary" size="sm" className="mt-3 w-full" disabled={busy} onClick={detach}>
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : <AudioLines className="size-3.5" />}
      {busy ? '拆分中…' : '聲音分離到音訊軌'}
    </Button>
  );
}

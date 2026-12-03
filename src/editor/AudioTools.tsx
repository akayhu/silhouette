import { useState } from 'react';
import { Loader2, Repeat, Undo2 } from 'lucide-react';
import { Button, useToast } from '../components/ui';
import { loopFill, reverseWindow } from '../lib/audioTools';
import { uid } from '../lib/format';
import { saveLocalFile } from '../lib/localMedia';
import { decodeAudio } from '../lib/media';
import { audioCategoryOf, totalDuration } from '../lib/timeline';
import type { AudioClip, MediaItem } from '../lib/types';
import { encodeWav } from '../lib/wav';
import { ensureUnlocked } from './locks';
import { useEditor } from './store';

/** 把整段音訊前後顛倒存成新檔（只在這台電腦處理，存進本機素材庫） */
async function makeReversed(m: MediaItem): Promise<MediaItem> {
  const buf = await decodeAudio(m.url);
  const flip = (ch: number) => Float32Array.from(buf.getChannelData(Math.min(ch, buf.numberOfChannels - 1))).reverse();
  const blob = encodeWav(flip(0), flip(1), buf.sampleRate);
  const id = uid();
  const name = `${m.name}（倒放）`;
  const saved = await saveLocalFile(id, blob, `${name}.wav`);
  return { id, name, kind: 'audio', url: saved.url, duration: buf.duration, origin: 'upload', local: saved.local, reverseOf: m.id, cat: audioCategoryOf(m) };
}

/** 倒放與配樂循環：所有音訊片段都有倒放，配樂另外有「延長到影片結尾」 */
export function AudioTools({ clip, media }: { clip: AudioClip; media: MediaItem }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const isMusic = audioCategoryOf(media) === 'music';
  const reversed = !!media.reverseOf;

  const reverse = async () => {
    if (!ensureUnlocked(`audio-${audioCategoryOf(media)}`)) return;
    setBusy(true);
    try {
      const state = useEditor.getState();
      // 再按一次：換回原本的素材（或之前已經做過的倒放檔）
      const target =
        (reversed ? state.data.media.find((m) => m.id === media.reverseOf) : state.data.media.find((m) => m.reverseOf === media.id)) ?? (reversed ? undefined : await makeReversed(media));
      if (!target) return toast('找不到原本的素材，無法換回去', 'error');
      const D = media.duration;
      const w = reverseWindow(clip, D);
      const isNew = !state.data.media.some((m) => m.id === target.id);
      useEditor.getState().commit((d) => ({
        ...d,
        media: isNew ? [...d.media, target] : d.media,
        audio: d.audio.map((a) => (a.id === clip.id ? { ...a, mediaId: target.id, in: w.in, out: w.out, beats: false } : a)),
      }));
      toast(reversed ? '已換回原本的播放方向' : '已倒放，再按一次可以換回來', 'success');
    } catch (e) {
      toast(`倒放失敗：${(e as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const extend = () => {
    if (!ensureUnlocked('audio-music')) return;
    const { data, commit } = useEditor.getState();
    const total = totalDuration(data);
    const list = loopFill(clip, { total, bpm: media.beat?.bpm ?? media.bpm });
    if (!list) return toast('這段配樂已經夠長了（或比影片結尾還長）', 'info');
    commit((d) => ({ ...d, audio: [...d.audio.filter((a) => a.id !== clip.id), ...list] }));
    toast(`已重複成 ${list.length} 段，接到影片結尾；接縫有 1 秒交叉淡化${media.beat?.bpm || media.bpm ? '，並對齊拍點' : ''}`, 'success');
  };

  return (
    <div className="space-y-2" data-testid="audio-tools">
      <Button variant="secondary" size="sm" className="w-full" disabled={busy} onClick={() => void reverse()} data-testid="audio-reverse">
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Undo2 className="size-4" />}
        {reversed ? '換回原本的播放方向' : '倒放這段聲音'}
      </Button>
      {isMusic && (
        <Button variant="secondary" size="sm" className="w-full" onClick={extend} data-testid="audio-loop">
          <Repeat className="size-4" /> 自動延長到影片結尾
        </Button>
      )}
      <p className="text-[11px] leading-relaxed text-ink-mute">倒放會在這台電腦產生一個新的聲音檔放進素材庫，可做「吸入」「蓄力」的音效。延長會把配樂接著重複到影片結尾，有速度資訊時接縫對齊拍點，並做交叉淡化。</p>
    </div>
  );
}

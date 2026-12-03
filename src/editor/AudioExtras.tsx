import { WaveZoom } from './WaveZoom';
import { AudioTools } from './AudioTools';
import { useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { beatTimes, detectBeats } from '../lib/beats';
import { cutPoints } from '../lib/beatCuts';
import { decodeAudio, sliceMono } from '../lib/media';
import { Button, useToast } from '../components/ui';
import { voiceVolumeFor } from '../lib/levelMatch';
import { audioCategoryOf, splitMainAt, totalDuration } from '../lib/timeline';
import { ensureUnlocked } from './locks';
import type { AudioClip, MediaItem } from '../lib/types';
import { useEditor } from './store';

const patch = (id: string, next: (a: AudioClip) => AudioClip) =>
  useEditor.getState().commit((d) => ({ ...d, audio: d.audio.map((a) => (a.id === id ? next(a) : a)) }));

/** 一鍵人聲清理：降噪、壓低齒音、音量拉到和配音一致。再按一次還原 */
function VoiceClean({ clip, media }: { clip: AudioClip; media: MediaItem }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const on = !!clip.denoise;

  const toggle = async () => {
    if (on) return patch(clip.id, ({ denoise, ...a }) => ({ ...a, volume: denoise?.volumeBefore ?? a.volume }));
    setBusy(true);
    try {
      const volume = await voiceVolumeFor(media, clip);
      if (!useEditor.getState().data.audio.some((a) => a.id === clip.id)) return;
      patch(clip.id, (a) => ({ ...a, volume: volume ?? a.volume, denoise: { strength: 60, deEss: true, volumeBefore: a.volume } }));
      toast(volume === null ? '已降噪；這段分析不出音量，音量維持不變' : '已清理人聲，不滿意可以再按一次還原', 'success');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="secondary" className="w-full" disabled={busy} onClick={toggle}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        {busy ? '分析中…' : on ? '取消人聲清理' : '一鍵人聲清理'}
      </Button>
      <p className="mt-1.5 text-[11px] leading-relaxed text-ink-mute">降噪、壓低齒音，音量拉到和配音一致。適合錄音或上傳的人聲檔，不適合音樂。</p>
    </>
  );
}

/** 依這段音樂的拍點，把主軌影片切開（每 every 拍一刀）。一次操作、一次復原 */
function cutOnBeats(clip: AudioClip, media: MediaItem, every: number, toast: ReturnType<typeof useToast>) {
  if (!media.beat || !ensureUnlocked('main')) return;
  const { data, commit } = useEditor.getState();
  const total = totalDuration(data);
  const cuts = cutPoints(beatTimes(clip, media.beat), every, total);
  if (!cuts.length) return toast('這段音樂的拍點在主軌影片範圍內找不到可以切的位置', 'info');
  let next = data;
  for (const t of cuts) next = splitMainAt(next, t);
  const made = next.clips.length - data.clips.length;
  if (!made) return toast('切點都落在片段邊緣，沒有切開任何地方', 'info');
  commit(() => next);
  toast(`已在節拍點切了 ${made} 刀，共 ${next.clips.length} 段`, 'success');
}

/** 節拍標記：在時間軸上畫出拍點，裁剪影片和字幕時會吸附上去 */
function Beats({ clip, media }: { clip: AudioClip; media: MediaItem }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const toggle = async (on: boolean) => {
    if (!on) return patch(clip.id, (a) => ({ ...a, beats: false }));
    if (media.beat) return patch(clip.id, (a) => ({ ...a, beats: true }));
    setBusy(true);
    try {
      const buffer = await decodeAudio(media.url);
      const samples = await sliceMono(buffer, 0, Math.min(120, buffer.duration), 11025);
      // 較早加入的配樂庫曲目沒記速度，就當一般音樂偵測
      const beat = detectBeats(samples, 11025, media.bpm);
      if (!beat) return toast('這首找不到明顯的節拍', 'info');
      useEditor.getState().commit((d) => ({
        ...d,
        media: d.media.map((m) => (m.id === media.id ? { ...m, beat } : m)),
        audio: d.audio.map((a) => (a.id === clip.id ? { ...a, beats: true } : a)),
      }));
    } catch {
      toast('讀不到這段聲音，無法偵測節拍', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <label className="flex items-center gap-2 text-xs font-bold">
        <input type="checkbox" className="accent-brand" checked={!!clip.beats} disabled={busy} onChange={(e) => void toggle(e.target.checked)} />
        節拍標記（卡點）
        {busy && <Loader2 className="size-3.5 animate-spin" />}
        {clip.beats && media.beat && <span className="font-semibold text-ink-mute">約 {Math.round(media.beat.bpm)} BPM</span>}
      </label>
      <p className="mt-1.5 text-[11px] leading-relaxed text-ink-mute">時間軸上標出每一拍；拖曳裁剪影片、字幕、貼紙時會吸附到拍點。節奏不明顯的音樂可能抓不準。</p>
      {clip.beats && media.beat && (
        <div className="mt-3">
          <div className="mb-1.5 text-xs font-semibold text-ink-soft">依節拍分割主軌影片</div>
          <div className="grid grid-cols-2 gap-1.5">
            <Button variant="secondary" size="sm" onClick={() => cutOnBeats(clip, media, 1, toast)}>每一拍切</Button>
            <Button variant="secondary" size="sm" onClick={() => cutOnBeats(clip, media, 4, toast)}>每小節切（4 拍）</Button>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-ink-mute">在主軌影片上，順著這首音樂的拍點一刀一刀切開，做卡點剪輯。可以按復原一次還原。</p>
        </div>
      )}
    </div>
  );
}

/** 音訊片段屬性面板：人聲清理（朗讀、錄音、自己上傳的聲音）和節拍標記（音樂） */
export function AudioExtras({ clip, media }: { clip: AudioClip; media: MediaItem | undefined }) {
  if (!media) return null;
  const category = audioCategoryOf(media);
  const canClean = category === 'voice' || (category === 'music' && media.origin === 'upload');
  const canBeat = category === 'music';
  return (
    <div className="space-y-4 border-b border-line p-4">
      <AudioTools clip={clip} media={media} />
      <WaveZoom clip={clip} media={media} />
      {canBeat && <Beats clip={clip} media={media} />}
      {canClean && <div><VoiceClean clip={clip} media={media} /></div>}
    </div>
  );
}

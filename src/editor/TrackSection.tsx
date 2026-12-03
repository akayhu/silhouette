import { useRef, useState } from 'react';
import { Loader2, Crosshair } from 'lucide-react';
import { Button, useToast } from '../components/ui';
import { canTrack, TRACK_SIZES, trackSticker, type TrackSize } from '../lib/trackObject';
import { clipAt, layoutMain } from '../lib/timeline';
import { formatTime } from '../lib/format';
import { Chips, Section } from './Inspector';
import { ensureUnlocked } from './locks';
import { useEditor } from './store';

/** 物體追蹤：貼紙或圖形跟著畫面裡的物體移動 */
export function TrackSection({ id }: { id: string }) {
  const toast = useToast();
  const st = useEditor((s) => s.data.stickers.find((x) => x.id === id));
  const [size, setSize] = useState<TrackSize>('medium');
  const [progress, setProgress] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  if (!st) return null;

  const start = async () => {
    if (!ensureUnlocked('sticker')) return;
    const { data, time, commit } = useEditor.getState();
    const placed = layoutMain(data.clips);
    const clip = clipAt(placed, time);
    const media = clip ? data.media.find((m) => m.id === clip.mediaId) : undefined;
    if (!clip || !media || !canTrack(media)) return toast('播放頭下面要有主軌的影片（圖片沒有動作可以追蹤）', 'info');
    if (time < st.start || time >= st.end) return toast('把播放頭移到這個貼紙的時間範圍內，貼紙蓋住的地方就是要追蹤的物體', 'info');
    const controller = new AbortController();
    abort.current = controller;
    setProgress(0);
    try {
      const track = await trackSticker({ media, clip, sticker: st, time, aspect: data.aspect, size }, setProgress, controller.signal);
      commit((d) => ({ ...d, stickers: d.stickers.map((x) => (x.id === id ? { ...x, track } : x)) }));
      const last = track.points[track.points.length - 1].t - track.points[0].t;
      toast(track.lostAt !== undefined ? `已追蹤 ${last.toFixed(1)} 秒，但在 ${formatTime(st.start + track.lostAt)} 物體跟丟了，之後貼紙停在原地` : `已追蹤 ${last.toFixed(1)} 秒，播放看看貼紙有沒有跟上`, track.lostAt !== undefined ? 'info' : 'success');
    } catch (error) {
      if (!controller.signal.aborted) toast((error as Error).message, 'error');
    } finally {
      abort.current = null;
      setProgress(null);
    }
  };

  const clear = () => {
    if (!ensureUnlocked('sticker')) return;
    // 清除後貼紙回到追蹤開始那一刻（播放頭）的位置，也就是它自己的 x、y
    useEditor.getState().commit((d) => ({
      ...d,
      stickers: d.stickers.map((x) => {
        if (x.id !== id) return x;
        const { track: _drop, ...rest } = x;
        return rest;
      }),
    }));
  };

  const track = st.track;
  return (
    <Section title="跟著物體移動（追蹤）">
      {track ? (
        <div className="rounded-xl bg-mint-soft/60 p-3 text-xs" data-testid="track-info">
          <div className="font-extrabold text-[#0d6b52]">已追蹤 {(track.points[track.points.length - 1].t - track.points[0].t).toFixed(1)} 秒（{track.points.length} 個點）</div>
          {track.lostAt !== undefined && <div className="mt-0.5 text-ink-soft">在 {formatTime(st.start + track.lostAt)} 物體跟丟了，之後貼紙停在最後的位置。</div>}
          <div className="mt-0.5 text-ink-soft">在預覽拖曳貼紙可以微調和物體的相對位置。</div>
        </div>
      ) : (
        <p className="text-[11px] leading-relaxed text-ink-mute">貼紙會跟著畫面裡的一個物體移動，例如把箭頭、馬賽克色塊或標籤黏在人物或商品上。先把貼紙放在要追蹤的物體上，播放頭移到貼紙的時間範圍內，再按下面的按鈕。</p>
      )}
      <div className="mt-3 text-xs font-semibold text-ink-soft">追蹤框大小</div>
      <div className="mt-1.5">
        <Chips options={TRACK_SIZES.map((s) => ({ id: s.id, label: s.label }))} value={size} onChange={setSize} />
      </div>
      <div className="mt-3 flex gap-2">
        <Button size="sm" className="flex-1" disabled={progress !== null} onClick={() => void start()}>
          {progress !== null ? <Loader2 className="size-4 animate-spin" /> : <Crosshair className="size-4" />}
          {progress !== null ? `追蹤中 ${Math.round(progress * 100)}%` : track ? '重新追蹤' : '開始追蹤'}
        </Button>
        {progress !== null && (
          <Button size="sm" variant="secondary" onClick={() => abort.current?.abort()}>
            取消
          </Button>
        )}
        {track && progress === null && (
          <Button size="sm" variant="secondary" onClick={clear}>
            清除追蹤
          </Button>
        )}
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">只追蹤主軌上播放頭那段影片，最多前後各 15 秒，不會跨到下一段影片。物體被擋住、移動太快或畫面太暗時會跟丟。追蹤框選小一點適合小物體，大一點比較穩。</p>
    </Section>
  );
}

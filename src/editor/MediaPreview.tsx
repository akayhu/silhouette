import { useRef, useState } from 'react';
import { Layers, Plus } from 'lucide-react';
import { Button, Modal, useToast } from '../components/ui';
import { formatTime } from '../lib/format';
import type { MediaItem } from '../lib/types';
import { addToOverlay, addToTimeline } from './panels/MediaPanel';
import { useEditor } from './store';
import { cleanRange } from '../lib/libraryTools';

/**
 * 素材預覽：加進時間軸之前先看一遍，標出要用的那一段（入點～出點）再插入，
 * 不用先丟進時間軸再裁。圖片就直接看、直接插入。
 */
export function MediaPreview({ media, onClose }: { media: MediaItem; onClose: () => void }) {
  const toast = useToast();
  const el = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [range, setRange] = useState<{ in: number; out: number }>(() => cleanRange(media.defaultRange, media.duration) ?? { in: 0, out: media.duration });
  const [time, setTime] = useState(0);
  const timed = media.kind !== 'image';
  const src = media.proxy ?? media.url;
  const length = range.out - range.in;

  const mark = (side: 'in' | 'out') => {
    const t = el.current?.currentTime ?? 0;
    setRange((r) => (side === 'in' ? { in: Math.min(t, r.out - 0.1), out: r.out } : { in: r.in, out: Math.max(t, r.in + 0.1) }));
  };
  /** 把目前暫停的這一格設成素材庫裡的縮圖 */
  const setThumb = () => {
    const v = el.current as HTMLVideoElement | null;
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    const scale = 240 / Math.max(v.videoWidth, v.videoHeight);
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
    const thumb = c.toDataURL('image/jpeg', 0.7);
    useEditor.getState().commit((d) => ({ ...d, media: d.media.map((x) => (x.id === media.id ? { ...x, thumb } : x)) }));
    toast('已把這一格設成縮圖', 'success');
  };
  /** 記住這一段：之後從素材庫插入（含右鍵、拖曳、插在播放頭）都預設只用這段 */
  const remember = (on: boolean) => {
    const r = on ? cleanRange(range, media.duration) : undefined;
    useEditor.getState().commit((d) => ({ ...d, media: d.media.map((x) => (x.id === media.id ? (({ defaultRange: _r, ...rest }) => (r ? { ...rest, defaultRange: r } : rest))(x) : x)) }));
    toast(on ? (r ? '已記住這一段，之後插入預設只用這段' : '選的是整段，不用另外記') : '已清除，之後插入整段', 'success');
  };
  const insert = (overlay: boolean) => {
    const used = timed ? range : undefined;
    if (overlay) addToOverlay(media, undefined, used);
    else addToTimeline(media, undefined, used);
    onClose();
  };
  // 播放到出點就停
  const onTime = () => {
    const v = el.current;
    if (!v) return;
    setTime(v.currentTime);
    if (v.currentTime >= range.out - 0.02 && !v.paused) {
      v.pause();
      v.currentTime = range.out;
    }
  };

  return (
    <Modal open onClose={onClose} width="max-w-xl">
      <h2 className="truncate text-xl font-extrabold">{media.name}</h2>
      <div className="mt-3 overflow-hidden rounded-2xl bg-black">
        {media.kind === 'image' ? (
          <img src={media.url} alt={media.name} className="mx-auto max-h-80 object-contain" />
        ) : media.kind === 'video' ? (
          <video ref={el} src={src} controls playsInline onTimeUpdate={onTime} className="mx-auto max-h-80 w-full" data-testid="preview-video" />
        ) : (
          <audio ref={el} src={src} controls onTimeUpdate={onTime} className="w-full" />
        )}
      </div>
      {timed && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <Button size="sm" variant="secondary" onClick={() => mark('in')}>設入點（{formatTime(time, true)}）</Button>
            <Button size="sm" variant="secondary" onClick={() => mark('out')}>設出點（{formatTime(time, true)}）</Button>
            {media.kind === 'video' && (
              <Button size="sm" variant="secondary" data-testid="set-thumb" onClick={setThumb}>設為縮圖（{formatTime(time, true)}）</Button>
            )}
            <button type="button" className="font-bold text-ink-mute hover:text-ink" onClick={() => setRange({ in: 0, out: media.duration })}>
              整段
            </button>
            <Button size="sm" variant="secondary" data-testid="remember-range" onClick={() => remember(true)}>記住這段</Button>
            {media.defaultRange && <button type="button" data-testid="forget-range" className="font-bold text-ink-mute hover:text-ink" onClick={() => remember(false)}>清除記住的</button>}
            <button
              type="button"
              className="font-bold text-brand hover:underline"
              onClick={() => {
                const v = el.current;
                if (!v) return;
                v.currentTime = range.in;
                void v.play();
              }}
            >
              播放選的這段
            </button>
          </div>
          <p className="mt-2 text-xs tabular-nums text-ink-soft" data-testid="preview-range">
            使用 {formatTime(range.in, true)} – {formatTime(range.out, true)}（{length.toFixed(1)} 秒，共 {formatTime(media.duration)}）
          </p>
          {/* 選的範圍在整條上的位置 */}
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-sunken" aria-hidden>
            <div className="h-full rounded-full bg-brand" style={{ marginLeft: `${(range.in / media.duration) * 100}%`, width: `${(length / media.duration) * 100}%` }} />
          </div>
        </>
      )}
      <div className="mt-5 flex gap-2">
        <Button className="flex-1" onClick={() => insert(false)}>
          <Plus className="size-4" /> {media.kind === 'audio' ? '放進音訊軌' : '插入主軌最後'}
        </Button>
        {media.kind !== 'audio' && (
          <Button variant="secondary" className="flex-1" onClick={() => insert(true)}>
            <Layers className="size-4" /> 疊加
          </Button>
        )}
      </div>
    </Modal>
  );
}

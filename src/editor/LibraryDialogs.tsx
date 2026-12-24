import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { Button, Modal, useToast } from '../components/ui';
import { applyComparePick, keepMap, mergeDuplicates, type DupGroup } from '../lib/libraryTools';
import { formatTime } from '../lib/format';
import { bytesText } from '../lib/importPlan';
import type { MediaItem } from '../lib/types';
import { useEditor } from './store';

/** 重複素材：每組挑要留哪一份，其餘的合併過去（時間軸上用到的地方會改接到留下的那份） */
export function DuplicatesDialog({ groups, uses, onClose }: { groups: DupGroup[]; uses: Map<string, number>; onClose: () => void }) {
  const toast = useToast();
  const [choice, setChoice] = useState<Record<string, string>>({});
  const map = keepMap(groups, choice);
  const bytes = groups.flatMap((g) => g.items).filter((m) => map.has(m.id)).reduce((s, m) => s + (m.local?.size ?? 0), 0);
  const go = () => {
    useEditor.getState().commit((d) => mergeDuplicates(d, map));
    toast(`已合併 ${map.size} 個重複素材，時間軸上的用法都接到留下的那份，按復原可以找回`, 'success');
    onClose();
  };
  return (
    <Modal open onClose={onClose} width="max-w-lg">
      <h2 className="text-lg font-bold">找到 {groups.length} 組重複素材</h2>
      <p className="mt-1 text-xs leading-relaxed text-ink-soft">檔名、大小、長度都一樣（沒有原檔資訊的比名稱、長度、尺寸）。每組選一份留下，其餘的合併過去。</p>
      <div className="mt-3 max-h-80 space-y-3 overflow-auto" data-testid="dup-groups">
        {groups.map((g) => {
          const keep = g.items.some((m) => m.id === choice[g.key]) ? choice[g.key] : g.keep;
          return (
            <fieldset key={g.key} className="rounded-xl border border-line p-2">
              <legend className="px-1 text-[11px] font-bold text-ink-mute">{g.items[0].name}</legend>
              {g.items.map((m) => (
                <label key={m.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-xs hover:bg-sunken">
                  <input type="radio" name={g.key} checked={keep === m.id} onChange={() => setChoice((c) => ({ ...c, [g.key]: m.id }))} data-testid={`dup-keep-${m.id}`} />
                  <span className="min-w-0 flex-1 truncate font-bold">{m.name}</span>
                  <span className="shrink-0 text-ink-mute">用了 {uses.get(m.id) ?? 0} 處{m.local ? `・${bytesText(m.local.size)}` : ''}</span>
                </label>
              ))}
            </fieldset>
          );
        })}
      </div>
      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
        {bytes > 0 && <span className="text-[11px] text-ink-mute sm:mr-auto">合併後可以釋放約 {bytesText(bytes)}</span>}
        <Button variant="secondary" onClick={onClose}>取消</Button>
        <Button onClick={go} data-testid="dup-merge">合併 {map.size} 個</Button>
      </div>
    </Modal>
  );
}

/** 並排比較兩個素材（同步播放、同步拖曳），挑好用哪一個：它加星，另一個標成「備用」 */
export function CompareDialog({ a, b, onClose }: { a: MediaItem; b: MediaItem; onClose: () => void }) {
  const toast = useToast();
  const refs = [useRef<HTMLVideoElement & HTMLAudioElement>(null), useRef<HTMLVideoElement & HTMLAudioElement>(null)];
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const max = Math.min(a.kind === 'image' ? Infinity : a.duration, b.kind === 'image' ? Infinity : b.duration);
  const len = Number.isFinite(max) ? max : 0;
  const each = (fn: (v: HTMLVideoElement) => void) => refs.forEach((r) => r.current && fn(r.current));
  const toggle = () => {
    if (playing) each((v) => v.pause());
    else each((v) => void v.play());
    setPlaying(!playing);
  };
  const seek = (s: number) => {
    setT(s);
    each((v) => (v.currentTime = s));
  };
  useEffect(() => () => each((v) => v.pause()), []); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (winner: MediaItem, loser: MediaItem) => {
    each((v) => v.pause());
    useEditor.getState().commit((d) => ({ ...d, media: applyComparePick(d.media, winner.id, loser.id) }));
    toast(`已收藏「${winner.name}」，「${loser.name}」標成備用`, 'success');
    onClose();
  };
  const side = (m: MediaItem, i: 0 | 1, other: MediaItem) => (
    <div className="min-w-0 flex-1">
      <div className="overflow-hidden rounded-xl bg-black">
        {m.kind === 'image' ? (
          <img src={m.url} alt={m.name} className="mx-auto max-h-56 object-contain" />
        ) : m.kind === 'video' ? (
          <video ref={refs[i]} src={m.proxy ?? m.url} playsInline muted={i === 1} onTimeUpdate={i === 0 ? (e) => setT(e.currentTarget.currentTime) : undefined} onEnded={() => setPlaying(false)} className="mx-auto max-h-56 w-full" data-testid={`compare-video-${i}`} />
        ) : (
          <audio ref={refs[i]} src={m.url} muted={i === 1} className="w-full" />
        )}
      </div>
      <div className="mt-1.5 truncate text-xs font-bold" title={m.name}>{m.name}</div>
      <div className="text-[11px] text-ink-mute">{m.width && m.height ? `${m.width}×${m.height}・` : ''}{m.kind === 'image' ? '圖片' : formatTime(m.duration)}{m.local ? `・${bytesText(m.local.size)}` : ''}</div>
      <Button size="sm" className="mt-1.5 w-full" onClick={() => pick(m, other)} data-testid={`compare-pick-${i}`}>用這個</Button>
    </div>
  );
  return (
    <Modal open onClose={onClose} width="max-w-3xl">
      <h2 className="text-lg font-bold">比較兩個素材</h2>
      <p className="mt-1 text-xs text-ink-soft">同時播放、一起拖曳。聲音只放左邊那個，避免混在一起。選好的那個加星，另一個標成「備用」。</p>
      <div className="mt-3 flex gap-3">{side(a, 0, b)}{side(b, 1, a)}</div>
      {len > 0 && (
        <div className="mt-3 flex items-center gap-2">
          <button type="button" onClick={toggle} aria-label={playing ? '暫停' : '播放'} data-testid="compare-play" className="grid size-8 place-items-center rounded-full bg-brand text-white">
            {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
          </button>
          <input type="range" min={0} max={len} step={0.05} value={Math.min(t, len)} onChange={(e) => seek(Number(e.target.value))} aria-label="一起拖曳" className="flex-1" />
          <span className="w-24 text-right text-xs tabular-nums text-ink-soft">{formatTime(t, true)}／{formatTime(len)}</span>
        </div>
      )}
    </Modal>
  );
}

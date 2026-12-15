import { useState } from 'react';
import { Pipette, Trash2 } from 'lucide-react';
import { BEAUTY_PRESETS } from '../../lib/beauty';
import { plasticWarning } from '../../lib/beautyExtra';
import { EnvelopeEditor } from '../EnvelopeEditor';
import { AutoBlemish, BeautyTransfer, FaceScope } from './BeautyExtras';
import { isBeautyOn, BEAUTY_AMOUNTS, BEAUTY_SHIFTS, copyBeauty, makeBeautyLook, MAX_SPOTS, parseBeautyLooks, type BeautyLook } from '../../lib/beautyTools';
import { uid } from '../../lib/format';
import { trackSpot } from '../../lib/spotTrack';
import { canTrack } from '../../lib/trackObject';
import { clipAt, layoutMain } from '../../lib/timeline';
import type { BeautySpot, ClipBeauty, ProjectData, TrackKey } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { Slider } from '../Inspector';
import { useEditor } from '../store';
import { LockedBanner } from '../locks';
import { CompareBar, useResetLook } from './LookSections';

const LOOK_KEY = 'silhouette.beautyLooks';
const loadLooks = () => {
  try {
    return parseBeautyLooks(localStorage.getItem(LOOK_KEY));
  } catch {
    return [];
  }
};
const SPOT_SIZES = [
  { label: '小', r: 0.01 },
  { label: '中', r: 0.018 },
  { label: '大', r: 0.03 },
];

const NONE: ClipBeauty = { smooth: 0, whiten: 0, rosy: 0 };
type NumberKey = (typeof BEAUTY_AMOUNTS)[number] | (typeof BEAUTY_SHIFTS)[number];
const SLIDERS: { key: NumberKey; label: string; hint?: string }[] = [
  { key: 'smooth', label: '磨皮' },
  { key: 'texture', label: '保留膚質', hint: '磨皮後加回細紋理，避免塑膠臉' },
  { key: 'whiten', label: '美白' },
  { key: 'rosy', label: '紅潤' },
  { key: 'fill', label: '臉部補光', hint: '只提亮皮膚的暗部，救背光' },
  { key: 'matte', label: '去油光', hint: '壓掉額頭、鼻子的反光' },
  { key: 'even', label: '勻膚色', hint: '把局部紅斑、色塊拉向周圍的膚色，不像磨皮會糊掉細節' },
];
const TONES: { key: NumberKey; label: string; min: number; max: number; format?: (v: number) => string }[] = [
  { key: 'warm', label: '膚色冷暖', min: -50, max: 50, format: (v) => (v === 0 ? '0' : v > 0 ? `暖 ${v}` : `冷 ${-v}`) },
  { key: 'blush', label: '偏黃／偏粉', min: -50, max: 50, format: (v) => (v === 0 ? '0' : v > 0 ? `粉 ${v}` : `黃 ${-v}`) },
  { key: 'tan', label: '古銅', min: 0, max: 100 },
];
const same = (a: ClipBeauty, b: ClipBeauty) => [...BEAUTY_AMOUNTS, ...BEAUTY_SHIFTS].every((k) => (a[k] ?? 0) === (b[k] ?? 0));

export function BeautyPanel() {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const time = useEditor((s) => s.time);
  const selection = useEditor((s) => s.selection);
  const { commit, live, checkpoint } = useEditor.getState();

  // 處理對象：選取中的疊加片段或主軌片段，否則是播放頭所在的主軌片段
  const placed = layoutMain(data.clips);
  const overlay = selection?.type === 'overlay' ? data.overlays.find((o) => o.id === selection.id) : undefined;
  const clip = overlay ?? ((selection?.type === 'clip' && placed.find((c) => c.id === selection.id)) || clipAt(placed, time));
  const track: TrackKey = overlay ? 'overlay' : 'main';
  const locked = !!data.locks?.[track];
  const media = clip ? data.media.find((m) => m.id === clip.mediaId) : undefined;
  const beauty: ClipBeauty = { ...NONE, ...clip?.beauty };
  const pickMode = useEditor((s) => s.pickMode);
  const beautyShow = useEditor((s) => s.beautyShow);
  const setLook = useEditor((s) => s.setLook);
  const [spotR, setSpotR] = useState(SPOT_SIZES[1].r);
  const [looks, setLooks] = useState<BeautyLook[]>(loadLooks);
  const [name, setName] = useState('');
  const [tracking, setTracking] = useState<{ id: string; p: number } | null>(null);
  useResetLook(clip?.id);

  if (!clip || !media || media.kind === 'audio') {
    return (
      <div className="p-4">
        <h2 className="text-sm font-extrabold">美肌</h2>
        <div className="mt-4 rounded-2xl border-2 border-dashed border-line p-6 text-center text-xs leading-relaxed text-ink-soft">
          把播放頭移到有人物的片段上，
          <br />
          或在時間軸點選主軌、疊加片段。
        </div>
      </div>
    );
  }

  // 只改目前這個片段（主軌或疊加）的美肌設定
  const update = (d: ProjectData, next: ClipBeauty | undefined): ProjectData =>
    overlay
      ? { ...d, overlays: d.overlays.map((o) => (o.id === clip.id ? { ...o, beauty: next } : o)) }
      : { ...d, clips: d.clips.map((c) => (c.id === clip.id ? { ...c, beauty: next } : c)) };
  const set = (patch: Partial<ClipBeauty>, record = true) => {
    const fn = (d: ProjectData) => update(d, { ...beauty, ...patch });
    record ? commit(fn) : live(fn);
  };
  const mainOpen = !data.locks?.main;
  const overlayOpen = !data.locks?.overlay;
  const allCount = (mainOpen ? data.clips.length : 0) + (overlayOpen ? data.overlays.length : 0);
  const applyAll = () => {
    const others = [...(mainOpen ? data.clips : []), ...(overlayOpen ? data.overlays : [])].filter((c) => c.id !== clip.id && isBeautyOn(c.beauty)).length;
    if (others && !window.confirm(`${others} 個片段已經有自己的美肌，套用後數值會被這一組取代（痘痘位置保留）。要繼續嗎？（可以按 ⌘Z 復原）`)) return;
    commit((d) => ({
      ...d,
      clips: mainOpen ? d.clips.map((c) => ({ ...c, beauty: copyBeauty(beauty, c.beauty) })) : d.clips,
      overlays: overlayOpen ? d.overlays.map((o) => ({ ...o, beauty: copyBeauty(beauty, o.beauty) })) : d.overlays,
    }));
    toast(`已套用到全部 ${allCount} 個片段`, 'success');
  };
  const label = overlay ? `疊加第 ${overlay.lane + 1} 層` : `片段 ${placed.findIndex((c) => c.id === clip.id) + 1}`;
  const active = BEAUTY_PRESETS.find((p) => same(p.value, beauty))?.id ?? (same(beauty, NONE) ? 'none' : 'custom');
  // 換整組數值時，這段素材的痘痘位置、取樣膚色和「只修人」保留
  const applyValues = (value: ClipBeauty) => commit((d) => update(d, { ...copyBeauty(value, beauty), person: value.person ?? beauty.person }));
  const saveLooks = (next: BeautyLook[]) => {
    setLooks(next);
    try {
      localStorage.setItem(LOOK_KEY, JSON.stringify(next));
    } catch {
      /* 存不了就只在這次有效 */
    }
  };
  const spots = beauty.spots ?? [];
  const srcAt = Math.max(clip.in, Math.min(clip.out, clip.in + (time - clip.start) * clip.speed));
  const spotting = pickMode?.kind === 'spot';
  const sampling = pickMode?.kind === 'skin';
  const showing = beautyShow === clip.id;
  const follow = async (spot: BeautySpot) => {
    setTracking({ id: spot.id, p: 0 });
    try {
      const { points, lost } = await trackSpot(media, spot, spot.at, clip.in, clip.out, (p) => setTracking({ id: spot.id, p }));
      // 追蹤要一段時間，寫回時以最新的設定為準
      commit((d) => {
        const item = d.clips.find((c) => c.id === clip.id) ?? d.overlays.find((o) => o.id === clip.id);
        return item?.beauty ? update(d, { ...item.beauty, spots: item.beauty.spots?.map((x) => (x.id === spot.id ? { ...x, points } : x)) }) : d;
      });
      toast(lost ? '追蹤到一半跟丟了，後段位置可能不準' : '已跟著臉移動', lost ? 'info' : 'success');
    } catch (error) {
      toast((error as Error).message, 'error');
    }
    setTracking(null);
  };

  return (
    <div className="p-4">
      <h2 className="text-sm font-extrabold">美肌</h2>
      <p className="mt-1 text-xs leading-relaxed text-ink-mute">磨皮、美白、紅潤，眼睛和輪廓保持清晰。預覽和匯出都會套用。</p>

      <LockedBanner track={track} />

      <fieldset disabled={locked} className={locked ? 'pointer-events-none opacity-50' : ''}>
        <CompareBar target="beauty" />
        <div className="mt-3 flex items-center gap-2.5 rounded-2xl bg-sunken/70 p-2.5">
          {media.thumb && <img src={media.thumb} alt="" className="h-10 w-14 rounded-lg object-cover" />}
          <div className="min-w-0 text-xs">
            <div className="truncate font-bold">
              {label}：{media.name}
            </div>
            <div className="text-ink-mute">目前：{active === 'none' ? '未開啟' : active === 'custom' ? '自訂' : BEAUTY_PRESETS.find((p) => p.id === active)?.name}</div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-5 gap-1.5">
          {[{ id: 'none', name: '關閉', value: NONE }, ...BEAUTY_PRESETS].map((p) => (
            <button
              key={p.id}
              onClick={() => (p.id === 'none' ? commit((d) => update(d, undefined)) : applyValues(p.value))}
              aria-pressed={active === p.id}
              className={`rounded-xl border-2 py-2 text-xs font-bold transition ${active === p.id ? 'border-brand bg-brand-soft/60 text-brand' : 'border-line text-ink-soft hover:border-ink-mute/40'}`}
            >
              {p.name}
            </button>
          ))}
        </div>

        {plasticWarning(beauty) && (
          <p data-testid="plastic-warning" className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-bold leading-relaxed text-amber-800">
            {plasticWarning(beauty)}
            <button className="ml-1 underline" data-testid="plastic-fix" onClick={() => set({ texture: Math.max(beauty.texture ?? 0, 35) })}>
              一鍵拉到 35
            </button>
          </p>
        )}
        <div className="mt-5 space-y-3">
          {SLIDERS.map((x) => (
            <div key={x.key}>
              <Slider label={x.label} value={beauty[x.key] ?? 0} min={0} max={100} onStart={checkpoint} onChange={(v) => set({ [x.key]: v }, false)} />
              {x.hint && <p className="mt-0.5 text-[11px] text-ink-mute">{x.hint}</p>}
            </div>
          ))}
        </div>

        {isBeautyOn(beauty) && (
          <div className="mt-4">
            <EnvelopeEditor env={beauty.env} from={clip.in} to={clip.out} max={1} label="美肌強度曲線" testId="beauty-env" onSave={(next) => set({ env: next })} />
          </div>
        )}

        <div className="mt-5 border-t border-line pt-4">
          <div className="mb-2 text-xs font-extrabold text-ink-soft">膚色</div>
          <div className="space-y-3">
            {TONES.map((x) => (
              <Slider key={x.key} label={x.label} value={beauty[x.key] ?? 0} min={x.min} max={x.max} format={x.format} onStart={checkpoint} onChange={(v) => set({ [x.key]: v }, false)} />
            ))}
          </div>
        </div>

        <div className="mt-5 border-t border-line pt-4">
          <div className="text-xs font-extrabold text-ink-soft">處理範圍</div>
          <label className="mt-2 flex items-center gap-2 text-xs font-bold">
            <input type="checkbox" checked={!!beauty.person} onChange={(e) => set({ person: e.target.checked })} />
            只修人像，背景不動
          </label>
          <label className="mt-2 flex items-center gap-2 text-xs font-bold">
            <input type="checkbox" checked={showing} onChange={(e) => setLook({ beautyShow: e.target.checked ? clip.id : null })} />
            用綠色標出處理範圍（只在預覽）
          </label>
          <Button
            variant={sampling ? 'primary' : 'secondary'}
            size="sm"
            className="mt-2 w-full"
            aria-pressed={sampling}
            onClick={() => setLook(sampling ? { pickMode: null, lookView: 'after' } : { pickMode: { kind: 'skin', id: clip.id }, compare: 'all', lookView: 'before' })}
          >
            <Pipette className="size-3.5" /> {sampling ? '取消取色' : '範圍不準？點一下臉取膚色'}
          </Button>
          <FaceScope clipId={clip.id} media={media} beauty={beauty} from={clip.in} to={clip.out} at={srcAt} set={(p) => set(p)} />
          {beauty.skinAt && (
            <button className="mt-1 text-[11px] font-bold text-brand" onClick={() => set({ skinAt: undefined })}>
              改回自動判斷膚色
            </button>
          )}
        </div>

        <div className="mt-5 border-t border-line pt-4">
          <div className="text-xs font-extrabold text-ink-soft">點掉痘痘（{spots.length}/{MAX_SPOTS}）</div>
          <div className="mt-2 flex gap-1.5">
            {SPOT_SIZES.map((x) => (
              <button
                key={x.r}
                className={`rounded-lg border px-3 py-1 text-xs font-bold ${spotR === x.r ? 'border-brand text-brand' : 'border-line text-ink-soft'}`}
                aria-pressed={spotR === x.r}
                onClick={() => (setSpotR(x.r), spotting && setLook({ pickMode: { kind: 'spot', id: clip.id, r: x.r } }))}
              >
                {x.label}
              </button>
            ))}
          </div>
          <Button
            variant={spotting ? 'primary' : 'secondary'}
            size="sm"
            className="mt-2 w-full"
            aria-pressed={spotting}
            disabled={!spotting && spots.length >= MAX_SPOTS}
            onClick={() => setLook(spotting ? { pickMode: null } : { pickMode: { kind: 'spot', id: clip.id, r: spotR }, lookView: 'after' })}
          >
            {spotting ? '點完了' : '在畫面上點痘痘'}
          </Button>
          <AutoBlemish clipId={clip.id} media={media} beauty={beauty} from={clip.in} to={clip.out} at={srcAt} set={(p) => set(p)} />
          {spots.map((spot, i) => (
            <div key={spot.id} className="mt-1.5 flex items-center gap-2 rounded-lg border border-line py-1 pl-2.5 pr-1 text-xs">
              <span className="flex-1 font-bold">第 {i + 1} 點{spot.points ? '・跟著移動' : ''}</span>
              {canTrack(media) && (
                <button className="rounded px-1.5 py-0.5 text-[11px] font-bold text-brand disabled:opacity-50" disabled={!!tracking} onClick={() => void follow(spot)}>
                  {tracking?.id === spot.id ? `追蹤中 ${Math.round(tracking.p * 100)}%` : spot.points ? '重新追蹤' : '跟著臉移動'}
                </button>
              )}
              <button className="rounded-lg p-1.5 text-ink-mute hover:bg-red-50 hover:text-red-600" aria-label={`刪除第 ${i + 1} 點`} onClick={() => set({ spots: spots.filter((x) => x.id !== spot.id) })}>
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
          <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">先暫停在看得清楚的那一格再點。臉會移動的影片請按「跟著臉移動」（前後各最多 15 秒）。</p>
        </div>

        <div className="mt-5 border-t border-line pt-4">
          <div className="text-xs font-extrabold text-ink-soft">我的美肌</div>
          <div className="mt-2 flex gap-2">
            <input className="min-w-0 flex-1 rounded-xl border border-line px-3 py-1.5 text-xs" placeholder="取個名字" aria-label="我的美肌名稱" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} />
            <Button
              size="sm"
              onClick={() => {
                const look = makeBeautyLook(uid(), name || `我的美肌 ${looks.length + 1}`, beauty);
                saveLooks([look, ...looks].slice(0, 30));
                setName('');
                toast(`已存成「${look.name}」`, 'success');
              }}
            >
              儲存
            </Button>
          </div>
          {looks.map((look) => (
            <div key={look.id} className="mt-1.5 flex items-center gap-2 rounded-xl border border-line p-1.5 pl-3">
              <button className="min-w-0 flex-1 truncate text-left text-xs font-bold" onClick={() => (applyValues(look.beauty), toast(`已套用「${look.name}」`, 'success'))}>
                {look.name}
              </button>
              <button className="rounded-lg p-1.5 text-ink-mute hover:bg-red-50 hover:text-red-600" aria-label={`刪除我的美肌 ${look.name}`} onClick={() => saveLooks(looks.filter((l) => l.id !== look.id))}>
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </div>

        <BeautyTransfer clipId={clip.id} beauty={beauty} />

        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button variant="secondary" size="sm" onClick={() => commit((d) => update(d, undefined))} disabled={!clip.beauty}>
            重設
          </Button>
          <Button size="sm" onClick={applyAll} disabled={allCount < 2}>
            套用到全部片段
          </Button>
        </div>
        <p className="mt-4 text-[11px] leading-relaxed text-ink-mute">預設依顏色判斷皮膚；偵測臉部後可只處理臉附近。沒勾「只修人像」時，背景平滑的地方也會被輕微柔化。</p>
      </fieldset>
    </div>
  );
}

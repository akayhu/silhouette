import { useEffect, useState } from 'react';
import { DEFAULT_CLIP_FILTER, FILTER_PRESETS, filterThumbnail, type ClipFilter, type FilterId } from '../../lib/filters';
import { recommendFilters, type FilterRecommendation } from '../../lib/filterRecommend';
import { clipAt, layoutMain } from '../../lib/timeline';
import type { ProjectData, TrackKey } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { Slider } from '../Inspector';
import { useToolNav } from '../toolNav';
import { useEditor } from '../store';
import { LockedBanner } from '../locks';
import { PanelNav, panelContentClass, PanelShell } from '../PanelNav';
import { BackdropSection } from './BackdropSection';

type Section = 'preset' | 'adjust' | 'backdrop';
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'preset', label: '濾鏡' },
  { id: 'adjust', label: '調整' },
  { id: 'backdrop', label: '背景' },
];

const ADJUSTMENTS: { key: keyof ClipFilter; label: string; min: number; max: number; format?: (v: number) => string }[] = [
  { key: 'brightness', label: '亮度', min: -50, max: 50 },
  { key: 'contrast', label: '對比', min: -50, max: 50 },
  { key: 'saturation', label: '飽和度', min: -50, max: 50 },
  { key: 'temperature', label: '色溫', min: -50, max: 50, format: (v) => (v === 0 ? '0' : v > 0 ? `暖 ${v}` : `冷 ${-v}`) },
  { key: 'vignette', label: '暗角', min: 0, max: 100 },
  { key: 'grain', label: '顆粒', min: 0, max: 100 },
];

export function FilterPanel() {
  // 從「去背」按「挑背景顏色」過來時直接開背景頁
  const backdropRequest = useToolNav((st) => st.backdrop);
  const [section, setSection] = useState<Section>(() => (backdropRequest ? 'backdrop' : 'preset'));
  useEffect(() => {
    if (!backdropRequest) return;
    setSection('backdrop');
    useToolNav.setState({ backdrop: 0 });
  }, [backdropRequest]);
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const time = useEditor((s) => s.time);
  const selection = useEditor((s) => s.selection);
  const { commit, live, checkpoint } = useEditor.getState();
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [recommended, setRecommended] = useState<FilterRecommendation[]>([]);

  // 處理對象：選取中的疊加片段或主軌片段，否則是播放頭所在的主軌片段
  const placed = layoutMain(data.clips);
  const overlay = selection?.type === 'overlay' ? data.overlays.find((o) => o.id === selection.id) : undefined;
  const clip = overlay ?? ((selection?.type === 'clip' && placed.find((c) => c.id === selection.id)) || clipAt(placed, time));
  const track: TrackKey = overlay ? 'overlay' : 'main';
  const locked = !!data.locks?.[track];
  const media = clip ? data.media.find((m) => m.id === clip.mediaId) : undefined;
  const filter = { ...DEFAULT_CLIP_FILTER, ...clip?.filter };

  // 用這段素材的縮圖產生每個濾鏡的預覽圖
  useEffect(() => {
    if (!media?.thumb) return (setThumbs({}), setRecommended([]));
    const img = new Image();
    img.onload = () => {
      const out: Record<string, string> = {};
      for (const p of FILTER_PRESETS) out[p.id] = filterThumbnail(img, img.naturalWidth, img.naturalHeight, { ...DEFAULT_CLIP_FILTER, preset: p.id });
      setThumbs(out);
      // 用同一張縮圖分析色調推薦濾鏡，不用另外解碼
      setRecommended(recommendFilters(img, img.naturalWidth, img.naturalHeight));
    };
    img.src = media.thumb;
  }, [media?.id, media?.thumb]);

  // 背景是整個專案的設定，不用先選片段
  if (section === 'backdrop') {
    return (
      <PanelShell>
        <PanelNav sections={SECTIONS} value={section} onChange={setSection} />
        <div className={panelContentClass}>
          <BackdropSection />
        </div>
      </PanelShell>
    );
  }

  if (!clip || !media || media.kind === 'audio') {
    return (
      <PanelShell>
        <PanelNav sections={SECTIONS} value={section} onChange={setSection} />
        <div className={panelContentClass}>
          <h2 className="text-sm font-extrabold">濾鏡</h2>
          <div className="mt-4 rounded-2xl border-2 border-dashed border-line p-6 text-center text-xs leading-relaxed text-ink-soft">
            把播放頭移到要套用的影片上，
            <br />
            或在時間軸點選主軌、疊加片段。
          </div>
        </div>
      </PanelShell>
    );
  }

  // 只改目前這個片段（主軌或疊加）的濾鏡
  const update = (d: ProjectData, next: (f: ClipFilter | undefined) => ClipFilter | undefined): ProjectData =>
    overlay
      ? { ...d, overlays: d.overlays.map((o) => (o.id === clip.id ? { ...o, filter: next(o.filter) } : o)) }
      : { ...d, clips: d.clips.map((c) => (c.id === clip.id ? { ...c, filter: next(c.filter) } : c)) };
  const set = (patch: Partial<ClipFilter>, record = true) => {
    const fn = (d: ProjectData) => update(d, (f) => ({ ...DEFAULT_CLIP_FILTER, ...f, ...patch }));
    record ? commit(fn) : live(fn);
  };
  const pick = (preset: FilterId) => set({ preset, intensity: preset === filter.preset ? filter.intensity : 1 });
  // 套用到全部畫面片段（主軌＋疊加），鎖定的軌道不動
  const mainOpen = !data.locks?.main;
  const overlayOpen = !data.locks?.overlay;
  const allCount = (mainOpen ? data.clips.length : 0) + (overlayOpen ? data.overlays.length : 0);
  const applyAll = () => {
    commit((d) => ({
      ...d,
      clips: mainOpen ? d.clips.map((c) => ({ ...c, filter: { ...filter } })) : d.clips,
      overlays: overlayOpen ? d.overlays.map((o) => ({ ...o, filter: { ...filter } })) : d.overlays,
    }));
    toast(`已套用到全部 ${allCount} 個片段`, 'success');
  };
  const label = overlay ? `疊加第 ${overlay.lane + 1} 層` : `片段 ${placed.findIndex((c) => c.id === clip.id) + 1}`;

  return (
    <PanelShell>
      <PanelNav sections={SECTIONS} value={section} onChange={setSection} />
      <div className={panelContentClass}>
      <h2 className="text-sm font-extrabold">{section === 'preset' ? '濾鏡' : '調整'}</h2>
      <p className="mt-1 text-xs text-ink-mute">{section === 'preset' ? '原創色彩風格，無版權問題。主軌和疊加片段都能套用，也可以一鍵套用到全部。' : '手動微調亮度、對比、飽和度等細節，跟上面的濾鏡疊加使用。'}</p>

      <LockedBanner track={track} />

      <fieldset disabled={locked} className={locked ? 'pointer-events-none opacity-50' : ''}>
      <div className="mt-3 flex items-center gap-2.5 rounded-2xl bg-sunken/70 p-2.5">
        {media.thumb && <img src={media.thumb} alt="" className="h-10 w-14 rounded-lg object-cover" />}
        <div className="min-w-0 text-xs">
          <div className="truncate font-bold">{label}：{media.name}</div>
          <div className="text-ink-mute">目前：{FILTER_PRESETS.find((p) => p.id === filter.preset)?.name}</div>
        </div>
      </div>

      {section === 'preset' && <>
      {recommended.length > 0 && (
        <div className="mt-4">
          <div className="mb-2 text-xs font-extrabold text-ink-soft">為你推薦</div>
          <div className="grid grid-cols-3 gap-2">
            {recommended.map((r) => {
              const active = filter.preset === r.id;
              return (
                <button key={r.id} onClick={() => pick(r.id)} className="group text-center" title={r.reason}>
                  <div className={`aspect-square overflow-hidden rounded-xl border-2 bg-sunken transition ${active ? 'border-brand' : 'border-transparent group-hover:border-brand/40'}`}>
                    {thumbs[r.id] ? <img src={thumbs[r.id]} alt="" className="h-full w-full object-cover" /> : <div className="h-full w-full animate-pulse bg-sunken" />}
                  </div>
                  <div className={`mt-1 truncate text-[11px] font-bold ${active ? 'text-brand' : 'text-ink-soft'}`}>{r.name}</div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="mt-4 grid grid-cols-3 gap-2">
        {FILTER_PRESETS.map((p) => {
          const active = filter.preset === p.id;
          return (
            <button key={p.id} onClick={() => pick(p.id)} className="group text-center">
              <div className={`aspect-square overflow-hidden rounded-xl border-2 bg-sunken transition ${active ? 'border-brand' : 'border-transparent group-hover:border-brand/40'}`}>
                {thumbs[p.id] ? <img src={thumbs[p.id]} alt="" className="h-full w-full object-cover" /> : <div className="h-full w-full animate-pulse bg-sunken" />}
              </div>
              <div className={`mt-1 text-[11px] font-bold ${active ? 'text-brand' : 'text-ink-soft'}`}>{p.name}</div>
            </button>
          );
        })}
      </div>

      {filter.preset !== 'none' && (
        <div className="mt-4">
          <Slider label="濾鏡強度" value={Math.round(filter.intensity * 100)} min={0} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ intensity: v / 100 }, false)} />
        </div>
      )}
      </>}

      {section === 'adjust' && (
        <div className="mt-4 space-y-3">
          {ADJUSTMENTS.map((a) => (
            <Slider
              key={a.key}
              label={a.label}
              value={filter[a.key] as number}
              min={a.min}
              max={a.max}
              format={a.format}
              onStart={checkpoint}
              onChange={(v) => set({ [a.key]: v }, false)}
            />
          ))}
        </div>
      )}

      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button variant="secondary" size="sm" onClick={() => commit((d) => update(d, () => undefined))}>
          重設
        </Button>
        <Button size="sm" onClick={applyAll} disabled={allCount < 2}>
          套用到全部片段
        </Button>
      </div>
      </fieldset>
      </div>
    </PanelShell>
  );
}

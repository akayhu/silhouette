import { useEffect, useRef, useState } from 'react';
import { Trash2, Upload } from 'lucide-react';
import { addLut, listLuts, removeLut, type LutInfo } from '../../lib/luts';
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
import { ColorCurvesSection } from './ColorCurvesSection';
import { ColorBandsSection } from './ColorBandsSection';
import { ColorWheelsSection } from './ColorWheelsSection';
import { AutoColorSection, type ColorSource } from './AutoColorSection';
import { EnvelopeEditor } from '../EnvelopeEditor';

type Section = 'preset' | 'adjust' | 'curves' | 'bands' | 'wheels' | 'lut' | 'backdrop';
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'preset', label: '濾鏡' },
  { id: 'adjust', label: '調整' },
  { id: 'curves', label: '曲線' },
  { id: 'bands', label: '選色' },
  { id: 'wheels', label: '色輪' },
  { id: 'lut', label: '調色預設' },
  { id: 'backdrop', label: '背景' },
];

const ADJUSTMENTS: { key: keyof ClipFilter; label: string; min: number; max: number; format?: (v: number) => string }[] = [
  { key: 'brightness', label: '亮度', min: -50, max: 50 },
  { key: 'contrast', label: '對比', min: -50, max: 50 },
  { key: 'saturation', label: '飽和度', min: -50, max: 50 },
  { key: 'temperature', label: '色溫', min: -50, max: 50, format: (v) => (v === 0 ? '0' : v > 0 ? `暖 ${v}` : `冷 ${-v}`) },
  { key: 'vignette', label: '暗角', min: 0, max: 100 },
  { key: 'grain', label: '顆粒', min: 0, max: 100 },
  { key: 'sharpen', label: '銳化', min: 0, max: 100 },
];

/** 匯入的調色檔（.cube）：匯入、挑選、調強度。filter 是目前片段的濾鏡設定（沒選片段是 null） */
function LutSection({ filter, onPick, onAmount, checkpoint }: { filter: ClipFilter | null; onPick: (id: string | undefined) => void; onAmount: (v: number) => void; checkpoint: () => void }) {
  const toast = useToast();
  const [luts, setLuts] = useState<LutInfo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const refresh = () => listLuts().then(setLuts);
  useEffect(() => void refresh(), []);
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    let added = 0;
    for (const file of Array.from(files)) {
      try {
        await addLut(file);
        added++;
      } catch (error) {
        toast(`${file.name}：${(error as Error).message}`, 'error');
      }
    }
    setBusy(false);
    if (added) toast(`已匯入 ${added} 個調色檔`, 'success');
    await refresh();
  };
  const remove = async (lut: LutInfo) => {
    await removeLut(lut.id);
    if (filter?.lut === lut.id) onPick(undefined);
    await refresh();
  };
  const missing = filter?.lut && luts && !luts.some((l) => l.id === filter.lut);
  return (
    <div>
      <h2 className="text-sm font-extrabold">調色預設（LUT）</h2>
      <p className="mt-1 text-xs leading-relaxed text-ink-mute">匯入 .cube 格式的調色檔（剪輯軟體或調色包常見的格式），一鍵套上專業的色彩風格。檔案只存在這台電腦。請使用有授權的調色檔。</p>
      <Button variant="secondary" size="sm" className="mt-3 w-full" disabled={busy} onClick={() => input.current?.click()}>
        <Upload className="size-3.5" /> {busy ? '匯入中…' : '匯入 .cube 調色檔'}
      </Button>
      <input ref={input} type="file" accept=".cube" multiple className="hidden" aria-label="匯入調色檔" onChange={(e) => (void add(e.target.files), (e.target.value = ''))} />
      {missing && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">這個片段用的調色檔不在這台電腦上，目前沒有套用。重新匯入同一個 .cube 檔後再選一次。</p>}
      <div className="mt-3 space-y-1.5">
        {luts?.length === 0 && <p className="py-4 text-center text-xs text-ink-mute">還沒有調色檔</p>}
        {luts?.map((lut) => {
          const active = filter?.lut === lut.id;
          return (
            <div key={lut.id} className={`flex items-center gap-2 rounded-xl border-2 p-2 ${active ? 'border-brand bg-brand-soft/40' : 'border-line'}`}>
              <button className="min-w-0 flex-1 text-left" disabled={!filter} onClick={() => onPick(active ? undefined : lut.id)} aria-pressed={active}>
                <div className="truncate text-xs font-bold">{lut.name}</div>
                <div className="text-[10px] text-ink-mute">{active ? '使用中，再按一次取消' : filter ? '套用到目前的片段' : '先選一個片段'}</div>
              </button>
              <button className="rounded-lg p-1.5 text-ink-mute hover:bg-red-50 hover:text-red-600" aria-label={`刪除調色檔 ${lut.name}`} onClick={() => void remove(lut)}>
                <Trash2 className="size-3.5" />
              </button>
            </div>
          );
        })}
      </div>
      {filter?.lut && !missing && (
        <div className="mt-4">
          <Slider label="調色強度" value={Math.round((filter.lutAmount ?? 1) * 100)} min={0} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => onAmount(v / 100)} />
        </div>
      )}
    </div>
  );
}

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

  if (section === 'lut' && (!clip || !media || media.kind === 'audio')) {
    return (
      <PanelShell>
        <PanelNav sections={SECTIONS} value={section} onChange={setSection} />
        <div className={panelContentClass}>
          <LutSection filter={null} onPick={() => {}} onAmount={() => {}} checkpoint={checkpoint} />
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
      {section !== 'lut' && (
        <>
          <h2 className="text-sm font-extrabold">{section === 'preset' ? '濾鏡' : section === 'curves' ? '色彩曲線' : section === 'bands' ? '選色調整' : section === 'wheels' ? '三向色輪' : '調整'}</h2>
          <p className="mt-1 text-xs text-ink-mute">{section === 'preset' ? '原創色彩風格，無版權問題。主軌和疊加片段都能套用，也可以一鍵套用到全部。' : section === 'curves' ? '用曲線精準調整明暗和偏色，跟濾鏡、調色預設疊加使用；預覽和匯出一樣。' : section === 'bands' ? '只調某一個顏色的色相、飽和度、明度，跟曲線、濾鏡疊加使用。' : section === 'wheels' ? '分別在陰影、中間調、亮部推一個顏色，調電影感色調用，跟曲線、濾鏡疊加使用。' : '手動微調亮度、對比、飽和度等細節，跟上面的濾鏡疊加使用。'}</p>
        </>
      )}

      <LockedBanner track={track} />

      <fieldset disabled={locked} className={locked ? 'pointer-events-none opacity-50' : ''}>
      <div className="mt-3 flex items-center gap-2.5 rounded-2xl bg-sunken/70 p-2.5">
        {media.thumb && <img src={media.thumb} alt="" className="h-10 w-14 rounded-lg object-cover" />}
        <div className="min-w-0 text-xs">
          <div className="truncate font-bold">{label}：{media.name}</div>
          <div className="text-ink-mute">目前：{FILTER_PRESETS.find((p) => p.id === filter.preset)?.name}</div>
        </div>
      </div>

      {section === 'lut' && (
        <div className="mt-3">
          <LutSection filter={filter} onPick={(lut) => set({ lut, lutAmount: lut ? (filter.lutAmount ?? 1) : undefined })} onAmount={(lutAmount) => set({ lutAmount }, false)} checkpoint={checkpoint} />
        </div>
      )}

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
      {(filter.preset !== 'none' || filter.lut) && (
        <div className="mt-4">
          <div className="mb-1 text-xs font-extrabold text-ink-soft">強度變化（關鍵影格）</div>
          <EnvelopeEditor env={filter.intensityEnv} from={clip.in} to={clip.out} max={1} label="濾鏡強度曲線" testId="filter-env" onSave={(next) => set({ intensityEnv: next })} />
          <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">點空白處加點，拖圓點調強度：例如開頭 0%、結尾 100%，濾鏡就會慢慢變濃；乘在上面的強度滑桿上。</p>
        </div>
      )}
      </>}

      {section === 'curves' && (
        <>
          {(
            <AutoColorSection
              current={{ id: clip.id, label: label, media, at: clip.in + (clip.out - clip.in) / 2 }}
              others={[...placed.map((c, i): ColorSource | null => { const m = data.media.find((x) => x.id === c.mediaId); return m && m.kind !== 'audio' && c.id !== clip.id ? { id: c.id, label: `片段 ${i + 1}：${m.name}`, media: m, at: c.in + (c.out - c.in) / 2 } : null; }), ...data.overlays.map((o, i): ColorSource | null => { const m = data.media.find((x) => x.id === o.mediaId); return m && m.kind !== 'audio' && o.id !== clip.id ? { id: o.id, label: `疊加第 ${o.lane + 1} 層：${m.name}`, media: m, at: o.in + (o.out - o.in) / 2 } : null; })].filter((x): x is ColorSource => !!x)}
              set={set}
            />
          )}
          <ColorCurvesSection filter={filter} set={set} checkpoint={checkpoint} />
        </>
      )}
      {section === 'bands' && <ColorBandsSection filter={filter} set={set} checkpoint={checkpoint} />}
      {section === 'wheels' && <ColorWheelsSection filter={filter} set={set} checkpoint={checkpoint} />}

      {section === 'adjust' && (
        <div className="mt-4 space-y-3">
          {ADJUSTMENTS.map((a) => (
            <Slider
              key={a.key}
              label={a.label}
              value={(filter[a.key] as number | undefined) ?? 0}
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

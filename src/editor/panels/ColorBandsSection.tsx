import { useEffect, useRef, useState } from 'react';
import { Pipette, Plus, Trash2 } from 'lucide-react';
import { addCustom, applyBandPreset, applyBandSuggestion, BAND_PRESETS, bandStats, customLabel, exportMyBands, getBand, hueStrip, importMyBands, isolateBand, makeMyBands, MAX_MY_BANDS, newCustomId, parseMyBands, removeCustom, setBand, suggestBands, type BandSuggestion, type FrameBands, type MyBands } from '../../lib/bandKit';
import { BANDS, hueShiftDeg, hueSat, MAX_CUSTOM_BANDS, nearestBand, type BandId, type HslBands } from '../../lib/colorBands';
import { sampleFrame } from '../../lib/colorSample';
import { uid } from '../../lib/format';
import type { ClipFilter } from '../../lib/filters';
import type { MediaItem } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { Slider } from '../Inspector';
import { useEditor } from '../store';

const MINE_KEY = 'silhouette.myBands';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 存不了就只在這次有效 */ } };
const hsl = (h: number, s = 70, l = 50) => `hsl(${h} ${s}% ${l}%)`;
const fmt = (v: number) => (v > 0 ? `+${v}` : `${v}`);

/** 滑桿加一個可以直接輸入數字的框 */
function Row({ id, label, value, min, max, step = 1, format, onStart, onChange, scale = 1 }: { id: string; label: string; value: number; min: number; max: number; step?: number; format: (v: number) => string; onStart: () => void; onChange: (v: number) => void; scale?: number }) {
  const [text, setText] = useState<string | null>(null);
  const done = () => { if (text !== null && text.trim() !== '' && Number.isFinite(Number(text))) { onStart(); onChange(Math.min(max, Math.max(min, Number(text) / scale))); } setText(null); };
  return (
    <div className="flex items-center gap-1.5" data-testid={`band-row-${id}`}>
      <div className="min-w-0 flex-1"><Slider label={label} value={value} min={min} max={max} step={step} format={format} onStart={onStart} onChange={onChange} /></div>
      <input aria-label={`${label}的數值`} data-testid={`band-num-${id}`} className="h-6 w-12 shrink-0 rounded-md border border-line bg-surface px-1 text-center text-[11px] tabular-nums" inputMode="numeric" value={text ?? String(Math.round(value * scale))} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setText(null); (e.target as HTMLInputElement).blur(); } }} />
    </div>
  );
}

/** 選色調整：挑一個顏色（8 個標準色帶或自己建的），只調這個顏色的色相、飽和度、明度與影響範圍 */
export function ColorBandsSection({ clipId, media, at, filter, set, checkpoint }: { clipId: string; media: MediaItem; at: number; filter: ClipFilter; set: (patch: Partial<ClipFilter>, record?: boolean) => void; checkpoint: () => void }) {
  const toast = useToast();
  const setLook = useEditor((s) => s.setLook);
  const [band, setBandId] = useState<string>('green');
  const [stats, setStats] = useState<FrameBands | null>(null);
  const [sug, setSug] = useState<BandSuggestion | null>(null);
  const [pick, setPick] = useState(false);
  const [mark, setMark] = useState<{ hue: number; sat: number; rgb: [number, number, number] } | null>(null);
  const [mine, setMine] = useState<MyBands[]>(() => parseMyBands(read(MINE_KEY)));
  const [name, setName] = useState('');
  const bands: HslBands = filter.hsl ?? {};
  const isCustom = band.startsWith('c-');
  const custom = isCustom ? bands.custom?.find((c) => c.id === band) : undefined;
  const std = BANDS.find((b) => b.id === band);
  // 選到的自訂色帶被刪掉或換片段後，退回標準色帶
  useEffect(() => { if (isCustom && !custom) setBandId('green'); }, [isCustom, custom]);
  const cur = getBand(bands, band);
  const center = custom ? custom.hue : std?.hue ?? 0;
  const label = custom ? customLabel(band) : `${std?.label ?? ''}色`;
  const write2 = (patch: Partial<{ h: number; s: number; l: number; range: number; hue: number }>, record: boolean) => set({ hsl: setBand(bands, band, patch) }, record);
  const strip = hueStrip(center, cur.h);

  // 畫面色彩分布：取這一刻的原始畫面
  const atKey = Math.round(at * 4) / 4;
  useEffect(() => {
    let dead = false;
    setSug(null);
    const t = window.setTimeout(() => {
      sampleFrame(media, atKey).then((c) => { if (!dead) setStats(bandStats(c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data, 2)); }).catch(() => {});
    }, 700);
    return () => { dead = true; window.clearTimeout(t); };
  }, [media, atKey]);

  // 吸色：預覽改顯示原始畫面，點一下取那一點的顏色
  useEffect(() => {
    if (!pick) return;
    const prev = useEditor.getState().lookView;
    setLook({ lookView: 'before' });
    const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-main-preview]');
    const onDown = (e: PointerEvent) => {
      if (!canvas) return;
      e.preventDefault(); e.stopPropagation();
      const r = canvas.getBoundingClientRect();
      const cx = Math.floor(((e.clientX - r.left) / r.width) * canvas.width), cy = Math.floor(((e.clientY - r.top) / r.height) * canvas.height);
      const t = document.createElement('canvas'); t.width = 5; t.height = 5;
      const g = t.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(canvas, cx - 2, cy - 2, 5, 5, 0, 0, 5, 5);
      const d = g.getImageData(0, 0, 5, 5).data;
      let rr = 0, gg = 0, bb = 0;
      for (let i = 0; i < d.length; i += 4) { rr += d[i]; gg += d[i + 1]; bb += d[i + 2]; }
      const n = d.length / 4;
      const hs = hueSat(rr / n, gg / n, bb / n);
      if (hs.sat < 0.08) { toast('那一點接近灰色，沒有顏色可以選，換個有顏色的地方', 'info'); return; }
      setMark({ hue: hs.hue, sat: hs.sat, rgb: [Math.round(rr / n), Math.round(gg / n), Math.round(bb / n)] });
      setBandId(nearestBand(hs.hue));
    };
    canvas?.addEventListener('pointerdown', onDown, true);
    return () => { canvas?.removeEventListener('pointerdown', onDown, true); setLook({ lookView: prev === 'before' ? 'after' : prev }); };
  }, [pick, setLook, toast]);
  useEffect(() => () => setLook({ tryLook: null }), [setLook]);

  const tryHsl = (next: HslBands | undefined) => ({
    onPointerEnter: () => setLook({ tryLook: { id: clipId, filter: { ...filter, hsl: next } } }),
    onPointerLeave: () => setLook({ tryLook: null }),
  });
  const setAll = (next: HslBands | undefined) => { checkpoint(); set({ hsl: next }, false); };
  const newCustom = (hue: number) => {
    if ((bands.custom?.length ?? 0) >= MAX_CUSTOM_BANDS) return void toast(`自訂色帶最多 ${MAX_CUSTOM_BANDS} 個`, 'info');
    const id = newCustomId(bands);
    setAll(addCustom(bands, hue, id));
    setBandId(id);
  };
  const saveMine = (list: MyBands[]) => { setMine(list); write(MINE_KEY, list); };
  const customs = bands.custom ?? [];
  const scale = filter.hslScale ?? 100;
  const stripRef = useRef<HTMLDivElement>(null);

  return (
    <div className="mt-4" data-testid="bands-studio">
      <div className="rounded-xl border border-line p-2.5" data-testid="band-dist">
        <div className="text-xs font-extrabold text-ink-soft">這一刻畫面的色彩分布</div>
        {stats ? (
          stats.chromaFrac < 0.05 ? <p className="mt-1 text-[11px] text-ink-mute">這一刻畫面幾乎沒有顏色（大多是黑白灰），選色幾乎看不出效果。</p> : (
            <div className="mt-1.5 space-y-1">
              {BANDS.map((b) => { const s = stats.bands[b.id]; return (
                <button key={b.id} type="button" data-testid={`dist-${b.id}`} className="flex w-full items-center gap-2 text-left text-[11px]" onClick={() => setBandId(b.id)}>
                  <span className="w-6 shrink-0 font-bold">{b.label}</span>
                  <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-sunken"><span className="block h-full rounded-full" style={{ width: `${Math.max(s.share > 0 ? 2 : 0, Math.round(s.share * 100))}%`, background: b.color }} /></span>
                  <span className="w-9 shrink-0 text-right tabular-nums text-ink-mute">{Math.round(s.share * 100)}%</span>
                </button>); })}
              <p className="text-[11px] text-ink-mute">佔「有顏色的部分」的比例；點一列就切到那個顏色。用的是原始畫面，不含濾鏡。</p>
            </div>
          )
        ) : <p className="mt-1 text-[11px] text-ink-mute">分析中…</p>}
        <div className="mt-2 flex gap-2">
          <Button variant="secondary" size="sm" disabled={!stats} data-testid="band-suggest" onClick={() => { if (stats) setSug(suggestBands(stats)); }}>依這個畫面給建議</Button>
        </div>
        {sug && (sug.reasons.length === 0 ? <p className="mt-1.5 text-[11px] text-ink-mute" data-testid="band-suggest-none">這個畫面的顏色看起來沒有明顯問題。</p> : (
          <div className="mt-1.5" data-testid="band-suggest-list">
            <ul className="list-disc space-y-0.5 pl-4 text-[11px]">{sug.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            <Button size="sm" className="mt-1.5" data-testid="band-suggest-apply" onClick={() => { setAll(applyBandSuggestion(bands, sug)); setSug(null); toast('已加到目前的選色上，可以再微調', 'success'); }}>套用建議</Button>
          </div>))}
      </div>

      <div className="mt-3 grid grid-cols-4 gap-1.5" role="tablist" aria-label="選擇要調整的顏色">
        {BANDS.map((b) => {
          const edited = !!bands[b.id];
          return (
            <button key={b.id} role="tab" aria-selected={band === b.id} data-testid={`band-tab-${b.id}`} onClick={() => setBandId(b.id)} className={`rounded-xl border-2 py-1.5 text-xs font-bold transition ${band === b.id ? 'border-brand bg-brand/10 text-brand' : 'border-line text-ink-soft hover:border-brand/40'}`}>
              <span className="mr-1 inline-block size-2.5 rounded-full align-middle" style={{ background: b.color, opacity: edited ? 1 : 0.4 }} />
              {b.label}
            </button>
          );
        })}
        {customs.map((c) => (
          <button key={c.id} role="tab" aria-selected={band === c.id} data-testid={`band-tab-${c.id}`} onClick={() => setBandId(c.id)} className={`rounded-xl border-2 py-1.5 text-xs font-bold transition ${band === c.id ? 'border-brand bg-brand/10 text-brand' : 'border-line text-ink-soft hover:border-brand/40'}`}>
            <span className="mr-1 inline-block size-2.5 rounded-full align-middle" style={{ background: hsl(c.hue) }} />
            {customLabel(c.id)}
          </button>
        ))}
        {customs.length < MAX_CUSTOM_BANDS && (
          <button type="button" data-testid="band-add-custom" className="flex items-center justify-center gap-0.5 rounded-xl border-2 border-dashed border-line py-1.5 text-xs font-bold text-ink-soft hover:border-brand/40" onClick={() => newCustom(mark ? mark.hue : center)} title={mark ? '以吸到的顏色建立' : '以目前選的顏色為中心建立'}><Plus className="size-3" />自訂</button>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
        <button type="button" data-testid="band-pick" aria-pressed={pick} className={`flex items-center gap-1 rounded-lg border-2 px-2 py-1 font-bold ${pick ? 'border-brand bg-brand/10 text-brand' : 'border-line text-ink-soft'}`} onClick={() => { setPick((v) => !v); if (pick) setMark(null); }}><Pipette className="size-3.5" />{pick ? '結束吸色' : '吸色選顏色'}</button>
        {mark && <><span className="inline-block size-5 rounded-md border border-line" style={{ background: `rgb(${mark.rgb.join(',')})` }} data-testid="band-mark" /><span className="text-ink-mute">色相 {Math.round(mark.hue)}°，最接近「{BANDS.find((b) => b.id === nearestBand(mark.hue))!.label}」</span></>}
      </div>
      {pick && <p className="mt-1 text-[11px] leading-relaxed text-ink-mute" data-testid="band-pick-hint">吸色中：預覽顯示原始畫面，點一下畫面就會選到最接近的色帶；也可以按「自訂」，以這個顏色為中心建一個只調它的色帶。預覽上的文字、貼紙也會被取到。</p>}

      <div className="mt-4 space-y-3" data-testid="band-editor">
        <div className="flex items-center justify-between text-xs font-extrabold"><span>{label}</span>{custom && <button type="button" className="flex items-center gap-1 text-[11px] font-bold text-red-600" data-testid="band-del-custom" onClick={() => { setAll(removeCustom(bands, band)); setBandId('green'); }}><Trash2 className="size-3" />刪除這個色帶</button>}</div>
        {custom && (
          <div>
            <Row id="hue" label="中心色相" value={custom.hue} min={0} max={359} format={(v) => `${v}°`} onStart={checkpoint} onChange={(v) => write2({ hue: v }, false)} />
            <div className="mt-1 h-2 rounded-full" style={{ background: `linear-gradient(90deg, ${Array.from({ length: 13 }, (_, i) => hsl(i * 30)).join(',')})` }} />
          </div>
        )}
        <Row id="h" label={`${label}色相`} value={cur.h} min={-100} max={100} format={(v) => `${fmt(v)}（${fmt(Math.round(hueShiftDeg(v)))}°）`} onStart={checkpoint} onChange={(h) => write2({ h }, false)} />
        <div ref={stripRef} className="relative h-3 rounded-full" data-testid="band-strip" style={{ background: `linear-gradient(90deg, ${strip.hues.map((h) => hsl(h)).join(',')})` }} title="往左往右轉會變成的顏色">
          <span className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow" style={{ left: `${strip.at * 100}%`, background: hsl(strip.result) }} />
        </div>
        <p className="-mt-1 text-[11px] text-ink-mute">色相條：圓點的位置和顏色是目前轉到的色相；中心是 0。</p>
        <Row id="s" label={`${label}飽和度`} value={cur.s} min={-100} max={100} format={fmt} onStart={checkpoint} onChange={(s) => write2({ s }, false)} />
        <Row id="l" label={`${label}明度`} value={cur.l} min={-100} max={100} format={fmt} onStart={checkpoint} onChange={(l) => write2({ l }, false)} />
        <Row id="range" label="影響範圍" scale={100} value={cur.range ?? (custom ? 0.6 : 1)} min={0.4} max={2.5} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onStart={checkpoint} onChange={(range) => write2({ range }, false)} />
        <button type="button" data-testid="band-hold" className="w-full select-none rounded-lg border-2 border-line py-1.5 text-xs font-bold text-ink-soft hover:border-brand/50" onPointerDown={() => setLook({ tryLook: { id: clipId, filter: { ...filter, hsl: isolateBand(bands, band) } } })} onPointerUp={() => setLook({ tryLook: null })} onPointerLeave={() => setLook({ tryLook: null })} onPointerCancel={() => setLook({ tryLook: null })}>按住看這個顏色在畫面哪裡（其他顏色變黑白）</button>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">只動畫面裡接近這個顏色的部分，灰色和黑白不受影響。影響範圍調窄只動很接近的顏色，調寬連鄰近的顏色也會跟著動。看自訂色帶的範圍時，標準色帶會一起變黑白，邊緣會有些誤差。</p>

      <div className="mt-3">
        <Row id="sens" label="低飽和的顏色也調" value={bands.sens ?? 0} min={0} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ hsl: Object.keys(bands).length ? { ...bands, sens: v || undefined } : undefined }, false)} />
        <p className="mt-0.5 text-[11px] text-ink-mute">預設灰灰的、飽和度很低的顏色幾乎不受影響；調高之後暗淡的顏色也會被調到。</p>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-1.5">
        <button type="button" disabled={!(custom ? true : bands[band as BandId])} onClick={() => (checkpoint(), set({ hsl: setBand(bands, band, { h: 0, s: 0, l: 0, range: 1 }) }, false))} className="rounded-xl border-2 border-line py-1.5 text-xs font-bold text-ink-soft disabled:opacity-40">重設{label}</button>
        <button type="button" disabled={!filter.hsl} onClick={() => (checkpoint(), set({ hsl: undefined, hslScale: undefined }, false))} className="rounded-xl border-2 border-line py-1.5 text-xs font-bold text-ink-soft disabled:opacity-40">全部重設</button>
      </div>

      <div className="mt-4 text-xs font-semibold text-ink-soft">選色強度</div>
      <div className="mt-1.5" data-testid="band-scale">
        <Slider label="只縮放選色的影響" value={scale} min={0} max={200} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ hslScale: v === 100 ? undefined : v }, false)} />
        <button type="button" disabled={!filter.hsl} data-testid="band-compare" className="mt-1.5 w-full select-none rounded-lg border-2 border-line py-1.5 text-xs font-bold text-ink-soft hover:border-brand/50 disabled:opacity-40" onPointerDown={() => setLook({ tryLook: { id: clipId, filter: { ...filter, hsl: undefined, hslScale: undefined } } })} onPointerUp={() => setLook({ tryLook: null })} onPointerLeave={() => setLook({ tryLook: null })} onPointerCancel={() => setLook({ tryLook: null })}>按住看沒有選色的樣子</button>
      </div>

      <div className="mt-4 text-xs font-semibold text-ink-soft">選色預設（滑過可預覽，點一下套用）</div>
      <div className="mt-1.5 grid grid-cols-2 gap-1.5">
        {BAND_PRESETS.map((p) => (
          <button key={p.id} type="button" title={p.hint} data-testid={`band-preset-${p.id}`} {...tryHsl(applyBandPreset(filter.hsl, p.hsl))} onClick={() => { setLook({ tryLook: null }); setAll(applyBandPreset(filter.hsl, p.hsl)); }} className="rounded-xl border-2 border-line py-1.5 text-xs font-bold text-ink-soft transition hover:border-brand/40 hover:text-brand">{p.label}</button>
        ))}
      </div>

      <div className="mt-4 text-xs font-semibold text-ink-soft">我的選色</div>
      <div className="mt-1.5 flex gap-1.5">
        <input className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs" aria-label="我的選色名稱" data-testid="band-mine-name" maxLength={16} placeholder="名稱（例如：我的藍天）" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        <Button size="sm" disabled={!filter.hsl} data-testid="band-mine-save" onClick={() => { const m = makeMyBands(name || `我的選色 ${mine.length + 1}`, filter.hsl, uid()); if (!m) return; if (mine.length >= MAX_MY_BANDS) return void toast(`最多存 ${MAX_MY_BANDS} 組`, 'info'); saveMine([m, ...mine]); setName(''); toast(`已存成「${m.name}」`, 'success'); }}>存起來</Button>
      </div>
      {mine.length > 0 && (
        <div className="mt-1.5 space-y-1">{mine.map((m) => (
          <div key={m.id} className="flex items-center gap-1.5 rounded-xl border border-line p-1.5 pl-3" data-testid={`band-mine-${m.id}`}>
            <button type="button" className="min-w-0 flex-1 truncate text-left text-xs font-bold" {...tryHsl(applyBandPreset(filter.hsl, m.hsl))} onClick={() => { setLook({ tryLook: null }); setAll(applyBandPreset(filter.hsl, m.hsl)); }}>{m.name}</button>
            <button type="button" aria-label={`刪除 ${m.name}`} className="rounded-lg p-1.5 text-ink-mute hover:bg-red-50 hover:text-red-600" onClick={() => saveMine(mine.filter((x) => x.id !== m.id))}><Trash2 className="size-3.5" /></button>
          </div>))}</div>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Button variant="secondary" size="sm" disabled={!mine.length} data-testid="band-mine-export" onClick={() => { const url = URL.createObjectURL(new Blob([exportMyBands(mine)], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = '我的選色.silhouette-bands.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); toast(`已匯出 ${mine.length} 組`, 'success'); }}>匯出檔案</Button>
        <label className="flex cursor-pointer items-center justify-center rounded-xl border border-line px-2 py-1.5 text-xs font-bold hover:border-brand/50">匯入檔案<input type="file" accept=".json,application/json" className="sr-only" data-testid="band-mine-import" onChange={async (e) => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; const r = importMyBands(await file.text(), mine, uid); if (r.added) { saveMine(r.list); toast(`已匯入 ${r.added} 組`, 'success'); } else toast('檔案裡沒有可用的選色，或已經放滿', 'info'); }} /></label>
      </div>
    </div>
  );
}

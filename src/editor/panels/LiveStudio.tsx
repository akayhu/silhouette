import { useEffect, useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { beatItems, BEAT_EXCLUDE, BEAT_ROTATIONS, bpmOf, COUNT_SECONDS, DEFAULT_BEAT_PLAN, DEFAULT_METER_OPTS, DEFAULT_VIZ_OPTS, extendMeters, isBeatFx, LIVE_PALETTES, LIVE_POS, liveList, liveWarnings, meterItem, recolorLive, removeLive, selectBeats, vizItem, VIZ_SIZES, type BeatMode, type BeatPlan, type LivePaletteId, type LivePos, type MeterOpts, type VizOpts } from '../../lib/liveKit';
import { DEFAULT_METERS, drawMeter, METER_KINDS, meterName, type MeterKind } from '../../lib/meter';
import { SCREEN_EFFECTS, screenEffectName } from '../../lib/screenFx';
import { totalDuration } from '../../lib/timeline';
import { drawVisualizer, VIZ_STYLES, type VizStyle } from '../../lib/visualizer';
import { formatTime, uid } from '../../lib/format';
import type { ProjectData, ScreenEffectKind, StickerItem } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';
import { clearBeatEffects, loadBeats } from './stickerActions';

const BEAT_KEY = 'silhouette.beatPlan';
const VIZ_KEY = 'silhouette.vizOpts';
const METER_KEY = 'silhouette.meterOpts';
const read = <T,>(k: string, d: T): T => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) ?? '{}') }; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 存不了就只在這次有效 */ } };
const sel = 'h-7 rounded-lg border border-line bg-surface px-1.5 text-[11px]';
const chip = (on: boolean) => `rounded-lg px-2 py-1 text-[11px] font-bold ${on ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`;
const baseLength = (d: ProjectData) => totalDuration({ clips: d.clips, audio: d.audio, captions: d.captions, overlays: d.overlays });
const LEVELS = [0.25, 0.5, 0.9, 0.6, 0.35, 0.8, 1, 0.55, 0.3, 0.7, 0.45, 0.2];
const ph = (id: string) => LIVE_PALETTES.find((p) => p.id === id) ?? LIVE_PALETTES[0];

/** 把波形或進度條真的畫在小畫布上 */
function Mini({ draw, testid }: { draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; testid?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current, ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const w = 96, h = 48, dpr = 2;
    c.width = w * dpr; c.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    draw(ctx, w, h);
  });
  return <canvas ref={ref} data-testid={testid} className="mx-auto" style={{ width: 96, height: 48 }} />;
}
const useAudioCount = () => useEditor((s) => s.data.audio.filter((a) => a.volume > 0).length + s.data.clips.filter((c) => c.volume > 0 && s.data.media.find((m) => m.id === c.mediaId)?.kind === 'video').length);

function put(items: StickerItem[]) {
  if (!items.length || !ensureUnlocked('sticker')) return false;
  const { commit, select } = useEditor.getState();
  commit((d) => ({ ...d, stickers: [...d.stickers, ...items] }));
  select({ type: 'sticker', id: items[items.length - 1].id });
  return true;
}
const palRow = (value: LivePaletteId | null, onPick: (p: LivePaletteId | null) => void, testid: string, allowDefault = false) => (
  <div className="flex flex-wrap items-center gap-1" data-testid={testid}>
    <span className="font-bold text-ink-soft">配色</span>
    {allowDefault && <button type="button" className={chip(value === null)} data-testid={`${testid}-default`} onClick={() => onPick(null)}>預設</button>}
    {LIVE_PALETTES.map((p) => <button key={p.id} type="button" className={chip(value === p.id)} data-testid={`${testid}-${p.id}`} onClick={() => onPick(p.id)}>{p.label}</button>)}
  </div>
);

/** 跟著節拍加特效：選特效（可輪播）、拍法、強度、長度，先看拍點再加 */
export function BeatStudio() {
  const toast = useToast();
  const total = useEditor((s) => baseLength(s.data));
  const count = useEditor((s) => s.data.stickers.filter(isBeatFx).length);
  const [plan, setPlan] = useState<BeatPlan>(() => read(BEAT_KEY, DEFAULT_BEAT_PLAN));
  const [beats, setBeats] = useState<number[] | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<BeatPlan>) => { const n = { ...plan, ...p }; setPlan(n); write(BEAT_KEY, n); };
  const picked = beats ? selectBeats(beats, plan.mode, plan.every, total) : [];
  const toggle = (k: ScreenEffectKind) => set({ kinds: plan.kinds.includes(k) ? plan.kinds.filter((x) => x !== k) : [...plan.kinds, k].slice(0, 6) });
  const find = async () => {
    setBusy(true);
    try {
      const b = await loadBeats();
      if (!b) toast('找不到節拍：先到「音樂」加一首節奏清楚的配樂', 'info');
      else setBeats(b);
    } catch { toast('讀不到配樂檔案', 'error'); } finally { setBusy(false); }
  };
  const apply = () => {
    if (!beats) return;
    const items = beatItems(beats, plan, total, uid);
    if (!items.length) return toast(plan.kinds.length ? '這個範圍裡沒有拍點可放' : '至少選一種特效', 'info');
    if (!ensureUnlocked('sticker')) return;
    useEditor.getState().commit((x) => ({ ...x, stickers: [...x.stickers.filter((s) => !isBeatFx(s)), ...items] }));
    toast(`已依節拍加上 ${items.length} 個特效`, 'success');
  };
  return (
    <div className="mt-4 space-y-2 rounded-xl border border-line p-2.5 text-[11px]" data-testid="beat-studio">
      <div className="text-xs font-extrabold">跟著節拍加特效</div>
      <div className="flex flex-wrap gap-1" data-testid="beat-rotations">
        <span className="font-bold text-ink-soft">輪播組合</span>
        {BEAT_ROTATIONS.map((r) => <button key={r.id} type="button" className="rounded-lg bg-sunken px-2 py-1 font-bold text-ink-soft hover:text-brand" data-testid={`beat-rot-${r.id}`} onClick={() => set({ kinds: r.kinds })}>{r.name}</button>)}
      </div>
      <p className="font-bold text-ink-soft">用哪些特效（勾多個就輪流用，最多 6 種）</p>
      <div className="flex flex-wrap gap-1">{SCREEN_EFFECTS.filter((e) => !BEAT_EXCLUDE.includes(e.id)).map((e) => <label key={e.id} className={`flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 ${plan.kinds.includes(e.id) ? 'bg-brand/10 text-brand' : 'bg-sunken text-ink-soft'}`}><input type="checkbox" className="accent-brand" data-testid={`beat-kind-${e.id}`} checked={plan.kinds.includes(e.id)} onChange={() => toggle(e.id)} />{e.label}</label>)}</div>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="拍法" data-testid="beat-mode" className={sel} value={plan.mode} onChange={(e) => set({ mode: e.target.value as BeatMode })}><option value="every">每 N 拍</option><option value="strong">強拍（每小節第 1、3 拍）</option><option value="bar">每小節第 1 拍</option></select>
        {plan.mode === 'every' && <select aria-label="每幾拍一次" data-testid="beat-every" className={sel} value={plan.every} onChange={(e) => set({ every: Number(e.target.value) })}>{[1, 2, 4, 8].map((n) => <option key={n} value={n}>每 {n} 拍</option>)}</select>}
        <select aria-label="每個特效長度" data-testid="beat-length" className={sel} value={plan.length} onChange={(e) => set({ length: Number(e.target.value) })}>{[0.15, 0.3, 0.5, 1].map((n) => <option key={n} value={n}>{n} 秒</option>)}</select>
      </div>
      <label className="flex items-center gap-2">強度<input type="range" aria-label="節拍特效強度" data-testid="beat-strength" min={10} max={100} value={plan.strength} onChange={(e) => set({ strength: Number(e.target.value) })} className="flex-1 accent-brand" /><span className="w-8 tabular-nums">{plan.strength}%</span></label>
      <div className="flex gap-1.5">
        <Button size="sm" variant="secondary" className="flex-1" data-testid="beat-find" disabled={busy} onClick={() => void find()}>{busy ? '找節拍中…' : beats ? '重新找拍點' : '先找拍點預覽'}</Button>
        <Button size="sm" className="flex-1" data-testid="beat-apply" disabled={!beats || !picked.length} onClick={apply}>加上（{picked.length}）</Button>
        {count > 0 && <Button variant="secondary" size="sm" data-testid="beat-clear" onClick={() => ensureUnlocked('sticker') && clearBeatEffects()}>清除（{count}）</Button>}
      </div>
      {beats && (
        <div data-testid="beat-summary">
          <p className="text-ink-mute">偵測到 {beats.length} 拍{bpmOf(beats) ? `，約 ${bpmOf(beats)} BPM` : ''}；這樣會放在其中 {picked.length} 拍。</p>
          <div className="relative mt-1 h-5 overflow-hidden rounded bg-sunken" data-testid="beat-strip" aria-label="拍點預覽">
            {total > 0 && beats.filter((t) => t >= 0 && t < total).map((t) => <i key={t} className="absolute top-2 h-1 w-px bg-ink-mute/50" style={{ left: `${(t / total) * 100}%` }} />)}
            {total > 0 && picked.map((t) => <i key={t} className="absolute top-0 h-5 w-0.5 bg-brand" style={{ left: `${(t / total) * 100}%` }} />)}
          </div>
        </div>
      )}
      <p className="text-ink-mute">用到的拍點會顯示在上面的細條（高的是會放特效的拍，矮的是其他拍）；沒有音樂的話要先到「音樂」加一首。</p>
    </div>
  );
}

/** 音樂波形：樣式（真實預覽）、配色、數量、位置、大小、時長 */
export function VizStudio() {
  const toast = useToast();
  const [o, setO] = useState<VizOpts>(() => read(VIZ_KEY, DEFAULT_VIZ_OPTS));
  const set = (p: Partial<VizOpts>) => { const n = { ...o, ...p }; setO(n); write(VIZ_KEY, n); };
  const add = (style: VizStyle) => {
    const st = useEditor.getState();
    if (put([vizItem({ ...o, style }, st.time, baseLength(st.data), uid())])) toast('已加入音樂波形', 'success');
  };
  const p = ph(o.palette);
  const levels = LEVELS.slice(0, 12);
  return (
    <div className="mt-5" data-testid="viz-studio">
      <div className="text-xs font-extrabold text-ink-soft">音樂波形</div>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">在畫面上放一排跟著聲音跳動的圖樣，適合音樂短片、Podcast 影片。會依目前的音樂、人聲和影片聲音跳動。</p>
      <div className="mt-2 grid grid-cols-4 gap-1.5" data-testid="viz-grid">
        {VIZ_STYLES.map((v) => (
          <button key={v.id} type="button" data-testid={`viz-${v.id}`} className="rounded-xl border border-line bg-[#2b2d33] pb-1 text-[10px] font-bold text-white/80 hover:border-brand" onClick={() => add(v.id)}>
            <Mini testid={`viz-mini-${v.id}`} draw={(ctx, w, h) => { const s = v.id === 'ring' ? h * 0.9 : h * 0.55; ctx.translate(0, v.id === 'ring' ? 0 : -s / 2 + 2); drawVisualizer(ctx, { style: v.id, color: p.color, ...('color2' in p ? { color2: p.color2 } : {}), count: v.id === 'ring' ? 16 : 12 }, v.id === 'ring' ? [...levels, ...levels].slice(0, 16) : levels, v.id === 'ring' ? s : Math.min(s, w / 3.2)); }} />
            {v.label}
          </button>
        ))}
      </div>
      <div className="mt-2 space-y-1.5 rounded-xl border border-line p-2.5 text-[11px]" data-testid="viz-settings">
        {palRow(o.palette, (id) => set({ palette: id as LivePaletteId }), 'viz-pal')}
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1">位置<select aria-label="波形位置" data-testid="viz-pos" className={sel} value={o.pos} onChange={(e) => set({ pos: e.target.value as LivePos })}>{Object.entries(LIVE_POS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
          <label className="flex items-center gap-1">大小<select aria-label="波形大小" data-testid="viz-size" className={sel} value={o.size} onChange={(e) => set({ size: e.target.value as VizOpts['size'] })}>{Object.keys(VIZ_SIZES).map((k) => <option key={k} value={k}>{k === 'S' ? '小' : k === 'M' ? '中' : '大'}</option>)}</select></label>
          <label className="flex items-center gap-1">時長<select aria-label="波形時長" data-testid="viz-length" className={sel} value={String(o.length)} onChange={(e) => set({ length: e.target.value === 'end' ? 'end' : Number(e.target.value) })}><option value="end">到影片結尾</option>{[8, 15, 30].map((n) => <option key={n} value={n}>{n} 秒</option>)}</select></label>
        </div>
        <label className="flex items-center gap-2">數量<input type="range" aria-label="波形數量" data-testid="viz-count" min={8} max={48} value={o.count} onChange={(e) => set({ count: Number(e.target.value) })} className="flex-1 accent-brand" /><span className="w-6 tabular-nums">{o.count}</span></label>
      </div>
    </div>
  );
}

/** 進度條與倒數：7 種樣式（真實預覽）、配色、位置、倒數秒數 */
export function MeterStudio() {
  const toast = useToast();
  const [o, setO] = useState<MeterOpts>(() => read(METER_KEY, DEFAULT_METER_OPTS));
  const set = (p: Partial<MeterOpts>) => { const n = { ...o, ...p }; setO(n); write(METER_KEY, n); };
  const add = (kind: MeterKind) => {
    const st = useEditor.getState();
    if (put([meterItem({ ...o, kind }, st.time, baseLength(st.data), uid())])) toast(`已加入「${meterName(kind)}」`, 'success');
  };
  const p = o.palette ? ph(o.palette) : null;
  return (
    <div className="mt-5" data-testid="meter-studio">
      <div className="text-xs font-extrabold text-ink-soft">進度條與倒數計時</div>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">進度條會隨影片慢慢走滿（短影音常放在最上方）；倒數類會一秒一秒往下數。</p>
      <div className="mt-2 grid grid-cols-4 gap-1.5" data-testid="meter-grid">
        {METER_KINDS.map((k) => (
          <button key={k.id} type="button" data-testid={`meter-${k.id}`} className="rounded-xl border border-line bg-[#2b2d33] pb-1 text-[10px] font-bold text-white/80 hover:border-brand" onClick={() => add(k.id)}>
            <Mini testid={`meter-mini-${k.id}`} draw={(ctx, w) => drawMeter(ctx, { ...DEFAULT_METERS[k.id], ...(p ? { color: p.color } : {}) }, 0.6, 3, k.id === 'progress' || k.id === 'segments' || k.id === 'thin' ? w / 6 : k.id === 'percent' ? w / 5 : 28, 0.5)} />
            {k.label}
          </button>
        ))}
      </div>
      <div className="mt-2 space-y-1.5 rounded-xl border border-line p-2.5 text-[11px]" data-testid="meter-settings">
        {palRow(o.palette, (id) => set({ palette: id }), 'meter-pal', true)}
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1">位置<select aria-label="進度條位置" data-testid="meter-pos" className={sel} value={o.pos} onChange={(e) => set({ pos: e.target.value as LivePos })}>{Object.entries(LIVE_POS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
          <span className="flex items-center gap-1"><span className="font-bold text-ink-soft">倒數</span>{COUNT_SECONDS.map((s) => <button key={s} type="button" className={chip(o.seconds === s)} data-testid={`meter-sec-${s}`} onClick={() => set({ seconds: s })}>{s} 秒</button>)}</span>
        </div>
      </div>
    </div>
  );
}

/** 專案裡的節拍特效、波形、進度條：提醒、跳過去、批次換色、補長、刪除 */
export function LiveList() {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const total = baseLength(data);
  const audioCount = useAudioCount();
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const list = useMemo(() => liveList(data.stickers), [data.stickers]);
  const beatN = data.stickers.filter(isBeatFx).length;
  const warnings = useMemo(() => liveWarnings(data.stickers, audioCount, total), [data.stickers, audioCount, total]);
  const ids = new Set([...picked].filter((id) => list.some((s) => s.id === id)));
  const apply = (fn: (d: StickerItem[]) => StickerItem[], msg: string) => {
    if (!ensureUnlocked('sticker')) return;
    useEditor.getState().commit((d) => ({ ...d, stickers: fn(d.stickers) }));
    toast(msg, 'success');
  };
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  if (!list.length && !beatN) return null;
  return (
    <div className="mt-5 rounded-xl border border-line p-2.5 text-[11px]" data-testid="live-list">
      <div className="flex items-center justify-between"><p className="font-extrabold text-ink-soft">專案裡的波形與進度條（{list.length}）{beatN > 0 && <span className="ml-1 font-normal text-ink-mute">另有節拍特效 {beatN} 個</span>}</p>{list.length > 0 && <button type="button" className="font-bold text-brand" data-testid="live-select-all" onClick={() => setPicked(new Set(list.map((s) => s.id)))}>全選</button>}</div>
      {warnings.length > 0 && <ul className="mt-1.5 space-y-0.5 rounded-lg bg-amber-50 p-2 text-amber-800" data-testid="live-warnings">{warnings.map((w) => <li key={w}>⚠ {w}</li>)}</ul>}
      {list.length > 0 && (
        <>
          <ul className="mt-1.5 max-h-40 space-y-1 overflow-y-auto">{list.map((s, i) => (
            <li key={s.id} className="flex items-center gap-1.5 rounded-lg bg-sunken px-2 py-1" data-testid={`live-row-${i}`}>
              <input type="checkbox" aria-label="勾選" className="accent-brand" data-testid={`live-check-${i}`} checked={ids.has(s.id)} onChange={() => toggle(s.id)} />
              <button type="button" className="min-w-0 flex-1 truncate text-left font-semibold" data-testid={`live-go-${i}`} onClick={() => { useEditor.getState().setTime(s.start); useEditor.getState().select({ type: 'sticker', id: s.id }); }}>{s.viz ? `♪ ${VIZ_STYLES.find((v) => v.id === s.viz!.style)?.label ?? '波形'}` : meterName(s.meter!.kind)}</button>
              <span className="shrink-0 tabular-nums text-ink-mute">{formatTime(s.start)}–{formatTime(s.end)}</span>
            </li>))}</ul>
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            <span className="text-ink-mute">換色：</span>
            {LIVE_PALETTES.map((p) => <button key={p.id} type="button" className="rounded bg-surface px-1.5 py-0.5 font-bold text-ink-soft hover:text-brand disabled:opacity-40" disabled={!ids.size} data-testid={`live-recolor-${p.id}`} onClick={() => { const r = recolorLive(data.stickers, ids, p.id); r.changed ? apply((d) => recolorLive(d, ids, p.id).stickers, `已替 ${r.changed} 個換色`) : toast('它們本來就是這個配色', 'info'); }}>{p.label}</button>)}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" disabled={!ids.size} data-testid="live-extend" onClick={() => { const r = extendMeters(data.stickers, ids, total); r.changed ? apply((d) => extendMeters(d, ids, total).stickers, `已讓 ${r.changed} 個進度條走到結尾`) : toast('勾選的裡面沒有需要補長的進度條', 'info'); }}>進度條走到結尾</Button>
            <button type="button" className="ml-auto flex items-center gap-1 font-bold text-coral disabled:opacity-40" disabled={!ids.size} data-testid="live-delete" onClick={() => { const r = removeLive(data.stickers, ids); apply((d) => removeLive(d, ids).stickers, `已刪除 ${r.removed} 個`); setPicked(new Set()); }}><Trash2 className="size-3" />刪除（{ids.size}）</button>
          </div>
        </>
      )}
    </div>
  );
}

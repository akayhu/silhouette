import { useState } from 'react';
import { DEFAULT_CLIP_FILTER, drawFilterOverlays, FILTER_PRESETS, filterCss, resolveFilter, type ClipFilter, type FilterId } from '../../lib/filters';
import { applyMatch, frameStats, matchPlan, planSegments, safeIntensity, segmentSamples, STRENGTH_LABEL, strengthIssues, type FrameStats, type Sample, type SegmentPlan } from '../../lib/filterKit';
import { sampleFrame } from '../../lib/colorSample';
import { formatTime, uid } from '../../lib/format';
import { layoutMain, totalDuration } from '../../lib/timeline';
import type { MediaItem, StickerItem } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { Slider } from '../Inspector';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';

const sel = 'h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 text-xs';
type SetFn = (patch: Partial<ClipFilter>, record?: boolean) => void;
const presetName = (id: string) => FILTER_PRESETS.find((p) => p.id === id)?.name ?? id;
const pixels = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;

/** 質感強度、第二層濾鏡、A/B 對比 */
export function LookLayers({ clipId, filter, set, checkpoint }: { clipId: string; filter: ClipFilter; set: SetFn; checkpoint: () => void }) {
  const [b, setB] = useState<FilterId>('none');
  const setLook = useEditor.getState().setLook;
  const on = (e: React.PointerEvent) => { if (b !== 'none') { (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); setLook({ tryLook: { id: clipId, filter: { ...filter, preset: b, intensity: 1, preset2: undefined, intensityEnv: undefined } } }); } };
  const off = () => setLook({ tryLook: null });
  const swap = () => { if (b === 'none') return; const a = filter.preset; set({ preset: b, intensity: 1 }); setB(a); setLook({ tryLook: null }); };
  return (
    <div className="mt-4 space-y-3 border-t border-line pt-4" data-testid="look-layers">
      {filter.preset !== 'none' && (
        <div>
          <Slider label="質感強度（顆粒、暗角、霧面）" value={filter.texture ?? 100} min={0} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ texture: v === 100 ? undefined : v }, false)} />
          <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">只調這三項跟著濾鏡的程度，顏色不變；上面的強度滑桿則是全部一起。</p>
        </div>
      )}
      <div>
        <div className="mb-1 text-xs font-extrabold text-ink-soft">疊第二層濾鏡</div>
        <select aria-label="第二層濾鏡" data-testid="preset2" className={`${sel} w-full flex-none`} value={filter.preset2 ?? 'none'} onChange={(e) => set(e.target.value === 'none' ? { preset2: undefined, intensity2: undefined } : { preset2: e.target.value as FilterId, intensity2: filter.intensity2 ?? 0.4 })}>
          <option value="none">不疊</option>
          {FILTER_PRESETS.filter((p) => p.id !== 'none' && p.id !== filter.preset).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {filter.preset2 && <div className="mt-2"><Slider label={`${presetName(filter.preset2)} 強度`} value={Math.round((filter.intensity2 ?? 0.5) * 100)} min={0} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ intensity2: v / 100 }, false)} /></div>}
        <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">在主濾鏡上再疊一層輕的，例如電影感加一點暖色。亮度、對比、飽和度相乘，其他相加。</p>
      </div>
      <div>
        <div className="mb-1 text-xs font-extrabold text-ink-soft">A/B 對比</div>
        <div className="flex gap-2">
          <select aria-label="B 濾鏡" data-testid="ab-b" className={sel} value={b} onChange={(e) => setB(e.target.value as FilterId)}>
            <option value="none">選一個濾鏡當 B</option>
            {FILTER_PRESETS.filter((p) => p.id !== 'none' && p.id !== filter.preset).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button type="button" data-testid="ab-hold" disabled={b === 'none'} className="shrink-0 touch-none select-none rounded-lg border-2 border-line px-3 text-xs font-bold text-ink-soft hover:border-brand/50 disabled:opacity-40" onPointerDown={on} onPointerUp={off} onPointerCancel={off} onPointerLeave={off} onContextMenu={(e) => e.preventDefault()}>按住看 B</button>
          <button type="button" data-testid="ab-swap" disabled={b === 'none'} className="shrink-0 rounded-lg border-2 border-line px-3 text-xs font-bold text-ink-soft hover:border-brand/50 disabled:opacity-40" onClick={swap}>選 B</button>
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">目前（A）是「{presetName(filter.preset)}」。按住看 B 的效果，放開回到 A；「選 B」就換成 B，原本的 A 變成新的 B，可以來回比。</p>
      </div>
    </div>
  );
}

/** 濾鏡過強檢查：拿片段中間一格，比較套濾鏡前後亮部爆掉、暗部死黑、顏色太濃 */
export function StrengthCheck({ clip, media, filter, set }: { clip: { in: number; out: number }; media: MediaItem; filter: ClipFilter; set: SetFn }) {
  const toast = useToast();
  const [res, setRes] = useState<{ issues: string[]; safe: number; byAdjust: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const src = await sampleFrame(media, clip.in + (clip.out - clip.in) / 2);
      const before = frameStats(pixels(src));
      const evalAt = (k: number): FrameStats => {
        const c = document.createElement('canvas');
        c.width = src.width; c.height = src.height;
        const g = c.getContext('2d', { willReadFrequently: true })!;
        const p = resolveFilter({ ...DEFAULT_CLIP_FILTER, ...filter, intensityEnv: undefined, intensity: k, intensity2: filter.preset2 ? (filter.intensity2 ?? 0.5) * k : undefined });
        g.filter = filterCss(p) || 'none';
        g.drawImage(src, 0, 0);
        g.filter = 'none';
        drawFilterOverlays(g, 0, 0, c.width, c.height, p);
        return frameStats(g.getImageData(0, 0, c.width, c.height).data);
      };
      const issues = strengthIssues(before, evalAt(filter.intensity));
      // 強度拉到 0 還是有問題，就是上面的亮度、曝光等微調造成的，降強度沒有用
      const byAdjust = issues.length > 0 && strengthIssues(before, evalAt(0)).length > 0;
      setRes({ issues: issues.map((i) => STRENGTH_LABEL[i]), safe: issues.length && !byAdjust ? safeIntensity(before, evalAt, filter.intensity) : filter.intensity, byAdjust });
    } catch (e) { toast((e as Error).message, 'error'); }
    setBusy(false);
  };
  return (
    <div className="mt-4 border-t border-line pt-4" data-testid="strength-check">
      <div className="text-xs font-extrabold text-ink-soft">濾鏡過強檢查</div>
      <Button variant="secondary" size="sm" className="mt-2 w-full" disabled={busy || (filter.preset === 'none' && !filter.preset2)} data-testid="strength-run" onClick={() => void run()}>{busy ? '檢查中…' : '檢查這個片段'}</Button>
      {res && (res.issues.length === 0
        ? <p className="mt-2 text-xs text-ink-mute" data-testid="strength-ok">這一格沒有發現問題。</p>
        : <div className="mt-2 text-xs" data-testid="strength-bad"><span className="font-bold text-amber-700">{res.issues.join('、')}</span>
          {res.byAdjust ? <p className="mt-1 text-ink-mute" data-testid="strength-adjust">就算把濾鏡強度降到 0 也一樣，是「調整」裡的亮度、曝光等微調造成的，請到「調整」降低。</p> : <Button size="sm" className="mt-2 w-full" data-testid="strength-fix" onClick={() => { set({ intensity: res.safe }); setRes(null); toast(`已把強度降到 ${Math.round(res.safe * 100)}%`, 'success'); }}>降到安全強度 {Math.round(res.safe * 100)}%</Button>}</div>)}
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">看片段中間那一格，只算預設濾鏡、強度與微調；曲線、色輪、調色檔、膚色保護不算。刻意拍成的暗調或高飽和可以不理會。</p>
    </div>
  );
}

/** 整支風格統一：以全部片段的亮度與冷暖中位數為目標，微調每段 */
export function MatchAll({ filter }: { filter: ClipFilter }) {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const [rows, setRows] = useState<{ id: string; label: string; brightness: number; temperature: number }[] | null>(null);
  const [withPreset, setWithPreset] = useState(true);
  const [busy, setBusy] = useState('');
  const locked = !!data.locks?.main;
  const run = async () => {
    const placed = layoutMain(data.clips);
    const stats: { id: string; label: string; luma: number; warmth: number }[] = [];
    let failed = 0;
    for (const [i, c] of placed.entries()) {
      setBusy(`取樣 ${i + 1}/${placed.length}`);
      const media = data.media.find((m) => m.id === c.mediaId);
      if (!media || media.kind === 'audio') continue;
      try {
        const s = frameStats(pixels(await sampleFrame(media, c.in + (c.out - c.in) / 2)));
        stats.push({ id: c.id, label: `片段 ${i + 1}：${media.name}`, luma: s.luma, warmth: s.warmth });
      } catch { failed++; }
    }
    setBusy('');
    const { plan } = matchPlan(stats);
    setRows(plan.map((p) => ({ ...p, label: stats.find((s) => s.id === p.id)!.label })));
    if (failed) toast(`有 ${failed} 個片段讀不到畫面，沒有算進去`, 'error');
  };
  const apply = () => {
    if (!rows || !ensureUnlocked('main')) return;
    const by = new Map(rows.map((r) => [r.id, r]));
    useEditor.getState().commit((d) => ({
      ...d,
      clips: d.clips.map((c) => {
        const r = by.get(c.id);
        if (!r) return c;
        const base = withPreset ? { ...DEFAULT_CLIP_FILTER, ...c.filter, preset: filter.preset, intensity: filter.intensity, preset2: filter.preset2, intensity2: filter.intensity2, texture: filter.texture } : { ...DEFAULT_CLIP_FILTER, ...c.filter };
        return { ...c, filter: { ...base, ...applyMatch(c.filter, r) } };
      }),
    }));
    toast(`已統一 ${rows.length} 個片段，可按復原取消`, 'success');
    setRows(null);
  };
  const changed = rows?.filter((r) => r.brightness || r.temperature) ?? [];
  return (
    <div className="mt-4 border-t border-line pt-4" data-testid="match-all">
      <div className="text-xs font-extrabold text-ink-soft">整支風格統一</div>
      <Button variant="secondary" size="sm" className="mt-2 w-full" disabled={!!busy || locked || data.clips.length < 2} data-testid="match-run" onClick={() => void run()}>{busy || '分析主軌所有片段'}</Button>
      {rows && (changed.length === 0
        ? <p className="mt-2 text-xs text-ink-mute" data-testid="match-none">各片段的亮度與冷暖已經很接近。</p>
        : <>
          <ul className="mt-2 space-y-1" data-testid="match-list">{changed.map((r) => <li key={r.id} className="flex justify-between gap-2 text-[11px]"><span className="min-w-0 truncate">{r.label}</span><span className="shrink-0 tabular-nums text-ink-mute">亮度 {r.brightness > 0 ? '+' : ''}{r.brightness}　色溫 {r.temperature > 0 ? '+' : ''}{r.temperature}</span></li>)}</ul>
          <label className="mt-2 flex items-center gap-1.5 text-[11px]"><input type="checkbox" className="accent-brand" checked={withPreset} onChange={(e) => setWithPreset(e.target.checked)} />同時把目前的濾鏡（{presetName(filter.preset)}）套到每個片段</label>
          <Button size="sm" className="mt-2 w-full" data-testid="match-apply" onClick={apply}>套用到 {rows.length} 個片段</Button></>)}
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">看每段中間那一格的原始畫面，往全部片段的中位數靠，把差額加在各片段原本的亮度與色溫微調上。只是粗略拉近，不是精準調色。</p>
    </div>
  );
}

/** 依畫面變化或字幕停頓，把所選片段分段，每段挑一個濾鏡加成濾鏡段落 */
export function AutoSegments({ clip, media }: { clip: { in: number; out: number; speed?: number; start?: number }; media: MediaItem }) {
  const toast = useToast();
  const [mode, setMode] = useState<'scene' | 'pause'>('scene');
  const [plan, setPlan] = useState<SegmentPlan[] | null>(null);
  const [skip, setSkip] = useState<Set<number>>(() => new Set());
  const [busy, setBusy] = useState('');
  const speed = clip.speed ?? 1;
  const from = clip.start ?? 0;
  const to = from + (clip.out - clip.in) / speed;
  const run = async () => {
    setBusy('取樣中…');
    try {
      const n = Math.max(2, Math.min(12, Math.floor((to - from) / 2)));
      const samples: Sample[] = [];
      for (let i = 0; i < n; i++) {
        setBusy(`取樣 ${i + 1}/${n}`);
        const src = clip.in + ((i + 0.5) / n) * (clip.out - clip.in);
        const s = frameStats(pixels(await sampleFrame(media, src)));
        samples.push({ t: from + (src - clip.in) / speed, luma: s.luma, warmth: s.warmth });
      }
      const caps = [...useEditor.getState().data.captions].filter((c) => !c.role).sort((a, b) => a.start - b.start);
      const pauses: number[] = [];
      for (let i = 0; i + 1 < caps.length; i++) if (caps[i + 1].start - caps[i].end >= 1) pauses.push((caps[i].end + caps[i + 1].start) / 2);
      const segs = segmentSamples(samples, from, to, { mode, pauses, minLen: 3, maxSegments: 8 });
      const out = planSegments(segs, FILTER_PRESETS);
      setPlan(out);
      setSkip(new Set());
      if (!out.length) toast('這個片段沒有明顯的畫面變化，不需要分段', 'info');
    } catch (e) { toast((e as Error).message, 'error'); }
    setBusy('');
  };
  const add = () => {
    if (!plan || !ensureUnlocked('sticker')) return;
    const picked = plan.filter((_, i) => !skip.has(i));
    const total = totalDuration(useEditor.getState().data);
    const items: StickerItem[] = picked.map((p) => ({ id: uid(), stickerId: 'fx:look', effect: { kind: 'look', preset: p.preset as FilterId, strength: 100, fadeIn: 0.5, fadeOut: 0.5 }, start: p.start, end: Math.min(total, p.end), x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, animation: 'none' }));
    if (!items.length) return;
    useEditor.getState().commit((d) => ({ ...d, stickers: [...d.stickers, ...items] }));
    toast(`已在貼紙軌加上 ${items.length} 段濾鏡，可再拖兩端調整範圍`, 'success');
    setPlan(null);
  };
  return (
    <div className="mt-4 border-t border-line pt-4" data-testid="auto-seg">
      <div className="text-xs font-extrabold text-ink-soft">自動分段換濾鏡</div>
      <div className="mt-2 flex gap-2">
        <select aria-label="分段依據" data-testid="seg-mode" className={sel} value={mode} onChange={(e) => setMode(e.target.value as 'scene' | 'pause')}><option value="scene">依畫面變化</option><option value="pause">依字幕停頓（1 秒以上）</option></select>
        <Button variant="secondary" size="sm" disabled={!!busy || media.kind !== 'video'} data-testid="seg-run" onClick={() => void run()}>{busy || '分析'}</Button>
      </div>
      {media.kind !== 'video' && <p className="mt-1 text-[11px] text-ink-mute">只有影片片段能分段。</p>}
      {plan && plan.length > 0 && <>
        <ul className="mt-2 space-y-1" data-testid="seg-list">{plan.map((p, i) => (
          <li key={i}><label className="flex items-center gap-2 text-[11px]"><input type="checkbox" checked={!skip.has(i)} onChange={(e) => setSkip((x) => { const n = new Set(x); e.target.checked ? n.delete(i) : n.add(i); return n; })} /><span className="min-w-0 flex-1 truncate">{p.name}<span className="text-ink-mute">　{p.reason}</span></span><span className="shrink-0 tabular-nums text-ink-mute">{formatTime(p.start)}–{formatTime(p.end)}</span></label></li>))}</ul>
        <Button size="sm" className="mt-2 w-full" data-testid="seg-add" disabled={skip.size >= plan.length} onClick={add}>加入 {plan.length - skip.size} 段濾鏡</Button></>}
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">取樣最多 12 個時間點，亮度或冷暖突然變化（或字幕停頓）就切一段，每段挑最合適的濾鏡，加成貼紙軌上的濾鏡段落（蓋過底下所有片段，之後可個別改）。</p>
    </div>
  );
}

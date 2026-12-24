import { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { beyondEnd, comboItems, DEFAULT_FX_OPTS, FX_COMBOS, FX_LENGTHS, fxItem, fxList, fxRanges, fxWarnings, makeMyFx, MY_FX_KEY, parseMyFx, removeFx, setFxStrength, softenFx, swapFx, trimFx, type FxCombo, type FxOpts, type FxScope } from '../../lib/fxKit';
import { SCREEN_EFFECTS, screenEffectName } from '../../lib/screenFx';
import { layoutMain, totalDuration } from '../../lib/timeline';
import { formatTime, uid } from '../../lib/format';
import type { ProjectData, ScreenEffectKind, StickerItem } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';
import { EffectPreview } from '../ShapeControls';

/** 影片本身的長度（不算貼紙與特效自己延伸出去的部分） */
const baseLength = (d: ProjectData) => totalDuration({ clips: d.clips, audio: d.audio, captions: d.captions, overlays: d.overlays });
const OPTS_KEY = 'silhouette.fxOpts';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 存不了就只在這次有效 */ } };
const sel = 'h-7 rounded-lg border border-line bg-surface px-1.5 text-[11px]';
const chip = (on: boolean) => `rounded-lg px-2 py-1 text-[11px] font-bold ${on ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`;
const SCOPES: { id: FxScope; label: string }[] = [{ id: 'here', label: '播放頭這裡' }, { id: 'whole', label: '整支影片' }, { id: 'selection', label: '選取的範圍' }, { id: 'captions', label: '每句字幕開頭' }, { id: 'cuts', label: '每個剪接點' }];
const readOpts = (): FxOpts => { try { return { ...DEFAULT_FX_OPTS, ...JSON.parse(read(OPTS_KEY) ?? '{}') }; } catch { return DEFAULT_FX_OPTS; } };

/** 畫面特效：加入前設定與預覽、組合、套用範圍、安全提醒、專案特效清單 */
export function FxStudio() {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const stickers = data.stickers;
  const total = baseLength(data);
  const [opts, setOpts] = useState<FxOpts>(readOpts);
  const [hover, setHover] = useState<ScreenEffectKind | null>(null);
  const [scope, setScope] = useState<FxScope>('here');
  const [mine, setMine] = useState<FxCombo[]>(() => parseMyFx(read(MY_FX_KEY)));
  const [pickKinds, setPickKinds] = useState<Set<ScreenEffectKind>>(() => new Set());
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [target, setTarget] = useState<ScreenEffectKind>('vignette');
  const [bulk, setBulk] = useState(50);
  const set = (p: Partial<FxOpts>) => { const n = { ...opts, ...p }; setOpts(n); write(OPTS_KEY, n); };
  const list = useMemo(() => fxList(stickers), [stickers]);
  const warnings = useMemo(() => fxWarnings(stickers, screenEffectName), [stickers]);
  const ids = new Set([...picked].filter((id) => list.some((s) => s.id === id)));

  const put = (items: StickerItem[]) => {
    if (!items.length || !ensureUnlocked('sticker')) return false;
    const { commit, select } = useEditor.getState();
    commit((d) => ({ ...d, stickers: [...d.stickers, ...items] }));
    select({ type: 'sticker', id: items[items.length - 1].id });
    return true;
  };
  const ranges = () => {
    const st = useEditor.getState();
    const cuts = [...new Set(layoutMain(st.data.clips).flatMap((c) => [c.start, c.end]))];
    return fxRanges(scope, { time: st.time, total: baseLength(st.data), selection: st.range, captionStarts: st.data.captions.map((c) => c.start), cuts }, opts.length);
  };
  const place = (make: (start: number, end: number) => StickerItem[], label: string) => {
    const rs = ranges();
    if (!rs.length) return toast(scope === 'selection' ? '先在時間軸拉出一段選取範圍' : '這個範圍裡放不下特效', 'info');
    const items = rs.flatMap((r) => make(r.start, r.end));
    if (put(items)) toast(`已加入「${label}」${rs.length > 1 ? `，共 ${rs.length} 處` : ''}`, 'success');
  };
  const fixLen = (s: number, e: number) => ({ ...opts, length: Math.round((e - s) * 1000) / 1000 });
  const add = (kind: ScreenEffectKind) => place((s, e) => [fxItem(kind, fixLen(s, e), s, uid())], screenEffectName(kind));
  const addCombo = (c: FxCombo) => place((s, e) => comboItems(c, fixLen(s, e), s, uid), c.name);
  const saveMine = (next: FxCombo[]) => { setMine(next); write(MY_FX_KEY, next); };
  const saveCombo = () => {
    const m = makeMyFx(name, [...pickKinds], opts.strength, uid());
    if (!m) return toast('至少勾選 2 種特效再存成組合', 'info');
    saveMine([m, ...mine].slice(0, 20)); setName(''); setPickKinds(new Set());
    toast(`已存成「${m.name}」`, 'success');
  };
  const apply = (fn: (d: StickerItem[]) => StickerItem[], msg: string) => {
    if (!ensureUnlocked('sticker')) return;
    useEditor.getState().commit((d) => ({ ...d, stickers: fn(d.stickers) }));
    toast(msg, 'success');
  };
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const late = list.filter((s) => beyondEnd(s, total)).length;

  return (
    <div className="mt-3 space-y-3" data-testid="fx-studio">
      <EffectPreview kind={hover} strength={opts.strength} />
      <div className="space-y-2 rounded-xl border border-line p-2.5 text-[11px]" data-testid="fx-settings">
        <p className="font-extrabold text-ink-soft">加入前的設定（預覽會用目前這一格畫面）</p>
        <label className="flex items-center gap-2">強度<input type="range" aria-label="特效強度" data-testid="fx-strength" min={10} max={100} value={opts.strength} onChange={(e) => set({ strength: Number(e.target.value) })} className="flex-1 accent-brand" /><span className="w-8 tabular-nums">{opts.strength}%</span></label>
        <div className="flex flex-wrap items-center gap-1"><span className="font-bold text-ink-soft">時長</span>{FX_LENGTHS.map((l) => <button key={l} type="button" className={chip(opts.length === l)} data-testid={`fx-len-${l}`} onClick={() => set({ length: l })}>{l} 秒</button>)}</div>
        <label className="flex items-center gap-2">淡入淡出<input type="range" aria-label="淡入淡出秒數" data-testid="fx-fade" min={0} max={20} value={Math.round(opts.fade * 10)} onChange={(e) => set({ fade: Number(e.target.value) / 10 })} className="flex-1 accent-brand" /><span className="w-10 tabular-nums">{opts.fade.toFixed(1)} 秒</span></label>
        <label className="flex items-center gap-1">放在<select aria-label="套用範圍" data-testid="fx-scope" className={sel} value={scope} onChange={(e) => setScope(e.target.value as FxScope)}>{SCOPES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <p className="text-ink-mute">時長只用在「播放頭、字幕開頭、剪接點」；整支影片與選取範圍會鋪滿整段。閃光類（閃光、頻閃、RGB 閃光、反相閃）不淡入淡出。</p>
      </div>

      <div className="grid grid-cols-2 gap-1.5" data-testid="fx-grid">
        {SCREEN_EFFECTS.map((e) => (
          <button key={e.id} data-testid={`fx-${e.id}`} className="rounded-xl border border-line py-2 text-[11px] font-bold text-ink-soft hover:border-brand/40 hover:text-brand" onClick={() => add(e.id)} onMouseEnter={() => setHover(e.id)} onFocus={() => setHover(e.id)} onMouseLeave={() => setHover(null)} onBlur={() => setHover(null)}>
            {e.label}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-line p-2.5 text-[11px]" data-testid="fx-combos">
        <p className="font-extrabold text-ink-soft">特效組合（一鍵放一組，用上面的強度與範圍）</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">{[...FX_COMBOS, ...mine].map((c) => (
          <button key={c.id} type="button" className="rounded-lg border border-line px-2 py-1 font-bold text-ink-soft hover:border-brand/40 hover:text-brand" data-testid={`fx-combo-${c.id}`} title={c.parts.map((p) => screenEffectName(p.kind)).join(' + ')} onClick={() => addCombo(c)}>{c.name}</button>))}</div>
        <p className="mt-2 font-bold text-ink-soft">做自己的組合：勾 2 種以上</p>
        <div className="mt-1 flex flex-wrap gap-1">{SCREEN_EFFECTS.map((e) => <label key={e.id} className={`flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 ${pickKinds.has(e.id) ? 'bg-brand/10 text-brand' : 'bg-sunken text-ink-soft'}`}><input type="checkbox" className="accent-brand" data-testid={`fx-pick-${e.id}`} checked={pickKinds.has(e.id)} onChange={() => setPickKinds((p) => { const n = new Set(p); n.has(e.id) ? n.delete(e.id) : n.add(e.id); return n; })} />{e.label}</label>)}</div>
        <div className="mt-1.5 flex gap-2">
          <input aria-label="組合名稱" data-testid="fx-combo-name" maxLength={12} placeholder="名稱" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
          <Button size="sm" variant="secondary" data-testid="fx-combo-save" onClick={saveCombo}>存成組合</Button>
        </div>
        {mine.length > 0 && <ul className="mt-1.5 space-y-1">{mine.map((m, i) => <li key={m.id} className="flex items-center gap-2 rounded-lg bg-sunken px-2 py-1" data-testid={`fx-mine-${i}`}><span className="min-w-0 flex-1 truncate"><b>{m.name}</b><span className="text-ink-mute">　{m.parts.map((p) => screenEffectName(p.kind)).join('＋')}</span></span><button type="button" aria-label={`刪除${m.name}`} className="text-ink-mute hover:text-coral" onClick={() => saveMine(mine.filter((x) => x.id !== m.id))}><Trash2 className="size-3" /></button></li>)}</ul>}
      </div>

      <div className="rounded-xl border border-line p-2.5 text-[11px]" data-testid="fx-list">
        <div className="flex items-center justify-between"><p className="font-extrabold text-ink-soft">專案裡的特效（{list.length}）</p>{list.length > 0 && <button type="button" className="font-bold text-brand" data-testid="fx-select-all" onClick={() => setPicked(new Set(list.map((s) => s.id)))}>全選</button>}</div>
        {warnings.length > 0 && <div className="mt-1.5 rounded-lg bg-amber-50 p-2 text-amber-800" data-testid="fx-warnings"><ul className="space-y-0.5">{warnings.map((w) => <li key={w}>⚠ {w}</li>)}</ul>
          {warnings.some((w) => w.includes('閃超過')) && <button type="button" className="mt-1 font-bold underline" data-testid="fx-soften" onClick={() => { const r = softenFx(stickers); apply((d) => softenFx(d).stickers, `已把 ${r.changed} 個特效的強度降到 35%`); }}>一鍵降低強度到 35%</button>}</div>}
        {late > 0 && <div className="mt-1.5 rounded-lg bg-amber-50 p-2 text-amber-800" data-testid="fx-late">⚠ {late} 個特效超出影片結尾（{formatTime(total)}）<button type="button" className="ml-2 font-bold underline" data-testid="fx-trim" onClick={() => { const r = trimFx(stickers, total); apply((d) => trimFx(d, total).stickers, `已裁短 ${r.trimmed} 個、刪除 ${r.removed} 個`); }}>裁到結尾</button></div>}
        {list.length === 0 ? <p className="mt-1 text-ink-mute" data-testid="fx-none">還沒有特效。</p> : (
          <>
            <ul className="mt-1.5 max-h-44 space-y-1 overflow-y-auto">{list.map((s, i) => (
              <li key={s.id} className="flex items-center gap-1.5 rounded-lg bg-sunken px-2 py-1" data-testid={`fx-row-${i}`}>
                <input type="checkbox" aria-label="勾選這個特效" className="accent-brand" data-testid={`fx-check-${i}`} checked={ids.has(s.id)} onChange={() => toggle(s.id)} />
                <button type="button" className="min-w-0 flex-1 truncate text-left font-semibold" data-testid={`fx-go-${i}`} onClick={() => { useEditor.getState().setTime(s.start); useEditor.getState().select({ type: 'sticker', id: s.id }); }}>{screenEffectName(s.effect!.kind)}</button>
                <span className="shrink-0 tabular-nums text-ink-mute">{s.effect!.strength}%　{formatTime(s.start)}</span>
              </li>))}</ul>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="text-ink-mute">勾選的強度</span>
              <input type="range" aria-label="批次強度" data-testid="fx-bulk" min={10} max={100} value={bulk} onChange={(e) => setBulk(Number(e.target.value))} className="w-24 accent-brand" /><span className="w-8 tabular-nums">{bulk}%</span>
              <Button size="sm" variant="secondary" disabled={!ids.size} data-testid="fx-bulk-apply" onClick={() => { const r = setFxStrength(stickers, ids, bulk); r.changed ? apply((d) => setFxStrength(d, ids, bulk).stickers, `已把 ${r.changed} 個特效調成 ${bulk}%`) : toast('勾選的已經是這個強度', 'info'); }}>套用</Button>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="text-ink-mute">換成</span>
              <select aria-label="換成哪種特效" data-testid="fx-target" className={sel} value={target} onChange={(e) => setTarget(e.target.value as ScreenEffectKind)}>{SCREEN_EFFECTS.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</select>
              <Button size="sm" variant="secondary" disabled={!ids.size} data-testid="fx-replace" onClick={() => { const r = swapFx(stickers, ids, target); r.changed ? apply((d) => swapFx(d, ids, target).stickers, `已換成「${screenEffectName(target)}」，共 ${r.changed} 個`) : toast('勾選的已經是這種', 'info'); }}>換特效</Button>
              <button type="button" className="ml-auto flex items-center gap-1 font-bold text-coral disabled:opacity-40" disabled={!ids.size} data-testid="fx-delete" onClick={() => { const r = removeFx(stickers, ids); apply((d) => removeFx(d, ids).stickers, `已刪除 ${r.removed} 個特效`); setPicked(new Set()); }}><Trash2 className="size-3" />刪除（{ids.size}）</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

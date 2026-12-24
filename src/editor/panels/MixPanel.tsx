import { useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Film, GripVertical, Loader2, Play, RefreshCw, Sparkles, UploadCloud, Undo2, X } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { placeMixPlan, type MixWhere } from '../../lib/mixEdit';
import { AUDIO_LABELS, buildPlan, ITEM_SPEEDS, MIX_STYLES, mixVariants, planSummary, setTune, settingsOfStyle, type ItemAudio, type MixSettings, type MixStyleId } from '../../lib/mixPlan';
import { addSaved, applySaved, removeSaved } from '../../lib/mixStyles';
import { analyzeMix, cancelMix, loadSavedStyles, reframeMixed, storeSavedStyles, useMix, useMixField } from './mixJob';
import { detectBeats } from '../../lib/beats';
import { decodeAudio } from '../../lib/media';
import { formatTime, uid } from '../../lib/format';
import type { MediaItem } from '../../lib/types';
import { clampRange } from '../../lib/mixPlan';
import { Button, ProBadge, useToast, useUpgrade } from '../../components/ui';
import { Slider } from '../Inspector';
import { importMediaFile } from './MediaPanel';
import { importOrReuse } from '../mediaImport';
import { useEditor } from '../store';
import { ensureUnlocked } from '../locks';
import { snapshotNow } from '../snapshot';

/**
 * 智能混剪：一次選多支素材，先分析每支（語音、畫面動態、品質、相似度），
 * 再依設定規劃順序和每支留哪幾段；規劃結果可以預覽、拖曳排序、逐支換挑法或排除，滿意再套用到時間軸。
 * 不是看得懂內容的 AI：挑的是「有人講話」和「畫面動得多」，品質判斷也只是看亮度、清晰度和晃動的數字。
 */
export function MixPanel() {
  const { user } = useAuth();
  const upgrade = useUpgrade();
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const isPro = user?.plan === 'pro';

  const videos = data.media.filter((m) => m.kind === 'video' || m.kind === 'image');
  const musics = data.media.filter((m) => m.kind === 'audio' && m.cat !== 'sfx' && m.cat !== 'voice');
  const [picked, setPicked] = useMixField('picked');
  const [styleId, setStyleId] = useMixField('styleId');
  const [settings, setSettings] = useMixField('settings');
  const [withCaptions, setWithCaptions] = useMixField('withCaptions');
  const [analyses] = useMixField('analyses');
  const [planning, setPlanning] = useMixField('planning');
  const [ms, setMs] = useMixField('ms');
  const [musicId, setMusicId] = useMixField('musicId');
  const [beat, setBeat] = useMixField('beat');
  const [where, setWhere] = useMixField('where');
  const [titleText, setTitleText] = useMixField('titleText');
  const [endText, setEndText] = useMixField('endText');
  const [muteBroll, setMuteBroll] = useMixField('muteBroll');
  const [reframe, setReframe] = useMixField('reframe');
  const running = useMix((s) => s.running);
  const [uploading, setUploading] = useState(0);
  const [saved, setSaved] = useState(loadSavedStyles);
  const [styleName, setStyleName] = useState('');
  const [preview, setPreview] = useState<{ list: { url: string; a: number; b: number }[]; key: string } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const set = (patch: Partial<MixSettings>) => {
    setSettings((s) => ({ ...s, ...patch, seed: patch.seed ?? 0 }));
    setStyleId('custom');
    setMs((m) => ({ ...m, alt: {} }));
  };
  const toggle = (id: string) => setPicked((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const addFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    setUploading(list.length);
    const added: string[] = [];
    for (const file of list) {
      try {
        const { media: m } = await importOrReuse(file, importMediaFile);
        if (m.kind === 'video' || m.kind === 'image') added.push(m.id);
      } catch (e) {
        toast((e as Error).message, 'error');
      } finally {
        setUploading((n) => Math.max(0, n - 1));
      }
    }
    if (added.length) setPicked((s) => [...new Set([...s, ...added])]);
  };

  const chooseStyle = (id: MixStyleId) => {
    setStyleId(id);
    setSettings((s) => (id === 'custom' ? s : { ...settingsOfStyle(id, s), targetSec: s.targetSec, beatSec: s.beatSec }));
    setMs((m) => ({ ...m, alt: {}, order: undefined }));
  };

  const chooseMusic = async (id: string) => {
    setMusicId(id);
    setBeat(null);
    setSettings((s) => ({ ...s, beatSec: null }));
    const m = musics.find((x) => x.id === id);
    if (!m) return;
    try {
      let b = m.beat ?? null;
      if (!b) {
        const buf = await decodeAudio(m.url);
        b = detectBeats(buf.getChannelData(0), buf.sampleRate);
      }
      if (!b) return toast('這首音樂偵測不到明顯的節拍，仍然會加進去，但不對拍', 'info');
      setBeat(b);
      const every = b.bpm > 140 ? 4 : 2;
      setSettings((s) => ({ ...s, beatSec: (60 / b!.bpm) * every }));
    } catch {
      toast('讀不到這首音樂', 'error');
    }
  };

  const analyze = () => {
    if (!isPro) return upgrade('智能混剪是專業版功能，一次把多支素材自動接成一支。');
    const medias = picked.map((id) => videos.find((m) => m.id === id)).filter((m): m is MediaItem => !!m);
    if (medias.length < 2) return toast('至少選 2 個影片或照片素材', 'info');
    if (!medias.some((m) => m.kind === 'video')) return toast('至少要有一支影片，只有照片請用「智能剪輯 → 照片快閃」', 'info');
    void analyzeMix(medias);
  };

  const sources = useMemo(() => picked.map((id) => analyses[id]).filter(Boolean), [picked, analyses]);
  const plan = useMemo(() => (planning ? buildPlan(sources, settings, ms) : null), [planning, sources, settings, ms]);
  const variants = useMemo(() => (planning ? mixVariants(sources, { ...settings, seed: 0 }, ms) : []), [planning, sources, settings, ms]);
  const mediaOf = (id: string) => data.media.find((m) => m.id === id);

  const move = (id: string, to: number) => {
    if (!plan) return;
    const ids = plan.items.map((i) => i.id);
    const from = ids.indexOf(id);
    if (from < 0 || to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    setMs((m) => ({ ...m, order: ids }));
  };

  const setManual = (id: string, duration: number, start: number, len: number) => {
    if (!Number.isFinite(start) || !Number.isFinite(len)) return;
    setMs((s) => ({ ...s, manual: { ...s.manual, [id]: clampRange([start, start + len], Math.max(duration, start + len)) } }));
  };

  const apply = async () => {
    if (!plan || !plan.items.length || !ensureUnlocked('main')) return;
    const segs = new Map(sources.filter((s) => s.segments?.length).map((s) => [s.id, s.segments!]));
    const m = musics.find((x) => x.id === musicId);
    void snapshotNow('智能混剪前');
    const at = useEditor.getState().time;
    const place = (d: typeof data) => placeMixPlan(d, plan, segs, (id) => d.media.find((x) => x.id === id), { withCaptions, style: d.captions[0]?.style, transition: settings.transition, music: m && beat ? { media: m, offset: beat.offset } : m ? { media: m, offset: 0 } : null, muteBroll, titleText: titleText.trim() || undefined, endText: where === 'playhead' ? undefined : endText.trim() || undefined, where, at });
    const before = useEditor.getState().data;
    let next = place(before);
    if (reframe) {
      const old = new Set(before.clips.map((c) => c.id));
      const fresh = await reframeMixed(next, new Set(next.clips.filter((c) => !old.has(c.id)).map((c) => c.id))).catch(() => null);
      if (fresh && useEditor.getState().data === before) next = fresh;
    }
    useEditor.getState().commit((d) => (d === before ? next : place(d)));
    const applied = useEditor.getState().data;
    const keep = { picked, ms };
    toast(`已接好 ${plan.items.length} 支素材，共約 ${Math.round(plan.total)} 秒${plan.dropped.length ? `，略過 ${plan.dropped.length} 支` : ''}`, 'success', {
      label: '復原',
      run: () => {
        // 之後又改過專案的話，復原會動到別的編輯，所以只在還是剛接好的狀態時才復原並還原計畫
        if (useEditor.getState().data !== applied) return toast('接好之後又改過專案，請用編輯器的復原', 'info');
        useEditor.getState().undo();
        setPicked(keep.picked);
        setMs(keep.ms);
        setPlanning(true);
        toast('已復原，混剪計畫還在，可以改設定再套用', 'success');
      },
    });
    setPicked([]);
    setPlanning(false);
    setMs({});
    setPreview(null);
  };

  const select = 'h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs outline-none focus:border-brand';
  const chip = (on: boolean) => `rounded-lg px-2.5 py-1 text-[11px] font-bold ${on ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`;

  return (
    <div className="p-4" data-testid="mix-panel">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-extrabold">智能混剪</h2>
        {!isPro && <ProBadge />}
      </div>
      <p className="mt-1 text-xs leading-relaxed text-ink-mute">一次選多支素材，先分析再規劃：排順序、每支挑幾段，看過計畫、調整滿意再套用。</p>

      <input ref={input} type="file" multiple accept="video/*,image/*" className="hidden" onChange={(e) => (e.target.files && void addFiles(e.target.files), (e.target.value = ''))} />
      <Button variant="secondary" className="mt-3 w-full" onClick={() => input.current?.click()} disabled={uploading > 0}>
        {uploading > 0 ? <Loader2 className="size-4 animate-spin" /> : <UploadCloud className="size-4" />}
        {uploading > 0 ? `上傳中 ${uploading} 支…` : '加入新的影片或照片素材'}
      </Button>

      {videos.length === 0 ? (
        <div className="mt-4 rounded-2xl border-2 border-dashed border-line p-6 text-center text-xs leading-relaxed text-ink-soft">還沒有影片或照片素材，<br />先加入幾支要混剪的素材。</div>
      ) : (
        <ul className="mt-4 space-y-1.5">
          {videos.map((m) => (
            <li key={m.id}>
              <button onClick={() => toggle(m.id)} aria-pressed={picked.includes(m.id)} data-testid={`mix-pick-${m.id}`} className={`flex w-full items-center gap-2.5 rounded-xl border p-2 text-left transition ${picked.includes(m.id) ? 'border-brand bg-brand-soft/50' : 'border-line hover:bg-sunken'}`}>
                <span className={`grid size-5 shrink-0 place-items-center rounded-md border-2 text-[10px] font-extrabold ${picked.includes(m.id) ? 'border-brand bg-brand text-white' : 'border-line'}`}>{picked.includes(m.id) ? picked.indexOf(m.id) + 1 : ''}</span>
                {m.thumb ? <img src={m.thumb} alt="" className="h-10 w-14 shrink-0 rounded-lg object-cover" /> : <Film className="size-5 shrink-0 text-ink-mute" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-bold">{m.name}</span>
                  {m.taken && <span className="block text-[10px] text-ink-mute">{new Date(m.taken).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-5 space-y-3" data-testid="mix-options">
        <div>
          <div className="mb-1.5 text-[11px] font-extrabold text-ink-soft">混剪風格</div>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(MIX_STYLES) as MixStyleId[]).map((k) => (
              <button key={k} type="button" aria-pressed={styleId === k} data-testid={`mix-style-${k}`} className={chip(styleId === k)} onClick={() => chooseStyle(k)}>{MIX_STYLES[k].label}</button>
            ))}
          </div>
          <p className="mt-1 text-[10px] text-ink-mute">{MIX_STYLES[styleId].hint}</p>
          {saved.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5" data-testid="mix-saved">
              {saved.map((x) => (
                <span key={x.id} className="inline-flex items-center overflow-hidden rounded-lg bg-brand-soft text-[11px] font-bold text-brand">
                  <button type="button" data-testid={`mix-saved-${x.name}`} className="px-2 py-1" onClick={() => { setStyleId('custom'); setSettings((s) => applySaved(s, x)); setMs((m) => ({ ...m, alt: {}, order: undefined })); }}>{x.name}</button>
                  <button type="button" aria-label={`刪除風格 ${x.name}`} data-testid={`mix-saved-del-${x.name}`} className="px-1.5 py-1 hover:bg-brand/20" onClick={() => { const next = removeSaved(saved, x.id); if (storeSavedStyles(next)) setSaved(next); }}><X className="size-3" /></button>
                </span>
              ))}
            </div>
          )}
          <div className="mt-2 flex gap-1.5">
            <input aria-label="風格名稱" data-testid="mix-style-name" maxLength={20} value={styleName} onChange={(e) => setStyleName(e.target.value)} placeholder="把目前設定存成我的風格" className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 text-xs" />
            <Button size="sm" variant="secondary" data-testid="mix-style-save" onClick={() => { const next = addSaved(saved, styleName, settings, uid()); if (storeSavedStyles(next)) (setSaved(next), setStyleName(''), toast(`已存成「${next[0].name}」`, 'success')); else toast('瀏覽器空間不足，沒有存成功', 'error'); }}>存風格</Button>
          </div>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-extrabold text-ink-soft" htmlFor="mix-order">排序</label>
          <select id="mix-order" data-testid="mix-order" className={select} value={settings.order} onChange={(e) => { set({ order: e.target.value as MixSettings['order'] }); setMs((m) => ({ ...m, order: undefined })); }}>
            <option value="selected">選取順序</option>
            <option value="time">拍攝時間</option>
            <option value="name">檔名</option>
          </select>
        </div>
        {picked.some((id) => videos.find((m) => m.id === id)?.kind === 'image') && <Slider label="每張照片顯示" step={0.5} value={settings.photoSec} min={1} max={8} format={(v) => `${v} 秒`} onChange={(v) => set({ photoSec: v })} />}
        <Slider label="每支最多保留" value={settings.perClip} min={2} max={15} format={(v) => `${v} 秒`} onChange={(v) => set({ perClip: v })} />
        <div className="flex items-center gap-2">
          <label className="text-[11px] font-extrabold text-ink-soft" htmlFor="mix-target">目標總長度</label>
          <input id="mix-target" data-testid="mix-target" type="number" min={5} max={600} placeholder="不限" className="h-8 w-20 rounded-lg border border-line bg-surface px-2 text-xs outline-none focus:border-brand" value={settings.targetSec ?? ''} onChange={(e) => { const v = Number(e.target.value); set({ targetSec: e.target.value && v >= 5 ? v : null }); }} />
          <span className="text-[10px] text-ink-mute">秒，依重要度分配</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-extrabold text-ink-soft">每支取幾段</span>
          {([1, 2, 3] as const).map((n) => (
            <button key={n} type="button" aria-pressed={settings.pieces === n} data-testid={`mix-pieces-${n}`} className={chip(settings.pieces === n)} onClick={() => set({ pieces: n })}>{n} 段</button>
          ))}
        </div>
        <div className="grid gap-1.5 text-xs font-semibold text-ink-soft">
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand" checked={settings.opening} onChange={(e) => set({ opening: e.target.checked })} data-testid="mix-opening" /> 最精彩的放開頭</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand" checked={settings.ending} onChange={(e) => set({ ending: e.target.checked })} data-testid="mix-ending" /> 最安靜的放結尾</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand" checked={settings.dateCards} onChange={(e) => set({ dateCards: e.target.checked })} data-testid="mix-datecards" /> 依拍攝日期加日期卡</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand" checked={settings.dedupe} onChange={(e) => set({ dedupe: e.target.checked })} data-testid="mix-dedupe" /> 太像的素材只留一支</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand" checked={settings.dropBad} onChange={(e) => set({ dropBad: e.target.checked })} data-testid="mix-dropbad" /> 避開太暗、模糊、很晃的素材</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand" checked={muteBroll} onChange={(e) => setMuteBroll(e.target.checked)} data-testid="mix-mute" /> 沒講話的段落靜音（只留配樂）</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand" checked={reframe} onChange={(e) => setReframe(e.target.checked)} data-testid="mix-reframe" /> 橫直式混在一起時依畫面重點構圖</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand" checked={withCaptions} onChange={(e) => setWithCaptions(e.target.checked)} /> 講話的段落自動帶字幕</label>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-extrabold text-ink-soft" htmlFor="mix-where">放在哪裡</label>
          <select id="mix-where" data-testid="mix-where" className={select} value={where} onChange={(e) => setWhere(e.target.value as MixWhere)}>
            <option value="end">接在主軌最後面</option>
            <option value="playhead">插在播放頭（後面的內容往後移）</option>
            <option value="replace">取代整條時間軸（可復原）</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[11px] font-extrabold text-ink-soft">開場標題
            <input data-testid="mix-title" maxLength={30} placeholder="不加" className="mt-1 h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs font-normal outline-none focus:border-brand" value={titleText} onChange={(e) => setTitleText(e.target.value)} />
          </label>
          <label className="text-[11px] font-extrabold text-ink-soft">結尾卡
            <input data-testid="mix-end" maxLength={30} disabled={where === 'playhead'} placeholder={where === 'playhead' ? '插在中間不加' : '不加'} className="mt-1 h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs font-normal outline-none focus:border-brand disabled:opacity-50" value={endText} onChange={(e) => setEndText(e.target.value)} />
          </label>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-extrabold text-ink-soft" htmlFor="mix-trans">轉場</label>
          <select id="mix-trans" className={select} value={settings.transition} onChange={(e) => set({ transition: e.target.value as MixSettings['transition'] })}>
            <option value="fade">淡入淡出</option>
            <option value="zoom">放大</option>
            <option value="flash">閃白</option>
            <option value="slideLeft">左滑</option>
            <option value="none">不加轉場</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-extrabold text-ink-soft" htmlFor="mix-music">配樂對拍</label>
          <select id="mix-music" data-testid="mix-music" className={select} value={musicId} onChange={(e) => void chooseMusic(e.target.value)}>
            <option value="">不加配樂</option>
            {musics.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <p className="mt-1 text-[10px] text-ink-mute">{musicId ? (beat ? `約 ${Math.round(beat.bpm)} BPM，每支長度對齊 ${settings.beatSec?.toFixed(2)} 秒（${beat.bpm > 140 ? 4 : 2} 拍）的整數倍，第一拍對齊開頭` : '偵測節拍中，或這首沒有明顯節拍') : musics.length ? '選一首音樂，每支的長度會對齊節拍' : '先在「音樂」加入一首配樂'}</p>
        </div>
      </div>

      {running ? (
        <div className="mt-5 rounded-2xl bg-sunken/70 p-3 text-xs" data-testid="mix-running">
          <div className="flex items-center gap-2 font-bold"><Loader2 className="size-4 shrink-0 animate-spin text-brand" />第 {running.i + 1}／{running.total} 支：{running.name}</div>
          <div className="mt-1 flex items-center justify-between gap-2 text-ink-mute"><span>{running.stage}</span><button type="button" data-testid="mix-cancel" className="shrink-0 font-bold text-brand" onClick={cancelMix}>取消</button></div>
        </div>
      ) : (
        <Button className="mt-5 w-full" onClick={analyze} disabled={picked.length < 2} data-testid="mix-analyze">
          <Sparkles className="size-4" /> {planning ? '更新素材並重新規劃' : '分析並規劃'}（已選 {picked.length} 支）
        </Button>
      )}

      {plan && !running && (
        <div className="mt-5 space-y-3 rounded-2xl border border-line p-3" data-testid="mix-plan">
          <div className="flex items-baseline justify-between">
            <h3 className="text-xs font-extrabold">混剪計畫</h3>
            <span className="text-[11px] tabular-nums text-ink-soft" data-testid="mix-total">{plan.items.length} 支・約 {formatTime(plan.total)}</span>
          </div>
          {(() => {
            const sum = planSummary(plan, settings);
            return (
              <div className="rounded-lg bg-sunken p-2 text-[11px] text-ink-soft" data-testid="mix-summary">
                <div>{plan.items.length} 支、{sum.transitions} 個轉場、略過 {sum.dropped} 支、全長約 {Math.round(sum.total)} 秒</div>
                {sum.warnings.map((w) => <div key={w} className="mt-0.5 text-amber-700" data-testid="mix-warning">⚠ {w}</div>)}
              </div>
            );
          })()}
          <div className="grid grid-cols-3 gap-1.5">
            {variants.map((v, i) => (
              <button key={v.label} type="button" data-testid={`mix-variant-${i}`} aria-pressed={settings.seed === i} onClick={() => { setSettings((s) => ({ ...s, seed: i })); setMs((m) => ({ ...m, alt: {} })); }} className={`rounded-xl border-2 px-2 py-1.5 text-left ${settings.seed === i ? 'border-brand bg-brand-soft/50' : 'border-line hover:border-brand/40'}`}>
                <span className="block text-[11px] font-extrabold">{v.label}</span>
                <span className="block text-[10px] tabular-nums text-ink-soft">{formatTime(v.plan.total)}</span>
              </button>
            ))}
          </div>

          {preview && (
            <div className="relative">
              <PlaylistPlayer key={preview.key} list={preview.list} />
              <button type="button" aria-label="關閉預覽" onClick={() => setPreview(null)} className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white"><X className="size-3" /></button>
            </div>
          )}

          <button type="button" data-testid="mix-preview-all" onClick={() => { const list = plan.items.flatMap((it) => { const m = mediaOf(it.id); return m && m.kind === 'video' ? it.ranges.map(([a, b]) => ({ url: m.proxy ?? m.url, a, b })) : []; }); if (list.length) setPreview({ list, key: `all-${Date.now()}` }); }} className="inline-flex items-center gap-1 rounded-lg bg-sunken px-2.5 py-1.5 text-[11px] font-bold text-ink-soft hover:text-ink"><Play className="size-3" /> 預覽整支混剪（照片略過）</button>
          <ol className="space-y-1.5" data-testid="mix-items">
            {plan.items.map((it, idx) => {
              const m = mediaOf(it.id);
              return (
                <li
                  key={it.id}
                  draggable
                  onDragStart={() => setDragId(it.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => { if (dragId) move(dragId, idx); setDragId(null); }}
                  data-testid={`mix-item-${idx}`}
                  className="rounded-xl border border-line bg-surface p-2"
                >
                  <div className="flex items-center gap-1.5">
                    <GripVertical className="size-3.5 shrink-0 cursor-grab text-ink-mute" aria-hidden />
                    <span className="w-4 text-[10px] font-extrabold text-ink-mute">{idx + 1}</span>
                    {m?.thumb && <img src={m.thumb} alt="" className="h-8 w-11 shrink-0 rounded object-cover" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] font-bold">{it.name}</span>
                      <span className="block text-[10px] tabular-nums text-ink-mute">{it.ranges.map(([a, b]) => `${formatTime(a)}–${formatTime(b)}`).join('、')}・{it.seconds.toFixed(1)} 秒・{it.photo ? '照片' : it.mode === 'speech' ? '講話' : it.mode === 'motion' ? '動態' : '整支'}{it.manual ? '・手動' : ''}</span>
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] text-ink-mute" data-testid={`mix-reason-${idx}`}>為什麼：{it.reason}</p>
                  {(it.label || it.flags.length > 0) && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {it.label && <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] font-bold text-brand">{it.label}</span>}
                      {it.flags.map((f) => <span key={f} className="rounded bg-coral/15 px-1.5 py-0.5 text-[10px] font-bold text-coral">{f}</span>)}
                    </div>
                  )}
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-ink-soft" data-testid={`mix-tune-${idx}`}>
                    {idx > 0 && (
                      <label className="flex items-center gap-1">轉場
                        <select data-testid={`mix-tr-${idx}`} value={it.tune?.transition ?? ''} onChange={(e) => setMs((s) => setTune(s, it.id, { transition: (e.target.value || null) as never }))} className="rounded border border-line bg-surface px-1 py-0.5">
                          <option value="">跟隨整體</option><option value="fade">淡化</option><option value="flash">閃白</option><option value="zoom">縮放</option><option value="slideLeft">推移</option><option value="none">不加</option>
                        </select>
                      </label>
                    )}
                    {!it.photo && (
                      <label className="flex items-center gap-1">速度
                        <select data-testid={`mix-speed-${idx}`} value={it.tune?.speed ?? 1} onChange={(e) => setMs((s) => setTune(s, it.id, { speed: Number(e.target.value) }))} className="rounded border border-line bg-surface px-1 py-0.5">
                          {ITEM_SPEEDS.map((v) => <option key={v} value={v}>{v} 倍</option>)}
                        </select>
                      </label>
                    )}
                    {!it.photo && (
                      <label className="flex items-center gap-1">聲音
                        <select data-testid={`mix-audio-${idx}`} value={it.tune?.audio ?? ''} onChange={(e) => setMs((s) => setTune(s, it.id, { audio: (e.target.value || null) as ItemAudio | null }))} className="rounded border border-line bg-surface px-1 py-0.5">
                          <option value="">跟隨整體</option>
                          {(Object.keys(AUDIO_LABELS) as ItemAudio[]).map((k) => <option key={k} value={k}>{AUDIO_LABELS[k]}</option>)}
                        </select>
                      </label>
                    )}
                  </div>
                  <details className="mt-1" data-testid={`mix-trim-${idx}`}>
                    <summary className="cursor-pointer text-[10px] font-bold text-ink-mute">微調{it.photo ? '長度' : '起點與長度'}</summary>
                    <div className="mt-1 flex items-center gap-2 text-[10px] text-ink-soft">
                      {!it.photo && (
                        <label>起點 <input type="number" step={0.1} min={0} max={Math.max(0, it.duration - 0.5)} data-testid={`mix-start-${idx}`} defaultValue={+it.ranges[0][0].toFixed(1)} key={`s${it.id}${it.ranges[0][0]}`} onBlur={(e) => setManual(it.id, it.duration, Number(e.target.value), it.ranges[0][1] - it.ranges[0][0])} className="h-7 w-16 rounded border border-line bg-surface px-1 text-xs" /> 秒</label>
                      )}
                      <label>長度 <input type="number" step={0.1} min={0.5} max={it.photo ? 30 : it.duration} data-testid={`mix-len-${idx}`} defaultValue={+it.seconds.toFixed(1)} key={`l${it.id}${it.seconds}`} onBlur={(e) => setManual(it.id, it.duration, it.photo ? 0 : it.ranges[0][0], Number(e.target.value))} className="h-7 w-16 rounded border border-line bg-surface px-1 text-xs" /> 秒</label>
                      {it.manual && <button type="button" className="font-bold text-brand" onClick={() => setMs((s) => { const { [it.id]: _x, ...rest } = s.manual ?? {}; return { ...s, manual: rest }; })}>還原</button>}
                    </div>
                  </details>
                  <div className="mt-1.5 flex items-center gap-1">
                    <button type="button" aria-label="上移" disabled={idx === 0} onClick={() => move(it.id, idx - 1)} data-testid={`mix-up-${idx}`} className="rounded p-1 text-ink-soft hover:bg-sunken disabled:opacity-30"><ArrowUp className="size-3.5" /></button>
                    <button type="button" aria-label="下移" disabled={idx === plan.items.length - 1} onClick={() => move(it.id, idx + 1)} className="rounded p-1 text-ink-soft hover:bg-sunken disabled:opacity-30"><ArrowDown className="size-3.5" /></button>
                    <button type="button" disabled={!m || m.kind !== 'video'} onClick={() => m && setPreview({ list: it.ranges.map(([a, b]) => ({ url: m.proxy ?? m.url, a, b })), key: `${it.id}-${it.alt}-${it.ranges[0][0]}` })} className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-bold text-ink-soft hover:bg-sunken"><Play className="size-3" /> 預覽</button>
                    <button type="button" disabled={it.altCount < 2} data-testid={`mix-alt-${idx}`} onClick={() => setMs((s) => ({ ...s, alt: { ...s.alt, [it.id]: (s.alt?.[it.id] ?? 0) + 1 } }))} className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-bold text-ink-soft hover:bg-sunken disabled:opacity-30"><RefreshCw className="size-3" /> 換一段 {it.altCount > 1 ? `${it.alt + 1}/${it.altCount}` : ''}</button>
                    <button type="button" data-testid={`mix-exclude-${idx}`} onClick={() => setMs((s) => ({ ...s, excluded: [...(s.excluded ?? []), it.id] }))} className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-bold text-ink-mute hover:text-coral"><X className="size-3" /> 排除</button>
                  </div>
                </li>
              );
            })}
          </ol>

          {(plan.dropped.length > 0 || (ms.excluded?.length ?? 0) > 0) && (
            <div data-testid="mix-dropped">
              <div className="mb-1 text-[11px] font-extrabold text-ink-soft">沒有用到</div>
              <ul className="space-y-1">
                {plan.dropped.map((d) => (
                  <li key={d.id} className="flex items-center gap-1.5 text-[11px] text-ink-soft">
                    <span className="min-w-0 flex-1 truncate">{d.name}　<span className="text-ink-mute">{d.reason === 'dup' ? `跟「${d.of}」太像` : '畫質不佳'}</span></span>
                    <button type="button" onClick={() => setMs((s) => ({ ...s, forced: [...(s.forced ?? []), d.id] }))} className="inline-flex items-center gap-1 font-bold text-brand"><Undo2 className="size-3" /> 加回來</button>
                  </li>
                ))}
                {(ms.excluded ?? []).map((id) => (
                  <li key={id} className="flex items-center gap-1.5 text-[11px] text-ink-soft">
                    <span className="min-w-0 flex-1 truncate">{analyses[id]?.name}　<span className="text-ink-mute">你排除的</span></span>
                    <button type="button" onClick={() => setMs((s) => ({ ...s, excluded: (s.excluded ?? []).filter((x) => x !== id) }))} className="inline-flex items-center gap-1 font-bold text-brand"><Undo2 className="size-3" /> 加回來</button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <Button className="w-full" onClick={() => void apply()} disabled={!plan.items.length} data-testid="mix-apply">
            <Check className="size-4" /> 套用到時間軸
          </Button>
        </div>
      )}

      <p className="mt-4 text-[11px] leading-relaxed text-ink-mute">這是語音辨識＋畫面數字分析，不是看得懂內容的 AI。「太暗、模糊、很晃」和「太像」都是用亮度、清晰度、晃動量和縮圖比對估的，可能誤判，可以在「沒有用到」裡加回來。</p>
    </div>
  );
}

/** 依序播放幾段（可能來自不同素材）：每段播到結束時間就換下一段 */
function PlaylistPlayer({ list }: { list: { url: string; a: number; b: number }[] }) {
  const [i, setI] = useState(0);
  const seg = list[i];
  const next = (v: HTMLVideoElement) => (i < list.length - 1 ? setI(i + 1) : v.pause());
  return (
    <div>
      <video
        key={i}
        src={seg.url}
        controls
        muted
        playsInline
        className="w-full rounded-xl bg-black"
        data-testid="mix-preview"
        onLoadedMetadata={(e) => { e.currentTarget.currentTime = seg.a; void e.currentTarget.play().catch(() => {}); }}
        onTimeUpdate={(e) => { if (e.currentTarget.currentTime >= seg.b) next(e.currentTarget); }}
        onEnded={(e) => next(e.currentTarget)}
      />
      {list.length > 1 && <div className="mt-1 text-center text-[10px] text-ink-mute" data-testid="mix-preview-pos">第 {i + 1}／{list.length} 段</div>}
    </div>
  );
}

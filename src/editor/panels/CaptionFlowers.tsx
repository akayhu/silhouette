import { useEffect, useMemo, useState } from 'react';
import { Star, Trash2 } from 'lucide-react';
import { FLOWER_STYLES } from '../../lib/flowerStyles';
import { applyFlowerStyle, categoryLabel, categoryOf, convertToFlower, convertToPlain, FAV_KEY, FLOWER_CATEGORIES, flowerList, parseFavs, placeFlower, removeFlowers, searchFlowers, toggleFav, withPos, type FlowerCategory, type FlowerPos, fitSize } from '../../lib/flowerKit';
import { aspectSize, layoutMain, newCaption } from '../../lib/timeline';
import { frameAt } from '../../lib/faceReframe';
import type { CaptionStyle } from '../../lib/types';
import { StyleFrame, type FrameBg } from '../../components/StyleFrame';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { snapshotNow } from '../snapshot';
import { useEditor } from '../store';
import { formatTime } from '../../lib/format';

const chip = (on: boolean) => `rounded-lg px-2.5 py-1 text-[11px] font-bold ${on ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`;
const readFavs = () => { try { return parseFavs(localStorage.getItem(FAV_KEY)); } catch { return []; } };

/** 花字：真實預覽、分類與收藏、套用時縮字並轉成花字、新增前設定、花字清單管理 */
export function CaptionFlowers({ seek, locked }: { seek: (t: number) => void; locked: boolean }) {
  const toast = useToast();
  const captions = useEditor((s) => s.data.captions);
  const aspect = useEditor((s) => s.data.aspect);
  const selected = useEditor((s) => s.selected);
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<FlowerCategory | 'fav' | 'all'>('all');
  const [favs, setFavs] = useState<string[]>(readFavs);
  const [text, setText] = useState('');
  const [length, setLength] = useState(2);
  const [pos, setPos] = useState<FlowerPos>('style');
  const [asFlower, setAsFlower] = useState(true);
  const [bg, setBg] = useState<FrameBg>('dark');
  const [image, setImage] = useState<string | null>(null);
  const [allMode, setAllMode] = useState(false);

  const picked = useMemo(() => new Set(selected.filter((s) => s.type === 'caption' && captions.some((c) => c.id === s.id && c.role !== 'card')).map((s) => s.id)), [selected, captions]);
  const flowers = useMemo(() => flowerList(captions), [captions]);
  const one = picked.size ? captions.find((c) => picked.has(c.id)) : undefined;
  const sample = (text.trim() || one?.text || captions.find((c) => !c.role && c.text.trim())?.text || '重點來了').replace(/\s+/g, ' ').slice(0, 10);
  const { width, height } = aspectSize(aspect, 1080);
  const ratio = `${width} / ${height}`;
  const shown = useMemo(() => searchFlowers(FLOWER_STYLES, { query, cat, favs }), [query, cat, favs]);
  const pickedFlowers = [...picked].filter((id) => flowers.some((f) => f.id === id));

  useEffect(() => {
    if (bg !== 'image' || image) return;
    let live = true;
    void (async () => {
      try {
        const st = useEditor.getState();
        const clip = layoutMain(st.data.clips)[0];
        const media = clip && st.data.media.find((m) => m.id === clip.mediaId);
        if (!clip || !media || media.kind !== 'video') return;
        const v = await frameAt(media, clip.in);
        const c = document.createElement('canvas');
        c.width = 240; c.height = Math.round((240 * (v.videoHeight || 9)) / (v.videoWidth || 16));
        c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
        if (live) setImage(c.toDataURL('image/jpeg', 0.7));
      } catch { /* 抓不到畫面就維持漸層 */ }
    })();
    return () => { live = false; };
  }, [bg, image]);

  const saveFavs = (list: string[]) => { setFavs(list); try { localStorage.setItem(FAV_KEY, JSON.stringify(list)); } catch { /* 存不了就算了 */ } };
  const commit = (label: string, next: typeof captions, msg: string) => {
    void snapshotNow(`${label}前`);
    useEditor.getState().commit((d) => ({ ...d, captions: next }));
    toast(msg, 'success');
  };
  const choose = (style: CaptionStyle, name: string) => {
    if (!ensureUnlocked('caption')) return;
    const st = withPos(style, pos);
    const base = useEditor.getState().data.captions;
    if (allMode) {
      const ids = new Set(flowerList(base).map((c) => c.id));
      const r = applyFlowerStyle(base, ids, st, aspect, true);
      return r.changed ? commit('全部換花字', r.captions, `已把全部 ${r.changed} 個花字換成「${name}」`) : toast('專案裡還沒有花字', 'info');
    }
    if (picked.size) {
      const r = applyFlowerStyle(base, picked, st, aspect, asFlower);
      return commit('套用花字', r.captions, `已把「${name}」套到 ${r.changed} 句${r.converted ? `，其中 ${r.converted} 句轉成花字` : ''}，可以按 ⌘Z 復原`);
    }
    const state = useEditor.getState();
    const spot = placeFlower(base, state.time, length);
    const label = text.trim() || '重點文字';
    const cap = newCaption(spot.start, spot.end, label, { ...st, size: fitSize(st.size, label, aspect) });
    state.commit((d) => ({ ...d, captions: [...d.captions, { ...cap, role: 'flower' as const }] }));
    state.select({ type: 'caption', id: cap.id });
    toast(spot.moved ? `播放頭那裡已有花字，新花字接在後面（${spot.start.toFixed(1)} 秒）` : `已新增花字「${name}」`, 'success');
  };
  const toFlower = () => {
    if (!ensureUnlocked('caption')) return;
    const r = convertToFlower(useEditor.getState().data.captions, picked, aspect);
    r.changed ? commit('轉成花字', r.captions, `已把 ${r.changed} 句轉成花字（保留原樣式、字太長會縮小）`) : toast('選取的句子已經是花字，或沒有選取', 'info');
  };
  const toPlain = () => {
    if (!ensureUnlocked('caption')) return;
    const r = convertToPlain(useEditor.getState().data.captions, picked);
    r.changed ? commit('轉回字幕', r.captions, `已把 ${r.changed} 個花字轉回一般字幕`) : toast('選取的句子裡沒有花字', 'info');
  };
  const del = () => {
    if (!ensureUnlocked('caption')) return;
    const r = removeFlowers(useEditor.getState().data.captions, new Set(pickedFlowers));
    r.removed ? commit('刪除花字', r.captions, `已刪除 ${r.removed} 個花字`) : toast('先勾選要刪的花字', 'info');
  };
  const toggle = (id: string) => {
    const cur = useEditor.getState().selected;
    const has = cur.some((s) => s.type === 'caption' && s.id === id);
    useEditor.getState().setSelected(has ? cur.filter((s) => !(s.type === 'caption' && s.id === id)) : [...cur, { type: 'caption' as const, id }]);
  };

  const hint = allMode ? `點一款會把專案裡全部 ${flowers.length} 個花字換成那一款。`
    : picked.size ? `點一款會套到選取的 ${picked.size} 句${asFlower ? '（一般字幕會轉成花字）' : '（只換樣式、角色不變）'}，字太長會自動縮小。`
    : `點一款會在播放頭新增一個花字${text.trim() ? `「${text.trim().slice(0, 8)}」` : ''}。`;

  return (
    <div className="space-y-3" data-testid="caption-flowers">
      <div>
        <h2 className="text-sm font-extrabold">花字庫（{FLOWER_STYLES.length} 款）</h2>
        <p className="mt-1 text-[11px] text-ink-soft" data-testid="flower-hint">{hint}重用智能剪輯模板裡的花字樣式，不是真的能聽懂內容的 AI。</p>
      </div>

      <div className="space-y-2 rounded-xl bg-sunken p-2.5 text-[11px]" data-testid="flower-controls">
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label="花字文字" data-testid="flower-text" placeholder="花字文字（新增時用，預覽也會用）" className="min-w-0 flex-1 rounded border border-line bg-surface px-2 py-1 text-xs" value={text} onChange={(e) => setText(e.target.value)} />
          <select aria-label="長度" data-testid="flower-length" className="rounded border border-line bg-surface px-1.5 py-1" value={length} onChange={(e) => setLength(Number(e.target.value))}>
            {[1.5, 2, 3].map((v) => <option key={v} value={v}>{v} 秒</option>)}
          </select>
          <select aria-label="位置" data-testid="flower-pos" className="rounded border border-line bg-surface px-1.5 py-1" value={pos} onChange={(e) => setPos(e.target.value as FlowerPos)}>
            <option value="style">位置：樣式預設</option><option value="top">位置：上</option><option value="middle">位置：中</option><option value="bottom">位置：下</option>
          </select>
          <select aria-label="預覽底圖" data-testid="flower-bg" className="rounded border border-line bg-surface px-1.5 py-1" value={bg} onChange={(e) => setBg(e.target.value as FrameBg)}>
            <option value="dark">底：深色</option><option value="light">底：淺色</option><option value="image">底：影片畫面</option>
          </select>
        </div>
        <label className="flex items-center gap-1.5 font-semibold text-ink-soft"><input type="checkbox" className="accent-brand" data-testid="flower-as" checked={asFlower} onChange={(e) => setAsFlower(e.target.checked)} />套到一般字幕時同時轉成花字</label>
        <label className="flex items-center gap-1.5 font-semibold text-ink-soft"><input type="checkbox" className="accent-brand" data-testid="flower-all" checked={allMode} onChange={(e) => setAllMode(e.target.checked)} />改成：把全部花字換成我點的那一款</label>
        {picked.size > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={locked} data-testid="flower-convert" onClick={toFlower}>選取的轉成花字</Button>
            <Button size="sm" variant="ghost" disabled={locked} data-testid="flower-unconvert" onClick={toPlain}>花字轉回一般字幕</Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5" data-testid="flower-cats">
        <button type="button" className={chip(cat === 'all')} data-testid="flower-cat-all" onClick={() => setCat('all')}>全部</button>
        <button type="button" className={chip(cat === 'fav')} data-testid="flower-cat-fav" onClick={() => setCat('fav')}>★ 收藏（{favs.length}）</button>
        {FLOWER_CATEGORIES.map((c) => <button key={c.id} type="button" className={chip(cat === c.id)} data-testid={`flower-cat-${c.id}`} onClick={() => setCat(c.id)}>{c.label}</button>)}
      </div>
      <input aria-label="搜尋花字樣式" data-testid="flower-search" placeholder="搜尋花字（名稱、分類、關鍵字：霓虹、復古、可愛）" className="w-full min-w-0 rounded-lg border border-line bg-surface px-2 py-1.5 text-xs outline-none focus:border-brand" value={query} onChange={(e) => setQuery(e.target.value)} />

      {shown.length === 0 ? <p className="py-4 text-center text-ink-mute" data-testid="flower-empty">{cat === 'fav' ? '還沒有收藏，點樣式右上的星號。' : '找不到符合的花字樣式'}</p> : (
        <div className="grid grid-cols-3 gap-2" data-testid="flower-grid">
          {shown.map((f) => (
            <div key={f.id} className="rounded-xl border border-line p-1" data-testid={`flower-card-${f.id}`}>
              <button type="button" disabled={locked} className="block w-full disabled:opacity-40" data-testid={`flower-pick-${f.id}`} onClick={() => choose(f.style, f.name)}>
                <StyleFrame style={withPos(f.style, pos)} text={sample} ratio={ratio} bg={bg} image={image} hoverAnim />
              </button>
              <div className="mt-0.5 flex items-center justify-between gap-1 px-0.5">
                <span className="min-w-0 truncate text-[10px] font-semibold text-ink-soft" title={`${f.name}・${categoryLabel(categoryOf(f.id))}`}>{f.name}</span>
                <button type="button" aria-label={favs.includes(f.id) ? `取消收藏${f.name}` : `收藏${f.name}`} aria-pressed={favs.includes(f.id)} data-testid={`flower-fav-${f.id}`} className={favs.includes(f.id) ? 'text-amber-500' : 'text-ink-mute hover:text-amber-500'} onClick={() => saveFavs(toggleFav(favs, f.id))}><Star className="size-3" fill={favs.includes(f.id) ? 'currentColor' : 'none'} /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-xl border border-line p-2.5 text-[11px]" data-testid="flower-manage">
        <div className="flex items-center justify-between">
          <p className="font-extrabold">專案裡的花字（{flowers.length}）</p>
          {flowers.length > 0 && (
            <span className="flex items-center gap-2">
              <button type="button" className="font-bold text-brand" data-testid="flower-select-all" onClick={() => useEditor.getState().setSelected(flowers.map((f) => ({ type: 'caption' as const, id: f.id })))}>全選</button>
              <button type="button" className="flex items-center gap-1 font-bold text-coral disabled:opacity-40" disabled={locked || !pickedFlowers.length} data-testid="flower-delete" onClick={del}><Trash2 className="size-3" />刪除勾選（{pickedFlowers.length}）</button>
            </span>
          )}
        </div>
        {flowers.length === 0 ? <p className="mt-1 text-ink-mute" data-testid="flower-none">還沒有花字。點上面的樣式新增，或用智能剪輯自動挑重點句。</p> : (
          <ul className="mt-1.5 max-h-44 space-y-1 overflow-y-auto">
            {flowers.map((f, i) => (
              <li key={f.id} className="flex items-center gap-1.5 rounded-lg bg-sunken px-2 py-1" data-testid={`flower-row-${i}`}>
                <input type="checkbox" aria-label="勾選這個花字" className="accent-brand" data-testid={`flower-check-${i}`} checked={picked.has(f.id)} onChange={() => toggle(f.id)} />
                <button type="button" className="min-w-0 flex-1 truncate text-left font-semibold" data-testid={`flower-go-${i}`} onClick={() => { seek(f.start); useEditor.getState().select({ type: 'caption', id: f.id }); }}>{f.text}</button>
                <span className="shrink-0 tabular-nums text-ink-mute">{formatTime(f.start)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1 text-ink-mute">勾選後點上面的樣式，就能批次換樣式。</p>
      </div>
    </div>
  );
}

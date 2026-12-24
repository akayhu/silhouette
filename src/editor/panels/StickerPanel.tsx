import { useEffect, useMemo, useRef, useState } from 'react';
import { Star, Trash2, Upload } from 'lucide-react';
import { SAFE_ZONES } from '../../lib/captionSafe';
import { formatTime, uid } from '../../lib/format';
import { parsePrefs, pushRecent, toggleFav, type SoundPrefs } from '../../lib/soundPrefs';
import { recommendStickers, STICKER_KEYWORDS } from '../../lib/stickerRecommend';
import { STICKER_CATEGORIES, STICKERS, stickerDef, stickerUrl, type StickerCategory, type StickerDef } from '../../lib/stickers';
import { checkStickers, keywordPlacements, makeCombo, parseCombos, searchStickers, type Combo } from '../../lib/stickerTools';
import { aspectSize } from '../../lib/timeline';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { PanelNav, panelContentClass, PanelShell } from '../PanelNav';
import { EffectButtons } from '../ShapeControls';
import { useEditor } from '../store';
import { addSounds, BUILTIN_COMBOS, putCombo, putStickers, readSound, saveSound, stickerAt, type StickerSound } from './stickerActions';
import { addOwn, listOwn, MAX_OWN, ownMedia, removeOwn, type OwnSticker } from './stickerLibrary';
import { withMedia } from './transcriptActions';
import { BADGE_OPTS_KEY, DECO_OPTS_KEY, POINTER_OPTS_KEY, FaceList, FaceSettings, FACE_OPTS_KEY, readFaceOpts } from './FaceTools';
import { LabelMaker } from './LabelMaker';
import { PointerAim } from './PointerAim';
import { DecoScatter } from './DecoScatter';
import { ShapeStudio } from './ShapeStudio';
import { faceOver, type FaceOpts } from '../../lib/stickerFace';

const PREF_KEY = 'silhouette.stickerPrefs';
const COMBO_KEY = 'silhouette.stickerCombos';
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* 存不了就只在這次有效 */ } };

const isDecoId = (id: string) => stickerDef(id)?.category === 'deco';
const isPointerId = (id: string) => stickerDef(id)?.category === 'pointer';
type Section = StickerCategory | 'shape' | 'effect' | 'mine' | 'auto';
const SECTIONS: { id: Section; label: string }[] = [...STICKER_CATEGORIES, { id: 'shape', label: '圖形' }, { id: 'effect', label: '特效' }, { id: 'mine', label: '我的' }, { id: 'auto', label: '自動' }];

/** 同一時間已有貼紙時稍微錯開位置，避免完全疊在一起 */
function placeAtPlayhead(stickerId: string, over: Parameters<typeof stickerAt>[2] = {}) {
  const { time, data } = useEditor.getState();
  const n = data.stickers.filter((s) => !s.effect && time >= s.start && time < s.end).length;
  return stickerAt(stickerId, time, { x: 0.5 + ((n % 3) - 1) * 0.18 * Math.min(1, n), y: 0.38 + Math.floor(n / 3) * 0.12, ...over });
}

export function StickerPanel() {
  const toast = useToast();
  const [cat, setCat] = useState<Section>('face');
  const [query, setQuery] = useState('');
  const [prefs, setPrefs] = useState<SoundPrefs>(() => parsePrefs(read(PREF_KEY)));
  const [sound, setSound] = useState<StickerSound>(readSound);
  const [faceOpts, setFaceOpts] = useState<FaceOpts>(readFaceOpts);
  const [badgeOpts, setBadgeOpts] = useState<FaceOpts>(() => readFaceOpts(BADGE_OPTS_KEY));
  const [pointerOpts, setPointerOpts] = useState<FaceOpts>(() => readFaceOpts(POINTER_OPTS_KEY));
  const savePointerOpts = (o: FaceOpts) => { setPointerOpts(o); write(POINTER_OPTS_KEY, o); };
  const [decoOpts, setDecoOpts] = useState<FaceOpts>(() => readFaceOpts(DECO_OPTS_KEY));
  const saveDecoOpts = (o: FaceOpts) => { setDecoOpts(o); write(DECO_OPTS_KEY, o); };
  const [previewId, setPreviewId] = useState<string | null>(null);
  const saveBadgeOpts = (o: FaceOpts) => { setBadgeOpts(o); write(BADGE_OPTS_KEY, o); };
  const saveFaceOpts = (o: FaceOpts) => { setFaceOpts(o); write(FACE_OPTS_KEY, o); };
  const captions = useEditor((s) => s.data.captions);
  // 為你推薦：規則式比對字幕內容，不呼叫任何 AI API
  const recommended = useMemo(() => recommendStickers(captions), [captions]);
  const savePref = (next: SoundPrefs) => { setPrefs(next); write(PREF_KEY, next); };

  const add = (s: StickerDef) => {
    const set = s.category === 'face' ? faceOpts : s.category === 'badge' ? badgeOpts : s.category === 'pointer' ? pointerOpts : s.category === 'deco' ? decoOpts : null;
    const item = set ? placeAtPlayhead(s.id, faceOver(set, useEditor.getState().time)) : placeAtPlayhead(s.id);
    if (set) setPreviewId(s.id);
    if (!putStickers([item])) return;
    savePref(pushRecent(prefs, s.id));
    void addSounds([item.start], sound);
    toast(`已加入「${s.name}」`, 'success');
  };

  const card = (s: StickerDef, title = s.name) => (
    <div key={s.id} className="group relative" onMouseEnter={() => (s.category === 'face' || s.category === 'badge' || s.category === 'pointer' || s.category === 'deco') && setPreviewId(s.id)}>
      <button onClick={() => add(s)} data-testid={`sticker-${s.id}`} className="flex w-full flex-col items-center rounded-2xl border border-line bg-surface p-2 transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-card" title={title}>
        <img src={stickerUrl(s)} alt={s.name} className="size-14 transition group-hover:scale-110" draggable={false} />
        <span className="mt-1 w-full truncate text-center text-[11px] font-semibold text-ink-soft">{s.name}</span>
      </button>
      <button
        onClick={() => savePref(toggleFav(prefs, s.id))}
        data-testid={`fav-${s.id}`}
        aria-pressed={prefs.favs.includes(s.id)}
        aria-label={`收藏${s.name}`}
        className={`absolute right-1 top-1 rounded p-0.5 ${prefs.favs.includes(s.id) ? 'text-amber-500' : 'text-ink-mute opacity-0 focus:opacity-100 group-hover:opacity-100'}`}
      >
        <Star className="size-3.5" fill={prefs.favs.includes(s.id) ? 'currentColor' : 'none'} />
      </button>
    </div>
  );
  const grid = (title: string, list: StickerDef[], testid?: string) =>
    list.length > 0 && (
      <div className="mt-3" data-testid={testid}>
        <div className="mb-2 text-xs font-extrabold text-ink-soft">{title}</div>
        <div className="grid grid-cols-3 gap-2">{list.map((s) => card(s))}</div>
      </div>
    );
  const byIds = (ids: string[]) => ids.flatMap((id) => stickerDef(id) ?? []);
  const category = STICKER_CATEGORIES.find((c) => c.id === cat);
  const found = query.trim() ? searchStickers(STICKERS, query, STICKER_KEYWORDS) : null;

  const soundPicker = (
    <label className="mt-2 flex items-center gap-2 text-[11px] font-semibold text-ink-soft">
      出場音效
      <select data-testid="sticker-sound" className="h-7 rounded-lg border border-line bg-surface px-1.5 text-[11px]" value={sound} onChange={(e) => { const v = e.target.value as StickerSound; setSound(v); saveSound(v); }}>
        <option value="none">無</option>
        <option value="pop">啵</option>
        <option value="ding">叮</option>
      </select>
    </label>
  );

  return (
    <PanelShell>
      <PanelNav sections={SECTIONS} value={cat} onChange={(c) => (setCat(c), setQuery(''), setPreviewId(null))} />
      <div className={panelContentClass}>
        {cat === 'shape' || cat === 'effect' ? (
          <>
            <h2 className="text-sm font-extrabold">{cat === 'shape' ? '圖形' : '畫面特效'}</h2>
            <p className="mt-1 text-xs text-ink-mute">{cat === 'shape' ? '圈重點用。加到畫面後可拖曳、旋轉，在右側改顏色和粗細。' : '作用在整個影像，字幕和貼紙不受影響。滑過按鈕可以預覽；加上後在時間軸拖曳調整時間。'}</p>
            {cat === 'shape' ? <ShapeStudio /> : <EffectButtons />}
          </>
        ) : cat === 'mine' ? (
          <MineSection sound={sound} soundPicker={soundPicker} />
        ) : cat === 'auto' ? (
          <AutoSection sound={sound} soundPicker={soundPicker} />
        ) : (
          <>
            <h2 className="text-sm font-extrabold">貼紙</h2>
            <p className="mt-1 text-xs text-ink-mute">原創設計，無版權問題，可用於個人與商業影片。點一下加入，會從播放頭開始顯示 3 秒。</p>
            <input aria-label="搜尋貼紙" data-testid="sticker-search" placeholder="搜尋貼紙，例如：好吃、箭頭" className="mt-2 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs" value={query} onChange={(e) => setQuery(e.target.value)} />
            {soundPicker}
            {cat === 'face' && !found && <FaceSettings opts={faceOpts} setOpts={saveFaceOpts} previewId={previewId} sound={sound} />}
            {cat === 'badge' && !found && (
              <>
                <FaceSettings opts={badgeOpts} setOpts={saveBadgeOpts} previewId={previewId} sound={sound} noun="標籤" toneLabel="顏色" toneNote="整張色相轉換，文字外框以外的顏色都會變" tid="badge" />
                <LabelMaker opts={badgeOpts} sound={sound} />
              </>
            )}
            {cat === 'pointer' && !found && (
              <>
                <FaceSettings opts={pointerOpts} setOpts={savePointerOpts} previewId={previewId} sound={sound} noun="指示" toneLabel="顏色" toneNote="整張色相轉換，黑色外框不變" tid="pointer" />
                <PointerAim opts={pointerOpts} previewId={previewId} sound={sound} />
              </>
            )}
            {cat === 'deco' && !found && (
              <>
                <FaceSettings opts={decoOpts} setOpts={saveDecoOpts} previewId={previewId} sound={sound} noun="裝飾" toneLabel="顏色" toneNote="整張色相轉換，黑色外框不變" tid="deco" />
                <DecoScatter opts={decoOpts} previewId={previewId} sound={sound} />
              </>
            )}
            {found ? (
              found.length ? grid(`搜尋結果（${found.length}）`, found, 'sticker-results') : <p className="mt-4 text-xs text-ink-mute">找不到「{query.trim()}」。可以到「我的」上傳自己的圖片。</p>
            ) : (
              <>
                {grid('收藏', byIds(prefs.favs), 'sticker-favs')}
                {grid('最近使用', byIds(prefs.recent.slice(0, 6)), 'sticker-recent')}
                {recommended.length > 0 && (
                  <div className="mt-3">
                    <div className="mb-2 text-xs font-extrabold text-ink-soft">為你推薦</div>
                    <div className="grid grid-cols-3 gap-2">{recommended.map(({ sticker, reason }) => card(sticker, reason))}</div>
                  </div>
                )}
                {grid(category?.label ?? '貼紙', STICKERS.filter((s) => s.category === cat))}
              </>
            )}
            {cat === 'face' && !found && <FaceList />}
            {cat === 'badge' && !found && <FaceList prefix="badge-" noun="標籤" tid="badge" category="badge" />}
            {cat === 'deco' && !found && <FaceList prefix={isDecoId} noun="裝飾" tid="deco" category="deco" />}
            {cat === 'pointer' && !found && <FaceList prefix={isPointerId} noun="指示" tid="pointer" category="pointer" />}
            <p className="mt-4 text-[11px] leading-relaxed text-ink-mute">加入後可以在右側預覽畫面直接拖曳位置，或在中間的屬性區調整大小、角度和動畫。</p>
          </>
        )}
      </div>
    </PanelShell>
  );
}

function MineSection({ sound, soundPicker }: { sound: StickerSound; soundPicker: React.ReactNode }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [own, setOwn] = useState<(OwnSticker & { url: string })[]>([]);
  const [combos, setCombos] = useState<Combo[]>(() => parseCombos(read(COMBO_KEY)));
  const [name, setName] = useState('');
  const refresh = () => listOwn().then((list) => setOwn(list.map((o) => ({ ...o, url: URL.createObjectURL(o.blob) }))), () => setOwn([]));
  useEffect(() => { void refresh(); }, []);
  useEffect(() => () => own.forEach((o) => URL.revokeObjectURL(o.url)), [own]);

  const upload = async (files: File[]) => {
    const room = MAX_OWN - own.length;
    let ok = 0;
    for (const f of files.slice(0, Math.max(0, room))) {
      try { await addOwn(f); ok++; } catch { toast(`讀不了「${f.name}」`, 'error'); }
    }
    if (ok) toast(`已加入 ${ok} 張到我的貼紙`, 'success');
    else if (room <= 0) toast(`最多 ${MAX_OWN} 張，先刪掉不用的`, 'info');
    void refresh();
  };
  const add = async (o: OwnSticker) => {
    if (!ensureUnlocked('sticker')) return;
    const media = await ownMedia(o);
    const item = placeAtPlayhead(`my:${o.id}`, { mediaId: media.id });
    const { commit, select } = useEditor.getState();
    commit((d) => withMedia({ ...d, stickers: [...d.stickers, item] }, media));
    select({ type: 'sticker', id: item.id });
    void addSounds([item.start], sound);
  };
  const saveCombos = (next: Combo[]) => { setCombos(next); write(COMBO_KEY, next); };
  const save = () => {
    const { data, time, selected } = useEditor.getState();
    const picked = new Set(selected.filter((x) => x.type === 'sticker').map((x) => x.id));
    const items = data.stickers.filter((s) => !s.effect && (picked.size > 1 ? picked.has(s.id) : time >= s.start && time < s.end));
    if (!items.length) return toast('先把播放頭移到有貼紙或圖形的地方', 'info');
    saveCombos([makeCombo(uid(), name || `組合 ${combos.length + 1}`, items), ...combos].slice(0, 30));
    setName('');
    toast(`已存成組合（${items.length} 個）`, 'success');
  };
  const apply = async (c: Combo) => {
    const at = useEditor.getState().time;
    if (!(await putCombo(c, at))) return toast('這個組合的圖片已經刪除', 'error');
    void addSounds([at], sound);
    toast(`已套用「${c.name}」`, 'success');
  };

  return (
    <>
      <h2 className="text-sm font-extrabold">我的貼紙</h2>
      <p className="mt-1 text-xs text-ink-mute">上傳 logo 或去背 PNG，只存在這台裝置，之後每個專案都能用。</p>
      {soundPicker}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden data-testid="own-file" onChange={(e) => { void upload([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={() => input.current?.click()}><Upload className="size-3.5" /> 上傳圖片</Button>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {own.map((o, i) => (
          <div key={o.id} className="group relative">
            <button onClick={() => void add(o)} data-testid={`own-${i}`} className="flex w-full flex-col items-center rounded-2xl border border-line bg-surface p-2 hover:border-brand/40" title={o.name}>
              <img src={o.url} alt={o.name} className="size-14 object-contain" draggable={false} />
              <span className="mt-1 w-full truncate text-center text-[11px] font-semibold text-ink-soft">{o.name}</span>
            </button>
            <button aria-label={`刪除 ${o.name}`} className="absolute right-1 top-1 rounded p-0.5 text-ink-mute opacity-0 hover:text-red-600 focus:opacity-100 group-hover:opacity-100" onClick={() => void removeOwn(o.id).then(refresh)}><Trash2 className="size-3.5" /></button>
          </div>
        ))}
      </div>

      <h2 className="mt-6 text-sm font-extrabold">我的組合</h2>
      <p className="mt-1 text-xs text-ink-mute">把播放頭上（或框選的）貼紙和圖形存成一組，之後一鍵放回。</p>
      <div className="mt-2 flex gap-1.5">
        <input aria-label="組合名稱" placeholder="組合名稱" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs" value={name} onChange={(e) => setName(e.target.value)} />
        <Button variant="secondary" size="sm" data-testid="combo-save" onClick={save}>存成組合</Button>
      </div>
      <ul className="mt-2 space-y-1.5">
        {[...combos, ...BUILTIN_COMBOS].map((c, i) => (
          <li key={c.id} className="flex items-center justify-between rounded-xl border border-line px-2.5 py-1.5 text-xs">
            <span className="min-w-0 truncate font-bold">{c.name}<span className="ml-1 font-normal text-ink-mute">{c.items.length} 個{c.id.startsWith('builtin') ? '・內建' : ''}</span></span>
            <span className="flex items-center gap-2">
              <button className="font-bold text-brand" data-testid={`combo-apply-${i}`} onClick={() => void apply(c)}>套用</button>
              {!c.id.startsWith('builtin') && <button aria-label={`刪除 ${c.name}`} className="text-ink-mute hover:text-red-600" onClick={() => saveCombos(combos.filter((x) => x.id !== c.id))}><Trash2 className="size-3.5" /></button>}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function AutoSection({ sound, soundPicker }: { sound: StickerSound; soundPicker: React.ReactNode }) {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const placements = useMemo(() => keywordPlacements(data.captions, STICKER_KEYWORDS), [data.captions]);
  const [off, setOff] = useState<Set<string>>(() => new Set());
  const [platform, setPlatform] = useState('tiktok');
  const [checked, setChecked] = useState(false);
  const { width, height } = aspectSize(data.aspect, 1080);
  const issues = useMemo(() => (checked ? checkStickers(data.stickers, data.captions, SAFE_ZONES[platform].zone, width, height) : []), [checked, data.stickers, data.captions, platform, width, height]);
  const key = (p: { stickerId: string; time: number }) => `${p.stickerId}@${p.time}`;
  const exists = (p: { stickerId: string; time: number }) => data.stickers.some((s) => s.stickerId === p.stickerId && Math.abs(s.start - p.time) < 0.1);
  const picked = placements.filter((p) => !off.has(key(p)) && !exists(p));

  const addAll = () => {
    const items = picked.map((p, i) => stickerAt(p.stickerId, p.time, { x: i % 2 ? 0.3 : 0.7, y: 0.3 }));
    if (!putStickers(items)) return;
    void addSounds(items.map((s) => s.start), sound);
    toast(`已在說到的時間加上 ${items.length} 張貼紙`, 'success');
  };
  const fix = () => {
    if (!ensureUnlocked('sticker')) return;
    useEditor.getState().commit((d) => ({ ...d, stickers: d.stickers.map((s) => { const i = issues.find((x) => x.id === s.id); return i ? { ...s, x: i.x, y: i.y } : s; }) }));
    toast(`已移開 ${issues.length} 張貼紙`, 'success');
  };

  return (
    <>
      <h2 className="text-sm font-extrabold">說到關鍵字時貼上</h2>
      <p className="mt-1 text-xs text-ink-mute">比對字幕裡的詞（好吃、免費、推薦…），放在說出那個詞的時間。先勾選再加入。</p>
      {soundPicker}
      {placements.length === 0 ? (
        <p className="mt-2 rounded-xl bg-sunken px-3 py-2 text-[11px] text-ink-mute">目前的字幕裡沒有對得上的關鍵字。</p>
      ) : (
        <>
          <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto" data-testid="kw-list">
            {placements.map((p) => {
              const def = stickerDef(p.stickerId);
              const done = exists(p);
              return (
                <li key={key(p)}>
                  <label className="flex items-center gap-2 text-[11px]">
                    <input type="checkbox" disabled={done} checked={!done && !off.has(key(p))} onChange={(e) => setOff((x) => { const n = new Set(x); e.target.checked ? n.delete(key(p)) : n.add(key(p)); return n; })} />
                    {def && <img src={stickerUrl(def)} alt="" className="size-6" />}
                    <span className="flex-1 truncate">「{p.word}」→ {def?.name}</span>
                    <span className="tabular-nums text-ink-mute">{done ? '已加入' : formatTime(p.time)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          <Button size="sm" className="mt-2 w-full" data-testid="kw-add" disabled={!picked.length} onClick={addAll}>加入 {picked.length} 張</Button>
        </>
      )}

      <h2 className="mt-6 text-sm font-extrabold">遮擋檢查</h2>
      <p className="mt-1 text-xs text-ink-mute">找出蓋到字幕、或落在平台按鈕位置的貼紙。範圍是保守估計，不是官方數字。</p>
      <div className="mt-2 flex gap-1.5">
        <select aria-label="檢查哪個平台" className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-1.5 text-xs" value={platform} onChange={(e) => setPlatform(e.target.value)}>
          {Object.entries(SAFE_ZONES).map(([id, z]) => <option key={id} value={id}>{z.label}</option>)}
        </select>
        <Button variant="secondary" size="sm" data-testid="stk-check" onClick={() => setChecked(true)}>檢查</Button>
      </div>
      {checked && (issues.length === 0 ? (
        <p className="mt-2 text-[11px] text-ink-mute" data-testid="stk-ok">沒有發現會被擋住的貼紙。</p>
      ) : (
        <div className="mt-2" data-testid="stk-issues">
          <ul className="space-y-1 text-[11px]">
            {issues.map((i) => {
              const s = data.stickers.find((x) => x.id === i.id)!;
              return <li key={i.id} className="flex justify-between gap-2"><button className="truncate text-left font-bold text-brand" onClick={() => { useEditor.getState().setTime(s.start); useEditor.getState().select({ type: 'sticker', id: s.id }); }}>{stickerDef(s.stickerId)?.name ?? '貼紙'}・{formatTime(s.start)}</button><span className="text-ink-mute">{i.reason === 'caption' ? '蓋到字幕' : '會被平台按鈕擋住'}</span></li>;
            })}
          </ul>
          <Button size="sm" className="mt-2 w-full" data-testid="stk-fix" onClick={fix}>一鍵移開</Button>
        </div>
      ))}
    </>
  );
}

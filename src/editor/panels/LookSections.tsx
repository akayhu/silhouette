/** 濾鏡面板的輔助區塊：前後對比、挑濾鏡（分類、搜尋、收藏）、我的濾鏡、白平衡與曝光檢查、濾鏡段落、匯出 .cube */
import { useEffect, useState, type ReactNode } from 'react';
import { Columns2, Download, Eye, Pipette, Star, Trash2 } from 'lucide-react';
import { autoCurves } from '../../lib/colorAuto';
import { sampleHistogram } from '../../lib/colorSample';
import { DEFAULT_CLIP_FILTER, FILTER_PRESETS, type ClipFilter, type FilterId } from '../../lib/filters';
import type { FilterRecommendation } from '../../lib/filterRecommend';
import { uid } from '../../lib/format';
import { lookToCube } from '../../lib/lookCube';
import { colorIssues, FILTER_CATEGORIES, filterList, ISSUE_LABELS, makeLook, parseLooks, type ColorIssue, type Look } from '../../lib/lookTools';
import { exportLooks, importLooks, lookFolders, moveLook, overwriteLook, renameLook } from '../../lib/filterKit';
import { parsePrefs, pushRecent, toggleFav, type SoundPrefs } from '../../lib/soundPrefs';
import { layoutMain, totalDuration } from '../../lib/timeline';
import type { ColorCurves } from '../../lib/colorCurves';
import type { StickerItem } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';

const PREF_KEY = 'silhouette.filterPrefs';
const LOOK_KEY = 'silhouette.looks';

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 無痕模式存不了就只在這次有效 */
  }
};

/** 滑鼠停在選項上就先在畫面試套，移開還原；觸控裝置沒有停留，直接點 */
function tryProps(clipId: string, filter: ClipFilter) {
  const on = () => useEditor.getState().setLook({ tryLook: { id: clipId, filter } });
  const off = () => useEditor.getState().setLook({ tryLook: null });
  return {
    onPointerEnter: (e: React.PointerEvent) => void (e.pointerType === 'mouse' && on()),
    onPointerLeave: off,
    onFocus: (e: React.FocusEvent<HTMLElement>) => void (e.currentTarget.matches(':focus-visible') && on()),
    onBlur: off,
  };
}

export function CompareBar({ target = 'filter' }: { target?: 'filter' | 'beauty' }) {
  const view = useEditor((s) => s.lookView);
  const setLook = useEditor((s) => s.setLook);
  const hold = (on: boolean) => {
    const now = useEditor.getState().lookView;
    if (on && now !== 'before') setLook({ lookView: 'before', compare: target });
    else if (!on && now === 'before') setLook({ lookView: 'after', pickMode: null });
  };
  const holdKey = (e: React.KeyboardEvent, on: boolean) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    hold(on);
  };
  return (
    <div className="mt-2 grid grid-cols-2 gap-2">
      <button
        className={`flex touch-none select-none items-center justify-center gap-1.5 rounded-xl border-2 py-1.5 text-xs font-bold ${view === 'before' ? 'border-brand text-brand' : 'border-line text-ink-soft'}`}
        onPointerDown={() => hold(true)}
        onPointerUp={() => hold(false)}
        onPointerLeave={() => hold(false)}
        onPointerCancel={() => hold(false)}
        onKeyDown={(e) => holdKey(e, true)}
        onKeyUp={(e) => holdKey(e, false)}
        onBlur={() => hold(false)}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Eye className="size-3.5" /> 按住看原圖
      </button>
      <button
        className={`flex items-center justify-center gap-1.5 rounded-xl border-2 py-1.5 text-xs font-bold ${view === 'split' ? 'border-brand bg-brand-soft/40 text-brand' : 'border-line text-ink-soft'}`}
        aria-pressed={view === 'split'}
        onClick={() => setLook({ lookView: view === 'split' ? 'after' : 'split', compare: target, pickMode: null })}
      >
        <Columns2 className="size-3.5" /> 左右對比
      </button>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${on ? 'border-brand bg-brand text-white' : 'border-line text-ink-soft hover:border-brand/50'}`} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

export function PresetBrowser({ clipId, filter, thumbs, recommended, pick }: { clipId: string; filter: ClipFilter; thumbs: Record<string, string>; recommended: FilterRecommendation[]; pick: (id: FilterId) => void }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [prefs, setPrefs] = useState<SoundPrefs>(() => parsePrefs(read(PREF_KEY)));
  const save = (next: SoundPrefs) => {
    setPrefs(next);
    write(PREF_KEY, next);
  };
  const choose = (id: FilterId) => {
    useEditor.getState().setLook({ tryLook: null });
    pick(id);
    if (id !== 'none') save(pushRecent(prefs, id));
  };
  const byIds = (ids: string[]) => ids.map((id) => FILTER_PRESETS.find((p) => p.id === id)).filter((p): p is (typeof FILTER_PRESETS)[number] => !!p);
  const list = query.trim() || (category !== 'fav' && category !== 'recent') ? filterList(FILTER_PRESETS, query, category) : byIds(category === 'fav' ? prefs.favs : prefs.recent);

  const tile = (id: FilterId, name: string, title?: string, star = false) => {
    const active = filter.preset === id;
    const fav = prefs.favs.includes(id);
    return (
      <div key={id} className="group relative text-center">
        <button className="block w-full" title={title} aria-pressed={active} onClick={() => choose(id)} {...tryProps(clipId, { ...filter, preset: id, intensity: id === filter.preset ? filter.intensity : 1, intensityEnv: undefined })}>
          <div className={`aspect-square overflow-hidden rounded-xl border-2 bg-sunken transition ${active ? 'border-brand' : 'border-transparent group-hover:border-brand/40'}`}>
            {thumbs[id] ? <img src={thumbs[id]} alt="" className="h-full w-full object-cover" /> : <div className="h-full w-full animate-pulse bg-sunken" />}
          </div>
          <div className={`mt-1 truncate text-[11px] font-bold ${active ? 'text-brand' : 'text-ink-soft'}`}>{name}</div>
        </button>
        {star && id !== 'none' && (
          <button
            className={`absolute right-1 top-1 rounded-full bg-white/90 p-1 shadow-sm transition ${fav ? 'text-amber-500' : 'text-ink-mute opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100'}`}
            aria-label={`${fav ? '取消收藏' : '收藏'} ${name}`}
            aria-pressed={fav}
            onClick={() => save(toggleFav(prefs, id))}
          >
            <Star className={`size-3 ${fav ? 'fill-current' : ''}`} />
          </button>
        )}
      </div>
    );
  };

  return (
    <>
      {recommended.length > 0 && !query.trim() && category === 'all' && (
        <div className="mt-4">
          <div className="mb-2 text-xs font-extrabold text-ink-soft">為你推薦</div>
          <div className="grid grid-cols-3 gap-2">{recommended.map((r) => tile(r.id, r.name, r.reason))}</div>
        </div>
      )}
      <input className="mt-4 w-full rounded-xl border border-line px-3 py-1.5 text-xs" type="search" placeholder="搜尋濾鏡名稱" aria-label="搜尋濾鏡" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {[{ id: 'all', label: '全部' }, { id: 'fav', label: '收藏' }, { id: 'recent', label: '最近' }, ...FILTER_CATEGORIES].map((c) => (
          <Chip key={c.id} on={!query.trim() && category === c.id} onClick={() => (setCategory(c.id), setQuery(''))}>
            {c.label}
          </Chip>
        ))}
      </div>
      {list.length === 0 && <p className="py-4 text-center text-xs text-ink-mute">{query.trim() ? '沒有符合的濾鏡' : category === 'fav' ? '還沒有收藏，按濾鏡右上角的星星加入' : '還沒用過濾鏡'}</p>}
      <div className="mt-3 grid grid-cols-3 gap-2">{list.map((p) => tile(p.id, p.name, '滑鼠停留可先在畫面試看', true))}</div>
    </>
  );
}

/** 我的濾鏡：整組顏色設定存起來，別的片段、別的專案都能套 */
export function MyLooks({ clipId, filter, apply }: { clipId: string; filter: ClipFilter; apply: (next: ClipFilter) => void }) {
  const toast = useToast();
  const [looks, setLooks] = useState<Look[]>(() => parseLooks(read(LOOK_KEY)));
  const [name, setName] = useState('');
  const [folder, setFolder] = useState('all');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const save = (next: Look[]) => {
    setLooks(next);
    write(LOOK_KEY, next);
  };
  const folders = lookFolders(looks);
  const shown = folder === 'all' ? looks : folder === 'none' ? looks.filter((l) => !l.folder) : looks.filter((l) => l.folder === folder);
  const add = () => {
    const look = makeLook(uid(), name || `我的濾鏡 ${looks.length + 1}`, filter);
    save([folder !== 'all' && folder !== 'none' ? { ...look, folder } : look, ...looks].slice(0, 40));
    setName('');
    toast(`已存成「${look.name}」`, 'success');
  };
  const download = async () => {
    setBusy(true);
    try {
      const title = name.trim() || FILTER_PRESETS.find((p) => p.id === filter.preset)?.name || '我的濾鏡';
      const url = URL.createObjectURL(new Blob([await lookToCube(filter, title)], { type: 'text/plain' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${title.replace(/[\\/:*?"<>|]/g, '')}.cube`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('已下載 .cube（暗角、顆粒、銳化不是顏色對照，不包含在內）', 'success');
    } catch (error) {
      toast((error as Error).message, 'error');
    }
    setBusy(false);
  };
  const exportJson = () => {
    const url = URL.createObjectURL(new Blob([exportLooks(looks)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = '我的濾鏡.silhouette-looks.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`已匯出 ${looks.length} 組（強度曲線不包含）`, 'success');
  };
  const importJson = async (file: File | undefined) => {
    if (!file) return;
    const r = importLooks(await file.text(), looks, uid);
    if (r.added) { save(r.looks); toast(`已匯入 ${r.added} 組`, 'success'); } else toast('檔案裡沒有可用的濾鏡，或已經放滿 40 組', 'info');
  };
  return (
    <div className="mt-5 border-t border-line pt-4" data-testid="my-looks">
      <div className="text-xs font-extrabold text-ink-soft">我的濾鏡</div>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">把目前的濾鏡、調整、曲線、色輪整組存起來，其他專案也能套用。只存在這台裝置，要換電腦就匯出成檔案再匯入。</p>
      <div className="mt-2 flex gap-2">
        <input className="min-w-0 flex-1 rounded-xl border border-line px-3 py-1.5 text-xs" placeholder="取個名字" aria-label="我的濾鏡名稱" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        <Button size="sm" data-testid="look-save" onClick={add}>
          儲存
        </Button>
      </div>
      {(folders.length > 0 || looks.some((l) => !l.folder)) && looks.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5" data-testid="look-folders">
          {[{ id: 'all', label: '全部' }, ...(folders.length ? [{ id: 'none', label: '未分類' }] : []), ...folders.map((f) => ({ id: f, label: f }))].map((c) => (
            <Chip key={c.id} on={folder === c.id} onClick={() => setFolder(c.id)}>{c.label}</Chip>
          ))}
        </div>
      )}
      <div className="mt-2 space-y-1.5">
        {shown.map((look) => (
          <div key={look.id} className="rounded-xl border border-line p-1.5 pl-3" data-testid={`look-${look.id}`}>
            <div className="flex items-center gap-2">
              {editing === look.id ? (
                <input autoFocus className="min-w-0 flex-1 rounded-lg border border-line px-2 py-1 text-xs" aria-label="新名稱" maxLength={20} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { save(renameLook(looks, look.id, draft)); setEditing(null); } if (e.key === 'Escape') setEditing(null); }} onBlur={() => { if (draft.trim()) save(renameLook(looks, look.id, draft)); setEditing(null); }} />
              ) : (
                <button
                  className="min-w-0 flex-1 truncate text-left text-xs font-bold"
                  onClick={() => {
                    useEditor.getState().setLook({ tryLook: null });
                    apply(structuredClone(look.filter));
                    toast(`已套用「${look.name}」`, 'success');
                  }}
                  {...tryProps(clipId, look.filter)}
                >
                  {look.name}{look.folder && <span className="ml-1 font-normal text-ink-mute">· {look.folder}</span>}
                </button>
              )}
              <button className="rounded-lg p-1 text-[11px] font-bold text-ink-mute hover:bg-sunken" aria-label={`改名 ${look.name}`} data-testid={`look-rename-${look.id}`} onClick={() => { setEditing(look.id); setDraft(look.name); }}>改名</button>
              <button className="rounded-lg p-1 text-[11px] font-bold text-ink-mute hover:bg-sunken" aria-label={`用目前設定覆蓋 ${look.name}`} data-testid={`look-overwrite-${look.id}`} onClick={() => { if (window.confirm(`用目前的設定取代「${look.name}」？`)) { save(overwriteLook(looks, look.id, filter)); toast(`已更新「${look.name}」`, 'success'); } }}>覆蓋</button>
              <button className="rounded-lg p-1.5 text-ink-mute hover:bg-red-50 hover:text-red-600" aria-label={`刪除我的濾鏡 ${look.name}`} onClick={() => save(looks.filter((l) => l.id !== look.id))}>
                <Trash2 className="size-3.5" />
              </button>
            </div>
            <input className="mt-1 w-full rounded-lg border border-transparent bg-sunken/60 px-2 py-0.5 text-[11px] focus:border-line" placeholder="資料夾（留空＝未分類）" aria-label={`資料夾 ${look.name}`} data-testid={`look-folder-${look.id}`} list="look-folder-list" maxLength={12} defaultValue={look.folder ?? ''} key={`${look.id}:${look.folder ?? ''}`} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} onBlur={(e) => { if (e.target.value.trim() !== (look.folder ?? '')) save(moveLook(looks, look.id, e.target.value)); }} />
          </div>
        ))}
        <datalist id="look-folder-list">{folders.map((f) => <option key={f} value={f} />)}</datalist>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Button variant="secondary" size="sm" disabled={!looks.length} data-testid="look-export" onClick={exportJson}>匯出檔案</Button>
        <label className="flex cursor-pointer items-center justify-center rounded-xl border border-line px-2 py-1.5 text-xs font-bold hover:border-brand/50">
          匯入檔案
          <input type="file" accept=".json,application/json" className="sr-only" data-testid="look-import" onChange={(e) => { void importJson(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      </div>
      <Button variant="secondary" size="sm" className="mt-2 w-full" disabled={busy} onClick={() => void download()}>
        <Download className="size-3.5" /> {busy ? '產生中…' : '匯出成 .cube 調色檔'}
      </Button>
    </div>
  );
}

/** 濾鏡段落：貼紙軌上的一段，蓋過底下所有片段 */
export function LookRange({ preset }: { preset: FilterId }) {
  const toast = useToast();
  const add = () => {
    if (!ensureUnlocked('sticker')) return;
    const { data, time, commit, select } = useEditor.getState();
    const total = totalDuration(data);
    const start = Math.max(0, Math.min(time, total - 1));
    const id = uid();
    const item: StickerItem = { id, stickerId: 'fx:look', effect: { kind: 'look', preset, strength: 100, fadeIn: 0.5, fadeOut: 0.5 }, start, end: Math.min(total, start + 5), x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, animation: 'none' };
    commit((d) => ({ ...d, stickers: [...d.stickers, item] }));
    select({ type: 'sticker', id });
    toast('已在貼紙軌加上濾鏡段落，拖兩端可以改範圍', 'success');
  };
  return (
    <div className="mt-4">
      <Button variant="secondary" size="sm" className="w-full" disabled={preset === 'none'} onClick={add}>
        改成加一段濾鏡（可跨片段）
      </Button>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">{preset === 'none' ? '先挑一個濾鏡，就能只套在某段時間。' : '從播放頭開始 5 秒，蓋在畫面上（和片段自己的濾鏡疊加）；字幕和貼紙不受影響。'}</p>
    </div>
  );
}

interface Finding {
  id: string;
  label: string;
  issues: ColorIssue[];
  curves: ColorCurves;
}

/** 白平衡吸管，以及整支影片的曝光與偏色檢查 */
export function ColorFixSection({ clipId }: { clipId: string }) {
  const toast = useToast();
  const eyedrop = useEditor((s) => s.pickMode?.kind === 'white');
  const setLook = useEditor((s) => s.setLook);
  const [found, setFound] = useState<Finding[] | null>(null);
  const [skip, setSkip] = useState<string[]>([]);
  const [busy, setBusy] = useState('');

  const check = async () => {
    const { data } = useEditor.getState();
    const targets = [
      ...(data.locks?.main ? [] : layoutMain(data.clips).map((c, i) => ({ c, label: `片段 ${i + 1}` }))),
      ...(data.locks?.overlay ? [] : data.overlays.map((c) => ({ c, label: `疊加第 ${c.lane + 1} 層` }))),
    ];
    const out: Finding[] = [];
    let failed = 0;
    for (const [i, { c, label }] of targets.entries()) {
      setBusy(`檢查中 ${i + 1}/${targets.length}`);
      const media = data.media.find((m) => m.id === c.mediaId);
      if (!media || media.kind === 'audio') continue;
      try {
        const h = await sampleHistogram(media, c.in + (c.out - c.in) / 2);
        const issues = colorIssues(h);
        if (!issues.length) continue;
        const curves: ColorCurves = issues.includes('cast') ? autoCurves(h, 'color') : autoCurves(h, 'contrast');
        out.push({ id: c.id, label: `${label}：${media.name}`, issues, curves });
      } catch {
        failed++;
      }
    }
    setBusy('');
    setFound(out);
    setSkip([]);
    if (failed) toast(`有 ${failed} 個片段讀不到畫面，沒有檢查`, 'error');
  };
  const picked = (found ?? []).filter((f) => !skip.includes(f.id));
  const fix = () => {
    const byId = new Map(picked.map((f) => [f.id, f.curves]));
    const patch = <T extends { id: string; filter?: ClipFilter }>(c: T): T => {
      const curves = byId.get(c.id);
      return curves ? { ...c, filter: { ...DEFAULT_CLIP_FILTER, ...c.filter, curves: { ...c.filter?.curves, ...curves } } } : c;
    };
    useEditor.getState().commit((d) => ({ ...d, clips: d.clips.map(patch), overlays: d.overlays.map(patch) }));
    toast(`已修正 ${picked.length} 個片段，可按復原取消`, 'success');
    const left = (found ?? []).filter((f) => skip.includes(f.id));
    setFound(left.length ? left : null);
  };

  return (
    <div className="mt-5 border-t border-line pt-4">
      <div className="text-xs font-extrabold text-ink-soft">白平衡吸管</div>
      <Button
        variant={eyedrop ? 'primary' : 'secondary'}
        size="sm"
        className="mt-2 w-full"
        aria-pressed={!!eyedrop}
        onClick={() => setLook(eyedrop ? { pickMode: null, lookView: 'after' } : { pickMode: { kind: 'white', id: clipId }, compare: 'filter', lookView: 'before' })}
      >
        <Pipette className="size-3.5" /> {eyedrop ? '取消吸管' : '點一下畫面上該是白色的地方'}
      </Button>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">點白紙、白牆或灰色物體，畫面偏黃偏藍就會修正（會取代紅、綠、藍曲線）。</p>

      <div className="mt-4 text-xs font-extrabold text-ink-soft">曝光與偏色檢查</div>
      <Button variant="secondary" size="sm" className="mt-2 w-full" disabled={!!busy} onClick={() => void check()}>
        {busy || '檢查全部片段'}
      </Button>
      {found?.length === 0 && <p className="mt-2 text-xs text-ink-mute">沒有發現需要修的片段。</p>}
      {!!found?.length && (
        <>
          <ul className="mt-2 space-y-1">
            {found.map((f) => (
              <li key={f.id}>
                <label className="flex items-center gap-2 rounded-lg border border-line px-2 py-1.5 text-xs">
                  <input type="checkbox" checked={!skip.includes(f.id)} onChange={() => setSkip(skip.includes(f.id) ? skip.filter((x) => x !== f.id) : [...skip, f.id])} />
                  <span className="min-w-0 flex-1 truncate">{f.label}</span>
                  <span className="shrink-0 font-bold text-amber-700">{f.issues.map((i) => ISSUE_LABELS[i]).join('、')}</span>
                </label>
              </li>
            ))}
          </ul>
          <Button size="sm" className="mt-2 w-full" disabled={!picked.length} onClick={fix}>
            修正勾選的 {picked.length} 個
          </Button>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">看每段中間那一格的原始畫面；刻意拍成的夜景或色調可以取消勾選。</p>
        </>
      )}
    </div>
  );
}

/** 離開濾鏡、美肌面板或換片段時，把試套、對比、吸管收掉 */
export function useResetLook(clipId: string | undefined) {
  useEffect(() => () => useEditor.getState().setLook({ tryLook: null, lookView: 'after', pickMode: null, beautyShow: null }), []);
  useEffect(() => {
    const { pickMode, beautyShow, setLook } = useEditor.getState();
    if (pickMode && pickMode.id !== clipId) setLook({ pickMode: null, lookView: 'after' });
    if (beautyShow && beautyShow !== clipId) setLook({ beautyShow: null });
  }, [clipId]);
}

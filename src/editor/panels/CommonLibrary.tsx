import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Bookmark, Download, Film, ImageIcon, Layers, Music, Pencil, Pin, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { addCommonInfo, canBeCommon, displayName, exportCommon, fromEntry, importCommon, loadCommon, missingIds, moveCommon, patchCommon, removeCommon, saveCommon, searchCommon, MAX_ALIAS, MAX_NOTE, type CommonEntry, type CommonTab } from '../../lib/commonMedia';
import { formatTime } from '../../lib/format';
import { hydrateLocalMedia, listStored } from '../../lib/localMedia';
import type { MediaItem, ProjectData } from '../../lib/types';
import { Button, Modal, notify, useToast } from '../../components/ui';
import { useEditor } from '../store';
import { addToOverlay, addToTimeline } from './MediaPanel';

const EVENT = 'silhouette-common-changed';

/** 我的常用清單（跨專案共用，存在這台裝置的瀏覽器） */
export function useCommon() {
  const [list, setList] = useState<CommonEntry[]>(() => loadCommon());
  useEffect(() => {
    const sync = () => setList(loadCommon());
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const update = (fn: (l: CommonEntry[]) => CommonEntry[]) => {
    const next = fn(loadCommon());
    const ok = saveCommon(next);
    window.dispatchEvent(new Event(EVENT));
    return ok;
  };
  return {
    list,
    add: (m: MediaItem) => {
      if (!canBeCommon(m)) return false;
      const r = addCommonInfo(loadCommon(), m);
      const ok = update(() => r.list);
      if (ok && r.refreshed) notify('這個檔案已經在我的常用，已更新它的資料（例如疊加預設）', 'info');
      if (ok && r.dropped) notify(`常用已滿 60 個，擠掉最舊的「${displayName(r.dropped)}」（釘選的不會被擠掉）`, 'info');
      return ok;
    },
    remove: (id: string) => update((l) => removeCommon(l, id)),
    patch: (id: string, p: Parameters<typeof patchCommon>[2]) => update((l) => patchCommon(l, id, p)),
    move: (id: string, dir: -1 | 1) => update((l) => moveCommon(l, id, dir)),
    replace: (next: CommonEntry[]) => update(() => next),
  };
}

/** 把常用素材放進目前的專案素材庫（檔案本來就在這台裝置上，不用重新上傳）；回傳專案裡的素材 */
export async function useCommonInProject(e: CommonEntry): Promise<MediaItem | null> {
  const have = useEditor.getState().data.media.find((m) => m.id === e.id);
  if (have?.url) return have;
  const hydrated = await hydrateLocalMedia({ media: [fromEntry(e)] } as unknown as ProjectData);
  const item = hydrated.media[0];
  if (!item?.url) return null;
  useEditor.getState().commit((d) => (d.media.some((m) => m.id === item.id) ? { ...d, media: d.media.map((m) => (m.id === item.id ? { ...m, url: item.url } : m)) } : { ...d, media: [...d.media, item] }));
  return item;
}

/** 我的常用：Logo、片頭、常用音效放在這裡，開新專案也能直接用 */
export function CommonLibrary() {
  const toast = useToast();
  const common = useCommon();
  const { list, remove } = common;
  const media = useEditor((s) => s.data.media);
  const inProject = useMemo(() => new Set(media.map((m) => m.id)), [media]);
  const [tab, setTab] = useState<CommonTab>('all');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<CommonEntry | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);

  // 這台裝置上還有哪些檔案：沒有的就是缺檔（換瀏覽器、清過資料、匯入別台的清單）
  const [have, setHave] = useState<Set<string> | null>(null);
  useEffect(() => {
    let live = true;
    void listStored().then((l) => live && setHave(new Set(l.map((f) => f.key)))).catch(() => live && setHave(null));
    return () => {
      live = false;
    };
  }, [list]);
  const missing = useMemo(() => (have ? missingIds(list, have) : new Set<string>()), [list, have]);
  const shown = useMemo(() => searchCommon(list, tab, query), [list, tab, query]);
  const tabCount = (t: CommonTab) => list.filter((e) => t === 'all' || e.kind === t).length;

  const use = async (e: CommonEntry, how: 'add' | 'overlay' | 'put') => {
    if (missing.has(e.id)) return toast('這個素材的檔案不在這台裝置上，請先到「上傳」分頁選回原檔，或從清單移除', 'error');
    const m = await useCommonInProject(e);
    if (!m) return toast('這台裝置找不到這個素材的檔案，可能被清除過', 'error');
    if (how === 'add') addToTimeline(m);
    else if (how === 'overlay') addToOverlay(m);
    else toast(`已放進這個專案的素材庫：${m.name}`, 'success');
  };

  const clearMissing = () => {
    const ids = [...missing];
    common.replace(list.filter((e) => !missing.has(e.id)));
    toast(`已從常用清掉 ${ids.length} 個找不到檔案的項目`, 'success');
  };
  const exportList = () => {
    const url = URL.createObjectURL(new Blob([exportCommon(list)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = '我的常用素材清單.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(`已匯出 ${list.length} 個常用素材的清單（只有清單，不含檔案本身）`, 'success');
  };
  const importList = async (file: File) => {
    if (file.size > 2_000_000) return toast('這個檔案太大，不像是常用清單', 'error');
    const r = importCommon(loadCommon(), await file.text());
    if (!r) return toast('這不是「我的常用」匯出的清單檔', 'error');
    if (!common.replace(r.list)) return toast('存不下清單（瀏覽器空間不夠）', 'error');
    toast(`匯入 ${r.added} 個${r.skipped ? `、略過 ${r.skipped} 個已經有的` : ''}${r.overflow ? `、${r.overflow} 個超過 60 個上限放不下` : ''}。檔案本身不在清單裡，沒有檔案的會標「缺檔」`, r.added ? 'success' : 'info');
  };

  return (
    <div data-testid="common-panel">
      <h2 className="text-sm font-extrabold">我的常用</h2>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">
        在素材庫的「素材資訊」按「加入我的常用」，Logo、片頭、常用音效就會出現在這裡，每個專案都能直接用，不用重新找檔案。清單只存在這台裝置的瀏覽器，最多 60 個。
      </p>
      {list.length > 0 && (
        <div className="mt-3 space-y-2">
          <label className="flex h-9 items-center gap-2 rounded-xl border border-line bg-surface px-3 focus-within:border-brand">
            <Search className="size-3.5 shrink-0 text-ink-mute" />
            <input aria-label="搜尋常用" data-testid="common-search" className="min-w-0 flex-1 bg-transparent text-xs outline-none" placeholder="搜尋名稱、別名、備註" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="類型">
            {([['all', '全部'], ['video', '影片'], ['image', '圖片'], ['audio', '音訊']] as [CommonTab, string][]).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={tab === id} data-testid={`common-tab-${id}`} onClick={() => setTab(id)} className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${tab === id ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`}>
                {label} {tabCount(id)}
              </button>
            ))}
            <span className="ml-auto flex gap-1">
              <button type="button" onClick={exportList} data-testid="common-export" className="rounded-lg bg-sunken p-1.5 text-ink-soft hover:text-brand" aria-label="匯出常用清單" title="匯出清單（換瀏覽器或電腦時用）"><Download className="size-3.5" /></button>
              <button type="button" onClick={() => fileIn.current?.click()} data-testid="common-import" className="rounded-lg bg-sunken p-1.5 text-ink-soft hover:text-brand" aria-label="匯入常用清單" title="匯入清單"><Upload className="size-3.5" /></button>
            </span>
          </div>
          {missing.size > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-brand/30 bg-brand-soft/40 p-2 text-[11px]" role="alert" data-testid="common-missing">
              <span className="min-w-0 flex-1 leading-relaxed"><b>{missing.size} 個找不到檔案</b>（清過瀏覽器資料，或是從別台匯入）。選回原檔後再加入常用，或把它們清掉。</span>
              <button type="button" onClick={clearMissing} data-testid="common-clear-missing" className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-brand px-2 py-1 font-bold text-white hover:bg-brand-hover"><Trash2 className="size-3" />清掉</button>
            </div>
          )}
        </div>
      )}
      <input ref={fileIn} type="file" accept="application/json,.json" className="hidden" data-testid="common-import-file" onChange={(e) => (e.target.files?.[0] && void importList(e.target.files[0]), (e.target.value = ''))} />
      {list.length === 0 && (
        <div className="py-8 text-center text-xs text-ink-mute" data-testid="common-empty">
          <p>還沒有常用素材</p>
          <button type="button" onClick={() => fileIn.current?.click()} className="mt-2 font-bold text-brand hover:underline">匯入之前匯出的清單</button>
        </div>
      )}
      {list.length > 0 && shown.length === 0 && <p className="py-6 text-center text-xs text-ink-mute" data-testid="common-none">沒有符合的項目</p>}
      <div className="mt-3 space-y-2" data-testid="common-list">
        {shown.map((e, i) => {
          const Icon = e.kind === 'video' ? Film : e.kind === 'image' ? ImageIcon : Music;
          const gone = missing.has(e.id);
          return (
            <div key={e.id} data-testid={`common-${e.id}`} className={`group rounded-xl border bg-surface p-1.5 ${e.pinned ? 'border-amber-300' : 'border-line'} ${gone ? 'opacity-70' : ''}`}>
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => setPreviewing(e)} disabled={gone} aria-label={`預覽「${displayName(e)}」`} data-testid={`common-preview-${e.id}`} className="relative grid h-12 w-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-sunken">
                  {e.thumb ? <img src={e.thumb} alt="" className="h-full w-full object-cover" /> : <Icon className="size-5 text-ink-mute" />}
                  {e.kind !== 'image' && <span className="absolute right-0.5 bottom-0.5 rounded bg-white/90 px-1 text-[9px] font-bold text-[#16171b]">{formatTime(e.duration)}</span>}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1 truncate text-xs font-bold">
                    {e.pinned && <Pin className="size-3 shrink-0 fill-amber-400 text-amber-500" aria-label="已釘選" />}
                    <span className="truncate" data-testid="common-name">{displayName(e)}</span>
                  </div>
                  <div className="truncate text-[10px] text-ink-mute">
                    {gone && <span className="mr-1 rounded bg-red-100 px-1 font-bold text-red-700" data-testid="common-gone">缺檔</span>}
                    {e.alias ? `原名 ${e.name}・` : ''}{inProject.has(e.id) ? '已在這個專案' : e.local?.fileName}
                  </div>
                  {e.note && <div className="truncate text-[10px] text-ink-soft" title={e.note}>📝 {e.note}</div>}
                </div>
                {!inProject.has(e.id) && (
                  <button type="button" className="rounded-lg border border-line px-2 py-1 text-[11px] font-bold text-ink-soft hover:border-brand/50 hover:text-brand" onClick={() => void use(e, 'put')} title="只放進這個專案的素材庫，先不加到時間軸">
                    放進素材庫
                  </button>
                )}
                {e.kind !== 'audio' && (
                  <button type="button" onClick={() => void use(e, 'overlay')} className="grid size-8 shrink-0 place-items-center rounded-lg border border-line text-ink-soft hover:border-brand/50 hover:text-brand" aria-label="疊加到播放頭" title="疊加到播放頭">
                    <Layers className="size-4" />
                  </button>
                )}
                <button type="button" onClick={() => void use(e, 'add')} data-testid={`common-add-${e.id}`} className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand text-white hover:bg-brand-hover" aria-label="加到時間軸" title="加到時間軸">
                  <Plus className="size-4" />
                </button>
              </div>
              <div className="mt-1 flex items-center justify-end gap-0.5 text-ink-mute">
                <button type="button" onClick={() => common.patch(e.id, { pinned: !e.pinned })} aria-pressed={!!e.pinned} aria-label={e.pinned ? '取消釘選' : '釘選到最前面'} title={e.pinned ? '取消釘選' : '釘選到最前面'} data-testid={`common-pin-${e.id}`} className={`rounded-lg p-1 hover:bg-sunken ${e.pinned ? 'text-amber-500' : 'hover:text-ink'}`}><Pin className="size-3.5" /></button>
                <button type="button" onClick={() => common.move(e.id, -1)} disabled={query !== '' || tab !== 'all' || i === 0} aria-label="往前移" title={query || tab !== 'all' ? '清掉搜尋和分頁才能調整順序' : '往前移'} data-testid={`common-up-${e.id}`} className="rounded-lg p-1 hover:bg-sunken hover:text-ink disabled:opacity-30"><ArrowUp className="size-3.5" /></button>
                <button type="button" onClick={() => common.move(e.id, 1)} disabled={query !== '' || tab !== 'all' || i === shown.length - 1} aria-label="往後移" title={query || tab !== 'all' ? '清掉搜尋和分頁才能調整順序' : '往後移'} data-testid={`common-down-${e.id}`} className="rounded-lg p-1 hover:bg-sunken hover:text-ink disabled:opacity-30"><ArrowDown className="size-3.5" /></button>
                <button type="button" onClick={() => setEditing(editing === e.id ? null : e.id)} aria-label="改名與備註" title="改名與備註" data-testid={`common-edit-${e.id}`} className="rounded-lg p-1 hover:bg-sunken hover:text-ink"><Pencil className="size-3.5" /></button>
                <button type="button" onClick={() => remove(e.id)} className="rounded-lg p-1 hover:bg-red-50 hover:text-red-600" aria-label="從我的常用移除" title="從我的常用移除（原素材和檔案不會被刪）" data-testid={`common-remove-${e.id}`}><X className="size-3.5" /></button>
              </div>
              {editing === e.id && <EditRow e={e} onSave={(p) => (common.patch(e.id, p), setEditing(null))} />}
            </div>
          );
        })}
      </div>
      {previewing && <CommonPreview e={previewing} onClose={() => setPreviewing(null)} />}
    </div>
  );
}

function EditRow({ e, onSave }: { e: CommonEntry; onSave: (p: { alias: string; note: string }) => void }) {
  const [alias, setAlias] = useState(e.alias ?? '');
  const [note, setNote] = useState(e.note ?? '');
  const input = 'h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs outline-none focus:border-brand';
  return (
    <div className="mt-1.5 space-y-1.5 rounded-lg bg-sunken/70 p-2" data-testid="common-edit-row">
      <input autoFocus aria-label="顯示名稱" data-testid="common-alias" className={input} placeholder={`顯示名稱（原名 ${e.name}）`} maxLength={MAX_ALIAS} value={alias} onChange={(x) => setAlias(x.target.value)} />
      <input aria-label="備註" data-testid="common-note" className={input} placeholder="備註，例如：片頭 5 秒、品牌藍" maxLength={MAX_NOTE} value={note} onChange={(x) => setNote(x.target.value)} onKeyDown={(x) => x.key === 'Enter' && onSave({ alias, note })} />
      <div className="flex items-center justify-between">
        <span className="text-[10px] text-ink-mute">只改這裡的顯示，不會改到素材本身的名稱</span>
        <Button size="sm" onClick={() => onSave({ alias, note })} data-testid="common-edit-save">儲存</Button>
      </div>
    </div>
  );
}

/** 預覽常用素材：直接從這台裝置讀檔，不會把它放進目前的專案 */
function CommonPreview({ e, onClose }: { e: CommonEntry; onClose: () => void }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void hydrateLocalMedia({ media: [fromEntry(e)] } as unknown as ProjectData).then((d) => live && setUrl(d.media[0]?.url || null)).catch(() => live && setUrl(null));
    return () => {
      live = false;
    };
  }, [e]);
  return (
    <Modal open onClose={onClose} width="max-w-xl">
      <h2 className="truncate text-lg font-extrabold">{displayName(e)}</h2>
      <div className="mt-3 overflow-hidden rounded-2xl bg-black" data-testid="common-preview-box">
        {url === undefined ? (
          <p className="p-8 text-center text-xs text-white/70">讀取中…</p>
        ) : url === null ? (
          <p className="p-8 text-center text-xs text-white/70">讀不到檔案，可能被清除過</p>
        ) : e.kind === 'image' ? (
          <img src={url} alt={e.name} className="mx-auto max-h-80 object-contain" />
        ) : e.kind === 'video' ? (
          <video src={url} controls playsInline className="mx-auto max-h-80 w-full" />
        ) : (
          <audio src={url} controls className="w-full" />
        )}
      </div>
      <p className="mt-2 text-[11px] text-ink-mute">{e.width && e.height ? `${e.width}×${e.height}・` : ''}{e.kind === 'image' ? '圖片' : formatTime(e.duration)}{e.note ? `・${e.note}` : ''}</p>
    </Modal>
  );
}

export const CommonIcon = Bookmark;

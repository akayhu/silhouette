import { useEffect, useMemo, useState } from 'react';
import { Bookmark, Film, ImageIcon, Layers, Music, Plus, X } from 'lucide-react';
import { addCommon, canBeCommon, fromEntry, loadCommon, removeCommon, saveCommon, type CommonEntry } from '../../lib/commonMedia';
import { formatTime } from '../../lib/format';
import { hydrateLocalMedia } from '../../lib/localMedia';
import type { MediaItem, ProjectData } from '../../lib/types';
import { useToast } from '../../components/ui';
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
    add: (m: MediaItem) => (canBeCommon(m) ? update((l) => addCommon(l, m)) : false),
    remove: (id: string) => update((l) => removeCommon(l, id)),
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
  const { list, remove } = useCommon();
  const media = useEditor((s) => s.data.media);
  const inProject = useMemo(() => new Set(media.map((m) => m.id)), [media]);

  const use = async (e: CommonEntry, how: 'add' | 'overlay' | 'put') => {
    const m = await useCommonInProject(e);
    if (!m) return toast('這台裝置找不到這個素材的檔案，可能被清除過', 'error');
    if (how === 'add') addToTimeline(m);
    else if (how === 'overlay') addToOverlay(m);
    else toast(`已放進這個專案的素材庫：${m.name}`, 'success');
  };

  return (
    <>
      <h2 className="text-sm font-extrabold">我的常用</h2>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">
        在素材庫的「素材資訊」按「加入我的常用」，Logo、片頭、常用音效就會出現在這裡，每個專案都能直接用，不用重新找檔案。清單只存在這台裝置。
      </p>
      {list.length === 0 && <p className="py-8 text-center text-xs text-ink-mute" data-testid="common-empty">還沒有常用素材</p>}
      <div className="mt-3 space-y-2" data-testid="common-list">
        {list.map((e) => {
          const Icon = e.kind === 'video' ? Film : e.kind === 'image' ? ImageIcon : Music;
          return (
            <div key={e.id} className="group flex items-center gap-3 rounded-xl border border-line bg-surface p-1.5">
              <div className="relative grid h-12 w-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-sunken">
                {e.thumb ? <img src={e.thumb} alt="" className="h-full w-full object-cover" /> : <Icon className="size-5 text-ink-mute" />}
                {e.kind !== 'image' && <span className="absolute right-0.5 bottom-0.5 rounded bg-white/90 px-1 text-[9px] font-bold text-[#16171b]">{formatTime(e.duration)}</span>}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-bold">{e.name}</div>
                <div className="text-[10px] text-ink-mute">{inProject.has(e.id) ? '已在這個專案' : e.local?.fileName}</div>
              </div>
              {!inProject.has(e.id) && (
                <button type="button" className="rounded-lg border border-line px-2 py-1 text-[11px] font-bold text-ink-soft hover:border-brand/50 hover:text-brand" onClick={() => void use(e, 'put')} data-testid={`common-put-${e.id}`}>
                  放進素材庫
                </button>
              )}
              {e.kind !== 'audio' && (
                <button type="button" onClick={() => void use(e, 'overlay')} className="grid size-8 shrink-0 place-items-center rounded-lg border border-line text-ink-soft hover:border-brand/50 hover:text-brand" aria-label="疊加到主軌上方" title="疊加到主軌上方">
                  <Layers className="size-4" />
                </button>
              )}
              <button type="button" onClick={() => void use(e, 'add')} className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand text-white hover:bg-brand-hover" aria-label="加到時間軸" data-testid={`common-add-${e.id}`}>
                <Plus className="size-4" />
              </button>
              <button type="button" onClick={() => remove(e.id)} className="rounded-lg p-1.5 text-ink-mute hover:bg-red-50 hover:text-red-600" aria-label="從我的常用移除" title="從我的常用移除（素材本身不會刪）">
                <X className="size-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}

export const CommonIcon = Bookmark;

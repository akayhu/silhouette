import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { BUILTINS, renderBuiltin } from '../lib/builtinMedia';
import { uid } from '../lib/format';
import { saveLocalFile } from '../lib/localMedia';
import { aspectSize } from '../lib/timeline';
import type { MediaItem } from '../lib/types';
import { Button, Modal, useToast } from '../components/ui';
import { imageThumb } from './panels/MediaPanel';
import { useEditor } from './store';

const FOLDER = '內建素材';

/** 內建背景與特效素材：用程式畫出來，沒有版權、不用下載，點一下加進素材庫 */
export function BuiltinDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const aspect = useEditor((s) => s.data.aspect);
  const media = useEditor((s) => s.data.media);
  const { width, height } = aspectSize(aspect, 720);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const urls: string[] = [];
    void (async () => {
      const small = aspectSize(aspect, 180);
      for (const b of BUILTINS) {
        const blob = await renderBuiltin(b.id, small.width, small.height).catch(() => null);
        if (!blob || !alive) continue;
        const url = URL.createObjectURL(blob);
        urls.push(url);
        setPreviews((p) => ({ ...p, [b.id]: url }));
      }
    })();
    return () => {
      alive = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [aspect]);

  const has = (id: string) => media.some((m) => m.builtin === id);

  const add = async (ids: string[]) => {
    const todo = ids.filter((id) => !has(id));
    if (!todo.length) return toast('這些已經在素材庫了', 'info');
    setBusy(ids.join(','));
    try {
      const items: MediaItem[] = [];
      for (const id of todo) {
        const spec = BUILTINS.find((b) => b.id === id)!;
        const blob = await renderBuiltin(id, width, height);
        const mid = uid();
        const saved = await saveLocalFile(mid, blob, `${spec.name}.png`);
        const preview = URL.createObjectURL(blob);
        const thumb = await imageThumb(preview);
        URL.revokeObjectURL(preview);
        items.push({ id: mid, name: spec.name, kind: 'image', url: saved.url, duration: 3, width, height, origin: 'upload', thumb, local: saved.local, builtin: id, folder: FOLDER, added: Date.now() });
      }
      useEditor.getState().commit((d) => ({ ...d, media: [...d.media, ...items] }));
      toast(`已加入 ${items.length} 個內建素材，在「素材」分頁的「${FOLDER}」資料夾裡`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const groups = ['背景', '特效', '倒數'] as const;
  return (
    <Modal open onClose={onClose} width="max-w-lg">
      <h2 className="text-lg font-bold">內建背景與特效素材</h2>
      <p className="mt-1 text-xs leading-relaxed text-ink-mute">全部是程式當場畫出來的，沒有版權、不用下載。加進素材庫後跟一般圖片一樣用；特效類用「疊加」會自動蓋滿畫面並套上適合的混合模式。</p>
      <div className="mt-3 max-h-[55vh] space-y-4 overflow-auto pr-1">
        {groups.map((g) => {
          const list = BUILTINS.filter((b) => b.group === g);
          return (
            <section key={g} aria-label={g}>
              <div className="mb-1.5 flex items-center justify-between">
                <h3 className="text-xs font-extrabold text-ink-soft">{g}</h3>
                {g === '倒數' && (
                  <button type="button" data-testid="builtin-add-count" className="text-[11px] font-bold text-brand hover:underline disabled:opacity-50" disabled={!!busy} onClick={() => void add(list.map((b) => b.id))}>
                    全部加入
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {list.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    data-testid={`builtin-${b.id}`}
                    disabled={!!busy || has(b.id)}
                    onClick={() => void add([b.id])}
                    className="group overflow-hidden rounded-xl border border-line bg-surface text-left transition hover:border-brand/50 disabled:opacity-60"
                    title={b.hint}
                  >
                    <div className="grid aspect-video place-items-center bg-[repeating-conic-gradient(#e5e5e8_0%_25%,#fff_0%_50%)] bg-[length:12px_12px]">
                      {previews[b.id] ? <img src={previews[b.id]} alt="" className="h-full w-full object-cover" /> : <Loader2 className="size-4 animate-spin text-ink-mute" />}
                    </div>
                    <div className="px-2 py-1.5">
                      <div className="truncate text-[11px] font-bold">{b.name}</div>
                      <div className="text-[10px] text-ink-mute">{has(b.id) ? '已加入' : busy?.split(',').includes(b.id) ? '加入中…' : '點一下加入'}</div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
      <div className="mt-4 flex justify-end">
        <Button variant="secondary" onClick={onClose}>完成</Button>
      </div>
    </Modal>
  );
}

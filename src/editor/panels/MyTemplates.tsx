import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button, useToast } from '../../components/ui';
import { captureTemplate, loadTemplates, MAX_TEMPLATES, saveTemplates, applyTemplate, type UserTemplate } from '../../lib/userTemplates';
import { useEditor } from '../store';

const summary = (t: UserTemplate) =>
  [t.captionStyle && '字幕樣式', t.cards.length && `圖卡 ${t.cards.length}`, t.stickers.length && `貼紙／圖形／特效 ${t.stickers.length}`, t.music && `配樂「${t.music.media.name}」`, t.filter && '濾鏡', t.backdrop && '背景']
    .filter(Boolean)
    .join('、') || '沒有內容';

/** 自己的模板：固定拍同一系列時，把樣式存起來重複套用 */
export function MyTemplates() {
  const toast = useToast();
  const [list, setList] = useState(loadTemplates);
  const [name, setName] = useState('');

  const update = (next: UserTemplate[]) => {
    if (!saveTemplates(next)) return toast('瀏覽器空間不足或不允許儲存，沒有存成功', 'error');
    setList(next);
    return true;
  };
  const save = () => {
    if (list.length >= MAX_TEMPLATES) return toast(`最多 ${MAX_TEMPLATES} 個，請先刪掉不用的`, 'info');
    const t = captureTemplate(useEditor.getState().data, name);
    if (summary(t) === '沒有內容') return toast('這個專案還沒有可以存的樣式（字幕、圖卡、貼紙、配樂等）', 'info');
    if (update([t, ...list])) (setName(''), toast(`已存成「${t.name}」`, 'success'));
  };
  const apply = (t: UserTemplate) => {
    const { data, commit } = useEditor.getState();
    if (!data.clips.length) return toast('先加入影片再套用', 'info');
    commit((d) => applyTemplate(d, t));
    toast(`已套用「${t.name}」，不滿意可以按 ⌘Z 復原`, 'success');
  };

  return (
    <section>
      <h2 className="text-sm font-extrabold">我的模板</h2>
      <p className="mt-1 text-xs leading-relaxed text-ink-mute">把目前的字幕樣式、圖卡、貼紙、特效、內建配樂、濾鏡和背景存起來，下一支影片一鍵套用。存在這台瀏覽器，不包含影片和你上傳的檔案。</p>
      <div className="mt-3 flex gap-2">
        <input aria-label="模板名稱" className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 text-sm" placeholder="例如：美食系列" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />
        <Button size="sm" onClick={save}>存目前樣式</Button>
      </div>
      <ul className="mt-3 space-y-2">
        {list.map((t) => (
          <li key={t.id} className="rounded-xl border border-line p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-bold">{t.name}</span>
              <button aria-label={`刪除模板 ${t.name}`} className="text-ink-mute hover:text-red-600" onClick={() => update(list.filter((x) => x.id !== t.id))}>
                <Trash2 className="size-4" />
              </button>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">{summary(t)}</p>
            <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={() => apply(t)}>套用</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

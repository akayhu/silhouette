import { useMemo, useRef, useState } from 'react';
import { Copy, Download, Pin, PinOff, RefreshCw, Trash2, Upload } from 'lucide-react';
import { StylePreview } from '../../components/StylePreview';
import { Button, useToast } from '../../components/ui';
import { uid } from '../../lib/format';
import { totalDuration } from '../../lib/timeline';
import {
  SORT_LABELS, agoLabel, anchorWarnings, dateLabel, defaultName, duplicateTemplate, exportTemplates, markUsed, mergeImport, nameTaken, parseImport, renameTemplate, searchTemplates, sortTemplates, togglePinned, uniqueName, updateTemplate, type TemplateSort,
} from '../../lib/templateLibrary';
import { ALL_TEMPLATE_PARTS, PART_NAMES, applyTemplate, captureTemplate, loadTemplates, MAX_TEMPLATES, saveTemplates, templateImpact, type TemplatePart, type UserTemplate } from '../../lib/userTemplates';
import { useEditor } from '../store';

const summary = (t: UserTemplate) =>
  [t.captionStyle && '字幕樣式', t.cards.length && `圖卡 ${t.cards.length}`, t.stickers.length && `貼紙／圖形／特效 ${t.stickers.length}`, t.music && `配樂「${t.music.media.name}」`, t.filter && '濾鏡', t.backdrop && '背景']
    .filter(Boolean)
    .join('、') || '沒有內容';

const PARTS = Object.keys(PART_NAMES) as TemplatePart[];
/** 這個模板裡實際有東西的項目 */
const partsIn = (t: UserTemplate): Record<TemplatePart, boolean> => ({ caption: !!t.captionStyle, cards: t.cards.length > 0, stickers: t.stickers.length > 0, music: !!t.music, filter: !!t.filter, backdrop: !!t.backdrop });
const BACKUP_KEY = 'pianke.templatesBackup';
const BACKUP_DAYS = 30;

function Checks({ parts, set, only, testid }: { parts: Record<TemplatePart, boolean>; set: (p: Record<TemplatePart, boolean>) => void; only?: Record<TemplatePart, boolean>; testid: string }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1" data-testid={testid}>
      {PARTS.filter((k) => !only || only[k]).map((k) => (
        <label key={k} className="flex items-center gap-1 text-[11px]">
          <input type="checkbox" className="accent-brand" data-testid={`${testid}-${k}`} checked={parts[k]} onChange={(e) => set({ ...parts, [k]: e.target.checked })} />
          {PART_NAMES[k]}
        </label>
      ))}
    </div>
  );
}

/** 自己的模板：固定拍同一系列時，把樣式存起來重複套用 */
export function MyTemplates() {
  const toast = useToast();
  const [list, setList] = useState(loadTemplates);
  const [name, setName] = useState('');
  const [saveParts, setSaveParts] = useState(ALL_TEMPLATE_PARTS);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<TemplateSort>('recent');
  const [applyId, setApplyId] = useState<string | null>(null);
  const [applyParts, setApplyParts] = useState(ALL_TEMPLATE_PARTS);
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [pending, setPending] = useState<UserTemplate[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [backedUp, setBackedUp] = useState(() => Number(localStorage.getItem(BACKUP_KEY)) || 0);
  const now = Date.now();
  const shown = useMemo(() => sortTemplates(searchTemplates(list, q), sort), [list, q, sort]);
  const data = useEditor((s) => s.data);
  const duration = totalDuration(data);
  const needBackup = list.length > 0 && now - backedUp > BACKUP_DAYS * 86400000;

  const update = (next: UserTemplate[]) => {
    if (!saveTemplates(next)) {
      toast('瀏覽器空間不足或不允許儲存，沒有存成功', 'error');
      return false;
    }
    setList(next);
    return true;
  };
  /** 動了清單之後給「復原」：換回動之前的清單 */
  const undoable = (text: string, before: UserTemplate[]) => toast(text, 'success', { label: '復原', run: () => void update(before) });

  const wanted = name.trim();
  const dup = wanted ? nameTaken(list, wanted) : false;
  const save = () => {
    if (list.length >= MAX_TEMPLATES) return toast(`最多 ${MAX_TEMPLATES} 個，請先刪掉不用的`, 'info');
    const t = captureTemplate(useEditor.getState().data, uniqueName(list, wanted || defaultName(Date.now())), saveParts);
    if (summary(t) === '沒有內容') return toast('勾選的項目在這個專案裡都是空的，沒有可以存的東西', 'info');
    if (update([t, ...list])) (setName(''), toast(`已存成「${t.name}」`, 'success'));
  };

  const openApply = (t: UserTemplate) => {
    if (applyId === t.id) return setApplyId(null);
    setApplyId(t.id);
    setApplyParts(partsIn(t));
  };
  const apply = (t: UserTemplate) => {
    const { data: d, commit } = useEditor.getState();
    if (!d.clips.length) return toast('先加入影片再套用', 'info');
    const parts = Object.fromEntries(PARTS.map((k) => [k, applyParts[k] && partsIn(t)[k]])) as Record<TemplatePart, boolean>;
    if (!PARTS.some((k) => parts[k])) return toast('至少勾一項再套用', 'info');
    commit((x) => applyTemplate(x, t, parts));
    update(markUsed(list, t.id, Date.now()));
    setApplyId(null);
    toast(`已套用「${t.name}」`, 'success', { label: '復原', run: () => useEditor.getState().undo() });
  };
  const refresh = (t: UserTemplate) => {
    const fresh = captureTemplate(useEditor.getState().data, t.name, partsIn(t));
    if (summary(fresh) === '沒有內容') return toast('目前專案裡沒有這個模板有的那些項目，不更新', 'info');
    const before = list;
    if (update(updateTemplate(list, t.id, fresh))) undoable(`已用目前專案更新「${t.name}」`, before);
  };
  const commitRename = () => {
    if (!editId) return;
    const n = editName.trim();
    if (n && nameTaken(list, n, editId)) return toast('已經有同名的模板', 'info');
    if (n) update(renameTemplate(list, editId, n));
    setEditId(null);
  };

  const doExport = () => {
    const blob = new Blob([exportTemplates(list)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `我的模板-${dateLabel(Date.now()).replaceAll('/', '')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    localStorage.setItem(BACKUP_KEY, String(Date.now()));
    setBackedUp(Date.now());
    toast(`已匯出 ${list.length} 個模板`, 'success');
  };
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const r = parseImport(await file.text());
    if (r.error) return toast(r.error, 'error');
    if (!r.templates.length) return toast('檔案裡沒有可以匯入的模板', 'info');
    setPending(r.templates);
    if (r.dropped) toast(`有 ${r.dropped} 個格式不對的模板已略過`, 'info');
  };
  const doImport = (onSame: 'skip' | 'replace') => {
    if (!pending) return;
    const r = mergeImport(list, pending, onSame, MAX_TEMPLATES, uid, Date.now());
    const before = list;
    if (update(r.list)) {
      setPending(null);
      undoable(`匯入完成：新增 ${r.added}、取代 ${r.replaced}、略過 ${r.skipped}${r.overflow ? `、超過 ${MAX_TEMPLATES} 個上限放不下 ${r.overflow}` : ''}`, before);
    }
  };
  const sameCount = pending ? pending.filter((t) => list.some((x) => x.name === t.name)).length : 0;

  return (
    <section data-testid="my-templates">
      <h2 className="text-sm font-extrabold">我的模板</h2>
      <p className="mt-1 text-xs leading-relaxed text-ink-mute">把目前的字幕樣式、圖卡、貼紙、特效、內建配樂、濾鏡和背景存起來，下一支影片一鍵套用。存在這個瀏覽器裡，換電腦或清除資料就沒了，要換裝置請先匯出。只存設定，不存影片和上傳的檔案。</p>
      <div className="mt-3 flex gap-2">
        <input aria-label="模板名稱" data-testid="tpl-name" className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 text-sm" placeholder={`預設：${defaultName(now)}`} maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />
        <Button size="sm" onClick={save} data-testid="tpl-save">存目前樣式</Button>
      </div>
      {dup && <p className="mt-1 text-[11px] text-amber-700" data-testid="tpl-dup">已經有叫「{wanted}」的模板，存下去會自動加上編號。</p>}
      <div className="mt-2">
        <div className="mb-1 text-[11px] font-bold text-ink-soft">存哪些</div>
        <Checks parts={saveParts} set={setSaveParts} testid="save-parts" />
      </div>

      {needBackup && <p className="mt-3 rounded-lg bg-amber-50 p-2 text-[11px] text-amber-800" data-testid="tpl-backup">{backedUp ? `上次備份是 ${agoLabel(backedUp, now)}。` : '還沒備份過。'}模板只存在這個瀏覽器，建議匯出一份。</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input aria-label="搜尋模板" data-testid="tpl-search" className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 text-xs" placeholder="搜尋名稱" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="排序" data-testid="tpl-sort" value={sort} onChange={(e) => setSort(e.target.value as TemplateSort)} className="h-8 rounded-lg border border-line bg-surface px-1 text-xs">
          {(Object.keys(SORT_LABELS) as TemplateSort[]).map((k) => <option key={k} value={k}>{SORT_LABELS[k]}</option>)}
        </select>
        <Button size="sm" variant="secondary" disabled={!list.length} onClick={doExport} data-testid="tpl-export"><Download className="size-3.5" /> 匯出</Button>
        <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()} data-testid="tpl-import"><Upload className="size-3.5" /> 匯入</Button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" data-testid="tpl-file" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
      </div>

      {pending && (
        <div className="mt-2 rounded-xl border border-brand/40 bg-brand-soft/40 p-3 text-xs" data-testid="tpl-pending">
          <p>檔案裡有 {pending.length} 個模板{sameCount ? `，其中 ${sameCount} 個跟現有的同名` : ''}。目前 {list.length}/{MAX_TEMPLATES} 個。</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => doImport('skip')} data-testid="tpl-import-skip">匯入（同名略過）</Button>
            {sameCount > 0 && <Button size="sm" variant="secondary" onClick={() => doImport('replace')} data-testid="tpl-import-replace">匯入（同名取代）</Button>}
            <Button size="sm" variant="secondary" onClick={() => setPending(null)}>取消</Button>
          </div>
        </div>
      )}

      {list.length > 0 && !shown.length && <p className="mt-3 text-xs text-ink-mute">沒有符合「{q}」的模板。</p>}
      <ul className="mt-3 space-y-2" data-testid="tpl-list">
        {shown.map((t) => {
          const open = applyId === t.id;
          const impact = open ? templateImpact(data, t, Object.fromEntries(PARTS.map((k) => [k, applyParts[k] && partsIn(t)[k]])) as Record<TemplatePart, boolean>) : null;
          const warns = open ? anchorWarnings(t, duration) : [];
          return (
            <li key={t.id} className="rounded-xl border border-line p-3" data-testid={`tpl-${t.name}`}>
              <div className="flex items-center justify-between gap-2">
                {editId === t.id ? (
                  <input autoFocus aria-label="新名稱" data-testid="tpl-rename" className="h-7 min-w-0 flex-1 rounded border border-line bg-surface px-1.5 text-sm" maxLength={30} value={editName} onChange={(e) => setEditName(e.target.value)} onBlur={commitRename} onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setEditId(null); }} />
                ) : (
                  <button type="button" className="min-w-0 flex-1 truncate text-left text-sm font-bold hover:text-brand" title="點一下改名" data-testid={`tpl-title-${t.id}`} onClick={() => (setEditId(t.id), setEditName(t.name))}>{t.pinned ? '📌 ' : ''}{t.name}</button>
                )}
                <button aria-label={t.pinned ? `取消釘選 ${t.name}` : `釘選 ${t.name}`} data-testid={`tpl-pin-${t.id}`} className="text-ink-mute hover:text-brand" onClick={() => update(togglePinned(list, t.id))}>{t.pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}</button>
                <button aria-label={`複製模板 ${t.name}`} data-testid={`tpl-dup-${t.id}`} className="text-ink-mute hover:text-brand" onClick={() => { if (list.length >= MAX_TEMPLATES) return toast(`最多 ${MAX_TEMPLATES} 個`, 'info'); update(duplicateTemplate(list, t.id, uid(), Date.now(), MAX_TEMPLATES)); }}><Copy className="size-4" /></button>
                <button aria-label={`用目前專案更新 ${t.name}`} data-testid={`tpl-refresh-${t.id}`} className="text-ink-mute hover:text-brand" onClick={() => refresh(t)}><RefreshCw className="size-4" /></button>
                <button aria-label={`刪除模板 ${t.name}`} data-testid={`tpl-del-${t.id}`} className="text-ink-mute hover:text-red-600" onClick={() => { const before = list; if (update(list.filter((x) => x.id !== t.id))) undoable(`已刪除「${t.name}」`, before); }}><Trash2 className="size-4" /></button>
              </div>
              {t.captionStyle && (
                <div className="mt-2 flex items-center justify-center rounded-lg bg-neutral-700 py-2" data-testid="tpl-preview">
                  <StylePreview style={t.captionStyle} text="範例字幕" size={16} />
                </div>
              )}
              <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">{summary(t)}</p>
              <p className="mt-0.5 text-[10px] text-ink-mute" data-testid="tpl-meta">
                {t.createdAt ? `建立 ${dateLabel(t.createdAt)}` : '舊的模板'}
                {t.usedAt ? `　最近用 ${agoLabel(t.usedAt, now)}，共 ${t.uses ?? 1} 次` : '　還沒用過'}
              </p>
              <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={() => openApply(t)} data-testid={`tpl-apply-${t.id}`}>{open ? '收起' : '套用…'}</Button>
              {open && impact && (
                <div className="mt-2 rounded-lg bg-sunken p-2" data-testid="tpl-apply-box">
                  <Checks parts={applyParts} set={setApplyParts} only={partsIn(t)} testid="apply-parts" />
                  <p className="mt-2 text-[11px] text-ink-soft" data-testid="tpl-impact">
                    會改到：{[impact.captions && `${impact.captions} 句字幕的樣式`, impact.cards && `加 ${impact.cards} 張圖卡`, impact.stickers && `加 ${impact.stickers} 個貼紙／特效`, impact.music && '換掉背景音樂', impact.clips && `${impact.clips} 個片段的濾鏡`, impact.backdrop && '換背景'].filter(Boolean).join('、') || '沒有東西'}。
                  </p>
                  {impact.locked.length > 0 && <p className="mt-1 text-[11px] text-amber-700">{impact.locked.join('、')}的軌道鎖定中，不會套。</p>}
                  {warns.map((w) => <p key={w} className="mt-1 text-[11px] text-amber-700" data-testid="tpl-anchor-warn">⚠ {w}</p>)}
                  <Button size="sm" className="mt-2 w-full" onClick={() => apply(t)} data-testid="tpl-apply-go">套用</Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

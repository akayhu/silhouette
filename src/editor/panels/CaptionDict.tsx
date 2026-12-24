import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { applyRulesToCaptions, exportCsv, importRules, isWholeWord, mergeRules, MAX_RULES, parseRulesLenient, previewRules, readGlobalRules, ruleHits, serializeRules, suggestRules, validateRows, writeGlobalRules, type DictPreview, type DictRule, type RuleError } from '../../lib/captionDict';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';

const cell = 'min-w-0 rounded border border-line bg-surface px-1.5 py-1 text-xs outline-none focus:border-brand disabled:opacity-50';
const clean = (rows: DictRule[], errs: Record<number, string>) => rows.filter((_, i) => !errs[i]);

function RuleTable({ rows, setRows, hits, disabled, id }: { rows: DictRule[]; setRows: (r: DictRule[]) => void; hits: number[]; disabled: boolean; id: string }) {
  const errs = validateRows(rows);
  const set = (i: number, patch: Partial<DictRule>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  return (
    <div data-testid={`${id}-table`}>
      <ul className="space-y-1.5">
        {rows.map((r, i) => (
          <li key={i} className={`rounded-lg border p-1.5 ${errs[i] ? 'border-red-300 bg-red-50/50' : 'border-line'} ${r.off ? 'opacity-60' : ''}`} data-testid={`${id}-row-${i}`}>
            <div className="flex items-center gap-1.5">
              <input type="checkbox" aria-label="啟用這筆" className="accent-brand" data-testid={`${id}-on-${i}`} checked={!r.off} disabled={disabled} onChange={(e) => set(i, { off: e.target.checked ? undefined : true })} />
              <input aria-label="錯字" placeholder="錯字" data-testid={`${id}-from-${i}`} className={`${cell} flex-1`} disabled={disabled} value={r.from} onChange={(e) => set(i, { from: e.target.value })} />
              <span className="text-ink-mute">→</span>
              <input aria-label="正確文字" placeholder="正確文字" data-testid={`${id}-to-${i}`} className={`${cell} flex-1`} disabled={disabled} value={r.to} onChange={(e) => set(i, { to: e.target.value })} />
              <span className="w-12 shrink-0 text-right text-[10px] tabular-nums text-ink-mute" title="目前字幕裡命中幾處" data-testid={`${id}-hits-${i}`}>{hits[i] ?? 0} 處</span>
              <button type="button" aria-label="刪除這筆" className="text-ink-mute hover:text-coral disabled:opacity-40" disabled={disabled} data-testid={`${id}-del-${i}`} onClick={() => setRows(rows.filter((_, k) => k !== i))}><Trash2 className="size-3.5" /></button>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 pl-5 text-[10px] text-ink-soft">
              <label className="flex items-center gap-1" title="前後不能緊接英文字母或數字（英文詞預設就是整詞）"><input type="checkbox" className="accent-brand" data-testid={`${id}-word-${i}`} checked={isWholeWord(r)} disabled={disabled} onChange={(e) => set(i, { word: e.target.checked })} />整詞</label>
              <label className="flex items-center gap-1"><input type="checkbox" className="accent-brand" data-testid={`${id}-case-${i}`} checked={!!r.ignoreCase} disabled={disabled} onChange={(e) => set(i, { ignoreCase: e.target.checked || undefined })} />不分大小寫</label>
              <select aria-label="位置" data-testid={`${id}-edge-${i}`} className="rounded border border-line bg-surface px-1 py-0.5" disabled={disabled} value={r.edge ?? ''} onChange={(e) => set(i, { edge: (e.target.value || undefined) as DictRule['edge'] })}>
                <option value="">任何位置</option><option value="start">只在句首</option><option value="end">只在句尾</option>
              </select>
              {errs[i] && <span className="font-bold text-red-600" data-testid={`${id}-err-${i}`}>{errs[i]}</span>}
            </div>
          </li>
        ))}
      </ul>
      <button type="button" className="mt-1.5 flex items-center gap-1 text-[11px] font-bold text-brand disabled:opacity-40" disabled={disabled || rows.length >= MAX_RULES} data-testid={`${id}-add`} onClick={() => setRows([...rows, { from: '', to: '' }])}><Plus className="size-3" />新增一筆</button>
    </div>
  );
}

/** 校正字典：表格編輯、比對選項、命中統計、預覽、全域＋專案、匯出入、從修改學習 */
export function CaptionDict({ locked, targetIds, scopeCount }: { locked: boolean; targetIds: Set<string>; scopeCount: number }) {
  const toast = useToast();
  const stored = useEditor((s) => s.data.captionDictionary);
  const captions = useEditor((s) => s.data.captions);
  const plain = useMemo(() => captions.filter((c) => !c.role), [captions]);
  const [rows, setRows] = useState<DictRule[]>(stored ?? []);
  const [globalRows, setGlobalRows] = useState<DictRule[]>(readGlobalRules);
  const [tab, setTab] = useState<'project' | 'global'>('project');
  const [mode, setMode] = useState<'table' | 'text'>('table');
  const [text, setText] = useState('');
  const [textErrors, setTextErrors] = useState<RuleError[]>([]);
  const [preview, setPreview] = useState<{ list: DictPreview[]; chosen: Set<string>; base: typeof captions } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => setRows(stored ?? []), [stored]);

  const cur = tab === 'project' ? rows : globalRows;
  const setCur = (r: DictRule[]) => (tab === 'project' ? setRows(r) : setGlobalRows(r));
  const errs = validateRows(cur);
  const merged = useMemo(() => mergeRules(clean(rows, validateRows(rows)).filter((r) => r.from.trim()), clean(globalRows, validateRows(globalRows)).filter((r) => r.from.trim())), [rows, globalRows]);
  const hits = useMemo(() => ruleHits(plain, cur), [plain, cur]);
  const dirty = tab === 'project' ? JSON.stringify(rows) !== JSON.stringify(stored ?? []) : JSON.stringify(globalRows) !== JSON.stringify(readGlobalRules());
  const suggestions = useMemo(() => suggestRules(plain.filter((c) => c.origText !== undefined && c.origText !== c.text).map((c) => ({ before: c.origText!, after: c.text })), merged), [plain, merged]);

  const switchMode = (m: 'table' | 'text') => {
    if (m === 'text') { setText(serializeRules(cur)); setTextErrors([]); }
    setMode(m);
  };
  const onText = (v: string) => {
    setText(v);
    const r = parseRulesLenient(v);
    setCur(r.rules); setTextErrors(r.errors);
  };
  const save = () => {
    const good = clean(cur, errs).filter((r) => r.from.trim());
    const dropped = cur.length - good.length;
    if (tab === 'project') {
      if (!ensureUnlocked('caption')) return;
      useEditor.getState().commit((d) => ({ ...d, captionDictionary: good }));
      toast(`已儲存專案字典 ${good.length} 筆${dropped ? `，${dropped} 筆有問題沒存` : ''}`, dropped ? 'info' : 'success');
    } else {
      writeGlobalRules(good); setGlobalRows(good);
      toast(`已儲存全域字典 ${good.length} 筆（存在這台電腦的瀏覽器，所有專案都會用）${dropped ? `，${dropped} 筆有問題沒存` : ''}`, dropped ? 'info' : 'success');
    }
  };
  const openPreview = () => {
    const list = previewRules(captions, targetIds, merged);
    if (!list.length) return toast(`範圍內（${scopeCount} 句）沒有命中任何規則`, 'info');
    setPreview({ list, chosen: new Set(list.map((p) => p.id)), base: captions });
  };
  const applyNow = (only?: Set<string>) => {
    if (!ensureUnlocked('caption')) return;
    let changed = 0;
    useEditor.getState().commit((d) => { const r = applyRulesToCaptions(d.captions, targetIds, merged, only); changed = r.changed; return r.changed ? { ...d, captions: r.captions } : d; });
    toast(changed ? `已校正 ${changed} 句，可以按 ⌘Z 復原` : '沒有需要校正的句子', changed ? 'success' : 'info');
    setPreview(null);
  };
  const doExport = () => {
    const name = tab === 'project' ? '專案字典' : '全域字典';
    const url = URL.createObjectURL(new Blob(['\uFEFF' + exportCsv(cur)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `${name}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`已匯出 ${cur.length} 筆`, 'success');
  };
  const doImport = async (f: File) => {
    try {
      if (f.size > 500_000) throw new Error('檔案太大了。');
      const r = importRules(await f.text(), cur);
      setCur([...cur, ...r.added]);
      toast(`匯入 ${r.added.length} 筆${r.skipped ? `，略過 ${r.skipped} 筆（已有、太長或超過 ${MAX_RULES} 筆）` : ''}${r.errors.length ? `，${r.errors.length} 行格式不對` : ''}；確認後按「儲存」`, r.added.length ? 'success' : 'info');
    } catch (e) { toast(e instanceof Error ? e.message : '匯入失敗', 'error'); }
  };
  const learn = (from: string, to: string) => {
    if (!ensureUnlocked('caption')) return;
    const next = [...(stored ?? []), { from, to }];
    useEditor.getState().commit((d) => ({ ...d, captionDictionary: next }));
    toast(`已把「${from}」→「${to}」加進專案字典`, 'success');
  };

  return (
    <div data-testid="caption-dict" className="space-y-3">
      <div>
        <h2 className="text-sm font-extrabold">人名與品牌校正字典</h2>
        <p className="mt-1 text-[11px] text-ink-soft">專案字典跟著這個專案；全域字典存在這台電腦、所有專案共用，同一個錯字以專案為準。辨識出新字幕時兩份都會自動套用。</p>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {(['project', 'global'] as const).map((t) => (
          <button key={t} type="button" data-testid={`dict-tab-${t}`} className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${tab === t ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`} onClick={() => { setTab(t); setMode('table'); }}>{t === 'project' ? `專案字典（${rows.length}）` : `全域字典（${globalRows.length}）`}</button>
        ))}
        <span className="flex-1" />
        <button type="button" data-testid="dict-mode" className="text-[11px] font-bold text-ink-soft hover:text-brand" onClick={() => switchMode(mode === 'table' ? 'text' : 'table')}>{mode === 'table' ? '改用文字編輯' : '改用表格編輯'}</button>
      </div>

      {mode === 'table' ? (
        <RuleTable rows={cur} setRows={setCur} hits={hits} disabled={tab === 'project' && locked} id={`dict-${tab}`} />
      ) : (
        <div>
          <textarea aria-label="字幕校正字典" data-testid="dict-text" className="h-32 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs outline-none focus:border-brand" disabled={tab === 'project' && locked} value={text} onChange={(e) => onText(e.target.value)} placeholder={'錯字 => 正確文字\nMac Book => MacBook ||忽略大小寫'} />
          <p className="mt-1 text-[10px] text-ink-mute">每行一筆。行尾可加 ||整詞,忽略大小寫,句首,句尾,停用。</p>
          {textErrors.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-[11px] text-red-600" data-testid="dict-text-errors">
              {textErrors.map((e) => <li key={e.line}>第 {e.line} 行：{e.message}（其他行照常保留）</li>)}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={(tab === 'project' && locked) || !dirty} data-testid="dict-save" onClick={save}>儲存{tab === 'project' ? '專案' : '全域'}字典</Button>
        <Button size="sm" variant="ghost" disabled={!cur.length} data-testid="dict-export" onClick={doExport}>匯出 CSV</Button>
        <Button size="sm" variant="ghost" data-testid="dict-import" onClick={() => file.current?.click()}>匯入</Button>
        <input ref={file} type="file" accept=".csv,.txt,text/csv,text/plain" className="hidden" aria-label="匯入字典檔" data-testid="dict-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void doImport(f); }} />
        {dirty && <span className="text-[11px] text-amber-700" data-testid="dict-dirty">還沒儲存</span>}
      </div>

      <div className="rounded-xl bg-sunken p-2.5">
        <p className="mb-1.5 text-[11px] font-extrabold text-ink-soft">校正字幕（範圍：{scopeCount} 句，用目前表格的專案＋全域規則）</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={locked || !merged.length || !scopeCount} data-testid="dict-preview" onClick={openPreview}>預覽會改什麼</Button>
          <Button size="sm" variant="ghost" disabled={locked || !merged.length || !scopeCount} data-testid="dict-apply" onClick={() => applyNow()}>直接套用</Button>
        </div>
      </div>

      {preview && (
        <div className="rounded-xl border border-brand bg-brand-soft/30 p-2.5 text-[11px]" data-testid="dict-preview-box">
          <p className="mb-1.5 font-extrabold">會改 {preview.list.length} 句（可取消不想改的）</p>
          <ul className="max-h-56 space-y-1 overflow-y-auto">
            {preview.list.map((p, i) => (
              <li key={p.id} className="rounded-lg bg-surface px-2 py-1" data-testid={`dict-prev-row-${i}`}>
                <label className="flex items-start gap-1.5">
                  <input type="checkbox" className="mt-0.5 accent-brand" data-testid={`dict-prev-check-${i}`} checked={preview.chosen.has(p.id)} onChange={(e) => { const s = new Set(preview.chosen); if (e.target.checked) s.add(p.id); else s.delete(p.id); setPreview({ ...preview, chosen: s }); }} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-ink-soft">{p.marks.reduce<ReactNode[]>((acc, [a, b], k) => { const prevEnd = k ? p.marks[k - 1][1] : 0; acc.push(p.before.slice(prevEnd, a), <mark key={k} className="rounded bg-amber-200 px-0.5">{p.before.slice(a, b)}</mark>); if (k === p.marks.length - 1) acc.push(p.before.slice(b)); return acc; }, [])}</span>
                    <span className="block">{p.after}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex gap-2">
            <Button size="sm" disabled={!preview.chosen.size} data-testid="dict-prev-apply" onClick={() => { if (useEditor.getState().data.captions !== preview.base) { setPreview(null); return toast('預覽之後字幕有變動，請重新預覽', 'info'); } applyNow(preview.chosen); }}>套用勾選的（{preview.chosen.size}）</Button>
            <Button size="sm" variant="ghost" onClick={() => setPreview(null)}>取消</Button>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-line p-2.5" data-testid="dict-learn">
        <p className="text-[11px] font-extrabold">從你的修改學習</p>
        {suggestions.length ? (
          <ul className="mt-1.5 space-y-1">
            {suggestions.map((s, i) => (
              <li key={s.from + s.to} className="flex items-center gap-2 text-[11px]" data-testid={`dict-sug-${i}`}>
                <span className="min-w-0 flex-1 truncate">「{s.from}」→「{s.to}」<span className="text-ink-mute">　改過 {s.count} 次</span></span>
                <button type="button" className="font-bold text-brand disabled:opacity-40" disabled={locked} data-testid={`dict-sug-add-${i}`} onClick={() => learn(s.from, s.to)}>加入專案字典</button>
              </li>
            ))}
          </ul>
        ) : <p className="mt-1 text-[11px] text-ink-mute" data-testid="dict-sug-none">在字幕清單裡改字之後，常改的「錯→對」會出現在這裡。（只記得這個版本之後的修改；用取代或工具改的不算。）</p>}
      </div>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Plus, Search } from 'lucide-react';
import { addCard, CARD_PRESETS, type CardKind } from '../../lib/cards';
import { aspectSize, captionTrackKeys, defaultCaptionStyle, isLocked, newCaption, userCaptionStyle } from '../../lib/timeline';
import type { CaptionStyle, ProjectData } from '../../lib/types';
import { CaptionReview } from './CaptionReview';
import { parseAss, parseLrc, CONTENT_LABELS } from '../../lib/captionExtra';
import { applyCaptionRules, formatCaptionTime, importCaptionCues, matchesCaption, mergeCaptions, orderedCaptions, parseCaptionRules, parseSubtitles, replaceCaptionText, serializeAss, serializeSubtitles, type SubtitleContent, serializeTranscript, shiftCaptions, splitCaptionText } from '../../lib/captions';
import { FLOWER_STYLES } from '../../lib/flowerStyles';
import { StylePreview } from '../../components/StylePreview';
import { Button, Modal } from '../../components/ui';
import { useEditor } from '../store';
import { ensureUnlocked, LockedBanner } from '../locks';
import { PanelNav, panelContentClass, PanelShell } from '../PanelNav';
import { CaptionRow } from './CaptionRow';
import { checkCaptions, ISSUE_LABELS, type IssueKind } from '../../lib/captionCheck';
import { arrangeList, cpsOf, currentCaptionId, deleteCaption, duplicateCaption, filterCounts, neighborId, nudgeCaption, reviewProgress, setReviewed, type ListFilter, type ListSort } from '../../lib/captionList';
import { uid } from '../../lib/format';
import { CaptionCheck } from './CaptionCheck';
import { CaptionTools } from './CaptionTools';

const presets: { name: string; style: Partial<CaptionStyle>; preview: React.CSSProperties }[] = [
  { name: '經典白字', style: {}, preview: { color: '#fff', WebkitTextStroke: '5px #1f1d2b', paintOrder: 'stroke' } },
  { name: '綜藝黃', style: { color: '#ffe14a', stroke: '#1f1d2b', animation: 'pop' }, preview: { color: '#ffe14a', WebkitTextStroke: '5px #1f1d2b', paintOrder: 'stroke' } },
  { name: '白底黑字', style: { color: '#1f1d2b', background: 'rgba(255,255,255,0.92)', animation: 'fade' }, preview: { color: '#1f1d2b', background: '#fff', padding: '2px 8px', borderRadius: 6 } },
  { name: '品牌紅', style: { color: '#ffffff', background: 'rgba(212,44,34,0.94)', animation: 'slide' }, preview: { color: '#fff', background: '#d42c22', padding: '2px 8px', borderRadius: 6 } },
  { name: '珊瑚標題', style: { color: '#ff7a59', stroke: '#ffffff', size: 110, y: 0.2, animation: 'pop' }, preview: { color: '#ff7a59', WebkitTextStroke: '5px #fff', paintOrder: 'stroke' } },
  { name: '立體投影', style: { color: '#ffffff', stroke: '#1f1d2b', shadow: { color: '#5b4cf5', opacity: 1, blur: 0, distance: 10, angle: 45 }, animation: 'pop' }, preview: { color: '#fff', WebkitTextStroke: '4px #1f1d2b', paintOrder: 'stroke', textShadow: '3px 3px 0 #5b4cf5' } },
  { name: '柔光陰影', style: { color: '#ffffff', stroke: '#1f1d2b', shadow: { color: '#000000', opacity: 0.45, blur: 28, distance: 6, angle: 90 } }, preview: { color: '#fff', WebkitTextStroke: '4px #1f1d2b', paintOrder: 'stroke', textShadow: '0 3px 10px rgba(0,0,0,0.45)' } },
  { name: '卡拉 OK', style: { color: '#ffffff', stroke: '#1f1d2b', highlight: '#ffe14a', animation: 'karaoke' }, preview: { color: '#fff', WebkitTextStroke: '4px #1f1d2b', paintOrder: 'stroke', backgroundImage: 'linear-gradient(90deg,#ffe14a 55%,#fff 55%)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' } },
  { name: '打字機', style: { color: '#ffffff', stroke: '#1f1d2b', bold: false, animation: 'typewriter' }, preview: { color: '#fff', WebkitTextStroke: '4px #1f1d2b', paintOrder: 'stroke', fontWeight: 500 } },
];

type Scope = 'visible' | 'selected' | 'all';
const PAGE = 25;
const field = 'min-w-0 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs outline-none focus:border-brand disabled:opacity-50';

type Section = 'list' | 'tools' | 'dict' | 'style' | 'flower' | 'card';
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'list', label: '字幕清單' },
  { id: 'tools', label: '字幕工具' },
  { id: 'dict', label: '校正字典' },
  { id: 'style', label: '套用樣式' },
  { id: 'flower', label: '花字' },
  { id: 'card', label: '圖卡' },
];

export function TextPanel({ seek, onOpenVoice }: { seek: (t: number) => void; onOpenVoice: () => void }) {
  const captions = useEditor((s) => s.data.captions);
  const dictionary = useEditor((s) => s.data.captionDictionary);
  const selected = useEditor((s) => s.selected);
  const selection = useEditor((s) => s.selection);
  // 字幕可能因為重疊分成好幾列，各自能鎖定；這個面板是整批操作（取代全部、批次平移、套用樣式…），
  // 只要有任何一列被鎖定就先整個停用，避免批次操作蓋過使用者鎖定某一列的用意
  const locked = useEditor((s) => captionTrackKeys(s.data.captions).some((t) => isLocked(s.data, t)));
  const [find, setFind] = useState('');
  const [replacement, setReplacement] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [includeFlowers, setIncludeFlowers] = useState(false);
  const [scope, setScope] = useState<Scope>('visible');
  const [content, setContent] = useState<SubtitleContent>('both');
  const [page, setPage] = useState(0);
  const [listFilter, setListFilter] = useState<ListFilter>('all');
  const [listSort, setListSort] = useState<ListSort>('time');
  const [follow, setFollow] = useState(true);
  const [playId, setPlayId] = useState<string | null>(null);
  const aspect = useEditor((s) => s.data.aspect);
  const playing = useEditor((s) => s.playing);
  const activeId = useEditor((s) => currentCaptionId(s.data.captions, s.time));
  const [offset, setOffset] = useState('0');
  const [preset, setPreset] = useState(0);
  const [emphasisOn, setEmphasisOn] = useState(false);
  const [emphasisColor, setEmphasisColor] = useState('#ffd43b');
  const [rulesText, setRulesText] = useState('');
  const [flowerSearch, setFlowerSearch] = useState('');
  const [section, setSection] = useState<Section>('list');
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [incoming, setIncoming] = useState<ReturnType<typeof parseSubtitles> | null>(null);
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');
  const [reading, setReading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const inputs = useRef(new Map<string, HTMLTextAreaElement>());
  const editing = useRef<{ id: string; checkpointed: boolean } | null>(null);
  const readToken = useRef(0);
  useEffect(() => () => { readToken.current++; }, []);
  useEffect(() => setRulesText((dictionary ?? []).map((r) => `${r.from} => ${r.to}`).join('\n')), [dictionary]);
  const eligible = useMemo(() => orderedCaptions(captions.filter((c) => includeFlowers || !c.role)), [captions, includeFlowers]);
  const flowerResults = useMemo(() => {
    const q = flowerSearch.trim();
    return q ? FLOWER_STYLES.filter((f) => f.name.includes(q)) : FLOWER_STYLES;
  }, [flowerSearch]);
  const issueMap = useMemo(() => {
    const m: Record<string, string[]> = {};
    for (const i of checkCaptions(captions, aspect)) (m[i.id] ??= []).push(i.kind);
    return m;
  }, [captions, aspect]);
  const counts = useMemo(() => filterCounts(eligible, issueMap), [eligible, issueMap]);
  const progress = useMemo(() => reviewProgress(eligible.filter((c) => !c.role)), [eligible]);
  const filtered = useMemo(() => arrangeList(eligible.filter((c) => matchesCaption(c, find, matchCase)), { filter: listFilter, sort: listSort, issues: issueMap }), [eligible, find, matchCase, listFilter, listSort, issueMap]);
  const checked = new Set(selected.filter((s) => s.type === 'caption').map((s) => s.id));
  const targets = scope === 'selected' ? eligible.filter((c) => checked.has(c.id)) : scope === 'all' ? eligible : filtered;
  const targetIds = new Set(targets.map((c) => c.id));
  const checkedEligible = new Set(eligible.filter((c) => checked.has(c.id)).map((c) => c.id));
  const maxPage = Math.max(0, Math.ceil(filtered.length / PAGE) - 1);
  const currentPage = Math.min(page, maxPage);
  const visible = filtered.slice(currentPage * PAGE, (currentPage + 1) * PAGE);
  useEffect(() => {
    const index = filtered.findIndex((c) => c.id === selection?.id);
    if (index >= 0) setPage(Math.floor(index / PAGE));
  }, [selection?.id]);

  const inform = (text: string, error = false) => setMessage({ text, error });
  const apply = (edit: (data: ProjectData) => ProjectData, success?: string) => {
    if (!ensureUnlocked('caption')) return;
    try { useEditor.getState().commit(edit); if (success) inform(success); }
    catch (e) { inform(e instanceof Error ? e.message : '修改失敗', true); }
  };
  const add = (style: Partial<CaptionStyle> = {}) => {
    if (!ensureUnlocked('caption')) return;
    const state = useEditor.getState();
    const caption = newCaption(state.time, state.time + 2, '輸入字幕文字', { ...userCaptionStyle(), ...style });
    state.commit((d) => ({ ...d, captions: [...d.captions, caption] })); state.select({ type: 'caption', id: caption.id });
    if (find) setFind('');
  };
  // 現成圖卡：加上後選取它，右邊屬性面板可以直接改字
  const insertCard = (kind: CardKind) => {
    if (!ensureUnlocked('caption')) return;
    const state = useEditor.getState();
    const { data, id } = addCard(state.data, kind, state.time);
    state.commit(() => data);
    state.select({ type: 'caption', id });
  };
  // 花字庫點一下：軌道上已經選了一句字幕就直接套用樣式（保留原本文字），沒有選取才新增一句
  const applyFlower = (style: CaptionStyle) => {
    if (selection?.type === 'caption' && !!captions.find((x) => x.id === selection.id)) {
      if (!ensureUnlocked('caption')) return;
      useEditor.getState().commit((d) => ({ ...d, captions: d.captions.map((x) => (x.id === selection.id ? { ...x, style } : x)) }));
    } else add(style);
  };
  const focus = (id: string, start: number) => {
    if (!ensureUnlocked('caption')) return;
    if (editing.current?.id !== id) editing.current = { id, checkpointed: false };
    useEditor.getState().select({ type: 'caption', id }); seek(start);
  };
  const changeText = (id: string, text: string) => {
    if (!ensureUnlocked('caption')) return;
    const state = useEditor.getState();
    if (state.data.captions.find((c) => c.id === id)?.text === text) return;
    if (editing.current?.id !== id || !editing.current.checkpointed) { state.checkpoint(); editing.current = { id, checkpointed: true }; }
    state.live((d) => ({ ...d, captions: d.captions.map((c) => c.id === id ? { ...c, text, edited: true } : c) }));
  };
  const changeTranslation = (id: string, translation: string) => {
    if (!ensureUnlocked('caption')) return;
    const state = useEditor.getState();
    if (editing.current?.id !== id || !editing.current.checkpointed) { state.checkpoint(); editing.current = { id, checkpointed: true }; }
    state.live((d) => ({ ...d, captions: d.captions.map((c) => c.id === id ? { ...c, translation, edited: true } : c) }));
  };
  const split = (id: string) => apply((d) => {
    const caption = d.captions.find((c) => c.id === id);
    if (!caption) return d;
    const pieces = splitCaptionText(caption, inputs.current.get(id)?.selectionStart ?? 0);
    return { ...d, captions: d.captions.flatMap((c) => c.id === id ? pieces : [c]) };
  }, '已依文字游標拆句；時間依字數分配，可再微調。');
  const next = (id: string) => {
    const at = filtered.findIndex((c) => c.id === id); const caption = filtered[at + 1];
    if (!caption) { inform('已到最後一句。'); return; }
    setPage(Math.floor((at + 1) / PAGE));
    requestAnimationFrame(() => { inputs.current.get(caption.id)?.focus(); focus(caption.id, caption.start); });
  };
  const replace = () => apply((d) => {
    const result = replaceCaptionText(d.captions, targetIds, find, replacement, matchCase);
    inform(`已修改 ${result.changed} 句，共找到 ${result.occurrences} 處。`);
    return result.captions === d.captions ? d : { ...d, captions: result.captions };
  });
  const merge = () => {
    let id = '';
    apply((d) => { const result = mergeCaptions(d.captions, checkedEligible); id = result.id; return { ...d, captions: result.captions }; }, '已合併；沿用第一句樣式，保留各句換行。');
    if (id) useEditor.getState().select({ type: 'caption', id });
  };
  // 單句操作、就地試聽、跟著播放捲動
  const plain = useMemo(() => eligible.filter((c) => !c.role), [eligible]);
  const delOne = (id: string) => apply((d) => ({ ...d, captions: deleteCaption(d.captions, id) }), '已刪除這一句，可以復原。');
  const dupOne = (id: string) => {
    let nid: string | null = null;
    apply((d) => { const r = duplicateCaption(d.captions, id, uid); nid = r.id; return { ...d, captions: r.captions }; }, '已複製，接在這一句後面。');
    if (nid) useEditor.getState().select({ type: 'caption', id: nid });
  };
  const mergeNeighbor = (id: string, dir: -1 | 1) => {
    const other = neighborId(plain, id, dir);
    if (!other) return;
    let nid = '';
    apply((d) => { const r = mergeCaptions(d.captions, new Set([id, other])); nid = r.id; return { ...d, captions: r.captions }; }, dir < 0 ? '已和上一句合併。' : '已和下一句合併。');
    if (nid) useEditor.getState().select({ type: 'caption', id: nid });
  };
  const nudgeOne = (id: string, delta: number) => apply((d) => ({ ...d, captions: nudgeCaption(d.captions, id, delta) }));
  const reviewOne = (id: string, flag: boolean) => apply((d) => ({ ...d, captions: setReviewed(d.captions, new Set([id]), flag) }));
  const reviewMany = (ids: string[], flag: boolean) => apply((d) => ({ ...d, captions: setReviewed(d.captions, new Set(ids), flag) }), flag ? `已把 ${ids.length} 句標為已校對。` : `已取消 ${ids.length} 句的已校對。`);
  const playOne = (c: { id: string; start: number }) => {
    const st = useEditor.getState();
    if (playId === c.id) { st.setPlaying(false); setPlayId(null); return; }
    seek(c.start); st.setPlaying(true); setPlayId(c.id);
  };
  useEffect(() => {
    if (!playId) return;
    const c = useEditor.getState().data.captions.find((x) => x.id === playId);
    if (!c) { setPlayId(null); return; }
    return useEditor.subscribe((s) => {
      if (!s.playing) setPlayId(null);
      else if (s.time >= c.end) { s.setPlaying(false); setPlayId(null); }
    });
  }, [playId]);
  const showCaption = (id: string) => {
    const at = filtered.findIndex((c) => c.id === id);
    if (at < 0) return false;
    setPage(Math.floor(at / PAGE));
    requestAnimationFrame(() => document.querySelector(`[data-caption-id="${id}"]`)?.scrollIntoView({ block: 'nearest' }));
    return true;
  };
  useEffect(() => { if (follow && playing && activeId) showCaption(activeId); }, [activeId, follow, playing]);
  const jumpToCurrent = () => {
    if (!activeId) return inform('播放頭還沒到第一句字幕。');
    if (!showCaption(activeId)) return inform('播放頭所在那句被目前的篩選或搜尋藏起來了。');
    useEditor.getState().select({ type: 'caption', id: activeId });
  };
  const exportFile = (format: 'srt' | 'vtt' | 'ass' | 'txt' | 'txt-time') => {
    try {
      const { aspect } = useEditor.getState().data;
      const { width, height } = aspectSize(aspect, 1080);
      const contents = format === 'ass' ? serializeAss(targets, width, height) : format === 'txt' || format === 'txt-time' ? serializeTranscript(targets, format === 'txt-time') : serializeSubtitles(targets, format, content);
      const type = format === 'vtt' ? 'text/vtt;charset=utf-8' : format === 'srt' ? 'application/x-subrip;charset=utf-8' : format === 'ass' ? 'text/x-ssa;charset=utf-8' : 'text/plain;charset=utf-8';
      const url = URL.createObjectURL(new Blob([contents], { type }));
      const anchor = document.createElement('a'); anchor.href = url;
      const ext = format === 'txt-time' ? 'txt' : format;
      anchor.download = `${useEditor.getState().name.replace(/[\\/:*?"<>|]/g, '-') || '字幕'}${format === 'txt' || format === 'txt-time' ? '-逐字稿' : ''}.${ext}`;
      anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      inform(format === 'ass' ? `已匯出 ${targets.length} 句 ASS 字幕（含字型、顏色、位置，不含動畫）。` : format === 'txt' || format === 'txt-time' ? `已匯出 ${targets.length} 句逐字稿。` : `已匯出 ${targets.length} 句 ${format.toUpperCase()} 字幕（純文字與時間，不含視覺樣式）。`);
    } catch (e) { inform(e instanceof Error ? e.message : '匯出失敗', true); }
  };
  const readFile = async (file: File) => {
    const token = ++readToken.current; const projectId = useEditor.getState().projectId;
    setReading(true);
    try {
      if (!/\.(srt|vtt|ass|ssa|lrc)$/i.test(file.name)) throw new Error('請選擇 .srt、.vtt、.ass 或 .lrc 字幕檔。');
      if (file.size > 2_000_000) throw new Error('字幕檔請勿超過 2 MB。');
      let text: string;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); }
      catch { throw new Error('無法讀取字幕檔，請先轉存為 UTF-8 編碼。'); }
      const result = /\.(ass|ssa)$/i.test(file.name) ? parseAss(text) : /\.lrc$/i.test(file.name) ? parseLrc(text) : parseSubtitles(text);
      if (token !== readToken.current || useEditor.getState().projectId !== projectId) return;
      setIncoming(result); setImportMode('append');
    } catch (e) { if (token === readToken.current) inform(e instanceof Error ? e.message : '匯入失敗', true); }
    finally { if (token === readToken.current) setReading(false); }
  };
  const pagination = <div className="my-2 flex items-center justify-between gap-1 text-[11px] text-ink-soft">
    <button disabled={!currentPage} onClick={() => setPage(currentPage - 1)} className="rounded px-2 py-1 disabled:opacity-35">上一頁</button>
    <span>第 {currentPage + 1}／{maxPage + 1} 頁・每頁 {PAGE} 句</span>
    <button disabled={currentPage >= maxPage} onClick={() => setPage(currentPage + 1)} className="rounded px-2 py-1 disabled:opacity-35">下一頁</button>
  </div>;

  return <PanelShell>
    <PanelNav sections={SECTIONS} value={section} onChange={setSection} />
    <div className={panelContentClass}>
      {section === 'list' && <>
        <div className="flex items-center justify-between"><h2 className="text-sm font-extrabold">字幕校對</h2></div>
        <button data-testid="add-caption" className="mt-2 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-brand text-sm font-bold text-white shadow-card transition hover:bg-brand-hover disabled:opacity-40" disabled={locked} onClick={() => add()}><Plus className="size-4" />新增一句</button>
        <button onClick={onOpenVoice} className="mt-2 flex w-full items-center gap-2 rounded-xl bg-brand-soft/60 px-3 py-2 text-left text-xs font-bold text-ink hover:bg-brand-soft">
          <AudioLines className="size-3.5 shrink-0 text-brand" />
          <span className="flex-1">沒有素材也能上字幕：貼上口播稿，自動產生配音和字幕</span>
        </button>
        <LockedBanner track={captionTrackKeys(captions)} />
        <CaptionReview seek={seek} />
        <CaptionCheck seek={seek} />
        <div className="mt-3 space-y-2">
          <input aria-label="搜尋字幕" placeholder="搜尋文字（純文字搜尋）" className={field} value={find} onChange={(e) => { setFind(e.target.value); setPage(0); }} />
          <div className="flex gap-2"><input aria-label="取代文字" placeholder="取代為…（可留空）" className={field} value={replacement} onChange={(e) => setReplacement(e.target.value)} /><Button size="sm" disabled={locked || !find || !targets.length} onClick={replace}>全部取代</Button></div>
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-[11px] text-ink-soft">
            <label><input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} className="mr-1 accent-brand" />區分英文大小寫</label>
            <label><input type="checkbox" checked={includeFlowers} onChange={(e) => { setIncludeFlowers(e.target.checked); setPage(0); }} className="mr-1 accent-brand" />包含花字</label>
          </div>
          <label className="block text-[11px] text-ink-soft">批次與匯出範圍<select aria-label="字幕操作範圍" className={`${field} mt-1`} value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
            <option value="visible">目前列表（{filtered.length} 句，含其他頁）</option><option value="selected">已勾選（{checkedEligible.size} 句）</option><option value="all">全部{includeFlowers ? '字幕與花字' : '一般字幕'}（{eligible.length} 句）</option>
          </select></label>
          <label className="block text-[11px] text-ink-soft">SRT／VTT 匯出內容<select aria-label="匯出內容" data-testid="export-content" className={`${field} mt-1`} value={content} onChange={(e) => setContent(e.target.value as SubtitleContent)}>
            {(Object.keys(CONTENT_LABELS) as SubtitleContent[]).map((k) => <option key={k} value={k}>{CONTENT_LABELS[k]}</option>)}
          </select></label>
          <div className="flex flex-wrap gap-2"><Button variant="secondary" size="sm" disabled={locked || reading} onClick={() => input.current?.click()}>{reading ? '讀取中…' : '匯入字幕檔'}</Button><Button variant="secondary" size="sm" disabled={!targets.length} onClick={() => exportFile('srt')}>匯出 SRT</Button><Button variant="secondary" size="sm" disabled={!targets.length} onClick={() => exportFile('vtt')}>匯出 VTT</Button><Button variant="secondary" size="sm" disabled={!targets.length} onClick={() => exportFile('ass')} title="保留字型、顏色、位置，不含動畫">匯出 ASS</Button><Button variant="secondary" size="sm" disabled={!targets.length} onClick={() => exportFile('txt-time')}>逐字稿（含時間）</Button><Button variant="secondary" size="sm" disabled={!targets.length} onClick={() => exportFile('txt')}>逐字稿（純文字）</Button></div>
          <input ref={input} type="file" accept=".srt,.vtt,.ass,.ssa,.lrc" className="hidden" aria-label="匯入字幕檔" onChange={(e) => { const file = e.target.files?.[0]; if (file) void readFile(file); e.target.value = ''; }} />
        </div>
        {message && <p role={message.error ? 'alert' : 'status'} className={`mt-3 rounded-lg px-2 py-2 text-xs ${message.error ? 'bg-red-50 text-red-700' : 'bg-brand-soft text-brand'}`}>{message.text}</p>}
        <details className="mt-3 rounded-xl border border-line p-2 text-xs">
          <summary className="cursor-pointer font-bold">批次時間與樣式・目前範圍 {targets.length} 句</summary>
          <div className="mt-3 flex gap-2"><input type="number" step="0.1" aria-label="批次平移秒數" className={field} value={offset} onChange={(e) => setOffset(e.target.value)} /><Button size="sm" disabled={locked || !targets.length} onClick={() => apply((d) => {
            if (!offset.trim()) throw new Error('請輸入平移秒數；正數延後，負數提前。');
            const shifted = shiftCaptions(d.captions, targetIds, Number(offset)); return shifted === d.captions ? d : { ...d, captions: shifted };
          }, `已平移 ${targets.length} 句；影片與音訊不變。`)}>平移秒數</Button></div>
          <p className="mt-1 text-[10px] text-ink-mute">正數延後、負數提前；超過影片結尾會延長專案。</p>
          <div className="mt-3 flex gap-2"><select aria-label="批次字幕樣式" className={field} value={preset} onChange={(e) => setPreset(Number(e.target.value))}>{presets.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}</select><Button size="sm" disabled={locked || !targets.length} onClick={() => apply((d) => ({ ...d, captions: d.captions.map((c) => targetIds.has(c.id) ? { ...c, style: { ...defaultCaptionStyle(), ...presets[preset].style } } : c) }), `已套用樣式至 ${targets.length} 句。`)}>套用樣式</Button></div>
          <div className="mt-3 flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11px] text-ink-soft">
              <input type="checkbox" className="accent-brand" checked={emphasisOn} onChange={(e) => setEmphasisOn(e.target.checked)} />
              關鍵字自動變色
            </label>
            <input aria-label="強調色" type="color" className="h-6 w-8 rounded disabled:opacity-40" value={emphasisColor} onChange={(e) => setEmphasisColor(e.target.value)} disabled={!emphasisOn} />
            <Button
              size="sm"
              disabled={locked || !targets.length}
              onClick={() => apply(
                (d) => ({ ...d, captions: d.captions.map((c) => (targetIds.has(c.id) ? { ...c, style: { ...c.style, emphasisColor: emphasisOn ? emphasisColor : undefined } } : c)) }),
                emphasisOn ? `已為 ${targets.length} 句套用關鍵字變色。` : `已移除 ${targets.length} 句的關鍵字變色。`,
              )}
            >
              套用
            </Button>
          </div>
          <p className="mt-1 text-[10px] text-ink-mute">自動偵測數字、百分比、「最」「超」「限時」「免費」等重點字詞變色，不用自己挑字。</p>
        </details>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px]">
          <button disabled={locked || !filtered.length} className="font-bold text-brand disabled:opacity-40" onClick={() => useEditor.getState().setSelected(filtered.map((c) => ({ type: 'caption', id: c.id })))}>勾選列表全部</button>
          <button className="text-ink-soft" onClick={() => useEditor.getState().setSelected(selected.filter((s) => s.type !== 'caption'))}>取消勾選</button>
          <button disabled={locked || checkedEligible.size < 2} className="ml-auto font-bold text-brand disabled:opacity-40" title="合併相鄰字幕；沿用第一句樣式，跨空白處也會連成同一段" onClick={merge}>合併勾選 {checkedEligible.size} 句</button>
        </div>
        <div className="mt-3 space-y-2 rounded-xl bg-sunken p-2.5 text-[11px]" data-testid="cap-list-bar">
          <div className="flex items-center gap-2" data-testid="cap-progress">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface"><div className="h-full bg-mint" style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }} /></div>
            <span className="tabular-nums font-bold text-ink-soft" data-testid="cap-progress-text">已校對 {progress.done}／{progress.total}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="font-extrabold text-ink-soft">顯示
              <select data-testid="cap-filter" value={listFilter} onChange={(e) => { setListFilter(e.target.value as ListFilter); setPage(0); }} className={`${field} mt-1 font-normal`}>
                <option value="all">全部（{counts.all}）</option>
                <option value="issue">有問題（{counts.issue}）</option>
                {(Object.keys(ISSUE_LABELS) as IssueKind[]).filter((k) => counts['kind:' + k]).map((k) => <option key={k} value={`kind:${k}`}>　{ISSUE_LABELS[k]}（{counts['kind:' + k]}）</option>)}
                <option value="unreviewed">還沒校對（{counts.unreviewed}）</option>
                <option value="reviewed">已校對（{counts.reviewed}）</option>
                <option value="words">有逐字時間（{counts.words}）</option>
                <option value="edited">我改過的（{counts.edited}）</option>
              </select>
            </label>
            <label className="font-extrabold text-ink-soft">排序
              <select data-testid="cap-sort" value={listSort} onChange={(e) => { setListSort(e.target.value as ListSort); setPage(0); }} className={`${field} mt-1 font-normal`}>
                <option value="time">依時間</option><option value="length">依長度（長的在前）</option><option value="cps">依每秒字數（快的在前）</option>
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="rounded bg-surface px-2 py-1 font-bold text-ink-soft hover:text-brand disabled:opacity-40" disabled={locked || !filtered.some((c) => !c.role && !c.reviewed)} data-testid="cap-review-all" onClick={() => reviewMany(filtered.filter((c) => !c.role && !c.reviewed).map((c) => c.id), true)}>列表全標為已校對</button>
            <button type="button" className="rounded bg-surface px-2 py-1 font-bold text-ink-soft hover:text-brand" data-testid="cap-jump" onClick={jumpToCurrent}>跳到播放頭這句</button>
            <label className="flex items-center gap-1 font-semibold text-ink-soft"><input type="checkbox" className="accent-brand" data-testid="cap-follow" checked={follow} onChange={(e) => setFollow(e.target.checked)} />播放時跟著捲動</label>
          </div>
        </div>
        <p className="mt-2 text-[10px] text-ink-mute">Enter 下一句・Shift+Enter 換行・⌘／Ctrl+Enter 依文字游標拆句。批次操作可復原。</p>
        {pagination}
        {!filtered.length ? <p className="rounded-xl bg-sunken p-3 text-xs text-ink-soft">{eligible.length ? '沒有符合搜尋條件的字幕。' : '還沒有一般字幕，可新增、匯入或使用 AI 自動字幕。'}</p> : <ul className="space-y-2">
          {visible.map((c, index) => <CaptionRow key={c.id} tags={(issueMap[c.id] ?? []).map((k) => ISSUE_LABELS[k as IssueKind] ?? k)} cps={c.role ? undefined : cpsOf(c)} current={activeId === c.id} ops={c.role ? undefined : { del: () => delOne(c.id), dup: () => dupOne(c.id), mergePrev: neighborId(plain, c.id, -1) ? () => mergeNeighbor(c.id, -1) : undefined, mergeNext: neighborId(plain, c.id, 1) ? () => mergeNeighbor(c.id, 1) : undefined, nudge: (dl) => nudgeOne(c.id, dl), play: () => playOne(c), playing: playId === c.id, toggleReviewed: () => reviewOne(c.id, !c.reviewed) }} caption={c} number={currentPage * PAGE + index + 1} checked={checked.has(c.id)} active={selection?.id === c.id} locked={locked}
            inputRef={(el) => { if (el) inputs.current.set(c.id, el); else inputs.current.delete(c.id); }}
            toggle={() => { if (ensureUnlocked('caption')) useEditor.getState().toggleSelect({ type: 'caption', id: c.id }); }}
            focus={() => focus(c.id, c.start)} change={(text) => changeText(c.id, text)} changeTranslation={(text) => changeTranslation(c.id, text)} split={() => { split(c.id); editing.current = null; }} next={() => next(c.id)} blur={() => { editing.current = null; }} error={(text) => inform(text, true)}
            retime={(start, end) => {
              if (start < 0 || end <= start) throw new Error('結束時間必須晚於開始時間。');
              apply((d) => ({ ...d, captions: d.captions.map((x) => x.id === c.id ? { ...x, start, end, edited: true } : x) }));
            }} />)}
        </ul>}
        {filtered.length > PAGE && pagination}
      </>}
      {section === 'dict' && <>
        <h2 className="text-sm font-extrabold">人名與品牌校正字典（此專案）</h2>
        <p className="mt-2 text-[11px] text-ink-soft">每行一筆，例如「麥克風牌子 =&gt; 正確品牌」。儲存後可一鍵校正指定範圍，不會自動修改辨識結果。</p>
        <textarea aria-label="字幕校正字典" className={`${field} mt-2 h-24`} disabled={locked} value={rulesText} onChange={(e) => setRulesText(e.target.value)} placeholder={'錯字 => 正確文字\nMac Book => MacBook'} />
        <div className="mt-2 flex gap-2"><Button size="sm" disabled={locked} onClick={() => apply((d) => ({ ...d, captionDictionary: parseCaptionRules(rulesText) }), '已儲存專案字典，可隨專案同步及復原。')}>儲存字典</Button>
        <Button variant="secondary" size="sm" disabled={locked || !dictionary?.length || !targets.length} onClick={() => apply((d) => { const result = applyCaptionRules(d.captions, targetIds, d.captionDictionary ?? []); inform(`已校正 ${result.changed} 句。`); return result.captions === d.captions ? d : { ...d, captions: result.captions }; })}>套用已儲存字典</Button></div>
      </>}
      {section === 'style' && <>
        <h2 className="text-sm font-extrabold">以樣式新增字幕</h2>
        <p className="mt-2 text-[11px] text-ink-soft">點一款直接新增一句使用該樣式的字幕。</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {presets.map((p) => <button key={p.name} disabled={locked} onClick={() => add(p.style)} className="grid h-16 place-items-center rounded-xl bg-[linear-gradient(140deg,#c9d4ff,#ffd9cb)] disabled:opacity-40"><span className="text-sm font-black" style={p.preview}>{p.name}</span></button>)}
        </div>
      </>}
      {section === 'tools' && <CaptionTools seek={seek} />}
      {section === 'card' && <>
        <h2 className="text-sm font-extrabold">圖卡</h2>
        <p className="mt-1 text-xs leading-relaxed text-ink-mute">點一下加到影片上，再到右邊屬性面板改成你的文字、調整位置和顏色。圖卡不會出現在字幕檔裡。</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {CARD_PRESETS.map((p) => (
            <button key={p.kind} onClick={() => insertCard(p.kind)} className="overflow-hidden rounded-2xl border-2 border-line text-left transition hover:border-brand">
              <div className="grid h-16 place-items-center bg-[#2b2d33] px-1">
                <StylePreview style={p.style} text={p.text} size={13} />
              </div>
              <div className="p-2">
                <div className="text-[13px] font-extrabold">{p.name}</div>
                <div className="text-[11px] leading-snug text-ink-mute">{p.desc}</div>
              </div>
            </button>
          ))}
        </div>
      </>}
      {section === 'flower' && <>
        <h2 className="text-sm font-extrabold">花字庫（{FLOWER_STYLES.length} 款）</h2>
        <p className="mt-2 text-[11px] text-ink-soft">軌道上有選取字幕時點一款直接套用；沒有選取就新增一句。重用智能剪輯模板裡的花字樣式，不是真的能聽懂內容的 AI。</p>
        <div className="relative mt-2">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-mute" />
          <input
            aria-label="搜尋花字樣式"
            placeholder="搜尋花字樣式（例如：霓虹、復古、可愛）"
            className={`${field} pl-8`}
            value={flowerSearch}
            onChange={(e) => setFlowerSearch(e.target.value)}
          />
        </div>
        {flowerResults.length === 0 ? (
          <p className="mt-3 py-4 text-center text-ink-mute">找不到符合的花字樣式</p>
        ) : (
          <div className="mt-2 grid grid-cols-3 gap-2">
            {flowerResults.map((f) => (
              <button
                key={f.id}
                disabled={locked}
                onClick={() => applyFlower(f.style)}
                className="flex flex-col items-center gap-1.5 rounded-xl bg-[linear-gradient(140deg,#2a2a33,#1a1a20)] px-1 py-3 disabled:opacity-40"
              >
                <StylePreview style={f.style} text="花字" size={20} />
                <span className="truncate px-1 text-[10px] font-semibold text-ink-mute">{f.name}</span>
              </button>
            ))}
          </div>
        )}
      </>}
      <Modal open={!!incoming} onClose={() => setIncoming(null)} width="max-w-lg">
        <h2 className="text-xl font-extrabold">確認匯入字幕</h2>
        <p className="mt-3 text-sm">找到 {incoming?.cues.length} 句，將套用預設字幕樣式。匯入後可以復原。</p>
        {incoming?.warnings.map((warning) => <p key={warning} className="mt-2 text-xs text-ink-soft">{warning}</p>)}
        <ul className="mt-3 space-y-2 rounded-xl bg-sunken p-3 text-xs">{incoming?.cues.slice(0, 3).map((cue, i) => <li key={i} className="whitespace-pre-wrap">{formatCaptionTime(cue.start)} — {cue.text}</li>)}</ul>
        <div className="mt-4 space-y-2 text-sm"><label className="block"><input type="radio" name="caption-import-mode" checked={importMode === 'append'} onChange={() => setImportMode('append')} /> 追加到現有字幕</label><label className="block"><input type="radio" name="caption-import-mode" checked={importMode === 'replace'} onChange={() => setImportMode('replace')} /> 取代一般字幕，保留花字</label></div>
        <Button className="mt-5 w-full" disabled={locked || !incoming} onClick={() => {
          if (!incoming || !ensureUnlocked('caption')) return;
          apply((d) => importCaptionCues(d, incoming.cues, importMode, defaultCaptionStyle()), `已匯入 ${incoming.cues.length} 句字幕。`);
          setIncoming(null); setFind(''); setPage(0); useEditor.getState().select(null);
        }}>確認匯入</Button>
      </Modal>
    </div>
  </PanelShell>;
}

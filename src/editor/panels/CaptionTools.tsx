import { useMemo, useState } from 'react';
import { AlertOctagon, Eraser, WrapText, ScanFace, Languages, Loader2, Mic, MoveVertical, Palette, Scissors, Smile, Timer, Users, Wand2 } from 'lucide-react';
import { convertCaptions, detectScript, type ConvertDir } from '../../lib/captionConvert';
import { hasEmoji, removeEmojis } from '../../lib/captionEmoji';
import { checkSafeZone, moveToSafe, SAFE_ZONES } from '../../lib/captionSafe';
import { applySpeakers, speakerOf, SPEAKER_COLORS, turnsFromGaps, type SpeakerTurn } from '../../lib/captionSpeakers';
import { mergeShort, reflowLong, toParagraphs } from '../../lib/captionReflow';
import { nudgeWord } from '../../lib/captionWordTime';
import { tidyCaptions, type TidyOptions } from '../../lib/captionTidy';
import { applyTemplate, BUILTIN_TEMPLATES, makeTemplate, parseTemplates, type CaptionTemplate } from '../../lib/captionTemplates';
import { applySuspectFixes, findSuspects, SUSPECT_LABELS } from '../../lib/captionSuspect';
import { applyChosen, cleanFillers, countLong, diffCaptions, exportTemplates, FILLERS_RISKY, FILLERS_SAFE, fillerCounts, importTemplates, resolveScope, scopeCount, wrapCaptions, type CaptionDiff, type ToolScope } from '../../lib/captionToolsPlus';
import { assignSpeakers, mergeTurns, segmentF0 } from '../../lib/speakerTurns';
import { decodeAudio } from '../../lib/media';
import { uid } from '../../lib/format';
import { aspectSize, layoutMain } from '../../lib/timeline';
import type { Caption } from '../../lib/types';
import { moveAwayFromFaces, type FaceBox } from '../../lib/captionExtra';
import { faceBoxesAt, faceDetectionSupported } from '../../lib/faceReframe';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { snapshotNow } from '../snapshot';
import { useEditor } from '../store';
import { AssistCard as Card } from './AssistCard';

const chip = (on: boolean) => `rounded-lg px-2.5 py-1 text-[11px] font-bold ${on ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`;
const TPL_KEY = 'silhouette.captionTemplates';
const readTemplates = () => { try { return parseTemplates(localStorage.getItem(TPL_KEY)); } catch { return []; } };

/** 字幕工具：簡繁轉換、安全區、說話者配色、斷句重排、逐字微調、文字統一、樣式範本、疑點檢查 */
export function CaptionTools({ seek }: { seek: (t: number) => void }) {
  const toast = useToast();
  const captions = useEditor((s) => s.data.captions);
  const aspect = useEditor((s) => s.data.aspect);
  const selected = useEditor((s) => s.selected);
  const plain = useMemo(() => captions.filter((c) => !c.role), [captions]);
  const picked = useMemo(() => new Set(selected.filter((s) => s.type === 'caption').map((s) => s.id).filter((id) => plain.some((c) => c.id === id))), [selected, plain]);
  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState<ToolScope>('auto');
  const [rangeFrom, setRangeFrom] = useState(0);
  const [rangeTo, setRangeTo] = useState(30);
  const time = useEditor((s) => Math.round(s.time * 10) / 10);
  const [previewOn, setPreviewOn] = useState(false);
  const [pending, setPending] = useState<{ label: string; base: Caption[]; next: Caption[]; msg: string; diffs: CaptionDiff[]; chosen: Set<string> } | null>(null);
  const [last, setLast] = useState<{ label: string; msg: string; diffs: CaptionDiff[] } | null>(null);

  /** 一次改動：先檢查鎖定、存還原點，再 commit */
  const commitEdit = (label: string, base: Caption[], next: Caption[], msg: string) => {
    void snapshotNow(`${label}前`);
    useEditor.getState().commit((d) => ({ ...d, captions: next }));
    setLast({ label, msg, diffs: diffCaptions(base, next) });
    toast(msg, 'success');
  };
  const edit = (label: string, fn: (list: Caption[]) => { captions: Caption[]; msg: string } | null) => {
    if (!ensureUnlocked('caption')) return;
    const base = useEditor.getState().data.captions;
    const r = fn(base);
    if (!r) return;
    if (previewOn) {
      const diffs = diffCaptions(base, r.captions);
      if (diffs.length) { setPending({ label, base, next: r.captions, msg: r.msg, diffs, chosen: new Set(diffs.filter((d) => d.kind === 'edit').map((d) => d.id)) }); return; }
    }
    commitEdit(label, base, r.captions, r.msg);
  };
  const confirmPending = () => {
    if (!pending || !ensureUnlocked('caption')) return;
    const cur = useEditor.getState().data.captions;
    if (cur !== pending.base) { setPending(null); toast('預覽之後字幕有變動，請重新按一次', 'info'); return; }
    const next = applyChosen(pending.base, pending.next, pending.chosen);
    const skipped = pending.diffs.filter((d) => d.kind === 'edit').length - [...pending.chosen].length;
    commitEdit(pending.label, pending.base, next, skipped > 0 ? `${pending.msg}（略過你取消的 ${skipped} 句）` : pending.msg);
    setPending(null);
  };
  const empty = !plain.length;

  // 避開人臉：字幕蓋到臉就挪到臉的上方或下方
  const avoidFaces = async () => {
    if (!faceDetectionSupported()) return toast('這個瀏覽器沒有開臉部偵測（Chrome 要在 chrome://flags 開啟「Experimental Web Platform features」）', 'info');
    if (!ensureUnlocked('caption')) return;
    setBusy(true);
    try {
      const d = useEditor.getState().data;
      const layout = layoutMain(d.clips);
      const faces = new Map<string, FaceBox[]>();
      for (const c of plain) {
        if (ids && !ids.has(c.id)) continue;
        const mid = (c.start + c.end) / 2;
        const clip = layout.find((l) => mid >= l.start && mid < l.end);
        const media = clip && d.media.find((m) => m.id === clip.mediaId);
        if (!clip || !media) continue;
        const found = await faceBoxesAt(media, clip.in + (mid - clip.start) * clip.speed);
        if (found?.length) faces.set(c.id, found);
      }
      const { width, height } = aspectSize(d.aspect, 1080);
      edit('避開人臉', (l) => {
        const r = moveAwayFromFaces(l, (id) => faces.get(id) ?? [], width, height);
        if (!r.moved && !r.skipped.length) return (toast(faces.size ? '字幕都沒有蓋到臉' : '沒有偵測到臉', 'info'), null);
        return { captions: r.captions, msg: `已把 ${r.moved} 句字幕移開臉部${r.skipped.length ? `，${r.skipped.length} 句上下都放不下沒有動` : ''}` };
      });
    } finally {
      setBusy(false);
    }
  };

  // 簡繁
  const [phrases, setPhrases] = useState(true);
  const script = useMemo(() => detectScript(plain.map((c) => c.text).join('')), [plain]);
  const convert = (dir: ConvertDir) => edit('簡繁轉換', (l) => {
    const r = convertCaptions(l, dir, ids, phrases);
    if (!r.changed) { toast('沒有需要轉換的字', 'info'); return null; }
    return { captions: r.captions, msg: `已轉換 ${r.changed} 句；可以按 ⌘Z 復原` };
  });

  // 安全區
  const [platform, setPlatform] = useState('tiktok');
  const { width: W, height: H } = aspectSize(aspect, 1080);
  const safeIssues = useMemo(() => checkSafeZone(plain, SAFE_ZONES[platform].zone, W, H), [plain, platform, W, H]);
  // 說話者
  const [turns, setTurns] = useState<SpeakerTurn[] | null>(null);
  const [spColor, setSpColor] = useState(true);
  const [spPrefix, setSpPrefix] = useState(false);
  const speakers = useMemo(() => (turns ? speakerOf(plain, turns) : undefined), [turns, plain]);
  const ids = useMemo(() => resolveScope(plain, { scope, picked, playhead: time, from: rangeFrom, to: rangeTo, speakers }), [plain, scope, picked, time, rangeFrom, rangeTo, speakers]);
  const nScope = scopeCount(plain, ids);
  const scopeText = scope === 'auto' ? (picked.size ? `選取的 ${picked.size} 句` : `全部 ${plain.length} 句`) : `${nScope} 句`;
  const detect = async () => {
    const d = useEditor.getState().data;
    const placed = layoutMain(d.clips);
    setBusy(true);
    try {
      const bufs = new Map<string, { s: Float32Array; sr: number }>();
      const segs = [];
      for (const cap of d.captions.filter((c) => !c.role)) {
        const p = placed.find((x) => cap.start >= x.start && cap.start < x.end);
        const m = p && d.media.find((x) => x.id === p.mediaId);
        let f0: number | null = null;
        if (p && m && m.kind === 'video') {
          if (!bufs.has(m.id)) {
            const buf = await decodeAudio(m.url);
            const raw = buf.getChannelData(0);
            const k = Math.max(1, Math.floor(buf.sampleRate / 11025));
            bufs.set(m.id, { s: Float32Array.from({ length: Math.floor(raw.length / k) }, (_, i) => raw[i * k]), sr: buf.sampleRate / k });
          }
          const b = bufs.get(m.id)!;
          const t0 = p.in + (cap.start - p.start) * p.speed;
          f0 = segmentF0(b.s, b.sr, t0, t0 + Math.min(4, (cap.end - cap.start) * p.speed));
        }
        segs.push({ start: cap.start, end: cap.end, f0 });
      }
      const t = assignSpeakers(segs);
      if (t) { setTurns(mergeTurns(t, 0)); toast(`偵測到 ${new Set(t.map((x) => x.speaker)).size} 位說話者（依音高判斷，不是聲紋）`, 'success'); }
      else { setTurns(turnsFromGaps(d.captions)); toast('音高差不夠分辨兩個人，改用停頓猜測（停頓久就換人）', 'info'); }
    } catch {
      setTurns(turnsFromGaps(d.captions));
      toast('讀不到音訊，改用停頓猜測（停頓久就換人）', 'info');
    } finally { setBusy(false); }
  };
  // 斷句
  const [maxChars, setMaxChars] = useState(14);
  // 逐字
  const one = picked.size === 1 ? plain.find((c) => picked.has(c.id)) : undefined;
  const nudge = (i: number, delta: number) => {
    if (!one?.words || !ensureUnlocked('caption')) return;
    const words = nudgeWord(one.words, i, delta);
    if (words === one.words) return;
    useEditor.getState().commit((d) => ({ ...d, captions: d.captions.map((c) => (c.id === one.id ? { ...c, words } : c)) }));
    seek(words[i].start);
  };
  // 文字統一
  const [tidy, setTidy] = useState<TidyOptions>({ digits: true, punct: true, spacing: 'keep' });
  // 範本
  const [mine, setMine] = useState<CaptionTemplate[]>(readTemplates);
  const [tplName, setTplName] = useState('');
  const saveMine = (list: CaptionTemplate[]) => { setMine(list); try { localStorage.setItem(TPL_KEY, JSON.stringify(list)); } catch { /* 存不了就算了 */ } };
  // 疑點：可逐項取消
  const suspects = useMemo(() => findSuspects(plain), [plain]);
  const suspKey = (s: (typeof suspects)[number]) => `${s.id}|${s.kind}|${s.fix?.from ?? ''}`;
  const [skipSusp, setSkipSusp] = useState<Set<string>>(new Set());
  const useful = suspects.filter((s) => s.fix && !skipSusp.has(suspKey(s)));
  // 贅字
  const [fillers, setFillers] = useState<string[]>(FILLERS_SAFE);
  const [customFiller, setCustomFiller] = useState('');
  const fillerWords = useMemo(() => [...fillers, ...customFiller.split(/[\s,，、]+/).filter(Boolean)], [fillers, customFiller]);
  const fillerNums = useMemo(() => fillerCounts(plain, [...FILLERS_SAFE, ...FILLERS_RISKY]), [plain]);
  // 換行
  const [wrapMax, setWrapMax] = useState(14);
  const longCount = useMemo(() => countLong(plain, ids, wrapMax), [plain, ids, wrapMax]);
  // 範本匯入
  const [tplFile, setTplFile] = useState<HTMLInputElement | null>(null);

  return (
    <div data-testid="caption-tools" className="space-y-3">
      <div><h2 className="text-sm font-extrabold">字幕工具</h2><p className="mt-0.5 text-[11px] text-ink-soft">每個動作都可以按 ⌘Z 復原。</p></div>

      <div className="space-y-2 rounded-xl bg-sunken p-2.5 text-[11px]" data-testid="tool-scope-bar">
        <div className="flex flex-wrap items-center gap-2">
          <label className="font-extrabold text-ink-soft">套用範圍
            <select data-testid="tool-scope" value={scope} onChange={(e) => setScope(e.target.value as ToolScope)} className="ml-1.5 rounded border border-line bg-surface px-1.5 py-0.5 font-normal">
              <option value="auto">勾選的句子（沒勾就全部）</option>
              <option value="all">全部</option>
              <option value="after">從播放頭到結尾</option>
              <option value="range">指定時間區間</option>
              {turns && <><option value="speaker:0">說話者 A</option><option value="speaker:1">說話者 B</option></>}
            </select>
          </label>
          <span className="rounded bg-surface px-2 py-0.5 font-bold text-brand" data-testid="tool-scope-count">會動 {nScope}／{plain.length} 句</span>
        </div>
        {scope === 'range' && (
          <div className="flex items-center gap-1.5">
            <input type="number" min={0} step={0.5} aria-label="區間開始秒數" data-testid="tool-range-from" className="w-16 rounded border border-line bg-surface px-1 py-0.5" value={rangeFrom} onChange={(e) => setRangeFrom(Math.max(0, Number(e.target.value) || 0))} />
            <span>到</span>
            <input type="number" min={0} step={0.5} aria-label="區間結束秒數" data-testid="tool-range-to" className="w-16 rounded border border-line bg-surface px-1 py-0.5" value={rangeTo} onChange={(e) => setRangeTo(Math.max(0, Number(e.target.value) || 0))} />
            <span>秒</span>
            <button type="button" className="rounded bg-surface px-1.5 py-0.5 font-bold text-ink-soft hover:text-brand" onClick={() => { setRangeFrom(Math.round(useEditor.getState().time * 10) / 10); }}>起點用播放頭</button>
          </div>
        )}
        <label className="flex items-center gap-1.5 font-semibold text-ink-soft"><input type="checkbox" className="accent-brand" data-testid="tool-preview-on" checked={previewOn} onChange={(e) => setPreviewOn(e.target.checked)} />套用前先預覽（每句改前改後，可逐句取消）</label>
      </div>

      {pending && (
        <div className="rounded-xl border border-brand bg-brand-soft/30 p-2.5 text-[11px]" data-testid="tool-preview">
          <p className="mb-1.5 font-extrabold">「{pending.label}」會改 {pending.diffs.length} 處</p>
          <ul className="max-h-52 space-y-1 overflow-y-auto">
            {pending.diffs.map((d, i) => (
              <li key={d.id + i} className="rounded-lg bg-surface px-2 py-1" data-testid={`preview-row-${i}`}>
                <label className="flex items-start gap-1.5">
                  {d.kind === 'edit'
                    ? <input type="checkbox" className="mt-0.5 accent-brand" data-testid={`preview-check-${i}`} checked={pending.chosen.has(d.id)} onChange={(e) => { const s = new Set(pending.chosen); if (e.target.checked) s.add(d.id); else s.delete(d.id); setPending({ ...pending, chosen: s }); }} />
                    : <span className="mt-0.5 w-3.5 shrink-0 text-center text-ink-mute">•</span>}
                  <span className="min-w-0 flex-1">
                    <b className="text-ink-mute">{d.note}</b>
                    {d.kind !== 'add' && <span className="block truncate text-ink-soft line-through decoration-ink-mute/50">{d.before || '（空白）'}</span>}
                    {d.kind !== 'delete' && <span className="block truncate">{d.after || '（空白）'}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex gap-2">
            <Button size="sm" data-testid="preview-apply" onClick={confirmPending}>套用勾選的</Button>
            <Button size="sm" variant="ghost" data-testid="preview-cancel" onClick={() => setPending(null)}>取消</Button>
          </div>
        </div>
      )}
      {last && !pending && (
        <details className="rounded-xl bg-surface p-2 text-[11px] ring-1 ring-line" data-testid="tool-last">
          <summary className="cursor-pointer font-bold">剛才「{last.label}」：{last.msg}（改了 {last.diffs.length} 處，點開看哪幾句）</summary>
          <ul className="mt-1.5 max-h-40 space-y-1 overflow-y-auto">
            {last.diffs.slice(0, 40).map((d, i) => (
              <li key={d.id + i} className="rounded bg-sunken px-2 py-1" data-testid={`last-row-${i}`}>
                <b className="text-ink-mute">{d.note}</b>
                {d.kind !== 'add' && <span className="block truncate text-ink-soft line-through decoration-ink-mute/50">{d.before || '（空白）'}</span>}
                {d.kind !== 'delete' && <span className="block truncate">{d.after || '（空白）'}</span>}
              </li>
            ))}
            {last.diffs.length > 40 && <li className="text-ink-mute">…還有 {last.diffs.length - 40} 處</li>}
          </ul>
          <p className="mt-1 text-ink-mute">不滿意可以按 ⌘Z 一次復原整個動作。</p>
        </details>
      )}

      <Card icon={Eraser} title="贅字與口頭禪清理" desc="口播常有「嗯、啊」。勾選要清的詞，連同後面的標點一起清掉；整句只剩贅字就刪掉那句。「那個、然後、就是」有時是正文，預設不勾，請先預覽。">
        <div className="flex flex-wrap gap-1.5" data-testid="filler-list">
          {[...FILLERS_SAFE, ...FILLERS_RISKY].map((w) => (
            <label key={w} className={chip(fillers.includes(w))}>
              <input type="checkbox" className="hidden" data-testid={`filler-${w}`} checked={fillers.includes(w)} onChange={(e) => setFillers(e.target.checked ? [...fillers, w] : fillers.filter((x) => x !== w))} />
              {w}<span className="ml-1 font-normal opacity-70">{fillerNums[w] ?? 0}</span>
            </label>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input aria-label="自訂贅字" data-testid="filler-custom" placeholder="自訂（用空白或逗號分開）" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs" value={customFiller} onChange={(e) => setCustomFiller(e.target.value)} />
          <Button size="sm" variant="secondary" disabled={empty || !fillerWords.length} data-testid="filler-apply" onClick={() => edit('清贅字', (l) => { const r = cleanFillers(l, ids, fillerWords); return r.changed || r.deleted ? { captions: r.captions, msg: `已清理 ${r.changed} 句${r.deleted ? `、刪掉 ${r.deleted} 句只剩贅字的` : ''}` } : (toast('範圍內沒有找到這些詞', 'info'), null); })}>清理（{scopeText}）</Button>
        </div>
      </Card>

      <Card icon={WrapText} title="自動換行與每行字數" desc="每行超過上限就均勻拆成兩行以上：優先在標點後斷、不拆英文單字、標點不放行首。原本已有的換行保留。">
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <label className="flex items-center gap-1">每行最多<input type="number" min={6} max={30} aria-label="每行最多字數" data-testid="wrap-max" className="w-14 rounded border border-line bg-surface px-1 py-0.5 text-xs" value={wrapMax} onChange={(e) => setWrapMax(Math.min(30, Math.max(6, Number(e.target.value) || 14)))} />字</label>
          <span data-testid="wrap-count" className="text-ink-soft">{longCount ? `${longCount} 句有超過的行` : '範圍內沒有超過的行'}</span>
          <Button size="sm" variant="secondary" disabled={!longCount} data-testid="wrap-apply" onClick={() => edit('自動換行', (l) => { const r = wrapCaptions(l, ids, wrapMax); return r.changed ? { captions: r.captions, msg: `已替 ${r.changed} 句換行` } : null; })}>換行</Button>
        </div>
      </Card>

      <Card icon={Languages} title="簡繁轉換" desc={`離線轉換，含兩岸用語（視頻→影片、软件→軟體）。目前字幕偏${script === 'simplified' ? '簡體' : script === 'traditional' ? '繁體' : '——（判斷不出來）'}。`}>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" disabled={empty} data-testid="conv-s2t" onClick={() => convert('s2t')}>簡 → 繁</Button>
          <Button size="sm" variant="secondary" disabled={empty} data-testid="conv-t2s" onClick={() => convert('t2s')}>繁 → 簡</Button>
          <label className="flex items-center gap-1 text-[11px] text-ink-soft"><input type="checkbox" checked={phrases} onChange={(e) => setPhrases(e.target.checked)} />換兩岸用語</label>
        </div>
        <p className="mt-1.5 text-[11px] text-ink-mute">只收常用字詞，沒收的字會保留原樣，轉完請看一遍。</p>
      </Card>

      {plain.some((c) => hasEmoji(c.text)) && (
        <Card icon={Smile} title="移除表情符號" desc="系統表情的圖像有著作權，燒進影片商用可能有疑慮。這裡把字幕裡的表情一次清掉。">
          <Button size="sm" variant="secondary" data-testid="emoji-remove" onClick={() => edit('移除表情', (l) => { const r = removeEmojis(l); return r.removed ? { captions: r.captions, msg: `已移除 ${r.removed} 句的表情` } : null; })}>全部移除</Button>
        </Card>
      )}

      <Card icon={MoveVertical} title="平台安全區檢查" desc="標出會被平台標題、按鈕或進度條蓋住的字幕，一鍵移進安全位置。範圍是保守估計，各平台改版後會有出入。">
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="安全區平台" data-testid="safe-platform" className="rounded-lg border border-line bg-surface px-2 py-1 text-xs" value={platform} onChange={(e) => setPlatform(e.target.value)}>
            {Object.entries(SAFE_ZONES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <span data-testid="safe-count" className="text-[11px] text-ink-soft">{safeIssues.length ? `${safeIssues.length} 句會被擋住` : '全部在安全區內'}</span>
          <Button size="sm" variant="secondary" disabled={!safeIssues.length} data-testid="safe-fix" onClick={() => edit('移到安全區', (l) => { const r = moveToSafe(l, checkSafeZone(l.filter((c) => !c.role), SAFE_ZONES[platform].zone, W, H)); return { captions: r.captions, msg: `已移動 ${r.moved} 句` }; })}>移進安全區</Button>
        </div>
      </Card>

      <Card icon={ScanFace} title="字幕避開人臉" desc="偵測字幕出現時畫面上的臉，字幕蓋到就挪到臉的上方或下方。位置以整個畫面比例估算（影片比例和專案不同時會有出入），需要瀏覽器開啟臉部偵測。">
        <Button size="sm" variant="secondary" disabled={empty || busy} data-testid="face-avoid" onClick={() => void avoidFaces()}>{busy ? <Loader2 className="size-3.5 animate-spin" /> : `避開人臉（${scopeText}）`}</Button>
      </Card>

      <Card icon={Users} title="說話者標記與配色" desc="依音高分出兩位說話者（沒有可分的音訊就用停頓猜），各用不同字幕顏色，或加上「A：」「B：」前綴。">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" disabled={empty || busy} data-testid="sp-detect" onClick={() => void detect()}>{busy ? <Loader2 className="size-3.5 animate-spin" /> : '偵測說話者'}</Button>
          <label className="flex items-center gap-1 text-[11px]"><input type="checkbox" checked={spColor} onChange={(e) => setSpColor(e.target.checked)} />配色（{SPEAKER_COLORS.slice(0, 2).map((c) => <i key={c} className="inline-block size-2.5 rounded-full border border-line align-middle" style={{ background: c }} />)}）</label>
          <label className="flex items-center gap-1 text-[11px]"><input type="checkbox" checked={spPrefix} onChange={(e) => setSpPrefix(e.target.checked)} />加 A：B：</label>
          <Button size="sm" disabled={!turns} data-testid="sp-apply" onClick={() => edit('說話者配色', (l) => { const r = applySpeakers(l, speakerOf(l, turns!), { color: spColor, prefix: spPrefix }); return r.changed ? { captions: r.captions, msg: `已標記 ${r.changed} 句` } : (toast('沒有變化', 'info'), null); })}>套用</Button>
        </div>
        {turns && <p data-testid="sp-info" className="mt-1.5 text-[11px] text-ink-soft">共 {turns.length} 段、換人 {turns.slice(1).filter((t, i) => t.speaker !== turns[i].speaker).length} 次</p>}
      </Card>

      <Card icon={Scissors} title="智慧斷句重排" desc="太長的句子依標點與轉折詞拆開、時間按字數分配；太短的相鄰字幕可以合併。">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-[11px]">每句最多<input type="number" min={6} max={30} aria-label="每句最多字數" className="w-14 rounded border border-line bg-surface px-1 py-0.5 text-xs" value={maxChars} onChange={(e) => setMaxChars(Math.min(30, Math.max(6, Number(e.target.value) || 14)))} />字</label>
          <Button size="sm" variant="secondary" disabled={empty} data-testid="reflow-split" onClick={() => edit('斷句', (l) => { const r = reflowLong(l.filter((c) => !c.role && (!ids || ids.has(c.id))), maxChars, uid); if (!r.split) { toast('沒有太長的句子', 'info'); return null; } const keep = l.filter((c) => c.role || (ids && !ids.has(c.id))); return { captions: [...keep, ...r.captions].sort((a, b) => a.start - b.start), msg: `已拆開 ${r.split} 句` }; })}>拆長句</Button>
          <Button size="sm" variant="secondary" disabled={empty} data-testid="reflow-merge" onClick={() => edit('合併短句', (l) => { const r = mergeShort(l.filter((c) => !c.role && (!ids || ids.has(c.id))), { max: maxChars }); if (!r.merged) { toast('沒有可合併的短句', 'info'); return null; } const keep = l.filter((c) => c.role || (ids && !ids.has(c.id))); return { captions: [...keep, ...r.captions].sort((a, b) => a.start - b.start), msg: `已合併 ${r.merged} 處（合併後的句子會失去逐字動畫）` }; })}>合併短句</Button>
          <Button size="sm" variant="ghost" disabled={empty} data-testid="para-copy" onClick={async () => { try { await navigator.clipboard.writeText(toParagraphs(plain)); toast('已複製段落版文稿（停頓久就分段）', 'success'); } catch { toast('複製失敗', 'error'); } }}>複製段落文稿</Button>
        </div>
      </Card>

      <Card icon={Timer} title="逐字時間微調" desc="在字幕清單選一句有逐字時間的字幕，每個字可以前後推 0.05 秒，修正語音辨識對得不準的字。">
        {one?.words?.length ? (
          <div data-testid="word-nudge" className="flex flex-wrap gap-1.5">
            {one.words.map((w, i) => (
              <span key={i} className="inline-flex items-center rounded-lg bg-sunken text-xs">
                <button className="px-1.5 py-1 text-ink-mute hover:text-ink disabled:opacity-30" disabled={i === 0} aria-label={`第 ${i + 1} 個字提早`} onClick={() => nudge(i, -0.05)}>◀</button>
                <button className="px-0.5 font-bold" title={`${w.start.toFixed(2)} 秒`} onClick={() => seek(w.start)}>{w.text}</button>
                <button className="px-1.5 py-1 text-ink-mute hover:text-ink disabled:opacity-30" disabled={i === 0} aria-label={`第 ${i + 1} 個字延後`} onClick={() => nudge(i, 0.05)}>▶</button>
              </span>
            ))}
          </div>
        ) : <p className="text-[11px] text-ink-mute">{one ? '這句沒有逐字時間（只有語音辨識產生的字幕才有）。' : '先在字幕清單選一句。'}</p>}
      </Card>

      <Card icon={Wand2} title="數字與標點統一" desc="「三百五十元」→「350元」、半形標點換全形、中英文間距統一。">
        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <label className="flex items-center gap-1"><input type="checkbox" checked={!!tidy.digits} onChange={(e) => setTidy({ ...tidy, digits: e.target.checked })} />中文數字轉阿拉伯數字</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={!!tidy.punct} onChange={(e) => setTidy({ ...tidy, punct: e.target.checked })} />標點全形</label>
          <select aria-label="中英文間距" className="rounded border border-line bg-surface px-1.5 py-0.5" value={tidy.spacing} onChange={(e) => setTidy({ ...tidy, spacing: e.target.value as TidyOptions['spacing'] })}>
            <option value="keep">間距不動</option><option value="add">中英間加空白</option><option value="remove">中英間去空白</option>
          </select>
          <Button size="sm" variant="secondary" disabled={empty} data-testid="tidy-apply" onClick={() => edit('文字統一', (l) => { const r = tidyCaptions(l, tidy, ids); return r.changed ? { captions: r.captions, msg: `已統一 ${r.changed} 句` } : (toast('沒有需要統一的地方', 'info'), null); })}>統一</Button>
        </div>
      </Card>

      <Card icon={Palette} title="字幕樣式範本" desc="把整組樣式存起來，換專案也能一鍵套用（存在這台電腦的瀏覽器裡）。">
        <div className="flex flex-wrap gap-1.5" data-testid="tpl-list">
          {[...BUILTIN_TEMPLATES, ...mine].map((t) => (
            <span key={t.id} className="inline-flex items-center rounded-lg bg-sunken">
              <button className="px-2 py-1 text-xs font-bold" data-testid={`tpl-${t.id}`} disabled={empty} onClick={() => edit('套用範本', (l) => { const r = applyTemplate(l, ids ?? null, t); return { captions: r.captions, msg: `已套用「${t.name}」到 ${r.changed} 句` }; })}>{t.name}</button>
              {!t.builtin && <button className="pr-1.5 text-ink-mute hover:text-ink" aria-label={`刪除範本 ${t.name}`} onClick={() => saveMine(mine.filter((m) => m.id !== t.id))}>×</button>}
            </span>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
          <Button size="sm" variant="ghost" disabled={!mine.length} data-testid="tpl-export" onClick={() => {
            const url = URL.createObjectURL(new Blob([exportTemplates(mine)], { type: 'application/json' }));
            const a = document.createElement('a'); a.href = url; a.download = '字幕樣式範本.json'; a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            toast(`已匯出 ${mine.length} 個範本`, 'success');
          }}>匯出我的範本</Button>
          <Button size="sm" variant="ghost" data-testid="tpl-import" onClick={() => tplFile?.click()}>匯入範本檔</Button>
          <input ref={setTplFile} type="file" accept=".json,application/json" className="hidden" aria-label="匯入範本檔" data-testid="tpl-file" onChange={async (e) => {
            const file = e.target.files?.[0]; e.target.value = '';
            if (!file) return;
            try {
              if (file.size > 500_000) throw new Error('範本檔太大了。');
              const r = importTemplates(await file.text(), mine, uid);
              if (r.added.length) saveMine([...mine, ...r.added]);
              toast(`匯入 ${r.added.length} 個範本${r.skipped ? `，略過 ${r.skipped} 個（同名、格式不對或已達 30 個上限）` : ''}`, r.added.length ? 'success' : 'info');
            } catch (err) { toast(err instanceof Error ? err.message : '匯入失敗', 'error'); }
          }} />
          <span className="text-ink-mute">按範本會套用到上面「套用範圍」的句子（可選某位說話者）。</span>
        </div>
        <div className="mt-2 flex gap-2">
          <input aria-label="範本名稱" data-testid="tpl-name" placeholder="範本名稱" maxLength={12} className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs" value={tplName} onChange={(e) => setTplName(e.target.value)} />
          <Button size="sm" variant="secondary" disabled={!(one ?? plain[0])} data-testid="tpl-save" onClick={() => { const src = one ?? plain[0]; saveMine([...mine, makeTemplate(tplName, src.style, uid())]); setTplName(''); toast(one ? '已存成範本（用選取那句的樣式）' : '已存成範本（用第一句的樣式）', 'success'); }}>存目前樣式</Button>
        </div>
      </Card>

      <Card icon={AlertOctagon} title="疑點檢查" desc="語音辨識沒有留下信心分數，所以這裡用規則猜：重複句、疊字、常見同音錯字、字太少卻佔很久。命中的只是「可能有問題」。">
        {suspects.length ? (
          <>
            <ul data-testid="suspect-list" className="max-h-44 space-y-1 overflow-y-auto text-[11px]">
              {suspects.map((s, i) => {
                const c = plain.find((x) => x.id === s.id);
                return <li key={i} className="flex items-start gap-1.5">{s.fix && <input type="checkbox" aria-label="套用這項建議" data-testid={`suspect-check-${i}`} className="mt-2 accent-brand" checked={!skipSusp.has(suspKey(s))} onChange={(e) => { const n = new Set(skipSusp); if (e.target.checked) n.delete(suspKey(s)); else n.add(suspKey(s)); setSkipSusp(n); }} />}<button className="min-w-0 flex-1 rounded-lg bg-sunken px-2 py-1 text-left hover:bg-brand-soft/60" onClick={() => { if (c) { seek(c.start); useEditor.getState().select({ type: 'caption', id: c.id }); } }}><b>{SUSPECT_LABELS[s.kind]}</b>　{s.note}{s.fix ? `（建議「${s.fix.from}」→「${s.fix.to}」）` : ''}<span className="block truncate text-ink-mute">{c?.text}</span></button></li>;
              })}
            </ul>
            <Button size="sm" variant="secondary" className="mt-2" disabled={!useful.length} data-testid="suspect-fix" onClick={() => edit('套用建議', (l) => { const r = applySuspectFixes(l, useful); return r.fixed ? { captions: r.captions, msg: `已修正 ${r.fixed} 處` } : (toast('沒有可自動修的', 'info'), null); })}>套用勾選的建議（{useful.length}）</Button>
          </>
        ) : <p data-testid="suspect-none" className="text-[11px] text-ink-mute">沒有發現疑點。</p>}
      </Card>
      <p className="flex items-center gap-1 text-[10px] text-ink-mute"><Mic className="size-3" />全部在這台電腦上處理，不上傳字幕內容。</p>
    </div>
  );
}

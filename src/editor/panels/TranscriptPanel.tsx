import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Headphones, Scissors, Search, X } from 'lucide-react';
import { formatCaptionTime, orderedCaptions } from '../../lib/captions';
import { formatTime } from '../../lib/format';
import { audioCategoryOf, captionWords, cutTranscript, mainDuration } from '../../lib/timeline';
import { chaptersOf, chapterText } from '../../lib/chapters';
import { uid } from '../../lib/format';
import { ApiError } from '../../lib/api';
import { addToCutLog, cutEntries, jumpZoom, lineBounds, moveSpan, paragraphs, restoreCut, retimeText } from '../../lib/transcriptEdit';
import { addChapter, emphasize, muteSelection, saveAsClip, speedSelection, timelineOps } from './transcriptActions';
import type { Caption, CutEntry } from '../../lib/types';
import { cutSummary } from '../../lib/rangePreview';
import { suggestCuts, type CutSuggestion } from '../../lib/cutSuggestions';
import { Button, useToast, useUpgrade } from '../../components/ui';
import { useEditor } from '../store';
import { ensureUnlocked } from '../locks';
import { complement, cutListText, cutPreview, DEFAULT_PHRASES, FILLER_WORD, findPhrases, findRepeatedLines, findStutters, lineSpeed, mergeRanges, speechStats, survivingKeys } from '../../lib/transcriptTools';
import { estimateWords, exportTranscript, invertKeys, keysInRange, keysToEnd, keysFromStart, listPauses, matchMany, pauseRanges, seamRanges, speakerCounts, speakerKeys, SPEAKERS, SPEAKER_COLORS, stepTime, suggestPauseMin } from '../../lib/transcriptPlus';

const PHRASE_KEY = 'silhouette.transcriptPhrases';
const FOLLOW_KEY = 'silhouette.transcriptFollow';
const PARA_KEY = 'silhouette.transcriptParagraphs';
const readFlag = (key: string, fallback: boolean) => { try { const v = localStorage.getItem(key); return v === null ? fallback : v === '1'; } catch { return fallback; } };
const saveFlag = (key: string, on: boolean) => { try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* 存不了就算了 */ } };
const readPhrases = () => { try { const v = JSON.parse(localStorage.getItem(PHRASE_KEY) ?? 'null'); return Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : DEFAULT_PHRASES; } catch { return DEFAULT_PHRASES; } };

/** 逐字稿上的一個可選單位：有逐字時間就是一個字（詞），沒有就是整句 */
interface Token {
  key: string;
  caption: Caption;
  text: string;
  start: number;
  end: number;
  first: boolean;
  last: boolean;
}

type Range = [number, number];

/** 單字的語助詞，一鍵全選用 */
const FILLER = FILLER_WORD;

function buildTokens(captions: Caption[]) {
  const lines = orderedCaptions(captions.filter((c) => !c.role)).map((caption) => {
    const words = captionWords(caption);
    const tokens: Token[] = words
      ? words.map((w, i) => ({ key: `${caption.id}#${i}`, caption, text: w.text, start: w.start, end: w.end, first: i === 0, last: i === words.length - 1 }))
      : [{ key: `${caption.id}#*`, caption, text: caption.text, start: caption.start, end: caption.end, first: true, last: true }];
    return { caption, tokens, timed: !!words };
  });
  return { lines, tokens: lines.flatMap((l) => l.tokens) };
}

/**
 * 選取的字 → 要剪掉的時間範圍。連續選取的字合成一段（跨句也會連起來，中間的停頓一起剪掉）；
 * 選到一句的頭或尾時，連字幕前後的空白也算進去，避免留下一小段沒有字的畫面。
 */
function rangesOf(tokens: Token[], picked: Set<string>): Range[] {
  const ranges: Range[] = [];
  let run: Token[] = [];
  const flush = () => {
    if (!run.length) return;
    const a = run[0];
    const b = run[run.length - 1];
    ranges.push([a.first ? Math.min(a.caption.start, a.start) : a.start, b.last ? Math.max(b.caption.end, b.end) : b.end]);
    run = [];
  };
  for (const t of tokens) {
    if (picked.has(t.key)) run.push(t);
    else flush();
  }
  flush();
  return ranges;
}

export function TranscriptPanel({ seek, playRanges }: { seek: (t: number) => void; playRanges: (ranges: Range[]) => void }) {
  const toast = useToast();
  const captions = useEditor((s) => s.data.captions);
  const time = useEditor((s) => s.time);
  const baseDuration = useEditor((s) => s.baseDuration);
  const currentDuration = useEditor((s) => mainDuration(s.data.clips));
  const summary = cutSummary(baseDuration, currentDuration);
  const { lines, tokens } = useMemo(() => buildTokens(captions), [captions]);
  const suggestions = useMemo(() => suggestCuts(lines.map((l) => l.caption)), [lines]);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [pauses, setPauses] = useState<{ mode: 'cut' | 'shorten'; min: number; off: string[] } | null>(null);
  const [seen, setSeen] = useState<number[]>([]);
  const [exFormat, setExFormat] = useState<'txt' | 'md' | 'srt'>('txt');
  const [exMode, setExMode] = useState<'before' | 'after'>('before');
  const pauseRows = useMemo(() => (pauses ? listPauses(tokens, pauses.min) : []), [tokens, pauses]);
  const extra = useMemo<Range[]>(() => (pauses ? pauseRanges(pauseRows, new Set(pauses.off), pauses.mode) : []), [pauses, pauseRows]);
  const [query, setQuery] = useState('');
  const [hit, setHit] = useState(0);
  const [pauseMin, setPauseMin] = useState(0.6);
  const [phrases, setPhrases] = useState<string[]>(readPhrases);
  const [fade, setFade] = useState(true);
  const upgrade = useUpgrade();
  const playing = useEditor((s) => s.playing);
  const seam = useEditor((s) => s.data.seam);
  const clips = useEditor((s) => s.data.clips);
  const cutLog = useEditor((s) => s.data.cutLog);
  const markers = useEditor((s) => s.data.markers);
  const [follow, setFollow] = useState(() => readFlag(FOLLOW_KEY, true));
  const [grouped, setGrouped] = useState(() => readFlag(PARA_KEY, false));
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ id: string; name: string }[]>([]);
  const root = useRef<HTMLDivElement>(null);

  // 字幕變了（剪掉、編輯、復原）：時間沒變的字維持選取，其他的清掉，避免選到位置已經不同的字
  const prevTimes = useRef(new Map<string, [number, number]>());
  useEffect(() => {
    setPicked((p) => (p.size ? survivingKeys(prevTimes.current, tokens, p) : p));
    setAnchor(null);
    setPauses(null);
    prevTimes.current = new Map(tokens.map((t) => [t.key, [t.start, t.end] as [number, number]]));
  }, [tokens]);

  const ranges = useMemo(() => mergeRanges([...rangesOf(tokens, picked), ...extra]), [tokens, picked, extra]);
  const seconds = ranges.reduce((n, [a, b]) => n + b - a, 0);
  const fillers = useMemo(() => tokens.filter((t) => FILLER.test(t.text)), [tokens]);
  const untimed = lines.filter((l) => !l.timed).length;
  const stats = useMemo(() => speechStats(tokens, (t) => FILLER.test(t)), [tokens]);
  const search = useMemo(() => matchMany(tokens, query), [tokens, query]);
  const total = currentDuration;
  const hasSel = picked.size > 0 || extra.length > 0;
  const preview = useMemo(() => (picked.size ? cutPreview(lines.map((l) => ({ id: l.caption.id, text: l.caption.text, tokens: l.tokens })), picked) : []), [lines, picked]);
  const copyCutList = () => {
    const text = cutListText(ranges, tokens, (t) => formatTime(t, true));
    void navigator.clipboard.writeText(text).then(() => toast(`已複製 ${ranges.length} 段剪掉清單`, 'success'), () => toast('複製失敗', 'error'));
  };
  const speedOn = (factor: number) => {
    if (!ranges.length || !ensureUnlocked('main', 'caption')) return;
    const n = speedSelection(ranges, factor);
    if (!n) return toast('選取的範圍沒有影片可以變速', 'info');
    setPicked(new Set());
    setPauses(null);
    toast(`已把 ${ranges.length} 段改成 ${factor} 倍速；字幕跟著移動，音訊、貼紙只移動起點`, 'success');
  };
  const restoreAll = () => {
    if (!ensureUnlocked('main', 'caption')) return;
    let d = useEditor.getState().data;
    let n = 0;
    // 新的在前，由新到舊救回，位置才會對
    for (const e of d.cutLog ?? []) {
      const next = restoreCut(d, e, timelineOps, uid);
      if (!next) break;
      d = next;
      n++;
    }
    if (!n) return toast('原本的素材已經刪除，救不回來', 'error');
    useEditor.getState().commit(() => d);
    toast(`已救回 ${n} 段；按 ⌘Z 可以復原`, 'success');
  };
  const addKeys = (keys: Set<string>) => setPicked(new Set([...picked, ...keys]));

  const spLines = useMemo(() => lines.map((l) => ({ id: l.caption.id, speaker: l.caption.speaker, tokens: l.tokens })), [lines]);
  const spCounts = useMemo(() => speakerCounts(spLines), [spLines]);
  const invert = () => setPicked(invertKeys(tokens, picked));
  const selectLine = () => {
    const line = (cursor && lines.find((l) => l.tokens.some((t) => t.key === cursor))) || lines.find((l) => time >= l.caption.start && time < l.caption.end);
    if (!line) return toast('先點一個字，或把播放頭放在要選的那句', 'info');
    addKeys(new Set(line.tokens.map((t) => t.key)));
  };
  const toEdge = (edge: 'start' | 'end') => {
    const key = cursor ?? tokens.find((t) => t.end > time)?.key;
    if (!key) return toast('先點一個字，再選到結尾或從開頭', 'info');
    addKeys(edge === 'end' ? keysToEnd(tokens, key) : keysFromStart(tokens, key));
  };
  const setSpeaker = (id: string, sp: string) => {
    if (!ensureUnlocked('caption')) return;
    useEditor.getState().commit((d) => ({ ...d, captions: d.captions.map((c) => (c.id === id ? { ...c, speaker: sp || undefined } : c)) }));
  };
  const estimateAll = () => {
    if (!ensureUnlocked('caption')) return;
    const ids = new Set(lines.filter((l) => !l.timed).map((l) => l.caption.id));
    let n = 0;
    useEditor.getState().commit((d) => ({ ...d, captions: d.captions.map((c) => { if (!ids.has(c.id) || c.role) return c; const w = estimateWords(c.text, c.start, c.end); if (!w) return c; n++; return { ...c, words: w }; }) }));
    toast(n ? `已替 ${n} 句估算逐字時間（依字數平均分配，不是真的語音時間，剪的位置可能差一點，剪前先試聽）` : '這些句子太短或太短促，沒辦法估算', n ? 'success' : 'info');
  };
  const exportFile = () => {
    const ex = lines.map((l) => ({ start: l.caption.start, end: l.caption.end, text: l.caption.text, speaker: l.caption.speaker, tokens: l.tokens.map((t) => ({ key: t.key, text: t.text, start: t.start, end: t.end })) }));
    const r = exportTranscript(ex, picked, ranges, { format: exFormat, mode: exMode });
    if (!r.count) return toast('沒有可以匯出的內容', 'info');
    const url = URL.createObjectURL(new Blob([r.text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `逐字稿${exMode === 'after' ? '（剪後）' : ''}.${exFormat}`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`已匯出 ${r.count} 句`, 'success');
  };
  const stepTarget = (dir: 1 | -1) => {
    const times = [...suggestions.map((c) => c.start), ...listPauses(tokens, pauseMin).map((p) => p.start)];
    const t = stepTime(times, useEditor.getState().time, dir);
    if (t === null) return toast(dir === 1 ? '後面沒有可能要剪的地方了' : '前面沒有可能要剪的地方了', 'info');
    seek(t);
  };
  const seamPlay = () => {
    const r = seamRanges(ranges, total);
    r.length ? playRanges(r) : toast('先選取要剪的字，再試聽剪接點', 'info');
  };
  const blocks = useMemo(() => {
    const groups = grouped ? paragraphs(lines.map((l) => l.caption)) : lines.map((_, i) => [i]);
    return groups.map((g) => g.map((i) => lines[i]));
  }, [lines, grouped]);
  const currentLine = lines.find((l) => time >= l.caption.start && time < l.caption.end)?.caption.id;
  useEffect(() => {
    if (!follow || !playing || !currentLine) return;
    root.current?.querySelector(`[data-line="${CSS.escape(currentLine)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [follow, playing, currentLine]);

  const jumpOn = useMemo(() => jumpZoom(clips, false).count > 0, [clips]);
  const toggleJump = () => {
    if (!ensureUnlocked('main')) return;
    const r = jumpZoom(clips, !jumpOn);
    if (!r.count) return toast('目前沒有剪接點可以遮掩；先剪掉一些字再套用', 'info');
    useEditor.getState().commit((d) => ({ ...d, clips: jumpZoom(d.clips, !jumpOn).clips }));
    toast(jumpOn ? '已取消跳接遮掩' : `已在 ${r.count} 段畫面微微放大，剪接處比較不跳`, 'success');
  };

  const saveEdit = () => {
    if (!editing) return;
    const text = editing.text.trim();
    const target = lines.find((l) => l.caption.id === editing.id)?.caption;
    setEditing(null);
    if (!target || !text || text === target.text || !ensureUnlocked('caption')) return;
    useEditor.getState().commit((d) => ({ ...d, captions: d.captions.map((c) => (c.id === target.id ? retimeText(c, text) : c)) }));
  };

  // 搬移整句或整段：影片、字幕一起換順序
  const moveBlock = (from: number, to: number) => {
    if (from === to || !blocks[from] || !blocks[to] || !ensureUnlocked('main', 'caption')) return;
    const bounds = lineBounds(lines.map((l) => l.caption), total);
    const first = (i: number) => lines.indexOf(blocks[i][0]);
    const range = (i: number): Range => [bounds[first(i)][0], bounds[first(i) + blocks[i].length - 1][1]];
    useEditor.getState().commit((d) => moveSpan(d, range(from), to > from ? range(to)[1] : range(to)[0], timelineOps, (id) => audioCategoryOf(d.media.find((m) => m.id === id)) === 'music'));
    toast('已調整順序；按 ⌘Z 可以復原', 'success');
  };

  const restore = (entry: CutEntry) => {
    if (!ensureUnlocked('main', 'caption')) return;
    const next = restoreCut(useEditor.getState().data, entry, timelineOps, uid);
    if (!next) return toast('原本的素材已經刪除，救不回來', 'error');
    useEditor.getState().commit(() => next);
    toast(`已放回 ${entry.duration.toFixed(1)} 秒`, 'success');
  };

  const runOnSelection = async (kind: 'mute' | 'beep' | 'punch' | 'ding') => {
    if (!ranges.length || !ensureUnlocked('main')) return;
    setBusy(true);
    try {
      const mute = kind === 'mute' || kind === 'beep';
      const done = mute ? await muteSelection(ranges, kind === 'beep') : await emphasize(ranges, kind === 'ding');
      if (!done) return toast('選取的範圍太短（不到 0.1 秒），多選幾個字再試', 'info');
      // 做完就清掉選取，下一個動作才不會連這次的字一起套用
      setPicked(new Set());
      setPauses(null);
      setAnchor(null);
      toast(mute ? `已${kind === 'beep' ? '換成嗶聲' : '消音'} ${ranges.length} 處，畫面保留` : `已在 ${ranges.length} 處加上特寫推近${kind === 'ding' ? '和提示音' : ''}`, 'success');
    } catch (e) {
      toast('處理失敗：' + (e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const makeClip = async () => {
    if (!ranges.length) return;
    setBusy(true);
    try {
      const title = tokens.filter((t) => picked.has(t.key)).map((t) => t.text).join('').slice(0, 14) || '短片';
      const project = await saveAsClip(ranges, title);
      setMade((m) => [...m, project]);
      toast(`已建立新專案「${project.name}」`, 'success');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'UPGRADE_REQUIRED') upgrade('免費版每月最多建立 3 個專案。升級專業版就不限專案數。');
      else toast('建立專案失敗：' + (e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const markChapter = () => {
    if (!ranges.length) return;
    const title = tokens.filter((t) => picked.has(t.key)).map((t) => t.text).join('').slice(0, 16);
    addChapter(ranges[0][0], title);
    setPicked(new Set());
    setPauses(null);
    toast(`已在 ${formatTime(ranges[0][0])} 加上章節；名稱可在時間軸點標記修改`, 'success');
  };
  const chapters = useMemo(() => chaptersOf(markers, total), [markers, total]);

  // 把一段建議整段選起來，使用者確認後按「剪掉」
  const pickSuggestion = (c: CutSuggestion) => {
    setPicked(new Set([...picked, ...tokens.filter((t) => (t.start + t.end) / 2 >= c.start && (t.start + t.end) / 2 <= c.end).map((t) => t.key)]));
    seek(c.start);
  };

  const toggle = (token: Token, range: boolean) => {
    const next = new Set(picked);
    if (range && anchor) {
      const from = tokens.findIndex((t) => t.key === anchor);
      const to = tokens.findIndex((t) => t.key === token.key);
      if (from >= 0 && to >= 0) {
        const on = picked.has(anchor);
        for (const t of tokens.slice(Math.min(from, to), Math.max(from, to) + 1)) on ? next.add(t.key) : next.delete(t.key);
      }
    } else {
      next.has(token.key) ? next.delete(token.key) : next.add(token.key);
      setAnchor(token.key);
    }
    setPicked(next);
    seek(token.start);
  };

  const cut = () => {
    if (!ranges.length || !ensureUnlocked('main', 'caption')) return;
    cutRanges(ranges);
  };
  const cutRanges = (rs: Range[]) => {
    if (!rs.length || !ensureUnlocked('main', 'caption')) return;
    const sec = rs.reduce((n, [a, b]) => n + b - a, 0);
    useEditor.getState().commit((d) => {
      const entries = cutEntries(d, rs, timelineOps, uid);
      const out = cutTranscript(d, rs);
      // 淡化用專案的「剪接點音訊淡化」，跟「音樂 → 聲音大小」是同一個設定
      return { ...out, cutLog: addToCutLog(d.cutLog, entries), seam: out.seam ?? (fade ? 0.04 : undefined) };
    });
    toast(`已剪掉 ${rs.length} 段，共 ${sec.toFixed(1)} 秒；按 ⌘Z 或在「剪掉紀錄」救回`, 'success');
  };
  const keepOnly = () => cutRanges(complement(ranges, total));
  const previewResult = () => playRanges(complement(ranges, total));
  const gotoHit = (n: number) => {
    if (!search.starts.length) return;
    const i = ((n % search.starts.length) + search.starts.length) % search.starts.length;
    setHit(i);
    const t = tokens.find((x) => x.key === search.starts[i]);
    if (t) { setCursor(t.key); seek(t.start); }
  };
  const move = (delta: number, extend: boolean) => {
    const from = cursor ? tokens.findIndex((t) => t.key === cursor) : -1;
    const to = Math.min(tokens.length - 1, Math.max(0, (from < 0 ? (delta > 0 ? -1 : tokens.length) : from) + delta));
    const t = tokens[to];
    if (!t) return;
    if (extend) {
      const a = anchor ? tokens.findIndex((x) => x.key === anchor) : from >= 0 ? from : to;
      const next = new Set(picked);
      for (const x of tokens.slice(Math.min(a, to), Math.max(a, to) + 1)) next.add(x.key);
      setPicked(next);
      if (!anchor) setAnchor(tokens[a].key);
    }
    setCursor(t.key);
    seek(t.start);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(t.key)}"]`)?.focus());
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); e.stopPropagation(); setPicked(new Set(tokens.map((t) => t.key))); return; }
    if (mod && e.key.toLowerCase() === 'c' && picked.size) {
      e.preventDefault(); e.stopPropagation();
      const text = tokens.filter((t) => picked.has(t.key)).map((t) => t.text).join('');
      void navigator.clipboard.writeText(text).then(() => toast(`已複製 ${[...text].length} 個字`, 'success'), () => toast('複製失敗', 'error'));
      return;
    }
    if (!mod && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'l') { e.preventDefault(); e.stopPropagation(); selectLine(); return; }
      if (k === 'i') { e.preventDefault(); e.stopPropagation(); invert(); return; }
      if (k === '[' || k === ']') { e.preventDefault(); e.stopPropagation(); stepTarget(k === ']' ? 1 : -1); return; }
      if (k === 'p') { e.preventDefault(); e.stopPropagation(); seamPlay(); return; }
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); move(e.key === 'ArrowRight' ? 1 : -1, e.shiftKey); return; }
    if (e.key === ' ' && cursor) {
      e.preventDefault(); e.stopPropagation();
      const next = new Set(picked);
      next.has(cursor) ? next.delete(cursor) : next.add(cursor);
      setPicked(next); setAnchor(cursor);
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && hasSel) {
      e.preventDefault();
      e.stopPropagation();
      cut();
    } else if (e.key === 'Escape' && hasSel) {
      e.stopPropagation();
      setPicked(new Set());
      setPauses(null);
    }
  };

  return (
    <div ref={root} data-testid="transcript-root" className="flex min-h-full flex-col" onKeyDown={onKeyDown}>
      <div className="p-4 pb-2">
        <h2 className="text-sm font-extrabold">文字剪輯</h2>
        {summary && (
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 rounded-xl bg-sunken px-3 py-2 text-xs tabular-nums" aria-label="這次編輯的剪輯摘要">
            <span className="text-ink-mute">本次原長 <b className="font-bold text-ink">{formatTime(summary.base)}</b></span>
            <span className="text-ink-mute">已剪掉 <b className="font-bold text-brand">{summary.removed.toFixed(1)} 秒</b></span>
            <span className="text-ink-mute">目前長度 <b className="font-bold text-ink">{formatTime(summary.current)}</b></span>
          </div>
        )}
        <p className="mt-1 text-xs leading-relaxed text-ink-mute">
          像改稿一樣剪片：點選要刪的字（按住 Shift 可以連選），按「剪掉」或 Delete，那段畫面和聲音就會從影片刪除，後面的內容自動往前補。
        </p>
        {lines.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!fillers.length}
              onClick={() => setPicked(new Set([...picked, ...fillers.map((t) => t.key)]))}
            >
              選取語助詞{fillers.length ? `（${fillers.length}）` : ''}
            </Button>
            <Button variant="secondary" size="sm" data-testid="pick-phrases" onClick={() => { const k = findPhrases(tokens, phrases); k.size ? addKeys(k) : toast('沒有找到口頭禪', 'info'); }}>選取口頭禪</Button>
            <Button variant="secondary" size="sm" data-testid="pick-repeats" title="同一句話講了好幾遍：選起來前面幾次，留最後一次" onClick={() => { const k = findRepeatedLines(lines.map((l) => ({ id: l.caption.id, text: l.caption.text, tokens: l.tokens.filter((t) => !t.key.endsWith('#*')) }))); k.size ? addKeys(k) : toast('沒有找到重複講的整句', 'info'); }}>重複整句</Button>
            <Button variant="secondary" size="sm" data-testid="pick-stutters" onClick={() => { const k = findStutters(tokens); k.size ? addKeys(k) : toast('沒有找到結巴或連續重複', 'info'); }}>選取結巴重複</Button>
          </div>
        )}
        {lines.length > 0 && (
          <div className="mt-3 space-y-2 rounded-xl border border-line p-2.5" aria-label="文字剪輯工具">
            <div className="flex items-center gap-1.5">
              <Search className="size-3.5 text-ink-mute" />
              <input aria-label="搜尋逐字稿" data-testid="tr-search" placeholder="搜尋逐字稿（用「、」分隔可一次搜多個詞）" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs" value={query} onChange={(e) => { setQuery(e.target.value); setHit(0); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); gotoHit(e.shiftKey ? hit - 1 : hit + 1); } e.stopPropagation(); }} />
              <span data-testid="tr-search-count" className="text-[11px] tabular-nums text-ink-mute">{query ? `${search.starts.length ? hit + 1 : 0}/${search.starts.length}` : ''}</span>
              <button className="rounded px-1.5 py-0.5 text-[11px] font-bold text-ink-soft hover:bg-sunken disabled:opacity-30" disabled={!search.starts.length} onClick={() => gotoHit(hit - 1)} aria-label="上一個">↑</button>
              <button className="rounded px-1.5 py-0.5 text-[11px] font-bold text-ink-soft hover:bg-sunken disabled:opacity-30" disabled={!search.starts.length} onClick={() => gotoHit(hit + 1)} aria-label="下一個">↓</button>
              <Button variant="secondary" size="sm" data-testid="tr-search-pick" disabled={!search.keys.size} onClick={() => addKeys(search.keys)}>全選</Button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <label className="flex items-center gap-1">停頓超過<input type="number" step={0.1} min={0.2} max={5} aria-label="停頓門檻秒數" className="w-14 rounded border border-line bg-surface px-1 py-0.5" value={pauseMin} onChange={(e) => setPauseMin(Math.min(5, Math.max(0.2, Number(e.target.value) || 0.6)))} />秒</label>
              <Button variant="secondary" size="sm" data-testid="tr-pause-suggest" title="依這支影片的停頓分布建議門檻" onClick={() => { const v = suggestPauseMin(tokens); v ? (setPauseMin(v), toast(`建議門檻 ${v} 秒（約三成明顯停頓會超過）`, 'info')) : toast('停頓太少，沒有可建議的門檻', 'info'); }}>建議</Button>
              <Button variant="secondary" size="sm" data-testid="pick-pauses" onClick={() => { listPauses(tokens, pauseMin).length ? setPauses({ mode: 'cut', min: pauseMin, off: [] }) : toast('沒有這麼長的停頓', 'info'); }}>選取停頓</Button>
              <Button variant="secondary" size="sm" data-testid="shorten-pauses" onClick={() => { const m = Math.max(0.8, pauseMin); pauseRanges(listPauses(tokens, m), new Set(), 'shorten').length ? setPauses({ mode: 'shorten', min: m, off: [] }) : toast('沒有需要縮短的停頓', 'info'); }} title="把長停頓壓到 0.3 秒，保留節奏">縮短停頓</Button>
            </div>
            {pauses && (
              <div className="rounded-lg bg-sunken p-2 text-[11px]" data-testid="tr-pause-list">
                <div className="flex items-center justify-between font-bold"><span>{pauses.mode === 'cut' ? '要剪的停頓' : '要縮短的停頓'}（{pauseRows.length - pauses.off.length}／{pauseRows.length}）</span><button className="text-brand" data-testid="tr-pause-close" onClick={() => setPauses(null)}>清除</button></div>
                <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto">
                  {pauseRows.map((r, i) => (
                    <li key={r.id} className="flex items-center gap-1.5" data-testid={`tr-pause-${i}`}>
                      <input type="checkbox" aria-label="剪這個停頓" className="accent-brand" checked={!pauses.off.includes(r.id)} onChange={() => setPauses({ ...pauses, off: pauses.off.includes(r.id) ? pauses.off.filter((x) => x !== r.id) : [...pauses.off, r.id] })} />
                      <span className="min-w-0 flex-1 truncate text-ink-soft">…{r.before}　<b className="tabular-nums text-ink">{r.len.toFixed(1)} 秒</b>　{r.after}…</span>
                      <button className="font-bold text-brand" onClick={() => playRanges([[Math.max(0, r.start - 1), r.end + 1]])}>試聽</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]" data-testid="tr-quick">
              <span className="font-bold text-ink-soft">快速選取</span>
              <Button variant="secondary" size="sm" data-testid="tr-invert" onClick={invert}>反選</Button>
              <Button variant="secondary" size="sm" data-testid="tr-line" onClick={selectLine}>這句</Button>
              <Button variant="secondary" size="sm" data-testid="tr-to-end" onClick={() => toEdge('end')}>到結尾</Button>
              <Button variant="secondary" size="sm" data-testid="tr-from-start" onClick={() => toEdge('start')}>從開頭</Button>
              {SPEAKERS.filter((sp) => (spCounts[sp] ?? 0) > 0).map((sp) => <Button key={sp} variant="secondary" size="sm" data-testid={`tr-sp-pick-${sp}`} onClick={() => { addKeys(speakerKeys(spLines, sp)); }}>選 {sp}（{spCounts[sp]} 句）</Button>)}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]" data-testid="tr-export">
              <span className="font-bold text-ink-soft">匯出逐字稿</span>
              <select aria-label="匯出內容" data-testid="tr-ex-mode" className="rounded border border-line bg-surface px-1 py-0.5" value={exMode} onChange={(e) => setExMode(e.target.value as 'before' | 'after')}><option value="before">原稿</option><option value="after">剪掉選取之後</option></select>
              <select aria-label="匯出格式" data-testid="tr-ex-format" className="rounded border border-line bg-surface px-1 py-0.5" value={exFormat} onChange={(e) => setExFormat(e.target.value as 'txt' | 'md' | 'srt')}><option value="txt">txt</option><option value="md">md</option><option value="srt">srt</option></select>
              <Button variant="secondary" size="sm" data-testid="tr-ex-go" onClick={exportFile}><Download className="size-3.5" /> 匯出</Button>
            </div>
            <p className="text-[10px] leading-relaxed text-ink-mute" data-testid="tr-keys">鍵盤：← → 逐字移動（Shift 連選）・空白 選／取消・L 選這句・I 反選・[ ] 上／下一個可能要剪處・P 試聽剪接點・Delete 剪掉</p>
            <label className="flex items-center gap-1.5 text-[11px] text-ink-soft"><input type="checkbox" data-testid="tr-fade" checked={seam ? true : fade} onChange={(e) => { setFade(e.target.checked); useEditor.getState().commit((d) => ({ ...d, seam: e.target.checked ? d.seam ?? 0.04 : undefined })); }} />剪接點聲音淡化（避免啪聲；長度在「音樂 → 聲音大小」調）</label>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-ink-soft">
              <label className="flex items-center gap-1"><input type="checkbox" data-testid="tr-follow" checked={follow} onChange={(e) => { setFollow(e.target.checked); saveFlag(FOLLOW_KEY, e.target.checked); }} />播放時跟隨</label>
              <label className="flex items-center gap-1"><input type="checkbox" data-testid="tr-paragraphs" checked={grouped} onChange={(e) => { setGrouped(e.target.checked); saveFlag(PARA_KEY, e.target.checked); }} />分段落顯示</label>
              <Button variant="secondary" size="sm" data-testid="tr-jump" aria-pressed={jumpOn} onClick={toggleJump}>{jumpOn ? '取消跳接遮掩' : '跳接遮掩'}</Button>
            </div>
            <details className="text-[11px] text-ink-soft"><summary className="cursor-pointer">口頭禪清單</summary>
              <input aria-label="口頭禪清單" className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1 text-xs" value={phrases.join('、')} onChange={(e) => { const v = e.target.value.split(/[、,，\s]+/).filter(Boolean); setPhrases(v); try { localStorage.setItem(PHRASE_KEY, JSON.stringify(v)); } catch { /* 存不了就算了 */ } }} onKeyDown={(e) => e.stopPropagation()} />
            </details>
            {stats.chars > 0 && <p data-testid="tr-stats" className="text-[11px] tabular-nums text-ink-mute">語速 {stats.cpm} 字／分・停頓合計 {stats.pauseSeconds} 秒（{stats.longPauses} 次超過 0.6 秒）・語助詞 {stats.fillers} 個</p>}
          </div>
        )}
        {suggestions.length > 0 && (
          <div className="mt-3 rounded-xl bg-amber-50 p-3" aria-label="可能要剪的段落">
            <div className="text-xs font-extrabold text-amber-900">可能要剪的段落（{suggestions.length} 處）</div>
            <p className="mt-1 text-[11px] leading-relaxed text-amber-800">找到重講的句子或「再一次」「你要說」這類指導語。不會自動剪：先試聽，確定要剪再按「選取」和「剪掉」。</p>
            <div className="mt-1 flex gap-3 text-[11px] font-bold"><button className="text-brand" data-testid="sug-all" onClick={() => { const k = new Set<string>(); for (const c of suggestions) if (!seen.includes(c.start)) keysInRange(tokens, c.start, c.end).forEach((x) => k.add(x)); k.size ? addKeys(k) : toast('沒有可以選取的建議', 'info'); }}>全部選取</button>{seen.length > 0 && <button className="text-ink-soft" data-testid="sug-reset" onClick={() => setSeen([])}>找回略過的（{seen.length}）</button>}</div>
            <ul className="mt-2 space-y-2">
              {suggestions.filter((c) => !seen.includes(c.start)).map((c) => (
                <li key={c.start} className="rounded-lg bg-white/80 p-2 text-[11px] text-[#16171b]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold tabular-nums">{formatTime(c.start)} - {formatTime(c.end)}　{c.reasons.join('・')}</span>
                    <span className="flex gap-2">
                      <button className="font-bold text-brand" onClick={() => playRanges([[c.start, c.end]])}>試聽</button>
                      <button className="font-bold text-brand" onClick={() => pickSuggestion(c)}>選取</button>
                      <button className="font-bold text-ink-mute" data-testid="sug-skip" onClick={() => setSeen([...seen, c.start])}>略過</button>
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 leading-relaxed">{c.text}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
        {!!cutLog?.length && (
          <details className="mt-3 rounded-xl border border-line p-2.5 text-[11px]" data-testid="cut-log">
            <summary className="cursor-pointer font-bold">剪掉紀錄（{cutLog.length}）</summary>
            <button className="mt-2 font-bold text-brand" data-testid="restore-all" onClick={restoreAll}>全部救回（由新到舊）</button>
            <ul className="mt-2 max-h-48 space-y-1.5 overflow-y-auto">
              {cutLog.map((c, i) => (
                <li key={c.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 truncate text-ink-soft">{c.text || '（停頓）'}</span>
                  <span className="tabular-nums text-ink-mute">{c.duration.toFixed(1)} 秒</span>
                  <button className="font-bold text-brand" data-testid={`restore-${i}`} onClick={() => restore(c)}>救回</button>
                </li>
              ))}
            </ul>
          </details>
        )}
        {chapters.length > 0 && (
          <div className="mt-3 flex items-center justify-between rounded-xl bg-sunken px-3 py-2 text-[11px]">
            <span className="text-ink-soft">章節 {chapters.length} 個</span>
            <button className="font-bold text-brand" data-testid="tr-copy-chapters" onClick={() => void navigator.clipboard.writeText(chapterText(chapters)).then(() => toast('已複製章節時間，貼到 YouTube 說明欄', 'success'), () => toast('複製失敗', 'error'))}>複製章節</button>
          </div>
        )}
        {made.length > 0 && (
          <ul className="mt-3 space-y-1 rounded-xl bg-sunken px-3 py-2 text-[11px]">
            {made.map((m) => (
              <li key={m.id}><a className="font-bold text-brand underline" href={`/editor/${m.id}`} target="_blank" rel="noreferrer">開啟「{m.name}」</a></li>
            ))}
          </ul>
        )}
        {untimed > 0 && (
          <p className="mt-3 rounded-xl bg-sunken px-3 py-2 text-xs leading-relaxed text-ink-soft">
            有 {untimed} 句沒有逐字時間（手動輸入、改過字數，或舊版辨識），只能整句剪。到「AI 工具」重新產生字幕，就能逐字剪輯。
            <button className="ml-1 font-bold text-brand" data-testid="tr-estimate" onClick={estimateAll}>或先依字數估算逐字時間</button>
          </p>
        )}
      </div>

      {lines.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs leading-relaxed text-ink-mute">還沒有字幕。先到「AI 工具」產生 AI 自動字幕，或上傳影片時勾選自動剪輯，就會出現逐字稿。</p>
      ) : (
        <ol className="flex-1 space-y-1 px-2 pb-4" aria-label="逐字稿">
          {blocks.map((block, bi) => {
            const all = block.flatMap((l) => l.tokens);
            const allPicked = all.every((t) => picked.has(t.key));
            const first = block[0];
            const label = grouped ? '這段' : '這句';
            return (
              <li
                key={first.caption.id}
                data-testid={`tr-block-${bi}`}
                className={`rounded-xl px-2 py-1.5 ${allPicked ? 'bg-brand-soft/60' : ''} ${dragFrom !== null && dragFrom !== bi ? 'outline-dashed outline-1 outline-line' : ''}`}
                onDragOver={(e) => { if (dragFrom !== null) e.preventDefault(); }}
                onDrop={(e) => { e.preventDefault(); if (dragFrom !== null) moveBlock(dragFrom, bi); setDragFrom(null); }}
              >
                <div className="flex items-center gap-1">
                  <button
                    draggable
                    onDragStart={(e) => { e.dataTransfer.setData('text/plain', String(bi)); setDragFrom(bi); }}
                    onDragEnd={() => setDragFrom(null)}
                    className="cursor-grab text-[11px] font-semibold text-ink-mute tabular-nums hover:text-brand"
                    onClick={() => {
                      const next = new Set(picked);
                      for (const t of all) allPicked ? next.delete(t.key) : next.add(t.key);
                      setPicked(next);
                      setAnchor(all[0].key);
                    }}
                    title={`${allPicked ? '取消選取' : '選取'}${label}；按住拖曳可以調整順序`}
                    aria-pressed={allPicked}
                  >
                    {formatCaptionTime(first.caption.start).slice(3, 8)}
                  </button>
                  {!grouped && !first.timed && <span data-testid={`untimed-${bi}`} title="這句沒有逐字時間，只能整句剪" className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-800">整句</span>}
                  {!grouped && (() => { const sp = lineSpeed(first.tokens); return sp && sp.level !== 'ok' ? <span data-testid={`speed-${sp.level}`} className={`ml-1 rounded px-1 text-[10px] font-bold ${sp.level === 'fast' ? 'bg-rose-100 text-rose-700' : 'bg-sky-100 text-sky-700'}`}>{sp.level === 'fast' ? '語速快' : '語速慢'} {sp.cps} 字／秒</span> : null; })()}
                  {!grouped && <select aria-label="說話者" data-testid={`tr-speaker-${bi}`} className={`ml-1 rounded px-1 text-[10px] font-bold ${first.caption.speaker ? SPEAKER_COLORS[first.caption.speaker] ?? '' : 'bg-sunken text-ink-mute'}`} value={first.caption.speaker ?? ''} onChange={(e) => setSpeaker(first.caption.id, e.target.value)}><option value="">說話者</option>{SPEAKERS.map((sp) => <option key={sp} value={sp}>{sp}</option>)}</select>}
                  <span className="ml-auto flex text-[11px] text-ink-mute">
                    {!grouped && <button className="rounded px-1 hover:bg-sunken" data-testid={`tr-edit-${bi}`} aria-label={`改第 ${bi + 1} 句的字`} title="改字（也可以雙擊字）" onClick={() => setEditing({ id: first.caption.id, text: first.caption.text })}>改字</button>}
                    <button className="rounded px-1 hover:bg-sunken disabled:opacity-30" data-testid={`tr-up-${bi}`} aria-label={`${label}往前移`} disabled={bi === 0} onClick={() => moveBlock(bi, bi - 1)}>↑</button>
                    <button className="rounded px-1 hover:bg-sunken disabled:opacity-30" data-testid={`tr-down-${bi}`} aria-label={`${label}往後移`} disabled={bi === blocks.length - 1} onClick={() => moveBlock(bi, bi + 1)}>↓</button>
                  </span>
                </div>
                <p className="mt-0.5 text-[15px] leading-7">
                  {block.map((line) => (
                    <span key={line.caption.id} data-line={line.caption.id}>
                      {editing?.id === line.caption.id ? (
                        <input
                          autoFocus
                          data-testid="tr-edit-input"
                          aria-label="修改這句字幕"
                          className="w-full rounded-lg border border-brand bg-surface px-2 py-1 text-sm"
                          value={editing.text}
                          onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                          onBlur={saveEdit}
                          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.nativeEvent.isComposing) saveEdit(); if (e.key === 'Escape') setEditing(null); }}
                        />
                      ) : (
                        line.tokens.map((t) => {
                          const on = picked.has(t.key);
                          const now = time >= t.start && time < t.end;
                          return (
                            <button
                              key={t.key}
                              data-key={t.key}
                              aria-pressed={on}
                              onClick={(e) => toggle(t, e.shiftKey)}
                              onDoubleClick={() => setEditing({ id: line.caption.id, text: line.caption.text })}
                              className={`rounded px-px transition-colors ${
                                on ? 'bg-brand/15 text-brand line-through decoration-2' : now ? 'bg-ink/10' : search.keys.has(t.key) ? 'bg-amber-200/70' : 'hover:bg-sunken'
                              } ${cursor === t.key ? 'ring-1 ring-brand' : ''}`}
                            >
                              {t.text}
                            </button>
                          );
                        })
                      )}
                    </span>
                  ))}
                </p>
              </li>
            );
          })}
        </ol>
      )}

      {hasSel && (
        <div className="sticky bottom-0 border-t border-line bg-surface p-2.5">
          <div className="flex items-center gap-2 text-xs">
            <span className="min-w-0 flex-1 tabular-nums">
              <b>已選 {picked.size} 個{tokens.some((t) => picked.has(t.key) && t.key.endsWith('#*')) ? '字或句' : '字'}{extra.length ? `、${extra.length} 段停頓` : ''}</b>
              <span className="text-ink-mute">・共 {seconds.toFixed(1)} 秒</span>
              <span data-testid="tr-remain" className="block text-[11px] text-ink-mute">剪掉後 {Math.max(0, total - seconds).toFixed(1)} 秒（原本 {total.toFixed(1)} 秒）</span>
            </span>
            <button className="grid size-7 place-items-center rounded-lg text-ink-soft hover:bg-sunken" onClick={() => { setPicked(new Set()); setPauses(null); }} aria-label="取消選取" title="取消選取（Esc）">
              <X className="size-4" />
            </button>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <Button size="sm" data-testid="tr-cut" onClick={cut}>
              <Scissors className="size-4" /> 剪掉
            </Button>
            <Button variant="secondary" size="sm" onClick={() => playRanges(ranges)} title="先聽聽看選取的這幾段，確認要剪再按「剪掉」">
              <Headphones className="size-4" /> 試聽
            </Button>
            <Button variant="secondary" size="sm" data-testid="tr-preview-result" onClick={previewResult} title="跳過選取的部分，播放剪完會是什麼樣子">預覽結果</Button>
            <Button variant="secondary" size="sm" data-testid="tr-seam" onClick={seamPlay} title="每個剪掉的位置前後各 1 秒，連著聽接起來順不順">試聽剪接點</Button>
            <Button variant="secondary" size="sm" data-testid="tr-keep-only" onClick={keepOnly} title="反過來：只留下選取的，其他全部剪掉">只留這些</Button>
          </div>
          {preview.length > 0 && (
            <details className="mt-1.5 text-[11px]" data-testid="tr-preview-text">
              <summary className="cursor-pointer font-bold text-ink-soft">剪完的字幕（{preview.length} 句會變動）</summary>
              <ul className="mt-1 max-h-32 space-y-1 overflow-y-auto">
                {preview.map((p) => (
                  <li key={p.id} className="leading-snug"><span className="text-ink-mute line-through">{p.before}</span>{' → '}{p.after ? <b>{p.after}</b> : <span className="text-rose-600">整句剪掉</span>}</li>
                ))}
              </ul>
            </details>
          )}
          <details className="mt-1.5 text-[11px]" data-testid="tr-more">
            <summary className="cursor-pointer font-bold text-ink-soft">不剪掉，改做別的（消音、推近、變速、章節、另存、複製清單）</summary>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <Button variant="secondary" size="sm" data-testid="tr-mute" disabled={busy} onClick={() => void runOnSelection('mute')} title="只關掉聲音，畫面保留">消音</Button>
              <Button variant="secondary" size="sm" data-testid="tr-beep" disabled={busy} onClick={() => void runOnSelection('beep')}>嗶聲</Button>
              <Button variant="secondary" size="sm" data-testid="tr-punch" disabled={busy} onClick={() => void runOnSelection('punch')} title="這幾個字的畫面特寫推近">推近</Button>
              <Button variant="secondary" size="sm" data-testid="tr-ding" disabled={busy} onClick={() => void runOnSelection('ding')} title="特寫推近再加一聲提示音">推近＋音效</Button>
              <Button variant="secondary" size="sm" data-testid="tr-chapter" onClick={markChapter}>加章節</Button>
              <Button variant="secondary" size="sm" data-testid="tr-copy-list" onClick={copyCutList} title="把選取的每一段時間和內容複製成文字清單">複製清單</Button>
              {[0.5, 0.75, 1.5, 2].map((f) => <Button key={f} variant="secondary" size="sm" data-testid={`tr-speed-${f}`} disabled={busy} onClick={() => speedOn(f)} title="只改選取的這幾段速度，後面的內容跟著前移或後移">{f} 倍速</Button>)}
              <Button variant="secondary" size="sm" data-testid="tr-make-clip" disabled={busy} onClick={() => void makeClip()} title="只留下選取的部分，另開新專案">另存短片</Button>
            </div>
          </details>
        </div>
      )}
    </div>
  );
}

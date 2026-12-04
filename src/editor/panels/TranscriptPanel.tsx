import { useEffect, useMemo, useRef, useState } from 'react';
import { Headphones, Scissors, Search, X } from 'lucide-react';
import { formatCaptionTime, orderedCaptions } from '../../lib/captions';
import { formatTime } from '../../lib/format';
import { captionWords, cutTranscript, mainDuration } from '../../lib/timeline';
import type { Caption } from '../../lib/types';
import { cutSummary } from '../../lib/rangePreview';
import { suggestCuts, type CutSuggestion } from '../../lib/cutSuggestions';
import { Button, useToast } from '../../components/ui';
import { useEditor } from '../store';
import { ensureUnlocked } from '../locks';
import { complement, DEFAULT_PHRASES, findPauses, findPhrases, findStutters, lineSpeed, matchText, mergeRanges, seamFades, shortenPauses, speechStats } from '../../lib/transcriptTools';

const PHRASE_KEY = 'silhouette.transcriptPhrases';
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
const FILLER = /^[嗯啊呃哦喔噢額欸誒唉恩][\s，,。.…~～]*$/;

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
  const [extra, setExtra] = useState<Range[]>([]);
  const [query, setQuery] = useState('');
  const [hit, setHit] = useState(0);
  const [pauseMin, setPauseMin] = useState(0.6);
  const [phrases, setPhrases] = useState<string[]>(readPhrases);
  const [fade, setFade] = useState(true);
  const root = useRef<HTMLDivElement>(null);

  // 字幕變了（剪掉、編輯、復原）就清掉選取，避免選到位置已經不同的字
  useEffect(() => {
    setPicked(new Set());
    setAnchor(null);
    setExtra([]);
  }, [captions]);

  const ranges = useMemo(() => mergeRanges([...rangesOf(tokens, picked), ...extra]), [tokens, picked, extra]);
  const seconds = ranges.reduce((n, [a, b]) => n + b - a, 0);
  const fillers = useMemo(() => tokens.filter((t) => FILLER.test(t.text)), [tokens]);
  const untimed = lines.filter((l) => !l.timed).length;
  const stats = useMemo(() => speechStats(tokens, (t) => FILLER.test(t)), [tokens]);
  const search = useMemo(() => matchText(tokens, query), [tokens, query]);
  const total = currentDuration;
  const hasSel = picked.size > 0 || extra.length > 0;
  const addKeys = (keys: Set<string>) => setPicked(new Set([...picked, ...keys]));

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

  const toggleSentence = (line: (typeof lines)[number]) => {
    const all = line.tokens.every((t) => picked.has(t.key));
    const next = new Set(picked);
    for (const t of line.tokens) all ? next.delete(t.key) : next.add(t.key);
    setPicked(next);
    setAnchor(line.tokens[0].key);
  };

  const cut = () => {
    if (!ranges.length || !ensureUnlocked('main', 'caption')) return;
    cutRanges(ranges);
  };
  const cutRanges = (rs: Range[]) => {
    if (!rs.length || !ensureUnlocked('main', 'caption')) return;
    const sec = rs.reduce((n, [a, b]) => n + b - a, 0);
    let seams = 0;
    useEditor.getState().commit((d) => {
      const out = cutTranscript(d, rs);
      if (!fade) return out;
      const r = seamFades(out.clips);
      seams = r.seams;
      return seams ? { ...out, clips: r.clips } : out;
    });
    toast(`已剪掉 ${rs.length} 段，共 ${sec.toFixed(1)} 秒${seams ? `，${seams} 處接縫補了淡化` : ''}；按 ⌘Z 可以復原`, 'success');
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
      setExtra([]);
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
            <Button variant="secondary" size="sm" data-testid="pick-stutters" onClick={() => { const k = findStutters(tokens); k.size ? addKeys(k) : toast('沒有找到結巴或連續重複', 'info'); }}>選取結巴重複</Button>
          </div>
        )}
        {lines.length > 0 && (
          <div className="mt-3 space-y-2 rounded-xl border border-line p-2.5" aria-label="文字剪輯工具">
            <div className="flex items-center gap-1.5">
              <Search className="size-3.5 text-ink-mute" />
              <input aria-label="搜尋逐字稿" data-testid="tr-search" placeholder="搜尋逐字稿" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs" value={query} onChange={(e) => { setQuery(e.target.value); setHit(0); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); gotoHit(e.shiftKey ? hit - 1 : hit + 1); } e.stopPropagation(); }} />
              <span data-testid="tr-search-count" className="text-[11px] tabular-nums text-ink-mute">{query ? `${search.starts.length ? hit + 1 : 0}/${search.starts.length}` : ''}</span>
              <button className="rounded px-1.5 py-0.5 text-[11px] font-bold text-ink-soft hover:bg-sunken disabled:opacity-30" disabled={!search.starts.length} onClick={() => gotoHit(hit - 1)} aria-label="上一個">↑</button>
              <button className="rounded px-1.5 py-0.5 text-[11px] font-bold text-ink-soft hover:bg-sunken disabled:opacity-30" disabled={!search.starts.length} onClick={() => gotoHit(hit + 1)} aria-label="下一個">↓</button>
              <Button variant="secondary" size="sm" data-testid="tr-search-pick" disabled={!search.keys.size} onClick={() => addKeys(search.keys)}>全選</Button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <label className="flex items-center gap-1">停頓超過<input type="number" step={0.1} min={0.2} max={5} aria-label="停頓門檻秒數" className="w-14 rounded border border-line bg-surface px-1 py-0.5" value={pauseMin} onChange={(e) => setPauseMin(Math.min(5, Math.max(0.2, Number(e.target.value) || 0.6)))} />秒</label>
              <Button variant="secondary" size="sm" data-testid="pick-pauses" onClick={() => { const r = findPauses(tokens, pauseMin); r.length ? setExtra(r) : toast('沒有這麼長的停頓', 'info'); }}>選取停頓</Button>
              <Button variant="secondary" size="sm" data-testid="shorten-pauses" onClick={() => { const r = shortenPauses(tokens, Math.max(0.8, pauseMin), 0.3); r.length ? setExtra(r) : toast('沒有需要縮短的停頓', 'info'); }} title="把長停頓壓到 0.3 秒，保留節奏">縮短停頓</Button>
            </div>
            <label className="flex items-center gap-1.5 text-[11px] text-ink-soft"><input type="checkbox" data-testid="tr-fade" checked={fade} onChange={(e) => setFade(e.target.checked)} />剪接處補聲音淡化（約 0.04 秒，避免爆音）</label>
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
            <ul className="mt-2 space-y-2">
              {suggestions.map((c) => (
                <li key={c.start} className="rounded-lg bg-white/80 p-2 text-[11px] text-[#16171b]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold tabular-nums">{formatTime(c.start)} - {formatTime(c.end)}　{c.reasons.join('・')}</span>
                    <span className="flex gap-2">
                      <button className="font-bold text-brand" onClick={() => playRanges([[c.start, c.end]])}>試聽</button>
                      <button className="font-bold text-brand" onClick={() => pickSuggestion(c)}>選取</button>
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 leading-relaxed">{c.text}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
        {untimed > 0 && (
          <p className="mt-3 rounded-xl bg-sunken px-3 py-2 text-xs leading-relaxed text-ink-soft">
            有 {untimed} 句沒有逐字時間（手動輸入、改過字數，或舊版辨識），只能整句剪。到「AI 工具」重新產生字幕，就能逐字剪輯。
          </p>
        )}
      </div>

      {lines.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs leading-relaxed text-ink-mute">還沒有字幕。先到「AI 工具」產生 AI 自動字幕，或上傳影片時勾選自動剪輯，就會出現逐字稿。</p>
      ) : (
        <ol className="flex-1 space-y-1 px-2 pb-4" aria-label="逐字稿">
          {lines.map((line) => {
            const allPicked = line.tokens.every((t) => picked.has(t.key));
            return (
              <li key={line.caption.id} className={`rounded-xl px-2 py-1.5 ${allPicked ? 'bg-brand-soft/60' : ''}`}>
                <button
                  className="text-[11px] font-semibold text-ink-mute tabular-nums hover:text-brand"
                  onClick={() => toggleSentence(line)}
                  title={allPicked ? '取消選取這句' : '選取整句'}
                  aria-pressed={allPicked}
                >
                  {formatCaptionTime(line.caption.start).slice(3, 8)}
                </button>
                {(() => { const sp = lineSpeed(line.tokens); return sp && sp.level !== 'ok' ? <span data-testid={`speed-${sp.level}`} className={`ml-2 rounded px-1 text-[10px] font-bold ${sp.level === 'fast' ? 'bg-rose-100 text-rose-700' : 'bg-sky-100 text-sky-700'}`}>{sp.level === 'fast' ? '語速快' : '語速慢'} {sp.cps} 字／秒</span> : null; })()}
                <p className="mt-0.5 text-[15px] leading-7">
                  {line.tokens.map((t) => {
                    const on = picked.has(t.key);
                    const now = time >= t.start && time < t.end;
                    return (
                      <button
                        key={t.key}
                        data-key={t.key}
                        aria-pressed={on}
                        onClick={(e) => toggle(t, e.shiftKey)}
                        className={`rounded px-px transition-colors ${
                          on ? 'bg-brand/15 text-brand line-through decoration-2' : now ? 'bg-ink/10' : search.keys.has(t.key) ? 'bg-amber-200/70' : 'hover:bg-sunken'
                        } ${cursor === t.key ? 'ring-1 ring-brand' : ''}`}
                      >
                        {t.text}
                      </button>
                    );
                  })}
                </p>
              </li>
            );
          })}
        </ol>
      )}

      {hasSel && (
        <div className="sticky bottom-0 flex items-center gap-2 border-t border-line bg-surface p-3">
          <div className="min-w-0 flex-1 text-xs">
            <div className="font-bold">已選 {picked.size} 個{tokens.some((t) => picked.has(t.key) && t.key.endsWith('#*')) ? '字或句' : '字'}{extra.length ? `、${extra.length} 段停頓` : ''}</div>
            <div className="text-ink-mute tabular-nums">會剪掉 {ranges.length} 段，共 {seconds.toFixed(1)} 秒</div>
          </div>
          <button className="grid size-9 place-items-center rounded-xl text-ink-soft hover:bg-sunken" onClick={() => { setPicked(new Set()); setExtra([]); }} aria-label="取消選取" title="取消選取（Esc）">
            <X className="size-4" />
          </button>
          <Button variant="secondary" size="sm" onClick={() => playRanges(ranges)} title="先聽聽看選取的這幾段，確認要剪再按「剪掉」">
            <Headphones className="size-4" /> 試聽
          </Button>
          <Button variant="secondary" size="sm" data-testid="tr-preview-result" onClick={previewResult} title="跳過選取的部分，播放剪完會是什麼樣子">預覽結果</Button>
          <Button variant="secondary" size="sm" data-testid="tr-keep-only" onClick={keepOnly} title="反過來：只留下選取的，其他全部剪掉">只留這些</Button>
          <Button size="sm" data-testid="tr-cut" onClick={cut}>
            <Scissors className="size-4" /> 剪掉
          </Button>
        </div>
      )}
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { autoList, autoOver, AUTO_SIZES, buildKeywordMap, DEFAULT_AUTO_OPTS, emotionHints, fixLayout, layoutIssues, makeRule, matchCaptions, parseOff, parseRules, planAuto, removeAuto, replaceAuto, RULES_KEY, RULES_OFF_KEY, smartPositions, type AutoOpts, type Hint, type IssueKind, type Match, type Rule } from '../../lib/autoKit';
import { SAFE_ZONES } from '../../lib/captionSafe';
import { fxItem } from '../../lib/fxKit';
import { formatTime, uid } from '../../lib/format';
import { SCREEN_EFFECTS, screenEffectName } from '../../lib/screenFx';
import { newShape, SHAPES, shapeName } from '../../lib/shapes';
import { FACE_ANIMS } from '../../lib/stickerFace';
import { STICKER_KEYWORDS } from '../../lib/stickerRecommend';
import { STICKERS, stickerDef, stickerUrl } from '../../lib/stickers';
import { aspectSize } from '../../lib/timeline';
import type { ScreenEffectKind, StickerItem } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';
import { addSounds, stickerAt, type StickerSound } from './stickerActions';
import { listOwn, ownMedia, type OwnSticker } from './stickerLibrary';
import { withMedia } from './transcriptActions';

const OPTS_KEY = 'silhouette.autoOpts';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 存不了就只在這次有效 */ } };
const sel = 'h-7 rounded-lg border border-line bg-surface px-1.5 text-[11px]';
const readOpts = (): AutoOpts => { try { return { ...DEFAULT_AUTO_OPTS, ...JSON.parse(read(OPTS_KEY) ?? '{}') }; } catch { return DEFAULT_AUTO_OPTS; } };

/** 任何一種貼紙編號的顯示名稱 */
function useTargetName(own: OwnSticker[]) {
  return (id: string) => {
    if (id.startsWith('my:')) return own.find((o) => o.id === id.slice(3))?.name ?? '（已刪除的貼紙）';
    if (id.startsWith('shape:')) return shapeName(id.slice(6) as never);
    if (id.startsWith('fx:')) return screenEffectName(id.slice(3) as ScreenEffectKind);
    return stickerDef(id)?.name ?? id;
  };
}
const Thumb = ({ id }: { id: string }) => { const d = stickerDef(id); return d ? <img src={stickerUrl(d)} alt="" className="size-6 shrink-0" /> : <span className="grid size-6 shrink-0 place-items-center rounded bg-sunken text-[10px] text-ink-mute">{id.startsWith('fx:') ? '✦' : id.startsWith('shape:') ? '◇' : '我'}</span>; };
const Strip = ({ times, total, testid }: { times: number[]; total: number; testid: string }) => (
  <div className="relative mt-1 h-3 overflow-hidden rounded bg-sunken" data-testid={testid} aria-label="時間軸預覽">{total > 0 && times.map((t, i) => <i key={i} className="absolute top-0 h-3 w-0.5 bg-brand" style={{ left: `${Math.min(99.5, (t / total) * 100)}%` }} />)}</div>
);

/** 自動：關鍵字與語氣建議的貼紙、版面檢查、自動加的結果 */
export function AutoStudio({ sound, soundPicker }: { sound: StickerSound; soundPicker: React.ReactNode }) {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const [opts, setOpts] = useState<AutoOpts>(readOpts);
  const [rules, setRules] = useState<Rule[]>(() => parseRules(read(RULES_KEY)));
  const [off, setOff] = useState<string[]>(() => parseOff(read(RULES_OFF_KEY)));
  const [synonyms, setSynonyms] = useState(true);
  const [own, setOwn] = useState<OwnSticker[]>([]);
  const [skip, setSkip] = useState<Set<string>>(() => new Set());
  const [hintSkip, setHintSkip] = useState<Set<string>>(() => new Set());
  const [ruleWords, setRuleWords] = useState('');
  const [ruleTarget, setRuleTarget] = useState('badge-yummy');
  const [pickedAuto, setPickedAuto] = useState<Set<string>>(() => new Set());
  const [replaceWith, setReplaceWith] = useState('face-smile');
  const [lastBatch, setLastBatch] = useState<string[]>([]);
  useEffect(() => { void listOwn().then(setOwn, () => setOwn([])); }, []);
  const nameOf = useTargetName(own);
  const set = (p: Partial<AutoOpts>) => { const n = { ...opts, ...p }; setOpts(n); write(OPTS_KEY, n); };
  const { width, height } = aspectSize(data.aspect, 1080);
  const zone = (SAFE_ZONES[opts.platform] ?? SAFE_ZONES.tiktok).zone;
  const total = Math.max(1, ...data.captions.map((c) => c.end));

  const keywords = useMemo(() => buildKeywordMap(STICKER_KEYWORDS, rules, off, synonyms), [rules, off, synonyms]);
  const matches = useMemo(() => matchCaptions(data.captions, keywords), [data.captions, keywords]);
  const key = (m: { stickerId: string; time: number }) => `${m.stickerId}@${m.time}`;
  const wanted = matches.filter((m) => !skip.has(key(m)));
  const plan = useMemo(() => planAuto(wanted, opts, data.stickers), [wanted, opts, data.stickers]);
  const hints = useMemo(() => emotionHints(data.captions, data.stickers), [data.captions, data.stickers]);
  const hintPlan = hints.filter((h) => !hintSkip.has(h.captionId));
  const issues = useMemo(() => layoutIssues(data.stickers, data.captions, zone, width, height), [data.stickers, data.captions, zone, width, height]);
  const autos = useMemo(() => autoList(data.stickers), [data.stickers]);
  const ids = new Set([...pickedAuto].filter((id) => autos.some((s) => s.id === id)));

  /** 依編號做出貼紙／圖形／特效；我的貼紙要先把圖片放進專案 */
  const build = async (items: { stickerId: string; time: number; auto: 'keyword' | 'emotion' }[]) => {
    const st = useEditor.getState();
    const pos = smartPositions(items.map((i) => ({ time: i.time, length: opts.length, scale: AUTO_SIZES[opts.size] })), st.data.stickers, st.data.captions, zone, width, height);
    const media = [];
    const out: StickerItem[] = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const over = autoOver(opts, it.time);
      if (it.stickerId.startsWith('fx:')) { out.push({ ...fxItem(it.stickerId.slice(3) as ScreenEffectKind, { strength: 60, length: opts.length, fade: 0.2 }, it.time, uid()), auto: it.auto }); continue; }
      const base = stickerAt(it.stickerId, it.time, { ...over, ...pos[i], auto: it.auto });
      if (it.stickerId.startsWith('shape:')) { out.push({ ...base, shape: newShape(it.stickerId.slice(6) as never), opacity: 1 }); continue; }
      if (it.stickerId.startsWith('my:')) {
        const o = own.find((x) => x.id === it.stickerId.slice(3));
        if (!o) continue;
        const m = await ownMedia(o);
        media.push(m);
        out.push({ ...base, mediaId: m.id });
        continue;
      }
      out.push(base);
    }
    return { out, media };
  };
  const commitAuto = async (items: { stickerId: string; time: number; auto: 'keyword' | 'emotion' }[], label: string) => {
    if (!items.length || !ensureUnlocked('sticker')) return;
    const { out, media } = await build(items);
    if (!out.length) return;
    useEditor.getState().commit((d) => media.reduce(withMedia, { ...d, stickers: [...d.stickers, ...out] }));
    setLastBatch(out.map((s) => s.id));
    void addSounds(out.filter((s) => !s.effect).map((s) => s.start), sound);
    toast(`${label}：自動加了 ${out.length} 個，可在下方「自動加的結果」一鍵還原`, 'success');
  };
  const addMatches = () => void commitAuto(plan.map((m) => ({ stickerId: m.stickerId, time: m.time, auto: 'keyword' as const })), '說到關鍵字');
  const addHints = () => void commitAuto(hintPlan.map((h) => ({ stickerId: h.stickerId, time: h.time, auto: 'emotion' as const })), '語氣建議');
  const apply = (fn: (d: StickerItem[]) => StickerItem[], msg: string) => {
    if (!ensureUnlocked('sticker')) return;
    useEditor.getState().commit((d) => ({ ...d, stickers: fn(d.stickers) }));
    toast(msg, 'success');
  };
  const jump = (id: string, t: number) => { useEditor.getState().setTime(t); useEditor.getState().select({ type: 'sticker', id }); };

  const saveRules = (n: Rule[]) => { setRules(n); write(RULES_KEY, n); };
  const addRule = () => {
    const r = makeRule(uid(), ruleWords, ruleTarget);
    if (!r) return toast('先輸入要比對的詞（用逗號分開）', 'info');
    saveRules([r, ...rules].slice(0, 40)); setRuleWords('');
    toast(`已新增：說到「${r.words.join('、')}」→ ${nameOf(r.stickerId)}`, 'success');
  };
  const toggleBuiltin = (id: string) => { const n = off.includes(id) ? off.filter((x) => x !== id) : [...off, id]; setOff(n); write(RULES_OFF_KEY, n); };
  const doFix = (kinds?: IssueKind[]) => { const r = fixLayout(data.stickers, issues, kinds); r.fixed ? apply((d) => fixLayout(d, layoutIssues(d, data.captions, zone, width, height), kinds).stickers, `已修正 ${r.fixed} 張`) : toast('沒有可以自動修正的項目', 'info'); };
  const toggleAuto = (id: string) => setPickedAuto((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const fixable = issues.filter((i) => i.fix).length;
  const builtinIds = Object.keys(STICKER_KEYWORDS);

  return (
    <div data-testid="auto-studio">
      <h2 className="text-sm font-extrabold">說到關鍵字時貼上</h2>
      <p className="mt-1 text-xs text-ink-mute">比對字幕裡的詞（好吃、免費、推薦…），放在說出那個詞的時間。先勾選再加入。</p>
      {soundPicker}
      <div className="mt-2 space-y-1.5 rounded-xl border border-line p-2.5 text-[11px]" data-testid="auto-settings">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1">大小<select aria-label="自動貼紙大小" data-testid="auto-size" className={sel} value={opts.size} onChange={(e) => set({ size: e.target.value as AutoOpts['size'] })}><option value="S">小</option><option value="M">中</option><option value="L">大</option></select></label>
          <label className="flex items-center gap-1">時長<select aria-label="自動貼紙時長" data-testid="auto-length" className={sel} value={opts.length} onChange={(e) => set({ length: Number(e.target.value) })}>{[1.5, 3, 5].map((n) => <option key={n} value={n}>{n} 秒</option>)}</select></label>
          <label className="flex items-center gap-1">動畫<select aria-label="自動貼紙動畫" data-testid="auto-anim" className={sel} value={opts.anim} onChange={(e) => set({ anim: e.target.value as AutoOpts['anim'] })}>{FACE_ANIMS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1">同一張最多<select aria-label="同一張最多幾次" data-testid="auto-maxper" className={sel} value={opts.maxPer} onChange={(e) => set({ maxPer: Number(e.target.value) })}>{[1, 2, 3, 5, 0].map((n) => <option key={n} value={n}>{n ? `${n} 次` : '不限'}</option>)}</select></label>
          <label className="flex items-center gap-1">整支最多<select aria-label="整支最多幾張" data-testid="auto-maxtotal" className={sel} value={opts.maxTotal} onChange={(e) => set({ maxTotal: Number(e.target.value) })}>{[5, 10, 20, 50, 0].map((n) => <option key={n} value={n}>{n ? `${n} 張` : '不限'}</option>)}</select></label>
          <label className="flex items-center gap-1">避開<select aria-label="避開哪個平台" data-testid="auto-platform" className={sel} value={opts.platform} onChange={(e) => set({ platform: e.target.value })}>{Object.entries(SAFE_ZONES).map(([id, z]) => <option key={id} value={id}>{z.label}</option>)}</select></label>
        </div>
        <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-brand" data-testid="auto-synonyms" checked={synonyms} onChange={(e) => setSynonyms(e.target.checked)} />也比對口語說法（例如「超香」也算好吃）</label>
      </div>
      {matches.length === 0 ? (
        <p className="mt-2 rounded-xl bg-sunken px-3 py-2 text-[11px] text-ink-mute" data-testid="kw-empty">目前的字幕裡沒有對得上的關鍵字。</p>
      ) : (
        <>
          <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto" data-testid="kw-list">
            {matches.map((m: Match) => {
              const done = data.stickers.some((s) => s.stickerId === m.stickerId && Math.abs(s.start - m.time) < 0.1);
              const cut = !done && !skip.has(key(m)) && !plan.includes(m);
              return (
                <li key={key(m)}>
                  <label className="flex items-center gap-2 text-[11px]" title={`字幕：${m.text}`}>
                    <input type="checkbox" disabled={done} checked={!done && !skip.has(key(m))} onChange={(e) => setSkip((x) => { const n = new Set(x); e.target.checked ? n.delete(key(m)) : n.add(key(m)); return n; })} />
                    <Thumb id={m.stickerId} />
                    <span className="min-w-0 flex-1 truncate">「{m.word}」→ {nameOf(m.stickerId)}<span className="text-ink-mute">　{m.text.slice(0, 14)}</span></span>
                    <span className="shrink-0 tabular-nums text-ink-mute">{done ? '已加入' : cut ? '超過上限' : formatTime(m.time)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          <Strip times={plan.map((m) => m.time)} total={total} testid="kw-strip" />
          <Button size="sm" className="mt-2 w-full" data-testid="kw-add" disabled={!plan.length} onClick={addMatches}>加入 {plan.length} 張（自動避開字幕與平台按鈕）</Button>
        </>
      )}

      <h2 className="mt-6 text-sm font-extrabold">我的關鍵字規則</h2>
      <p className="mt-1 text-xs text-ink-mute">說到某個詞就貼某張貼紙、圖形或特效，存在這台電腦。</p>
      <div className="mt-2 flex flex-wrap gap-1.5" data-testid="rule-form">
        <input aria-label="要比對的詞" data-testid="rule-words" placeholder="詞（用逗號分開）" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs" value={ruleWords} onChange={(e) => setRuleWords(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        <select aria-label="貼上哪一個" data-testid="rule-target" className={`${sel} max-w-[9rem]`} value={ruleTarget} onChange={(e) => setRuleTarget(e.target.value)}>
          <optgroup label="貼紙">{STICKERS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
          {own.length > 0 && <optgroup label="我的貼紙">{own.map((o) => <option key={o.id} value={`my:${o.id}`}>{o.name}</option>)}</optgroup>}
          <optgroup label="圖形">{SHAPES.map((s) => <option key={s.kind} value={`shape:${s.kind}`}>{s.name}</option>)}</optgroup>
          <optgroup label="畫面特效">{SCREEN_EFFECTS.map((e) => <option key={e.id} value={`fx:${e.id}`}>{e.label}</option>)}</optgroup>
        </select>
        <Button size="sm" variant="secondary" data-testid="rule-add" onClick={addRule}>新增規則</Button>
      </div>
      {rules.length > 0 && <ul className="mt-1.5 space-y-1" data-testid="rule-list">{rules.map((r, i) => (
        <li key={r.id} className="flex items-center gap-2 rounded-lg bg-sunken px-2 py-1 text-[11px]" data-testid={`rule-row-${i}`}>
          <input type="checkbox" aria-label="啟用這條規則" className="accent-brand" data-testid={`rule-on-${i}`} checked={r.enabled} onChange={() => saveRules(rules.map((x) => (x.id === r.id ? { ...x, enabled: !x.enabled } : x)))} />
          <span className="min-w-0 flex-1 truncate">「{r.words.join('、')}」→ {nameOf(r.stickerId)}</span>
          <button type="button" aria-label="刪除規則" className="text-ink-mute hover:text-red-600" onClick={() => saveRules(rules.filter((x) => x.id !== r.id))}><Trash2 className="size-3" /></button>
        </li>))}</ul>}
      <details className="mt-2 text-[11px]" data-testid="builtin-rules">
        <summary className="cursor-pointer font-bold text-ink-soft">內建規則（{builtinIds.length - off.length} / {builtinIds.length} 條啟用）</summary>
        <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto">{builtinIds.map((id) => (
          <li key={id}><label className="flex items-center gap-2"><input type="checkbox" className="accent-brand" data-testid={`builtin-${id}`} checked={!off.includes(id)} onChange={() => toggleBuiltin(id)} /><Thumb id={id} /><span className="min-w-0 flex-1 truncate">{nameOf(id)}　<span className="text-ink-mute">{STICKER_KEYWORDS[id].slice(0, 3).join('、')}</span></span></label></li>))}</ul>
      </details>

      <h2 className="mt-6 text-sm font-extrabold">語氣建議</h2>
      <p className="mt-1 text-xs text-ink-mute">依字幕的笑聲詞、驚嘆號、問句、刪節號建議表情貼紙（只建議，不呼叫 AI）。</p>
      {hints.length === 0 ? <p className="mt-2 rounded-xl bg-sunken px-3 py-2 text-[11px] text-ink-mute" data-testid="hint-empty">目前沒有可建議的句子。</p> : (
        <>
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto" data-testid="hint-list">{hints.map((h: Hint) => (
            <li key={h.captionId}><label className="flex items-center gap-2 text-[11px]">
              <input type="checkbox" checked={!hintSkip.has(h.captionId)} onChange={(e) => setHintSkip((x) => { const n = new Set(x); e.target.checked ? n.delete(h.captionId) : n.add(h.captionId); return n; })} />
              <Thumb id={h.stickerId} /><span className="min-w-0 flex-1 truncate">{nameOf(h.stickerId)}<span className="text-ink-mute">　{h.reason}・{h.text.slice(0, 12)}</span></span><span className="tabular-nums text-ink-mute">{formatTime(h.time)}</span>
            </label></li>))}</ul>
          <Button size="sm" variant="secondary" className="mt-2 w-full" data-testid="hint-add" disabled={!hintPlan.length} onClick={addHints}>加入 {hintPlan.length} 張建議</Button>
        </>
      )}

      <h2 className="mt-6 text-sm font-extrabold">版面檢查</h2>
      <p className="mt-1 text-xs text-ink-mute">即時檢查（依上面選的平台）：被按鈕擋住、蓋到字幕、太小、太短、疊住、同時太多。範圍是保守估計，不是官方數字。</p>
      {issues.length === 0 ? <p className="mt-2 text-[11px] text-ink-mute" data-testid="stk-ok">目前沒有發現問題。</p> : (
        <div className="mt-2" data-testid="stk-issues">
          <ul className="max-h-40 space-y-1 overflow-y-auto text-[11px]">{issues.map((i) => {
            const s = data.stickers.find((x) => x.id === i.id)!;
            return <li key={`${i.id}:${i.kind}`} className="flex justify-between gap-2"><button className="truncate text-left font-bold text-brand" onClick={() => jump(s.id, s.start)}>{formatTime(s.start)}　{nameOf(s.stickerId)}</button><span className="shrink-0 text-ink-mute">{i.label}{i.fix ? '' : '（要手動處理）'}</span></li>;
          })}</ul>
          <Button size="sm" className="mt-2 w-full" data-testid="stk-fix" disabled={!fixable} onClick={() => doFix()}>一鍵修正 {fixable} 項</Button>
        </div>
      )}

      <h2 className="mt-6 text-sm font-extrabold">自動加的結果</h2>
      {lastBatch.length > 0 && <p className="mt-1 text-[11px] text-ink-mute" data-testid="auto-last">這次自動加了 {lastBatch.filter((id) => data.stickers.some((s) => s.id === id)).length} 個。<button className="ml-1 font-bold text-brand underline" data-testid="auto-undo-batch" onClick={() => { const set2 = new Set(lastBatch); const r = removeAuto(data.stickers, set2); r.removed ? apply((d) => removeAuto(d, set2).stickers, `已還原，移除 ${r.removed} 個`) : toast('這次加的已經不在了', 'info'); setLastBatch([]); }}>全部還原</button></p>}
      {autos.length === 0 ? <p className="mt-1 text-[11px] text-ink-mute" data-testid="auto-none">還沒有自動加的貼紙。</p> : (
        <>
          <ul className="mt-1.5 max-h-40 space-y-1 overflow-y-auto" data-testid="auto-items">{autos.map((s, i) => (
            <li key={s.id} className="flex items-center gap-1.5 rounded-lg bg-sunken px-2 py-1 text-[11px]" data-testid={`auto-row-${i}`}>
              <input type="checkbox" aria-label="勾選" className="accent-brand" data-testid={`auto-check-${i}`} checked={ids.has(s.id)} onChange={() => toggleAuto(s.id)} />
              <Thumb id={s.stickerId} /><button type="button" className="min-w-0 flex-1 truncate text-left font-semibold" onClick={() => jump(s.id, s.start)}>{nameOf(s.stickerId)}<span className="font-normal text-ink-mute">　{s.auto === 'emotion' ? '語氣' : '關鍵字'}</span></button><span className="tabular-nums text-ink-mute">{formatTime(s.start)}</span>
            </li>))}</ul>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
            <button type="button" className="font-bold text-brand" data-testid="auto-select-all" onClick={() => setPickedAuto(new Set(autos.map((s) => s.id)))}>全選</button>
            <span className="text-ink-mute">換成</span>
            <select aria-label="換成哪張貼紙" data-testid="auto-replace-with" className={`${sel} max-w-[8rem]`} value={replaceWith} onChange={(e) => setReplaceWith(e.target.value)}>{STICKERS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <Button size="sm" variant="secondary" disabled={!ids.size} data-testid="auto-replace" onClick={() => { const r = replaceAuto(data.stickers, ids, replaceWith); r.changed ? apply((d) => replaceAuto(d, ids, replaceWith).stickers, `已換成「${nameOf(replaceWith)}」，共 ${r.changed} 張`) : toast('勾選的已經是這張或無法換', 'info'); }}>批次換張</Button>
            <button type="button" className="ml-auto flex items-center gap-1 font-bold text-coral disabled:opacity-40" disabled={!ids.size} data-testid="auto-delete" onClick={() => { const r = removeAuto(data.stickers, ids); apply((d) => removeAuto(d, ids).stickers, `已刪除 ${r.removed} 個`); setPickedAuto(new Set()); }}><Trash2 className="size-3" />刪除（{ids.size}）</button>
          </div>
        </>
      )}
    </div>
  );
}

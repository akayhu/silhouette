import { useMemo, useState } from 'react';
import { Copy, Trash2 } from 'lucide-react';
import { CARD_PRESETS } from '../../lib/cards';
import { CARD_FIELDS, CARD_THEMES, cardList, cardRange, composeText, defaultValues, duplicateCard, isSingle, makeCard, makeMyCard, MY_CARDS_KEY, nextStep, outOfRange, parseMyCards, recolorCards, removeCards, stepSeries, themeStyle, TIMED_DEFAULT, updateSingle, withCardPos, type CardKind, type CardPos, type MyCard, type ThemeId } from '../../lib/cardKit';
import { aspectSize, totalDuration, mainDuration } from '../../lib/timeline';
import { uid, formatTime } from '../../lib/format';
import { StyleFrame } from '../../components/StyleFrame';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { snapshotNow } from '../snapshot';
import { useEditor } from '../store';

const chip = (on: boolean) => `rounded-lg px-2.5 py-1 text-[11px] font-bold ${on ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`;
const readMine = (): MyCard[] => { try { return parseMyCards(localStorage.getItem(MY_CARDS_KEY)); } catch { return []; } };
const input = 'min-w-0 rounded border border-line bg-surface px-2 py-1 text-xs outline-none focus:border-brand';

/** 圖卡：先填內容與配色再加、定時型選時長與位置、步驟一排、專案圖卡清單、我的圖卡 */
export function CaptionCards({ seek, locked }: { seek: (t: number) => void; locked: boolean }) {
  const toast = useToast();
  const captions = useEditor((s) => s.data.captions);
  const aspect = useEditor((s) => s.data.aspect);
  const selected = useEditor((s) => s.selected);
  const total = useEditor((s) => mainDuration(s.data.clips) || totalDuration({ ...s.data, captions: s.data.captions.filter((c) => c.role !== 'card') }));
  const [kind, setKind] = useState<CardKind>('banner');
  const [values, setValues] = useState<Record<string, string>>(() => defaultValues('banner'));
  const [theme, setTheme] = useState<ThemeId | null>(null);
  const [pos, setPos] = useState<CardPos>('preset');
  const [length, setLength] = useState<number | null>(null);
  const [count, setCount] = useState(3);
  const [mode, setMode] = useState<'playhead' | 'spread'>('spread');
  const [mine, setMine] = useState<MyCard[]>(readMine);
  const [name, setName] = useState('');

  const preset = CARD_PRESETS.find((p) => p.kind === kind)!;
  const timed = !isSingle(kind);
  const len = length ?? TIMED_DEFAULT[kind] ?? 3;
  const text = composeText(kind, values);
  const style = withCardPos(themeStyle(preset.style, theme), timed ? pos : 'preset');
  const { width, height } = aspectSize(aspect, 1080);
  const ratio = `${width} / ${height}`;
  const cards = useMemo(() => cardList(captions), [captions]);
  const picked = useMemo(() => new Set(selected.filter((s) => s.type === 'caption' && cards.some((c) => c.id === s.id)).map((s) => s.id)), [selected, cards]);
  const pickedCards = cards.filter((c) => picked.has(c.id));
  const existing = isSingle(kind) ? cards.find((c) => c.cardKind === kind) : undefined;

  const pickKind = (k: CardKind) => {
    setKind(k); setLength(null);
    const v = defaultValues(k);
    if (k === 'step') v.n = String(nextStep(useEditor.getState().data.captions));
    setValues(v);
  };
  const commit = (label: string, next: typeof captions, msg: string, selectId?: string) => {
    void snapshotNow(`${label}前`);
    useEditor.getState().commit((d) => ({ ...d, captions: next }));
    if (selectId) useEditor.getState().select({ type: 'caption', id: selectId });
    toast(msg, 'success');
  };
  const add = () => {
    if (!ensureUnlocked('caption')) return;
    const st = useEditor.getState();
    const base = st.data.captions;
    if (isSingle(kind)) {
      const r = updateSingle(base, kind, text, theme);
      if (r.updated) return commit('更新圖卡', r.captions, `已更新現有的「${preset.name}」（位置與樣式保留）`, existing?.id);
    }
    const range = cardRange(kind, base.filter((c) => c.role === 'card'), st.time, len, total);
    const card = makeCard(kind, text, style, range, uid());
    commit('加圖卡', [...base, card].sort((a, b) => a.start - b.start), range.moved ? `同款圖卡已在那裡，改放在 ${range.start.toFixed(1)} 秒` : `已加上「${preset.name}」`, card.id);
    if (kind === 'step') setValues({ ...values, n: String((Number(values.n) || 1) + 1) });
  };
  const addSeries = () => {
    if (!ensureUnlocked('caption')) return;
    const st = useEditor.getState();
    const first = Math.max(1, Math.floor(Number(values.n)) || 1);
    const rows = stepSeries(count, { mode, at: st.time, total, length: len, first });
    const made = rows.map((r) => makeCard('step', composeText('step', { ...values, n: String(r.n) }), style, r, uid()));
    commit('加步驟一排', [...st.data.captions, ...made].sort((a, b) => a.start - b.start), `已加上第 ${first}～${first + rows.length - 1} 步，共 ${rows.length} 張，標題請到右邊面板逐張改`, made[0]?.id);
    setValues({ ...values, n: String(first + rows.length) });
  };
  const toggle = (id: string) => {
    const cur = useEditor.getState().selected;
    const has = cur.some((s) => s.type === 'caption' && s.id === id);
    useEditor.getState().setSelected(has ? cur.filter((s) => !(s.type === 'caption' && s.id === id)) : [...cur, { type: 'caption' as const, id }]);
  };
  const del = () => {
    if (!ensureUnlocked('caption')) return;
    const r = removeCards(useEditor.getState().data.captions, picked);
    r.removed ? commit('刪除圖卡', r.captions, `已刪除 ${r.removed} 張圖卡`) : toast('先勾選要刪的圖卡', 'info');
  };
  const dup = () => {
    if (!ensureUnlocked('caption')) return;
    let cur = useEditor.getState().data.captions, made = 0, lastId: string | null = null;
    for (const id of picked) { const r = duplicateCard(cur, id, uid); if (r.id) { cur = r.captions; made++; lastId = r.id; } }
    made ? commit('複製圖卡', cur, `已複製 ${made} 張，接在原圖卡後面`, lastId ?? undefined) : toast('勾選的圖卡裡沒有可複製的（標題橫幅、浮水印、結尾卡整支只放一張）', 'info');
  };
  const recolor = (t: ThemeId) => {
    if (!ensureUnlocked('caption')) return;
    const r = recolorCards(useEditor.getState().data.captions, picked, t);
    r.changed ? commit('圖卡換色', r.captions, `已替 ${r.changed} 張圖卡換色`) : toast('先勾選圖卡，或它們本來就是這個配色', 'info');
  };
  const saveMine = (list: MyCard[]) => { setMine(list); try { localStorage.setItem(MY_CARDS_KEY, JSON.stringify(list)); } catch { /* 存不了就算了 */ } };
  const saveCurrent = () => {
    const c = pickedCards[0];
    const m = c && makeMyCard(c, name, uid());
    if (!m) return toast('先在下面的清單勾選一張圖卡', 'info');
    saveMine([...mine, m]); setName('');
    toast(`已存成「${m.name}」（只存在這台電腦）`, 'success');
  };
  const addMine = (m: MyCard) => {
    if (!ensureUnlocked('caption')) return;
    const st = useEditor.getState();
    const base = st.data.captions;
    if (isSingle(m.kind) && base.some((c) => c.role === 'card' && c.cardKind === m.kind)) {
      const old = base.find((c) => c.role === 'card' && c.cardKind === m.kind)!;
      return commit('套用我的圖卡', base.map((c) => (c === old ? { ...c, text: m.text, style: { ...m.style }, words: undefined, spans: undefined } : c)), `已用「${m.name}」換掉現有的同款圖卡`, old.id);
    }
    const range = cardRange(m.kind, base.filter((c) => c.role === 'card'), st.time, m.length, total);
    const card = makeCard(m.kind, m.text, m.style, range, uid());
    commit('加我的圖卡', [...base, card].sort((a, b) => a.start - b.start), `已加上「${m.name}」`, card.id);
  };
  const fields = CARD_FIELDS[kind];

  return (
    <div className="space-y-3" data-testid="caption-cards">
      <div>
        <h2 className="text-sm font-extrabold">圖卡</h2>
        <p className="mt-1 text-[11px] leading-relaxed text-ink-soft">先選一款、填內容與配色，確定再加到影片。圖卡不會出現在字幕檔裡。</p>
      </div>

      <div className="grid grid-cols-2 gap-2" data-testid="card-grid">
        {CARD_PRESETS.map((p) => (
          <button key={p.kind} type="button" data-testid={`card-kind-${p.kind}`} aria-pressed={kind === p.kind} className={`overflow-hidden rounded-2xl border-2 p-1 text-left transition ${kind === p.kind ? 'border-brand' : 'border-line hover:border-brand/60'}`} onClick={() => pickKind(p.kind)}>
            <StyleFrame style={kind === p.kind ? style : p.style} text={kind === p.kind ? text : p.text} ratio={ratio} />
            <div className="px-1 pt-1 pb-0.5"><div className="text-[12px] font-extrabold">{p.name}</div><div className="text-[10px] leading-snug text-ink-mute">{p.desc}</div></div>
          </button>
        ))}
      </div>

      <div className="space-y-2 rounded-xl bg-sunken p-2.5 text-[11px]" data-testid="card-form">
        <p className="font-extrabold">{preset.name}</p>
        {fields.map((f) => (
          <label key={f.key} className="block font-semibold text-ink-soft">{f.label}
            <input data-testid={`card-field-${f.key}`} className={`${input} mt-0.5 w-full font-normal`} placeholder={f.placeholder} value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
          </label>
        ))}
        <div className="flex flex-wrap items-center gap-1.5" data-testid="card-themes">
          <span className="font-extrabold text-ink-soft">配色</span>
          <button type="button" className={chip(theme === null)} data-testid="card-theme-default" onClick={() => setTheme(null)}>預設</button>
          {CARD_THEMES.map((t) => <button key={t.id} type="button" className={chip(theme === t.id)} data-testid={`card-theme-${t.id}`} onClick={() => setTheme(t.id)}>{t.label}</button>)}
        </div>
        {timed && (
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="顯示時間" data-testid="card-length" className={input} value={len} onChange={(e) => setLength(Number(e.target.value))}>
              {[1.5, 3, 3.5, 4, 5].map((v) => <option key={v} value={v}>顯示 {v} 秒</option>)}
            </select>
            <select aria-label="位置" data-testid="card-pos" className={input} value={pos} onChange={(e) => setPos(e.target.value as CardPos)}>
              <option value="preset">位置：預設</option><option value="top">位置：上</option><option value="middle">位置：中</option><option value="bottom">位置：下</option>
            </select>
            <span className="text-ink-mute">從播放頭放，同款重疊會自動接後面。</span>
          </div>
        )}
        {kind === 'step' && (
          <div className="flex flex-wrap items-center gap-2" data-testid="card-series">
            <label className="flex items-center gap-1">一次放<input type="number" min={1} max={10} aria-label="步驟張數" data-testid="card-count" className={`${input} w-14`} value={count} onChange={(e) => setCount(Math.min(10, Math.max(1, Number(e.target.value) || 1)))} />張</label>
            <select aria-label="排法" data-testid="card-mode" className={input} value={mode} onChange={(e) => setMode(e.target.value as 'playhead' | 'spread')}>
              <option value="spread">平均分配在影片上</option><option value="playhead">從播放頭依序接著放</option>
            </select>
            <Button size="sm" variant="secondary" disabled={locked} data-testid="card-add-series" onClick={addSeries}>加一排</Button>
          </div>
        )}
        <div className="flex items-center gap-2">
          <Button size="sm" disabled={locked} data-testid="card-add" onClick={add}>{existing ? `更新現有的${preset.name}` : `加到影片`}</Button>
          {existing && <span className="text-ink-mute" data-testid="card-existing">整支只放一張，這裡會就地改文字、保留位置與樣式。</span>}
        </div>
      </div>

      <div className="rounded-xl border border-line p-2.5 text-[11px]" data-testid="card-manage">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <p className="font-extrabold">專案裡的圖卡（{cards.length}）</p>
          {cards.length > 0 && (
            <span className="flex flex-wrap items-center gap-2">
              <button type="button" className="font-bold text-brand" data-testid="card-select-all" onClick={() => useEditor.getState().setSelected(cards.map((c) => ({ type: 'caption' as const, id: c.id })))}>全選</button>
              <button type="button" className="flex items-center gap-1 font-bold text-brand disabled:opacity-40" disabled={locked || !picked.size} data-testid="card-dup" onClick={dup}><Copy className="size-3" />複製</button>
              <button type="button" className="flex items-center gap-1 font-bold text-coral disabled:opacity-40" disabled={locked || !picked.size} data-testid="card-delete" onClick={del}><Trash2 className="size-3" />刪除（{picked.size}）</button>
            </span>
          )}
        </div>
        {cards.length === 0 ? <p className="mt-1 text-ink-mute" data-testid="card-none">還沒有圖卡。</p> : (
          <>
            <ul className="mt-1.5 max-h-48 space-y-1 overflow-y-auto">
              {cards.map((c, i) => {
                const bad = outOfRange(c, total);
                return (
                  <li key={c.id} className={`flex items-center gap-1.5 rounded-lg px-2 py-1 ${bad ? 'bg-amber-50' : 'bg-sunken'}`} data-testid={`card-row-${i}`}>
                    <input type="checkbox" aria-label="勾選這張圖卡" className="accent-brand" data-testid={`card-check-${i}`} checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
                    <span className="shrink-0 rounded bg-surface px-1 text-[10px] font-bold text-ink-mute">{CARD_PRESETS.find((p) => p.kind === c.cardKind)?.name ?? '圖卡'}</span>
                    <button type="button" className="min-w-0 flex-1 truncate text-left font-semibold" data-testid={`card-go-${i}`} onClick={() => { seek(c.start); useEditor.getState().select({ type: 'caption', id: c.id }); }}>{c.text.replace(/\n/g, ' ')}</button>
                    {bad && <span className="shrink-0 font-bold text-amber-700" data-testid={`card-over-${i}`}>超出影片</span>}
                    <span className="shrink-0 tabular-nums text-ink-mute">{formatTime(c.start)}</span>
                  </li>
                );
              })}
            </ul>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="text-ink-mute">勾選的換色：</span>
              {CARD_THEMES.map((t) => <button key={t.id} type="button" className="rounded bg-surface px-1.5 py-0.5 font-bold text-ink-soft hover:text-brand disabled:opacity-40" disabled={locked || !picked.size} data-testid={`card-recolor-${t.id}`} onClick={() => recolor(t.id)}>{t.label}</button>)}
            </div>
          </>
        )}
      </div>

      <div className="rounded-xl border border-line p-2.5 text-[11px]" data-testid="card-mine">
        <p className="font-extrabold">我的圖卡（{mine.length}）</p>
        <div className="mt-1.5 flex gap-2">
          <input aria-label="圖卡名稱" data-testid="card-mine-name" maxLength={12} placeholder="名稱" className={`${input} flex-1`} value={name} onChange={(e) => setName(e.target.value)} />
          <Button size="sm" variant="secondary" disabled={!pickedCards.length} data-testid="card-mine-save" onClick={saveCurrent}>存勾選的第一張</Button>
        </div>
        <p className="mt-1 text-ink-mute">連文字、樣式、位置、時長一起存，存在這台電腦，所有專案都能用。</p>
        {mine.length > 0 && (
          <ul className="mt-1.5 space-y-1">
            {mine.map((m, i) => (
              <li key={m.id} className="flex items-center gap-2 rounded-lg bg-sunken px-2 py-1" data-testid={`card-mine-${i}`}>
                <span className="min-w-0 flex-1 truncate"><b>{m.name}</b><span className="text-ink-mute">　{CARD_PRESETS.find((p) => p.kind === m.kind)?.name}・{m.text.replace(/\n/g, ' ')}</span></span>
                <button type="button" className="font-bold text-brand disabled:opacity-40" disabled={locked} data-testid={`card-mine-add-${i}`} onClick={() => addMine(m)}>加到影片</button>
                <button type="button" aria-label={`刪除${m.name}`} className="text-ink-mute hover:text-coral" data-testid={`card-mine-del-${i}`} onClick={() => saveMine(mine.filter((x) => x.id !== m.id))}><Trash2 className="size-3" /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

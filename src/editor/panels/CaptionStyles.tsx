import { useMemo, useState } from 'react';
import { Star, X } from 'lucide-react';
import { ALL_PARTS, applyStyleTo, nameOfStyle, outlierIds, placeCaption, sampleText, STYLE_PARTS, styleGroups, usageCount, type StylePart } from '../../lib/captionStyleKit';
import { resolveScope, scopeCount, type ToolScope } from '../../lib/captionToolsPlus';
import { BUILTIN_TEMPLATES, makeTemplate, parseTemplates, type CaptionTemplate } from '../../lib/captionTemplates';
import { aspectSize, clearCaptionStyleDefault, hasCaptionStyleDefault, newCaption, saveCaptionStyleDefault, userCaptionStyle } from '../../lib/timeline';
import { uid } from '../../lib/format';
import type { CaptionStyle } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { snapshotNow } from '../snapshot';
import { useEditor } from '../store';

const TPL_KEY = 'silhouette.captionTemplates';
const readMine = (): CaptionTemplate[] => { try { return parseTemplates(localStorage.getItem(TPL_KEY)); } catch { return []; } };
type Item = { id: string; name: string; style: Partial<CaptionStyle>; mine?: boolean };

/** 用真實比例、真實文字畫出樣式（近似：字型、大小、描邊、陰影、位置；動畫只標名稱） */
function Frame({ style, text, ratio }: { style: Partial<CaptionStyle>; text: string; ratio: string }) {
  const full = { ...userCaptionStyle(), ...style };
  const sh = full.shadow;
  const cq = (n: number) => `${n / 10.8}cqh`;
  return (
    <div className="relative w-full overflow-hidden rounded-lg bg-[linear-gradient(150deg,#4a5578,#a78b7d)]" style={{ aspectRatio: ratio, containerType: 'size' }} aria-hidden>
      <span className="absolute whitespace-nowrap leading-tight" style={{
        left: `${(full.x ?? 0.5) * 100}%`, top: `${full.y * 100}%`, transform: 'translate(-50%,-50%)',
        fontFamily: `"${full.font}", "Noto Sans TC", sans-serif`, fontWeight: full.bold ? 900 : 500, fontSize: cq(full.size), color: full.color,
        background: full.background ?? undefined, padding: full.background ? `0 ${cq(full.size * 0.25)}` : undefined, borderRadius: full.background ? cq(full.size * 0.15) : undefined,
        WebkitTextStroke: full.background ? undefined : `${cq(Math.max(3, full.size / 8))} ${full.stroke}`, paintOrder: 'stroke',
        textShadow: sh ? `${cq(Math.cos((sh.angle * Math.PI) / 180) * sh.distance * 0.3)} ${cq(Math.sin((sh.angle * Math.PI) / 180) * sh.distance * 0.3)} ${cq(sh.blur * 0.3)} ${sh.color}` : undefined,
      }}>{text}</span>
    </div>
  );
}

/** 套用樣式：新增或套到現有字幕、只套部分屬性、真實預覽、我的樣式、預設樣式、一致性檢查 */
export function CaptionStyles({ presets, locked }: { presets: { name: string; style: Partial<CaptionStyle> }[]; locked: boolean }) {
  const toast = useToast();
  const captions = useEditor((s) => s.data.captions);
  const aspect = useEditor((s) => s.data.aspect);
  const selected = useEditor((s) => s.selected);
  const time = useEditor((s) => Math.round(s.time * 10) / 10);
  const plain = useMemo(() => captions.filter((c) => !c.role), [captions]);
  const picked = useMemo(() => new Set(selected.filter((s) => s.type === 'caption' && plain.some((c) => c.id === s.id)).map((s) => s.id)), [selected, plain]);
  const [target, setTarget] = useState<'auto' | 'new' | 'existing'>('auto');
  const [scope, setScope] = useState<ToolScope>('auto');
  const [parts, setParts] = useState<StylePart[]>(ALL_PARTS);
  const [text, setText] = useState('');
  const [length, setLength] = useState(2);
  const [mine, setMine] = useState<CaptionTemplate[]>(readMine);
  const [name, setName] = useState('');
  const [defaultOn, setDefaultOn] = useState(hasCaptionStyleDefault);

  const effective = target === 'auto' ? (picked.size ? 'existing' : 'new') : target;
  const ids = useMemo(() => resolveScope(plain, { scope, picked, playhead: time, from: 0, to: 0 }), [plain, scope, picked, time]);
  const n = scopeCount(plain, ids);
  const { width, height } = aspectSize(aspect, 1080);
  const ratio = `${width} / ${height}`;
  const one = picked.size ? plain.find((c) => picked.has(c.id)) : undefined;
  const sample = sampleText(plain, one?.text);
  const items: Item[] = useMemo(() => [
    ...presets.map((p) => ({ id: 'p-' + p.name, name: p.name, style: p.style })),
    ...BUILTIN_TEMPLATES.map((t) => ({ id: t.id, name: t.name, style: t.style as Partial<CaptionStyle> })),
    ...mine.map((t) => ({ id: t.id, name: t.name, style: t.style as Partial<CaptionStyle>, mine: true })),
  ], [presets, mine]);
  const groups = useMemo(() => styleGroups(captions), [captions]);
  const odd = outlierIds(groups);
  const known = items.map((i) => ({ name: i.name, style: i.style }));

  const saveMine = (list: CaptionTemplate[]) => { setMine(list); try { localStorage.setItem(TPL_KEY, JSON.stringify(list)); } catch { /* 存不了就算了 */ } };
  const addNew = (style: Partial<CaptionStyle>) => {
    if (!ensureUnlocked('caption')) return;
    const st = useEditor.getState();
    const spot = placeCaption(st.data.captions, st.time, length);
    const cap = newCaption(spot.start, spot.end, text.trim() || '輸入字幕文字', { ...userCaptionStyle(), ...style });
    st.commit((d) => ({ ...d, captions: [...d.captions, cap] }));
    st.select({ type: 'caption', id: cap.id });
    toast(spot.moved ? `播放頭那裡已有字幕，新字幕接在後面（${spot.start.toFixed(1)} 秒）` : '已新增一句字幕', 'success');
  };
  const applyExisting = (style: Partial<CaptionStyle>, label: string, replace = false, only?: Set<string>) => {
    if (!ensureUnlocked('caption')) return;
    if (!parts.length) return toast('至少勾一項要套用的屬性', 'info');
    const base = useEditor.getState().data.captions;
    const r = applyStyleTo(base, only ?? ids, style, parts, replace);
    if (!r.changed) return toast('範圍內的字幕本來就是這個樣式', 'info');
    void snapshotNow(`套用樣式前`);
    useEditor.getState().commit((d) => ({ ...d, captions: r.captions }));
    toast(`已把「${label}」套到 ${r.changed} 句，可以按 ⌘Z 復原`, 'success');
  };
  const choose = (it: Item) => (effective === 'new' ? addNew(it.style) : applyExisting(it.style, it.name));
  const saveCurrent = () => {
    const src = one ?? plain[0];
    if (!src) return toast('先選一句字幕，或至少有一句字幕', 'info');
    saveMine([...mine, makeTemplate(name, src.style, uid())]);
    setName('');
    toast(one ? '已存成我的樣式（用選取那句）' : '已存成我的樣式（用第一句）', 'success');
  };
  const setDefault = (style: Partial<CaptionStyle>, label: string) => {
    saveCaptionStyleDefault({ ...userCaptionStyle(), ...style });
    setDefaultOn(true);
    toast(`之後新增的字幕預設用「${label}」`, 'success');
  };
  const dominant = groups[0];
  const togglePart = (p: StylePart) => setParts(parts.includes(p) ? parts.filter((x) => x !== p) : [...parts, p]);

  return (
    <div className="space-y-3" data-testid="caption-styles">
      <div>
        <h2 className="text-sm font-extrabold">字幕樣式</h2>
        <p className="mt-1 text-[11px] text-ink-soft" data-testid="style-hint">{effective === 'new' ? `點一款會在播放頭新增一句${text.trim() ? `「${text.trim().slice(0, 8)}」` : ''}字幕。` : `點一款會把樣式套到${scope === 'auto' && picked.size ? `選取的 ${picked.size} 句` : `範圍內的 ${n} 句`}現有字幕。`}</p>
      </div>

      <div className="space-y-2 rounded-xl bg-sunken p-2.5 text-[11px]" data-testid="style-controls">
        <div className="flex flex-wrap gap-1.5">
          {([['auto', '自動'], ['new', '新增一句'], ['existing', '套到現有字幕']] as const).map(([k, l]) => (
            <button key={k} type="button" data-testid={`style-target-${k}`} className={`rounded-lg px-2.5 py-1 font-bold ${target === k ? 'bg-brand text-white' : 'bg-surface text-ink-soft hover:text-ink'}`} onClick={() => setTarget(k)}>{l}</button>
          ))}
        </div>
        {effective === 'new' ? (
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="新字幕文字" data-testid="style-text" placeholder="輸入字幕文字（可留空）" className="min-w-0 flex-1 rounded border border-line bg-surface px-2 py-1 text-xs" value={text} onChange={(e) => setText(e.target.value)} />
            <select aria-label="長度" data-testid="style-length" className="rounded border border-line bg-surface px-1.5 py-1" value={length} onChange={(e) => setLength(Number(e.target.value))}>
              {[1, 2, 3, 5].map((v) => <option key={v} value={v}>{v} 秒</option>)}
            </select>
            <span className="w-full text-ink-mute">播放頭那裡已經有字幕就自動接在後面。</span>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="套用範圍" data-testid="style-scope" className="rounded border border-line bg-surface px-1.5 py-1" value={scope} onChange={(e) => setScope(e.target.value as ToolScope)}>
                <option value="auto">勾選的句子（沒勾就全部）</option><option value="all">全部</option><option value="after">從播放頭到結尾</option>
              </select>
              <span className="rounded bg-surface px-2 py-0.5 font-bold text-brand" data-testid="style-count">會動 {n}／{plain.length} 句</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="style-parts">
              <span className="font-extrabold text-ink-soft">只套用</span>
              {STYLE_PARTS.map((p) => (
                <label key={p.id} className="flex items-center gap-1"><input type="checkbox" className="accent-brand" data-testid={`style-part-${p.id}`} checked={parts.includes(p.id)} onChange={() => togglePart(p.id)} />{p.label}</label>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2" data-testid="style-grid">
        {items.map((it) => {
          const used = usageCount(captions, it.style);
          return (
            <div key={it.id} className="rounded-xl border border-line p-1.5" data-testid={`style-card-${it.id}`}>
              <button type="button" disabled={locked} className="block w-full text-left disabled:opacity-40" data-testid={`style-pick-${it.id}`} onClick={() => choose(it)}>
                <Frame style={it.style} text={sample} ratio={ratio} />
                <span className="mt-1 flex items-center justify-between gap-1 text-[11px] font-bold"><span className="truncate">{it.name}</span><span className="shrink-0 font-normal text-ink-mute" data-testid={`style-used-${it.id}`}>{used ? `${used} 句在用` : ''}</span></span>
              </button>
              <div className="mt-0.5 flex items-center justify-between text-[10px] text-ink-mute">
                <span>{it.style.animation && it.style.animation !== 'none' ? `動畫：${it.style.animation}` : ''}</span>
                <span className="flex items-center gap-1.5">
                  <button type="button" title="設為新增字幕的預設樣式" aria-label={`把${it.name}設為預設`} className="hover:text-brand" data-testid={`style-default-${it.id}`} onClick={() => setDefault(it.style, it.name)}><Star className="size-3" /></button>
                  {it.mine && <button type="button" aria-label={`刪除${it.name}`} className="hover:text-coral" data-testid={`style-del-${it.id}`} onClick={() => saveMine(mine.filter((m) => m.id !== it.id))}><X className="size-3" /></button>}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="rounded-xl border border-line p-2.5 text-[11px]" data-testid="style-mine">
        <p className="font-extrabold">我的樣式</p>
        <div className="mt-1.5 flex gap-2">
          <input aria-label="樣式名稱" data-testid="style-name" maxLength={12} placeholder="名稱" className="min-w-0 flex-1 rounded border border-line bg-surface px-2 py-1 text-xs" value={name} onChange={(e) => setName(e.target.value)} />
          <Button size="sm" variant="secondary" disabled={!plain.length} data-testid="style-save" onClick={saveCurrent}>存成我的樣式</Button>
        </div>
        <p className="mt-1 text-ink-mute">用選取那句（沒選就用第一句）的樣式。和「字幕工具」的樣式範本是同一份。</p>
        <div className="mt-1.5 flex items-center gap-2" data-testid="style-default-row">
          <span className="text-ink-soft">{defaultOn ? '新增字幕有自訂預設樣式' : '新增字幕用內建預設樣式'}</span>
          {defaultOn && <button type="button" className="font-bold text-brand" data-testid="style-default-clear" onClick={() => { clearCaptionStyleDefault(); setDefaultOn(false); toast('已恢復內建預設樣式', 'success'); }}>恢復內建</button>}
        </div>
      </div>

      <div className="rounded-xl border border-line p-2.5 text-[11px]" data-testid="style-consistency">
        <p className="font-extrabold">樣式一致性</p>
        {!plain.length ? <p className="mt-1 text-ink-mute">還沒有字幕。</p> : groups.length === 1 ? (
          <p className="mt-1 text-mint" data-testid="style-consistent">✓ {plain.length} 句字幕用同一款樣式{nameOfStyle(groups[0].style, known) ? `（${nameOfStyle(groups[0].style, known)}）` : ''}</p>
        ) : (
          <>
            <p className="mt-1 text-ink-soft" data-testid="style-odd">專案裡有 {groups.length} 種樣式，{odd.length} 句和最多句用的那款不同。</p>
            <ul className="mt-1.5 space-y-1.5">
              {groups.slice(0, 6).map((g, i) => (
                <li key={g.sig} className="flex items-center gap-2" data-testid={`style-group-${i}`}>
                  <div className="w-14 shrink-0"><Frame style={g.style} text="字" ratio={ratio} /></div>
                  <span className="min-w-0 flex-1 truncate">{nameOfStyle(g.style, known) ?? '自訂樣式'}・{g.count} 句{i === 0 ? '（最多）' : ''}</span>
                  <button type="button" className="font-bold text-brand" data-testid={`style-group-go-${i}`} onClick={() => useEditor.getState().setSelected(g.ids.map((id) => ({ type: 'caption' as const, id })))}>選取</button>
                  <button type="button" className="font-bold text-brand disabled:opacity-40" disabled={locked || i === 0} data-testid={`style-group-unify-${i}`} onClick={() => applyExisting(g.style, '這一款', true, new Set(plain.map((c) => c.id)))}>全部統一成這款</button>
                </li>
              ))}
            </ul>
            <Button size="sm" variant="secondary" className="mt-2" disabled={locked || !dominant} data-testid="style-unify-main" onClick={() => dominant && applyExisting(dominant.style, '最多句用的那款', true, new Set(odd))}>把 {odd.length} 句統一成最多句用的那款</Button>
            <p className="mt-1 text-ink-mute">統一會套用上面勾的屬性；想連位置一起統一，請把「位置」勾起來。</p>
          </>
        )}
      </div>
    </div>
  );
}


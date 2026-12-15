import { useState } from 'react';
import { BANDS } from '../../lib/colorBands';
import { hasLook, keepColor, keptColor, LOOK_PARTS, pickLook, type LookPart } from '../../lib/filterExtra';
import type { ClipFilter } from '../../lib/filters';
import type { BandId } from '../../lib/colorBands';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';

const ALL: BandId[] = BANDS.map((b) => b.id);
const chip = (on: boolean) => `rounded-lg px-2.5 py-1 text-[11px] font-bold ${on ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`;

/** 留色：只留一種顏色，其餘變黑白（用「選色」的飽和度做出來，可以再微調或取消） */
export function KeepColor({ filter, set }: { filter: ClipFilter; set: (patch: Partial<ClipFilter>, record?: boolean) => void }) {
  const kept = keptColor(ALL, filter.hsl);
  return (
    <div className="mt-4 rounded-2xl border border-line p-3" data-testid="keep-color">
      <div className="text-xs font-extrabold">留色</div>
      <p className="mt-0.5 text-[11px] text-ink-mute">只留下一種顏色，其他顏色變黑白。會覆蓋其他色帶的飽和度。</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {BANDS.map((b) => (
          <button key={b.id} data-testid={`keep-${b.id}`} aria-pressed={kept === b.id} className={chip(kept === b.id)} onClick={() => set({ hsl: keepColor(kept === b.id ? null : b.id, ALL, filter.hsl) })}>
            <span className="mr-1 inline-block size-2 rounded-full" style={{ background: b.color }} />{b.label}
          </button>
        ))}
        {kept && <button className={chip(false)} data-testid="keep-off" onClick={() => set({ hsl: keepColor(null, ALL, filter.hsl) })}>取消留色</button>}
      </div>
    </div>
  );
}

let copied: ClipFilter | null = null;

/** 複製這個片段的調色，選要貼哪幾項貼到選取的其他片段；專案預設濾鏡也放在這 */
export function LookTransfer({ filter, clipId }: { filter: ClipFilter; clipId: string }) {
  const toast = useToast();
  const [, force] = useState(0);
  const [parts, setParts] = useState<Set<LookPart>>(() => new Set(['curves', 'hsl', 'wheels']));
  const def = useEditor((s) => s.data.defaultFilter);
  const selected = useEditor((s) => s.selected);
  const targets = selected.filter((i) => (i.type === 'clip' || i.type === 'overlay') && i.id !== clipId);
  const toggle = (p: LookPart) => setParts((cur) => { const n = new Set(cur); n.has(p) ? n.delete(p) : n.add(p); return n; });
  const paste = () => {
    if (!copied) return;
    const lockedTrack = targets.some((t) => useEditor.getState().data.locks?.[t.type === 'clip' ? 'main' : 'overlay']);
    if (lockedTrack && !ensureUnlocked('main', 'overlay')) return;
    const src = copied;
    const ids = new Set(targets.map((t) => t.id));
    useEditor.getState().commit((d) => ({
      ...d,
      clips: d.clips.map((c) => (ids.has(c.id) ? { ...c, filter: pickLook(src, c.filter, parts) } : c)),
      overlays: d.overlays.map((o) => (ids.has(o.id) ? { ...o, filter: pickLook(src, o.filter, parts) } : o)),
    }));
    toast(`已把 ${parts.size} 項調色貼到 ${ids.size} 個片段`, 'success');
  };
  return (
    <div className="mt-4 rounded-2xl border border-line p-3" data-testid="look-transfer">
      <div className="text-xs font-extrabold">複製調色、選擇性貼上</div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {LOOK_PARTS.map((p) => (
          <button key={p.id} aria-pressed={parts.has(p.id)} data-testid={`part-${p.id}`} className={chip(parts.has(p.id))} onClick={() => toggle(p.id)}>{p.label}</button>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" data-testid="look-copy" onClick={() => { copied = structuredClone(filter); force((n) => n + 1); toast('已複製這個片段的調色，選取其他片段後按「貼到選取的片段」', 'success'); }}>複製這個片段的調色</Button>
        <Button size="sm" data-testid="look-paste" disabled={!copied || !targets.length || !parts.size} onClick={paste}>貼到選取的片段（{targets.length}）</Button>
      </div>
      <p className="mt-1 text-[11px] text-ink-mute">{copied ? '已有複製的調色。' : '還沒複製。'}貼上時只改勾選的項目，其餘維持原樣；選取多個片段用 ⌘／Ctrl＋點選。</p>
      <div className="mt-3 border-t border-line pt-3">
        <label className="flex items-center gap-2 text-xs font-semibold text-ink-soft">
          <input type="checkbox" className="accent-brand" data-testid="default-filter" checked={!!def} disabled={!def && !hasLook(filter)} onChange={(e) => {
            if (!ensureUnlocked('main')) return;
            useEditor.getState().commit((d) => ({ ...d, defaultFilter: e.target.checked ? structuredClone(filter) : undefined }));
            toast(e.target.checked ? '之後新加入的素材會自動套用這組濾鏡' : '已取消專案預設濾鏡', 'success');
          }} />
          新加入的素材自動套用這組濾鏡
        </label>
        <p className="mt-1 text-[11px] text-ink-mute">只對之後新加入、專案裡還沒用過的素材有效，已經在時間軸上的片段不會被改。勾選時記住目前的設定。</p>
      </div>
    </div>
  );
}

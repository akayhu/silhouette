import { IN_OUT, LOOPS } from '../lib/elementAnim';
import { trackOf } from '../lib/timeline';
import type { ElementAnim, ProjectData } from '../lib/types';
import { Section } from './Inspector';
import { ensureUnlocked } from './locks';
import { useEditor } from './store';

export type AnimKind = 'clip' | 'overlay' | 'sticker' | 'caption';
const KEY = { clip: 'clips', overlay: 'overlays', sticker: 'stickers', caption: 'captions' } as const;

/** 進場／出場／循環動畫 */
export function AnimationSection({ kind, id }: { kind: AnimKind; id: string }) {
  const anim = useEditor((s) => (s.data[KEY[kind]] as { id: string; anim?: ElementAnim }[]).find((x) => x.id === id)?.anim);

  const update = (next: ElementAnim, everyCaption = false) => {
    const { data, commit } = useEditor.getState();
    if (!ensureUnlocked(trackOf({ type: kind, id }, data))) return;
    const value = next.in || next.out || next.loop ? next : undefined;
    commit((d: ProjectData) => ({
      ...d,
      [KEY[kind]]: (d[KEY[kind]] as { id: string; role?: string }[]).map((x) => (x.id === id || (everyCaption && !x.role) ? { ...x, anim: value } : x)),
    }));
  };

  const select = (field: keyof ElementAnim, label: string, options: readonly { id: string; label: string }[]) => (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-ink-soft">{label}</span>
      <select aria-label={label} className="h-9 w-full rounded-lg border border-line bg-surface px-2 text-sm" value={anim?.[field] ?? ''} onChange={(e) => update({ ...anim, [field]: e.target.value || undefined })}>
        <option value="">無</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>{o.label}</option>
        ))}
      </select>
    </label>
  );

  return (
    <Section title="進出場動畫">
      <div className="grid grid-cols-3 gap-2">
        {select('in', '進場', IN_OUT)}
        {select('out', '出場', IN_OUT)}
        {select('loop', '循環', LOOPS)}
      </div>
      {kind === 'caption' && anim && (
        <button className="mt-2 text-[11px] font-bold text-brand hover:underline" onClick={() => update(anim, true)}>
          套用到所有字幕
        </button>
      )}
      <p className="mt-2 text-[11px] text-ink-mute">按播放看效果；暫停時顯示定位後的樣子。</p>
    </Section>
  );
}

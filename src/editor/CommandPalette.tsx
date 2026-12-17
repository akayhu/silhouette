import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { buildCommands, searchCommands, searchProject, type ProjectHit } from '../lib/commands';
import { layoutMain } from '../lib/timeline';
import { formatTime } from '../lib/format';
import { useEditor } from './store';

interface Row { key: string; label: string; detail: string; group: string; run: () => void }

/** ⌘K 命令面板：輸入功能名稱跳到工具或執行動作；也能搜字幕、標記、素材名稱跳到那個時間 */
export function CommandPalette({ tabs, onCommand, onHit, onClose }: { tabs: readonly { id: string; label: string }[]; onCommand: (id: string) => void; onHit: (hit: ProjectHit) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const captions = useEditor((s) => s.data.captions);
  const markers = useEditor((s) => s.data.markers);
  const media = useEditor((s) => s.data.media);
  const clips = useEditor((s) => s.data.clips);
  const commands = useMemo(() => buildCommands(tabs), [tabs]);
  const rows = useMemo<Row[]>(() => {
    const cmds = searchCommands(commands, query, 8).map((c) => ({ key: c.id, label: c.label, detail: c.hint, group: '功能', run: () => onCommand(c.id) }));
    const placed = layoutMain(clips).map((c) => ({ mediaId: c.mediaId, start: c.start }));
    const hits = searchProject({ captions, markers, media, placed }, query, 8).map((h) => ({ key: `${h.kind}:${h.id}`, label: h.label, detail: `${formatTime(h.time, true)}・${h.detail}`, group: '專案內容', run: () => onHit(h) }));
    return [...cmds, ...hits];
  }, [commands, query, captions, markers, media, clips, onCommand, onHit]);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => setIndex(0), [query]);

  const run = (row?: Row) => {
    if (!row) return;
    onClose();
    row.run();
  };
  let lastGroup = '';
  return (
    <div className="fixed inset-0 z-[150] flex items-start justify-center bg-ink/40 px-4 pt-[14vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="命令面板" data-testid="palette" className="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search className="size-4 shrink-0 text-ink-mute" />
          <input
            ref={input}
            data-testid="palette-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { e.preventDefault(); onClose(); }
              else if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(rows.length - 1, i + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
              else if (e.key === 'Enter') { e.preventDefault(); run(rows[index]); }
            }}
            placeholder="找功能或專案內容：降噪、浮水印、匯出、字幕裡的字…"
            aria-label="搜尋功能或專案內容"
            className="h-12 min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
          <kbd className="shrink-0 rounded border border-line px-1.5 py-0.5 text-[10px] text-ink-mute">Esc</kbd>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-1.5" role="listbox">
          {rows.length === 0 && <li className="px-3 py-6 text-center text-xs text-ink-mute">沒有找到「{query}」，換個說法試試</li>}
          {rows.map((r, i) => {
            const head = r.group !== lastGroup ? ((lastGroup = r.group), <li key={`g-${r.group}`} className="px-2.5 pt-2 pb-1 text-[11px] font-bold text-ink-mute">{r.group}</li>) : null;
            return (
              <li key={r.key} className="contents">
                {head}
                <div
                  role="option"
                  aria-selected={i === index}
                  data-testid="palette-row"
                  onMouseMove={() => setIndex(i)}
                  onClick={() => run(r)}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm ${i === index ? 'bg-brand-soft text-brand' : 'text-ink'}`}
                >
                  <span className="min-w-0 flex-1 truncate">{r.label}</span>
                  {r.detail && <span className="shrink-0 text-[11px] text-ink-mute">{r.detail}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

import { Trash2 } from 'lucide-react';
import { Button, useToast } from '../components/ui';
import { chaptersOf, chapterText, chapterWarnings, MARKER_COLORS, MAX_NOTE } from '../lib/chapters';
import { formatTime } from '../lib/format';
import { Section } from './Inspector';
import { useEditor } from './store';

/** 標記點的屬性：名稱、是否當作章節、複製章節時間戳 */
export function MarkerInspector({ id }: { id: string }) {
  const toast = useToast();
  const markers = useEditor((s) => s.data.markers);
  const duration = useEditor((s) => s.data.duration);
  const { commit, live, select } = useEditor.getState();
  const marker = markers.find((m) => m.id === id);
  if (!marker) return null;
  const patch = (p: { label?: string; chapter?: boolean; color?: string; note?: string }, record = true) => (record ? commit : live)((d) => ({ ...d, markers: d.markers.map((m) => (m.id === id ? { ...m, ...p } : m)) }));
  const chapters = chaptersOf(markers, duration);
  const warnings = chapters.length ? chapterWarnings(chapters) : [];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(chapterText(chapters));
      toast(`已複製 ${chapters.length} 個章節，貼到 YouTube 說明欄`, 'success');
    } catch {
      toast('這個瀏覽器不讓網頁寫入剪貼簿，請手動選取下方文字複製', 'error');
    }
  };
  return (
    <div>
      <Section title="標記點">
        <div className="text-xs text-ink-mute">時間軸 {formatTime(marker.time, true)}</div>
        <label className="mt-3 block">
          <span className="mb-1 block text-xs font-semibold text-ink-soft">名稱</span>
          <input
            aria-label="標記名稱"
            className="h-9 w-full rounded-lg border border-line bg-surface px-2 text-sm outline-none focus:border-brand"
            value={marker.label ?? ''}
            maxLength={40}
            placeholder={marker.chapter ? '章節名稱，例如：開箱' : '可以不填'}
            onChange={(e) => patch({ label: e.target.value }, false)}
            onBlur={(e) => patch({ label: e.target.value.trim() || undefined })}
          />
        </label>
        <div className="mt-3">
          <div className="mb-1 text-xs font-semibold text-ink-soft">顏色</div>
          <div className="flex gap-1.5" role="group" aria-label="標記顏色">
            {MARKER_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`顏色 ${c}`}
                aria-pressed={(marker.color ?? MARKER_COLORS[0]) === c}
                data-testid={`marker-color-${c.slice(1)}`}
                onClick={() => patch({ color: c === MARKER_COLORS[0] ? undefined : c })}
                className={`size-6 rounded-full border-2 transition ${(marker.color ?? MARKER_COLORS[0]) === c ? 'border-ink' : 'border-transparent hover:border-line'}`}
                style={{ background: c }}
              />
            ))}
          </div>
        </div>
        <label className="mt-3 block">
          <span className="mb-1 block text-xs font-semibold text-ink-soft">備註</span>
          <textarea
            aria-label="標記備註"
            rows={2}
            maxLength={MAX_NOTE}
            className="w-full resize-none rounded-lg border border-line bg-surface p-2 text-sm outline-none focus:border-brand"
            placeholder="例如：這裡要補一個店面的鏡頭"
            value={marker.note ?? ''}
            onChange={(e) => patch({ note: e.target.value }, false)}
            onBlur={(e) => patch({ note: e.target.value.trim() || undefined })}
          />
        </label>
        <label className="mt-3 flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="size-4 accent-brand" checked={!!marker.chapter} onChange={(e) => patch({ chapter: e.target.checked || undefined })} />
          當作章節（匯出時間戳）
        </label>
      </Section>
      {chapters.length > 0 && (
        <Section title={`章節時間戳（${chapters.length}）`}>
          <pre data-testid="chapter-text" className="whitespace-pre-wrap rounded-xl bg-sunken p-3 text-xs leading-relaxed">{chapterText(chapters)}</pre>
          {warnings.map((w) => (
            <p key={w} className="mt-2 text-[11px] text-ink-mute">⚠ {w}</p>
          ))}
          <Button className="mt-3 w-full" onClick={() => void copy()}>複製章節</Button>
          <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">第一個章節不在 0:00 時會自動補「開頭」。時間戳是依目前時間軸算的，之後再剪輯要重新複製。</p>
        </Section>
      )}
      <div className="p-4">
        <Button
          variant="danger"
          className="w-full"
          onClick={() => {
            commit((d) => ({ ...d, markers: d.markers.filter((m) => m.id !== id) }));
            select(null);
          }}
        >
          <Trash2 className="size-4" /> 刪除標記
        </Button>
      </div>
    </div>
  );
}

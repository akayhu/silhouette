import { ChevronLeft, ChevronRight } from 'lucide-react';

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  if (!total) return null;
  const button = 'grid size-8 place-items-center rounded-lg text-ink-soft hover:bg-sunken hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent';
  return (
    <div className="flex items-center justify-between border-t border-line px-4 py-3 text-xs text-ink-mute">
      <span>
        第 {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} 筆，共 {total} 筆
      </span>
      <div className="flex items-center gap-1.5">
        <button className={button} onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="上一頁">
          <ChevronLeft className="size-4" />
        </button>
        <span className="tabular-nums">
          第 {page} / {Math.max(1, Math.ceil(total / pageSize))} 頁
        </span>
        <button className={button} onClick={() => onPage(page + 1)} disabled={page * pageSize >= total} aria-label="下一頁">
          <ChevronRight className="size-4" />
        </button>
      </div>
    </div>
  );
}

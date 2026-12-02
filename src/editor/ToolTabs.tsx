import type { ComponentType } from 'react';

type ToolTab<T extends string> = { id: T; label: string; icon: ComponentType<{ className?: string }> };

/** 素材區上方的工具列：自動換行排成格子，所有工具一眼看得到，不用左右捲動找 */
export function ToolTabs<T extends string>({ tabs, value, onChange }: { tabs: readonly ToolTab<T>[]; value: T; onChange: (id: T) => void }) {
  return (
    <nav className="grid shrink-0 grid-cols-[repeat(auto-fill,minmax(48px,1fr))] border-b border-line px-1 py-0.5" role="tablist" aria-label="編輯工具">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 [@media(max-height:680px)]:py-1 text-[11px] font-bold whitespace-nowrap transition ${value === t.id ? 'bg-brand-soft text-brand' : 'text-ink-soft hover:bg-sunken hover:text-ink'}`}
        >
          {/* 視窗很矮時只留文字，工具面板才有地方放 */}
          <t.icon className="size-[18px] [@media(max-height:680px)]:hidden" />
          {t.label}
        </button>
      ))}
    </nav>
  );
}

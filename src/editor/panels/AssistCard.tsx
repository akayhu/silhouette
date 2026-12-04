import type { LucideIcon } from 'lucide-react';

export function AssistCard({ icon: Icon, title, desc, children }: { icon: LucideIcon; title: string; desc: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line p-3">
      <div className="flex items-start gap-2.5">
        <Icon className="mt-0.5 size-4 shrink-0 text-brand" />
        <div className="min-w-0 flex-1">
          <h3 className="text-xs font-extrabold">{title}</h3>
          <p className="mt-0.5 text-[11px] leading-relaxed text-ink-soft">{desc}</p>
        </div>
      </div>
      <div className="mt-2.5">{children}</div>
    </section>
  );
}

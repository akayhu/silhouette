import type { AdminOrder } from '../../lib/types';

const STATUS: Record<AdminOrder['status'], { label: string; cls: string }> = {
  paid: { label: '已付款', cls: 'bg-mint-soft text-mint' },
  pending: { label: '未完成', cls: 'bg-sunken text-ink-soft' },
  failed: { label: '付款失敗', cls: 'bg-red-50 text-red-600' },
  'renew-failed': { label: '續扣失敗', cls: 'bg-red-50 text-red-600' },
};

export function OrderStatus({ status }: { status: AdminOrder['status'] }) {
  const s = STATUS[status];
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap ${s.cls}`}>{s.label}</span>;
}

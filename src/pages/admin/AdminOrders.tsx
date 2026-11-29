import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { AdminOrder } from '../../lib/types';
import { useToast } from '../../components/ui';
import { AdminLayout } from './AdminLayout';
import { money } from './charts';
import { OrderStatus } from './orderStatus';
import { Pager } from './Pager';

type Filter = 'problem' | 'paid' | 'all';
const FILTERS: [Filter, string][] = [
  ['problem', '需要注意'],
  ['paid', '已付款'],
  ['all', '全部'],
];
const PAGE_SIZE = 20;

export default function AdminOrders() {
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>('problem');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [orders, setOrders] = useState<AdminOrder[] | null>(null);

  useEffect(() => {
    let stale = false;
    setOrders(null);
    api
      .adminOrders(filter, page, PAGE_SIZE)
      .then((r) => {
        if (stale) return;
        setOrders(r.orders);
        setTotal(r.total);
      })
      .catch((e) => toast(e.message, 'error'));
    return () => void (stale = true);
  }, [filter, page]);

  return (
    <AdminLayout
      title="訂單"
      actions={
        <a href="/api/admin/export/payments.csv" download className="flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-bold text-ink-soft hover:text-ink">
          <Download className="size-4" /> 匯出付款紀錄 CSV
        </a>
      }
    >
      <div className="flex w-fit rounded-xl bg-sunken p-0.5" role="group" aria-label="訂單篩選">
        {FILTERS.map(([id, label]) => (
          <button
            key={id}
            onClick={() => (setFilter(id), setPage(1))}
            aria-pressed={filter === id}
            className={`rounded-[10px] px-4 py-2 text-xs font-bold transition ${filter === id ? 'bg-surface text-ink shadow-card' : 'text-ink-soft hover:text-ink'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-ink-mute">「需要注意」是付款失敗、定期扣款失敗，以及超過 30 分鐘沒有完成的訂單（多半是使用者在付款頁離開）。</p>

      <div className="mt-4 overflow-hidden rounded-3xl border border-line bg-surface shadow-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-sunken/70 text-left text-xs text-ink-soft">
              <tr>
                {['時間', '會員', '金額', '狀態', '訂單編號', '說明'].map((h) => (
                  <th key={h} className="px-4 py-3 font-bold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(orders === null || orders.length === 0) && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-ink-mute">
                    {orders === null ? '載入中…' : filter === 'problem' ? '目前沒有需要注意的訂單' : '沒有訂單'}
                  </td>
                </tr>
              )}
              {orders?.map((o, i) => (
                <tr key={`${o.tradeNo}-${i}`} className="border-t border-line align-middle">
                  <td className="px-4 py-3 text-xs text-ink-soft">{formatDate(o.createdAt)}</td>
                  <td className="px-4 py-3 text-xs">{o.email ?? <span className="text-ink-mute">帳號已刪除</span>}</td>
                  <td className="px-4 py-3 tabular-nums">{money(o.amount)}</td>
                  <td className="px-4 py-3">
                    <OrderStatus status={o.status} />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{o.tradeNo}</td>
                  <td className="px-4 py-3 text-xs text-ink-soft">{o.message || (o.promoCode ? `折扣碼 ${o.promoCode}` : '—')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
      </div>
    </AdminLayout>
  );
}

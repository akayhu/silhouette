import { useEffect, useState, type ReactNode } from 'react';
import { Mail } from 'lucide-react';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { AdminMember, AdminMemberDetail } from '../../lib/types';
import { Button, Modal, useToast } from '../../components/ui';
import { money } from './charts';
import { OrderStatus } from './orderStatus';

/** 會員詳情：客服查帳用，只顯示帳務與使用數量，不顯示專案內容 */
export function MemberDetail({ member, onClose }: { member: AdminMember | null; onClose: () => void }) {
  const toast = useToast();
  const [detail, setDetail] = useState<AdminMemberDetail | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    setDetail(null);
    if (!member) return;
    let stale = false;
    api
      .adminUser(member.id)
      .then((d) => !stale && setDetail(d))
      .catch((e) => toast(e.message, 'error'));
    return () => void (stale = true);
  }, [member?.id]);

  const resend = async () => {
    setSending(true);
    try {
      await api.adminResendVerification(member!.id);
      toast('已重新寄出驗證信', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal open={!!member} onClose={onClose} width="max-w-2xl">
      <h2 className="text-xl font-extrabold">{member?.name}</h2>
      <p className="text-sm break-all text-ink-soft">{member?.email}</p>
      {!detail ? (
        <p className="py-10 text-center text-sm text-ink-mute">載入中…</p>
      ) : (
        <div className="mt-4 max-h-[65vh] space-y-5 overflow-y-auto pr-1">
          {!detail.user.verified && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-brand-soft/60 px-3 py-2 text-sm">
              <span className="font-semibold text-brand">信箱還沒驗證，無法登入</span>
              <Button size="sm" variant="secondary" disabled={sending} onClick={resend}>
                <Mail className="size-3.5" /> 重寄驗證信
              </Button>
            </div>
          )}
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <Fact label="專案數" value={detail.user.projects} />
            <Fact label="最後編輯" value={detail.lastProjectAt ? formatDate(detail.lastProjectAt) : '—'} />
            <Fact label="登入中裝置" value={detail.devices} />
            <Fact label="累計付款" value={detail.user.totalPaid ? money(detail.user.totalPaid) : '—'} />
          </dl>

          <Block title="付款紀錄" empty="沒有付款紀錄" rows={detail.payments.map((p) => [formatDate(p.createdAt), money(p.amount), p.cardLast4 ? `卡末四碼 ${p.cardLast4}` : '定期扣款'])} />
          <Block
            title="訂單"
            empty="沒有訂單"
            rows={detail.orders.map((o) => [
              formatDate(o.createdAt),
              money(o.amount),
              <span className="flex flex-wrap items-center gap-1.5">
                <OrderStatus status={o.status} />
                <span className="font-mono text-xs text-ink-mute">{o.tradeNo}</span>
                {o.promoCode && <span className="text-xs text-ink-mute">折扣碼 {o.promoCode}</span>}
                {o.recurringCancelledAt && <span className="text-xs text-ink-mute">已停止扣款</span>}
              </span>,
            ])}
          />
          {detail.failures.length > 0 && (
            <Block title="續扣失敗" empty="" rows={detail.failures.map((f) => [formatDate(f.createdAt), money(f.amount), f.message || f.tradeNo])} />
          )}
          {detail.redemptions.length > 0 && <Block title="兌換過的優惠碼" empty="" rows={detail.redemptions.map((r) => [formatDate(r.redeemedAt), r.code, ''])} />}
        </div>
      )}
    </Modal>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl bg-sunken/60 px-3 py-2">
      <dt className="text-xs text-ink-mute">{label}</dt>
      <dd className="font-bold tabular-nums">{value}</dd>
    </div>
  );
}

function Block({ title, empty, rows }: { title: string; empty: string; rows: ReactNode[][] }) {
  return (
    <section>
      <h3 className="text-sm font-extrabold">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-1 text-sm text-ink-mute">{empty}</p>
      ) : (
        <ul className="mt-1 divide-y divide-line text-sm">
          {rows.map((cells, i) => (
            <li key={i} className="grid grid-cols-[7.5rem_5rem_1fr] items-center gap-2 py-1.5">
              {cells.map((c, j) => (
                <span key={j} className={j === 0 ? 'text-xs text-ink-soft' : 'tabular-nums'}>
                  {c}
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

import { useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Copy, Crown, Download, KeyRound, RefreshCw, Search, ShieldCheck, Trash2, UserMinus } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDate } from '../../lib/format';
import type { AdminMember } from '../../lib/types';
import { Button, Modal, inputClass, useToast } from '../../components/ui';
import { AdminLayout } from './AdminLayout';
import { money } from './charts';
import { MemberDetail } from './MemberDetail';

type Filter = 'all' | 'pro' | 'trial' | 'free' | 'unverified';
type Sort = 'newest' | 'oldest' | 'paid' | 'renews';
const SORTS: [Sort, string][] = [
  ['newest', '最新註冊'],
  ['oldest', '最早註冊'],
  ['paid', '付款最多'],
  ['renews', '最快到期'],
];
/** 開通期間：0 代表永久（不過期），否則 1～12 個月 */
const durationLabel = (months: number) => (months === 0 ? '永久' : `${months} 個月`);
const PAGE_SIZES = [10, 20, 30, 50, 100] as const;

/** 產生一組容易輸入、但夠隨機的新密碼，給管理者重設時預設帶入 */
const PASSWORD_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
function generatePassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => PASSWORD_CHARS[b % PASSWORD_CHARS.length]).join('');
}

export default function AdminMembers() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZES)[number]>(20);
  const [total, setTotal] = useState(0);
  const [members, setMembers] = useState<AdminMember[] | null>(null);
  const [granting, setGranting] = useState<AdminMember | null>(null);
  const [months, setMonths] = useState(1);
  const [deleting, setDeleting] = useState<AdminMember | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [revoking, setRevoking] = useState<AdminMember | null>(null);
  // 定期扣款停不掉時，要管理者到綠界處理好再決定要不要繼續
  const [forcing, setForcing] = useState<{ message: string; run: () => Promise<unknown>; done: string } | null>(null);
  const [resetting, setResetting] = useState<AdminMember | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sort, setSort] = useState<Sort>('newest');
  const [viewing, setViewing] = useState<AdminMember | null>(null);

  // 輸入框先 debounce 成 debouncedQ，換字、換篩選、換每頁筆數都重設回第 1 頁；換頁本身不用再重設
  const [debouncedQ, setDebouncedQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [debouncedQ, filter, pageSize, sort]);

  const load = () =>
    api
      .adminUsers(debouncedQ, filter, page, pageSize, sort)
      .then((r) => {
        setMembers(r.users);
        setTotal(r.total);
        return r;
      })
      .catch((e) => {
        toast(e.message, 'error');
        return null;
      });
  useEffect(() => {
    load();
  }, [debouncedQ, filter, page, pageSize, sort]);

  const act = async (fn: () => Promise<unknown>, done: string, forced?: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      toast(done, 'success');
      return await load();
    } catch (e) {
      if (forced && e instanceof ApiError && e.code === 'ECPAY_CANCEL_FAILED') setForcing({ message: e.message, run: forced, done });
      else toast((e as Error).message, 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminLayout
      title="會員管理"
      actions={
        <a
          href="/api/admin/export/members.csv"
          download
          title="含 Email 等個人資料，下載後請妥善保管；匯出會記在操作紀錄"
          className="flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-bold text-ink-soft hover:text-ink"
        >
          <Download className="size-4" /> 匯出會員 CSV
        </a>
      }
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="flex h-10 flex-1 items-center gap-2 rounded-xl border border-line bg-surface px-3 focus-within:border-brand">
          <Search className="size-4 text-ink-mute" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜尋名稱或 Email"
            aria-label="搜尋名稱或 Email"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
        </label>
        <div className="flex rounded-xl bg-sunken p-0.5" role="group" aria-label="方案篩選">
          {(
            [
              ['all', '全部'],
              ['pro', '付費'],
              ['trial', '試用'],
              ['free', '免費'],
              ['unverified', '未驗證'],
            ] as [Filter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setFilter(id)}
              aria-pressed={filter === id}
              className={`rounded-[10px] px-4 py-2 text-xs font-bold transition ${filter === id ? 'bg-surface text-ink shadow-card' : 'text-ink-soft hover:text-ink'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="排序方式" className="h-10 rounded-xl border border-line bg-surface px-3 text-xs font-bold text-ink-soft">
          {SORTS.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-4 overflow-hidden rounded-3xl border border-line bg-surface shadow-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-sunken/70 text-left text-xs text-ink-soft">
              <tr>
                <th className="px-4 py-3 font-bold">會員</th>
                <th className="px-4 py-3 font-bold">方案</th>
                <th className="px-4 py-3 font-bold">到期</th>
                <th className="px-4 py-3 text-right font-bold">專案</th>
                <th className="px-4 py-3 text-right font-bold">累計付款</th>
                <th className="px-4 py-3 font-bold">註冊日期</th>
                <th className="px-4 py-3 text-right font-bold">操作</th>
              </tr>
            </thead>
            <tbody>
              {members === null && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-ink-mute">
                    載入中…
                  </td>
                </tr>
              )}
              {members?.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-ink-mute">
                    找不到符合的會員
                  </td>
                </tr>
              )}
              {members?.map((u) => {
                const isAdmin = u.role === 'admin';
                return (
                  <tr key={u.id} className="border-t border-line align-middle">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand">{u.name.slice(0, 1)}</span>
                        <div className="min-w-0">
                          <button type="button" onClick={() => setViewing(u)} title="查看詳情" className="block max-w-full truncate text-left font-bold underline-offset-2 hover:underline">
                            {u.name}
                          </button>
                          <div className="truncate text-xs text-ink-mute">{u.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <PlanBadge u={u} />
                      {!u.verified && <span className="ml-1.5 rounded-full bg-red-50 px-2 py-0.5 text-xs font-bold text-red-600">未驗證</span>}
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-soft">
                      {u.plan === 'pro' ? (u.planRenewsAt ? `${formatDate(u.planRenewsAt)}${u.cancelAtPeriodEnd ? '（不續訂）' : ''}` : '永久') : '—'}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{u.projects}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{u.totalPaid ? money(u.totalPaid) : '—'}</td>
                    <td className="px-4 py-3 text-xs text-ink-soft">{formatDate(u.createdAt)}</td>
                    <td className="px-4 py-3">
                      {isAdmin ? (
                        <div className="text-right text-xs text-ink-mute">{u.id === me?.id ? '目前登入的帳號' : '管理者帳號'}</div>
                      ) : (
                        <div className="flex justify-end gap-1.5">
                          {u.plan === 'pro' ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={busy}
                              onClick={() => setRevoking(u)}
                            >
                              <UserMinus className="size-3.5" /> 取消付費
                            </Button>
                          ) : (
                            <Button variant="coral" size="sm" disabled={busy} onClick={() => (setGranting(u), setMonths(1))}>
                              <Crown className="size-3.5" /> 開通付費
                            </Button>
                          )}
                          <button
                            onClick={() => (setResetting(u), setNewPassword(generatePassword()), setCopied(false))}
                            className="grid size-8 place-items-center rounded-lg text-ink-mute hover:bg-sunken hover:text-ink"
                            aria-label={`重設 ${u.name} 的密碼`}
                            title="重設密碼"
                          >
                            <KeyRound className="size-4" />
                          </button>
                          <button
                            onClick={() => (setDeleting(u), setConfirmText(''))}
                            className="grid size-8 place-items-center rounded-lg text-ink-mute hover:bg-red-50 hover:text-red-600"
                            aria-label={`刪除 ${u.name}`}
                            title="刪除帳號"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {total > 0 && (
          <div className="flex flex-col gap-3 border-t border-line px-4 py-3 text-xs text-ink-mute sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <span>
                第 {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} 筆，共 {total} 位
              </span>
              <label className="flex items-center gap-1.5">
                每頁
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value) as (typeof PAGE_SIZES)[number])}
                  className="rounded-lg border border-line bg-surface px-2 py-1 text-xs font-semibold text-ink"
                >
                  {PAGE_SIZES.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                筆
              </label>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="grid size-7 place-items-center rounded-lg text-ink-soft hover:bg-sunken hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent"
                aria-label="上一頁"
              >
                <ChevronLeft className="size-4" />
              </button>
              <span className="tabular-nums">
                第 {page} / {Math.max(1, Math.ceil(total / pageSize))} 頁
              </span>
              <button
                onClick={() => setPage((p) => (p * pageSize < total ? p + 1 : p))}
                disabled={page * pageSize >= total}
                className="grid size-7 place-items-center rounded-lg text-ink-soft hover:bg-sunken hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent"
                aria-label="下一頁"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      <Modal open={!!granting} onClose={() => setGranting(null)}>
        <h2 className="text-xl font-extrabold">開通付費功能</h2>
        <p className="mt-1 text-sm text-ink-soft">
          直接把「{granting?.name}」升級為專業版，不會產生付款紀錄，也不會計入營收。到期後自動回到免費版。
        </p>
        <div className="mt-5">
          <label className="flex items-center gap-2 text-sm font-semibold text-ink">
            <input type="checkbox" className="accent-brand" checked={months === 0} onChange={(e) => setMonths(e.target.checked ? 0 : 1)} />
            永久（不會過期）
          </label>
          {months !== 0 && (
            <div className="mt-4 flex items-center gap-3">
              <input
                type="range"
                min={1}
                max={12}
                step={1}
                value={months}
                onChange={(e) => setMonths(Number(e.target.value))}
                className="flex-1 accent-brand"
                aria-label="開通月數"
              />
              <span className="w-16 shrink-0 text-right text-sm font-bold tabular-nums">{durationLabel(months)}</span>
            </div>
          )}
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setGranting(null)}>
            取消
          </Button>
          <Button
            variant="coral"
            disabled={busy}
            onClick={async () => {
              const u = granting!;
              setGranting(null);
              await act(() => api.adminGrant(u.id, months), `已為 ${u.name} 開通專業版（${durationLabel(months)}）`);
            }}
          >
            確認開通
          </Button>
        </div>
      </Modal>

      <Modal open={!!resetting} onClose={() => setResetting(null)}>
        <h2 className="text-xl font-extrabold">重設密碼</h2>
        <p className="mt-1 text-sm text-ink-soft">
          直接為「{resetting?.name}」設定一組新密碼，這個帳號其他裝置的登入會被登出。請把新密碼告訴對方，之後請他自行到帳戶設定裡更改。
        </p>
        <label className="mt-5 block text-xs font-semibold text-ink-soft">
          新密碼
          <div className="mt-1.5 flex gap-2">
            <input
              className={`${inputClass} font-mono`}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              minLength={8}
            />
            <Button type="button" variant="secondary" onClick={() => (setNewPassword(generatePassword()), setCopied(false))} aria-label="重新產生">
              <RefreshCw className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => navigator.clipboard.writeText(newPassword).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}
              aria-label="複製"
            >
              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            </Button>
          </div>
        </label>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setResetting(null)}>
            取消
          </Button>
          <Button
            variant="coral"
            disabled={busy || newPassword.trim().length < 8}
            onClick={async () => {
              const u = resetting!;
              setResetting(null);
              await act(() => api.adminResetPassword(u.id, newPassword.trim()), `已為 ${u.name} 重設密碼`);
            }}
          >
            <KeyRound className="size-4" /> 確認重設
          </Button>
        </div>
      </Modal>

      <Modal open={!!revoking} onClose={() => setRevoking(null)}>
        <h2 className="text-xl font-extrabold">取消付費</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          「{revoking?.name}」會<b className="text-ink">立刻</b>改回免費版，剩下的天數不保留。如果還在定期扣款，會同時向綠界停止；已經扣的款項不會自動退費。
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setRevoking(null)}>
            先不要
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              const u = revoking!;
              setRevoking(null);
              void act(() => api.adminRevoke(u.id), `已將 ${u.name} 改回免費版`, () => api.adminRevoke(u.id, true));
            }}
          >
            確定取消付費
          </Button>
        </div>
      </Modal>

      <Modal open={!!forcing} onClose={() => setForcing(null)}>
        <h2 className="text-xl font-extrabold text-red-600">定期扣款沒有停掉</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">{forcing?.message}。</p>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">請先到綠界廠商後台確認這幾筆定期定額已經終止。<b className="text-ink">沒有終止就繼續，信用卡還是會被扣款。</b></p>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setForcing(null)}>
            取消
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              const f = forcing!;
              setForcing(null);
              void act(f.run, f.done);
            }}
          >
            已在綠界處理，繼續
          </Button>
        </div>
      </Modal>

      <Modal open={!!deleting} onClose={() => setDeleting(null)}>
        <h2 className="text-xl font-extrabold text-red-600">刪除帳號</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          將永久刪除「{deleting?.name}」的帳號、所有專案、上傳的影片和自訂聲音，<b className="text-ink">無法復原</b>。付款紀錄會保留，營收報表不受影響。如果還在定期扣款，會先向綠界停止。
        </p>
        <label className="mt-4 block text-xs font-semibold text-ink-soft">
          請輸入這位會員的 Email 確認刪除
          <input className={`${inputClass} mt-1.5`} value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder={deleting?.email} />
        </label>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setDeleting(null)}>
            取消
          </Button>
          <Button
            variant="danger"
            disabled={busy || confirmText.trim().toLowerCase() !== deleting?.email}
            onClick={async () => {
              const u = deleting!;
              setDeleting(null);
              const result = await act(() => api.adminDelete(u.id), `已刪除 ${u.name} 的帳號`, () => api.adminDelete(u.id, true));
              // 刪掉目前頁面最後一位會員時，這一頁會變空，自動退回上一頁
              if (result && result.users.length === 0 && page > 1) setPage((p) => Math.max(1, p - 1));
            }}
          >
            <Trash2 className="size-4" /> 永久刪除
          </Button>
        </div>
      </Modal>
      <MemberDetail member={viewing} onClose={() => setViewing(null)} />
    </AdminLayout>
  );
}

function PlanBadge({ u }: { u: AdminMember }) {
  if (u.role === 'admin')
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-ink/5 px-2 py-0.5 text-xs font-bold text-ink-soft">
        <ShieldCheck className="size-3" /> 管理者
      </span>
    );
  if (u.plan === 'pro' && u.planSource === 'trial')
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-mint-soft px-2 py-0.5 text-xs font-bold text-mint">
        <Crown className="size-3" /> 專業版・試用中
      </span>
    );
  if (u.plan === 'pro')
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 text-xs font-bold text-brand">
        <Crown className="size-3" /> 專業版{u.planSource === 'admin' ? '・管理者開通' : u.planSource === 'promo' ? '・優惠碼' : '・付費'}
      </span>
    );
  return <span className="rounded-full bg-sunken px-2 py-0.5 text-xs font-bold text-ink-soft">免費版{u.planSource === 'trial' ? '・試用已結束' : ''}</span>;
}

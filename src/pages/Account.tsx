import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Crown } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDate } from '../lib/format';
import { isTrial, trialDaysLeft, trialEnded } from '../lib/plan';
import type { SessionInfo } from '../lib/types';
import { AppLayout } from '../components/Layout';
import { Button, Field, Modal, buttonClass, inputClass, useToast } from '../components/ui';

type Payment = { id: string; amount: number; cardLast4: string | null; createdAt: string };

/** 從 User-Agent 猜一個容易看懂的裝置描述；猜不出來就顯示「未知裝置」，不擋流程 */
function describeDevice(ua: string | null) {
  if (!ua) return '未知裝置';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return [os, browser].filter(Boolean).join(' · ') || '未知裝置';
}

export default function Account() {
  const { user, setUser, refresh } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const toast = useToast();
  const [name, setName] = useState(user?.name ?? '');
  const [pw, setPw] = useState({ current: '', next: '' });
  const [payments, setPayments] = useState<Payment[]>([]);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteEmail, setDeleteEmail] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    api.payments().then((r) => setPayments(r.payments));
  }, [user?.plan]);

  useEffect(() => {
    api.sessions().then((r) => setSessions(r.sessions));
  }, []);

  // 刷卡完成後綠界會把瀏覽器導回這裡，告訴我們這次付款當下成功還是失敗；
  // 真正的升級是靠另一條非同步的伺服器通知處理，這裡只是讓使用者看到清楚的回饋，
  // 不然刷卡失敗時畫面會安靜地停在這頁，看起來像系統卡住
  useEffect(() => {
    if (!params.has('upgraded')) return;
    if (params.get('upgraded') === '1') {
      toast('付款成功，已升級專業版！', 'success');
      refresh();
    } else {
      toast('付款未完成，請重新嘗試或改用其他卡片', 'error');
    }
    navigate('/account', { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!user) return null;

  const revokeSession = async (id: string) => {
    try {
      await api.revokeSession(id);
      setSessions((s) => s.filter((x) => x.id !== id));
      toast('已登出該裝置', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const saveProfile = async () => {
    try {
      setUser((await api.updateMe({ name })).user);
      toast('已更新個人資料', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const savePassword = async () => {
    try {
      setUser((await api.updateMe({ currentPassword: pw.current, newPassword: pw.next })).user);
      setPw({ current: '', next: '' });
      toast('已更新密碼', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const deleteAccount = async () => {
    setDeleting(true);
    try {
      await api.deleteAccount(deleteEmail);
      setUser(null);
      navigate('/');
    } catch (e) {
      toast((e as Error).message, 'error');
      setDeleting(false);
    }
  };

  const card = 'rounded-3xl border border-line bg-surface p-6 shadow-card';
  return (
    <AppLayout>
      <h1 className="text-3xl font-black tracking-tight">帳戶設定</h1>
      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1fr]">
        <section className={card}>
          <h2 className="text-lg font-extrabold">個人資料</h2>
          <div className="mt-5 space-y-4">
            <Field label="名稱">
              <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Email" hint="Email 無法修改">
              <input className={`${inputClass} bg-sunken text-ink-mute`} value={user.email} disabled />
            </Field>
            <Button onClick={saveProfile} disabled={!name.trim() || name === user.name}>
              儲存
            </Button>
          </div>
          <h2 className="mt-10 text-lg font-extrabold">修改密碼</h2>
          <div className="mt-5 space-y-4">
            <Field label="目前密碼">
              <input className={inputClass} type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" />
            </Field>
            <Field label="新密碼" hint="至少 8 個字元">
              <input className={inputClass} type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" />
            </Field>
            <Button variant="secondary" onClick={savePassword} disabled={!pw.current || pw.next.length < 8}>
              更新密碼
            </Button>
          </div>

          <h2 className="mt-10 text-lg font-extrabold">資料與帳號</h2>
          <div className="mt-5 space-y-3">
            <a href={api.exportDataUrl} download className={buttonClass('secondary', 'md')}>
              下載我的所有資料
            </a>
            <div>
              <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                刪除帳號
              </Button>
              <p className="mt-2 text-xs text-ink-mute">會永久刪除你的帳號、所有專案與朗讀聲音，無法復原。訂閱中的話會同時停止扣款。</p>
            </div>
          </div>
        </section>

        <section className="space-y-6">
          <div className={card}>
            <h2 className="text-lg font-extrabold">訂閱方案</h2>
            {isTrial(user) ? (
              <>
                <div className="mt-4 flex items-center gap-3 rounded-2xl bg-coral-soft p-4">
                  <Crown className="size-6 text-coral" />
                  <div>
                    <div className="font-bold">專業版試用中・剩 {trialDaysLeft(user)} 天</div>
                    <div className="text-sm text-ink-soft">試用到 {formatDate(user.planRenewsAt!)}，到期後自動回到免費版，不會扣款</div>
                  </div>
                </div>
                <Link to="/checkout" className={buttonClass('coral', 'md', 'mt-4')}>
                  <Crown className="size-4" /> 升級專業版 NT$399／月
                </Link>
                <p className="mt-2 text-xs text-ink-mute">試用期間付款，第一個月會從試用結束後開始計算。</p>
              </>
            ) : user.plan === 'pro' ? (
              <>
                <div className="mt-4 flex items-center gap-3 rounded-2xl bg-coral-soft p-4">
                  <Crown className="size-6 text-coral" />
                  <div>
                    <div className="font-bold">{user.role === 'admin' ? '專業版（管理者帳號）' : '專業版．NT$399／月'}</div>
                    <div className="text-sm text-ink-soft">
                      {!user.planRenewsAt
                        ? '不限期'
                        : user.cancelAtPeriodEnd
                          ? `已取消，將於 ${formatDate(user.planRenewsAt)} 回到免費版`
                          : `下次續訂：${formatDate(user.planRenewsAt)}`}
                    </div>
                  </div>
                </div>
                {user.role === 'admin' ? null : user.cancelAtPeriodEnd ? (
                  <p className="mt-4 text-sm text-ink-soft">已停止續扣款，到期後可以再重新訂閱一次。</p>
                ) : (
                  <Button variant="danger" className="mt-4" onClick={() => setConfirmCancel(true)}>
                    取消訂閱
                  </Button>
                )}
              </>
            ) : (
              <>
                <div className="mt-4 rounded-2xl bg-sunken p-4">
                  <div className="font-bold">免費版{trialEnded(user) ? '（7 天試用已結束）' : ''}</div>
                  <div className="text-sm text-ink-soft">
                    本月已建立 {user.usage.projectsThisMonth} / {user.usage.projectLimit} 個專案．匯出 720p 含浮水印
                  </div>
                </div>
                <Link to="/checkout" className={buttonClass('coral', 'md', 'mt-4')}>
                  <Crown className="size-4" /> 升級專業版 NT$399／月
                </Link>
              </>
            )}
          </div>
          <div className={card}>
            <h2 className="text-lg font-extrabold">付款紀錄</h2>
            {payments.length === 0 ? (
              <p className="mt-3 text-sm text-ink-mute">還沒有付款紀錄</p>
            ) : (
              <ul className="mt-3 divide-y divide-line text-sm">
                {payments.map((p) => (
                  <li key={p.id} className="flex justify-between py-3">
                    <span>
                      {formatDate(p.createdAt)}
                      {p.cardLast4 && <span className="ml-2 text-ink-mute">卡號末四碼 {p.cardLast4}</span>}
                    </span>
                    <span className="font-bold">NT${p.amount}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className={card}>
            <h2 className="text-lg font-extrabold">登入裝置</h2>
            <p className="mt-1 text-xs text-ink-mute">目前有效登入的裝置，可以把不是自己的裝置登出。</p>
            <ul className="mt-3 divide-y divide-line text-sm">
              {sessions.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-bold">
                      {describeDevice(s.userAgent)}
                      {s.current && <span className="rounded-full bg-mint-soft px-2 py-0.5 text-xs font-bold text-mint">這台裝置</span>}
                    </div>
                    <div className="truncate text-xs text-ink-mute">
                      {s.createdAt ? `${formatDate(s.createdAt)} 登入` : '登入時間不明'}
                      {s.ip && `．${s.ip}`}
                    </div>
                  </div>
                  {!s.current && (
                    <Button variant="secondary" size="sm" className="shrink-0" onClick={() => revokeSession(s.id)}>
                      登出
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>

      <Modal open={confirmCancel} onClose={() => setConfirmCancel(false)}>
        <h2 className="text-xl font-extrabold">確定要取消訂閱嗎？</h2>
        <p className="mt-2 text-sm text-ink-soft">
          取消後不會再扣款。專業版功能可以用到 {user.planRenewsAt && formatDate(user.planRenewsAt)}，之後回到免費版。
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmCancel(false)}>
            保留訂閱
          </Button>
          <Button
            variant="danger"
            onClick={async () => {
              setUser((await api.cancel()).user);
              setConfirmCancel(false);
              toast('已取消訂閱');
            }}
          >
            確定取消
          </Button>
        </div>
      </Modal>

      <Modal open={confirmDelete} onClose={() => { setConfirmDelete(false); setDeleteEmail(''); }}>
        <h2 className="text-xl font-extrabold">確定要刪除帳號嗎？</h2>
        <p className="mt-2 text-sm text-ink-soft">
          這個動作無法復原：你的帳號、所有專案、朗讀聲音與登入紀錄都會被永久刪除。請輸入你的 Email「{user.email}」確認。
        </p>
        <input
          className={`${inputClass} mt-4`}
          value={deleteEmail}
          onChange={(e) => setDeleteEmail(e.target.value)}
          placeholder={user.email}
          autoComplete="off"
        />
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => { setConfirmDelete(false); setDeleteEmail(''); }}>
            取消
          </Button>
          <Button variant="danger" onClick={deleteAccount} disabled={deleteEmail.trim().toLowerCase() !== user.email || deleting}>
            永久刪除
          </Button>
        </div>
      </Modal>
    </AppLayout>
  );
}

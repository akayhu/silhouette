// ---------- 管理後台 ----------
import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createVerificationLink } from '../mail.mjs';
import { db, now } from '../db.mjs';
import { requireAuth, requireAdmin, grantProMonths, generatePromoCode, hashPassword, logAdminAction, deleteUserCompletely, stopRecurring } from '../helpers.mjs';
import { UPLOAD_DIR, DATA_DIR, MAX_PROMO_DISCOUNT_TWD, PRO_PRICE_TWD, ECPAY_ENV, RESEND_API_KEY } from '../env.mjs';

const router = Router();

// 「每一天」以台灣時間（UTC+8）計算
const TW_DAY = `date(created_at, '+8 hours')`;
const twToday = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);

router.get('/api/admin/stats', requireAuth, requireAdmin, (req, res) => {
  const days = Math.min(365, Math.max(7, Number(req.query.days) || 30));
  const today = twToday();
  const since = new Date(Date.parse(today) - (days - 1) * 86400_000).toISOString().slice(0, 10);

  const members = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(plan='pro' AND COALESCE(plan_source,'') != 'trial') AS paid,
              SUM(plan='pro' AND plan_source='trial') AS trial,
              SUM(plan='pro' AND plan_source='admin') AS adminGranted,
              SUM(${TW_DAY} = ?) AS newToday
       FROM users WHERE role != 'admin'`,
    )
    .get(today);
  const revenue = db
    .prepare(`SELECT COALESCE(SUM(amount),0) AS total, COUNT(*) AS count, COALESCE(SUM(CASE WHEN ${TW_DAY} = ? THEN amount END),0) AS today FROM payments`)
    .get(today);
  const before = db.prepare(`SELECT COALESCE(SUM(amount),0) AS total FROM payments WHERE ${TW_DAY} < ?`).get(since).total;

  const pay = new Map(
    db.prepare(`SELECT ${TW_DAY} AS day, SUM(amount) AS amount, COUNT(*) AS count FROM payments WHERE ${TW_DAY} >= ? GROUP BY day`).all(since).map((r) => [r.day, r]),
  );
  const signups = new Map(
    db.prepare(`SELECT ${TW_DAY} AS day, COUNT(*) AS n FROM users WHERE role != 'admin' AND ${TW_DAY} >= ? GROUP BY day`).all(since).map((r) => [r.day, r.n]),
  );
  // 補齊沒有資料的日期，並算出到當天為止的累計總金額
  let cumulative = before;
  const daily = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(Date.parse(since) + i * 86400_000).toISOString().slice(0, 10);
    const amount = pay.get(day)?.amount ?? 0;
    cumulative += amount;
    daily.push({ date: day, amount, payments: pay.get(day)?.count ?? 0, signups: signups.get(day) ?? 0, cumulative });
  }

  res.json({
    members: {
      total: members.total ?? 0,
      paid: members.paid ?? 0,
      trial: members.trial ?? 0,
      free: (members.total ?? 0) - (members.paid ?? 0) - (members.trial ?? 0),
      adminGranted: members.adminGranted ?? 0,
      newToday: members.newToday ?? 0,
    },
    revenue: { total: revenue.total, today: revenue.today, payments: revenue.count, inRange: cumulative - before },
    daily,
  });
});

// 會員、優惠碼列表共用的可選每頁筆數
const ADMIN_PAGE_SIZES = [10, 20, 30, 50, 100];
const paging = (query) => ({
  pageSize: ADMIN_PAGE_SIZES.includes(Number(query.pageSize)) ? Number(query.pageSize) : 20,
  page: Math.max(1, Math.floor(Number(query.page)) || 1),
});

const MEMBER_COLUMNS = `u.id, u.email, u.name, u.role, u.plan, u.plan_source AS planSource, u.plan_renews_at AS planRenewsAt,
  u.plan_cancel_at_period_end AS cancelAtPeriodEnd, u.created_at AS createdAt, u.email_verified_at IS NOT NULL AS verified,
  (SELECT COUNT(*) FROM projects p WHERE p.user_id = u.id) AS projects,
  (SELECT COALESCE(SUM(amount),0) FROM payments y WHERE y.user_id = u.id) AS totalPaid,
  (SELECT MAX(created_at) FROM payments y WHERE y.user_id = u.id) AS lastPaymentAt`;
// 網址參數查表一定要用自己的屬性，不然 ?sort=constructor 會撈到物件內建的東西
const pick = (table, key, fallback) => (Object.hasOwn(table, String(key)) ? table[String(key)] : fallback);
const memberRow = (r) => ({ ...r, cancelAtPeriodEnd: Boolean(r.cancelAtPeriodEnd), verified: Boolean(r.verified) });
const MEMBER_SORTS = {
  newest: 'u.created_at DESC',
  oldest: 'u.created_at ASC',
  paid: 'totalPaid DESC, u.created_at DESC',
  // 最快到期的排前面；沒有到期日的放最後
  renews: "u.plan_renews_at IS NULL, u.plan_renews_at ASC",
};

router.get('/api/admin/users', requireAuth, requireAdmin, (req, res) => {
  const q = `%${String(req.query.q || '').trim()}%`;
  const filters = {
    pro: `AND u.plan = 'pro' AND COALESCE(u.plan_source,'') != 'trial'`,
    trial: `AND u.plan = 'pro' AND u.plan_source = 'trial'`,
    free: `AND u.plan = 'free'`,
    unverified: `AND u.email_verified_at IS NULL`,
  };
  const planFilter = pick(filters, req.query.plan, '');
  const order = pick(MEMBER_SORTS, req.query.sort, MEMBER_SORTS.newest);
  const { page, pageSize } = paging(req.query);
  const where = `WHERE (u.email LIKE ? OR u.name LIKE ?) ${planFilter}`;
  const total = db.prepare(`SELECT COUNT(*) AS n FROM users u ${where}`).get(q, q).n;
  const rows = db.prepare(`SELECT ${MEMBER_COLUMNS} FROM users u ${where} ORDER BY ${order} LIMIT ? OFFSET ?`).all(q, q, pageSize, (page - 1) * pageSize);
  res.json({ users: rows.map(memberRow), total, page, pageSize });
});

// 會員詳情：客服查帳用。只給數量和帳務紀錄，不顯示專案內容
router.get('/api/admin/users/:id', requireAuth, requireAdmin, (req, res) => {
  const row = db.prepare(`SELECT ${MEMBER_COLUMNS} FROM users u WHERE u.id=?`).get(req.params.id);
  if (!row) return res.status(404).json({ error: '找不到這個會員' });
  const id = row.id;
  res.json({
    user: memberRow(row),
    lastProjectAt: db.prepare(`SELECT MAX(updated_at) AS at FROM projects WHERE user_id=?`).get(id).at,
    devices: db.prepare(`SELECT COUNT(*) AS n FROM sessions WHERE user_id=? AND expires_at > ?`).get(id, now()).n,
    payments: db.prepare(`SELECT id, amount, card_last4 AS cardLast4, created_at AS createdAt FROM payments WHERE user_id=? ORDER BY created_at DESC LIMIT 50`).all(id),
    orders: db
      .prepare(
        `SELECT trade_no AS tradeNo, amount, status, created_at AS createdAt, promo_code AS promoCode, recurring_cancelled_at AS recurringCancelledAt
         FROM ecpay_orders WHERE user_id=? ORDER BY created_at DESC LIMIT 50`,
      )
      .all(id),
    failures: db.prepare(`SELECT trade_no AS tradeNo, amount, message, created_at AS createdAt FROM ecpay_failures WHERE user_id=? ORDER BY created_at DESC LIMIT 20`).all(id),
    redemptions: db.prepare(`SELECT code, redeemed_at AS redeemedAt FROM promo_redemptions WHERE user_id=? ORDER BY redeemed_at DESC`).all(id),
  });
});

router.post('/api/admin/users/:id/resend-verification', requireAuth, requireAdmin, async (req, res) => {
  const user = db.prepare(`SELECT * FROM users WHERE id=?`).get(req.params.id);
  if (!user) return res.status(404).json({ error: '找不到這個會員' });
  if (user.email_verified_at) return res.status(400).json({ error: '這個帳號已經驗證過了' });
  const last = db.prepare(`SELECT created_at FROM email_verifications WHERE user_id=? ORDER BY created_at DESC LIMIT 1`).get(user.id);
  if (last && Date.now() - new Date(last.created_at).getTime() < 60_000) return res.status(429).json({ error: '驗證信剛寄出不久，請稍後再試' });
  await createVerificationLink(user);
  logAdminAction(req.user, 'resend-verification', user);
  res.json({ ok: true });
});

// 訂單清單：預設只看需要注意的（付款失敗、超過 30 分鐘沒完成、續扣失敗）
router.get('/api/admin/orders', requireAuth, requireAdmin, (req, res) => {
  const { page, pageSize } = paging(req.query);
  const stale = new Date(Date.now() - 30 * 60_000).toISOString();
  const all = `
    SELECT trade_no AS tradeNo, user_id AS userId, amount, status, created_at AS createdAt, promo_code AS promoCode, NULL AS message FROM ecpay_orders
    UNION ALL
    SELECT trade_no, user_id, amount, 'renew-failed', created_at, NULL, message FROM ecpay_failures`;
  const filters = {
    problem: [`WHERE o.status IN ('failed','renew-failed') OR (o.status='pending' AND o.createdAt < ?)`, [stale]],
    paid: [`WHERE o.status='paid'`, []],
    all: ['', []],
  };
  const [where, args] = pick(filters, req.query.status, filters.problem);
  const total = db.prepare(`SELECT COUNT(*) AS n FROM (${all}) o ${where}`).get(...args).n;
  const orders = db
    .prepare(`SELECT o.*, u.email, u.name FROM (${all}) o LEFT JOIN users u ON u.id = o.userId ${where} ORDER BY o.createdAt DESC LIMIT ? OFFSET ?`)
    .all(...args, pageSize, (page - 1) * pageSize);
  res.json({ orders, total, page, pageSize });
});

// ---------- CSV 匯出 ----------
// 開頭是 = + - @ 的內容在試算表會被當公式執行（名稱是使用者自己填的），前面加單引號
const csvCell = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
const twTime = (iso) => (iso ? new Date(Date.parse(iso) + 8 * 3600_000).toISOString().slice(0, 19).replace('T', ' ') : '');
const CSV_EXPORTS = {
  payments: {
    header: ['付款時間（台灣）', '金額', '卡號末四碼', 'Email', '名稱', '付款編號'],
    rows: () =>
      db
        .prepare(`SELECT y.created_at, y.amount, y.card_last4, u.email, u.name, y.id FROM payments y LEFT JOIN users u ON u.id = y.user_id ORDER BY y.created_at DESC`)
        .all()
        .map((r) => [twTime(r.created_at), r.amount, r.card_last4, r.email ?? '（帳號已刪除）', r.name, r.id]),
  },
  members: {
    header: ['註冊時間（台灣）', 'Email', '名稱', '方案', '來源', '到期（台灣）', '已驗證', '累計付款'],
    rows: () =>
      db
        .prepare(`SELECT ${MEMBER_COLUMNS} FROM users u WHERE u.role != 'admin' ORDER BY u.created_at DESC`)
        .all()
        .map((r) => [twTime(r.createdAt), r.email, r.name, r.plan, r.planSource, twTime(r.planRenewsAt), r.verified ? '是' : '否', r.totalPaid]),
  },
};
router.get('/api/admin/export/:kind', requireAuth, requireAdmin, (req, res) => {
  const kind = String(req.params.kind).replace(/\.csv$/, '');
  const spec = Object.hasOwn(CSV_EXPORTS, kind) ? CSV_EXPORTS[kind] : null;
  if (!spec) return res.status(404).json({ error: '不支援的匯出' });
  const rows = spec.rows();
  logAdminAction(req.user, 'export-csv', null, { kind, rows: rows.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${kind}-${twTime(now()).slice(0, 10)}.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  // 開頭的 BOM 讓 Excel 用 UTF-8 開啟，中文才不會亂碼
  res.send('\ufeff' + [spec.header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n'));
});

// ---------- 系統狀態 ----------
function folderSize(dir) {
  let total = 0;
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      total += e.isDirectory() ? folderSize(p) : e.isFile() ? fs.statSync(p).size : 0;
    }
  } catch {
    /* 資料夾不存在或讀不到就當 0 */
  }
  return total;
}
router.get('/api/admin/system', requireAuth, requireAdmin, (_req, res) => {
  const backupDir = path.join(DATA_DIR, 'backups');
  let backups = [];
  try {
    backups = fs.readdirSync(backupDir).filter((f) => f.endsWith('.db')).sort();
  } catch {
    /* 還沒有備份 */
  }
  const latest = backups.at(-1);
  const databaseBytes = ['app.db', 'app.db-wal'].reduce((sum, f) => sum + (fs.statSync(path.join(DATA_DIR, f), { throwIfNoEntry: false })?.size ?? 0), 0);
  res.json({
    lastBackupAt: latest ? fs.statSync(path.join(backupDir, latest)).mtime.toISOString() : null,
    backupCount: backups.length,
    backupBytes: folderSize(backupDir),
    databaseBytes,
    uploadBytes: folderSize(UPLOAD_DIR),
    paymentEnv: ECPAY_ENV,
    mailConfigured: Boolean(RESEND_API_KEY),
  });
});

// 管理者直接開通或取消付費：開通不會產生付款紀錄，到期自動回到免費版
/** 停不掉定期扣款時先擋下來；管理者到綠界後台處理好，可以帶 force 繼續，操作紀錄會留下訂單編號 */
async function stopBeforeAdminAction(req, res, userId) {
  const { stopped, failed } = await stopRecurring(userId);
  if (failed.length && req.body?.force !== true) {
    res.status(502).json({ error: `無法向綠界停止定期扣款（訂單 ${failed.join('、')}），沒有做任何變更`, code: 'ECPAY_CANCEL_FAILED' });
    return null;
  }
  return { ...(stopped ? { recurringStopped: stopped } : {}), ...(failed.length ? { stopFailed: failed } : {}) };
}

router.patch('/api/admin/users/:id', requireAuth, requireAdmin, async (req, res) => {
  const user = db.prepare(`SELECT * FROM users WHERE id=?`).get(req.params.id);
  if (!user) return res.status(404).json({ error: '找不到這個會員' });
  // 跟刪除會員一樣擋掉其他管理者帳號：不然管理者（或被盜用的 session）能改掉另一個
  // 管理者的密碼、順便登出對方所有裝置，等於鎖死對方帳號
  if (user.role === 'admin' && user.id !== req.user.id) return res.status(400).json({ error: '不能對其他管理者帳號執行這個操作' });
  if (req.body.action === 'grant') {
    const months = Number(req.body.months);
    if (!Number.isInteger(months) || months < 0 || months > 12) return res.status(400).json({ error: '開通期間不正確' });
    if (months === 0) {
      db.prepare(`UPDATE users SET plan='pro', plan_source='admin', plan_renews_at=NULL, plan_cancel_at_period_end=0 WHERE id=?`).run(user.id);
    } else {
      grantProMonths(user, months, 'admin');
    }
    logAdminAction(req.user, 'grant', user, { months });
  } else if (req.body.action === 'revoke') {
    const detail = await stopBeforeAdminAction(req, res, user.id);
    if (!detail) return;
    db.prepare(`UPDATE users SET plan='free', plan_source=NULL, plan_renews_at=NULL, plan_cancel_at_period_end=0 WHERE id=?`).run(user.id);
    logAdminAction(req.user, 'revoke', user, detail);
  } else if (req.body.action === 'reset-password') {
    const password = String(req.body.password || '');
    if (password.length < 8) return res.status(400).json({ error: '密碼至少需要 8 個字元' });
    db.prepare(`UPDATE users SET password_hash=? WHERE id=?`).run(hashPassword(password), user.id);
    // 管理者改密碼後，把這個帳號目前的登入都登出，確保新密碼立刻生效
    db.prepare(`DELETE FROM sessions WHERE user_id=?`).run(user.id);
    logAdminAction(req.user, 'reset-password', user);
  } else {
    return res.status(400).json({ error: '不支援的操作' });
  }
  res.json({ ok: true });
});

// 管理者產生優惠碼：免費升級 1~12 個月，不會產生付款紀錄；同一組碼每個人都能用，但每人限用一次
// kind='months'：免費升級 1~12 個月。kind='discount'：折抵綠界實際扣款金額（最多折 MAX_PROMO_DISCOUNT_TWD 元，且要小於原價）
router.post('/api/admin/promo-codes', requireAuth, requireAdmin, (req, res) => {
  const kind = req.body.kind === 'discount' ? 'discount' : 'months';
  const code = generatePromoCode();
  const createdAt = now();
  let months = 0;
  let discountAmount = null;
  if (kind === 'months') {
    months = Number(req.body.months);
    if (!Number.isInteger(months) || months < 1 || months > 12) return res.status(400).json({ error: '月數要是 1~12 之間的整數' });
  } else {
    discountAmount = Number(req.body.discountAmount);
    if (!Number.isInteger(discountAmount) || discountAmount < 1 || discountAmount > MAX_PROMO_DISCOUNT_TWD || discountAmount >= PRO_PRICE_TWD) {
      return res.status(400).json({ error: `折扣金額要是 1~${MAX_PROMO_DISCOUNT_TWD} 之間的整數` });
    }
  }
  db.prepare(`INSERT INTO promo_codes (code, kind, months, discount_amount, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)`).run(
    code, kind, months, discountAmount, req.user.id, createdAt,
  );
  logAdminAction(req.user, 'create-promo-code', null, { code, kind, months, discountAmount });
  res.json({ code: { code, kind, months, discountAmount, createdAt, redemptions: 0 } });
});

router.get('/api/admin/promo-codes', requireAuth, requireAdmin, (req, res) => {
  const pageSize = ADMIN_PAGE_SIZES.includes(Number(req.query.pageSize)) ? Number(req.query.pageSize) : 20;
  const page = Math.max(1, Math.floor(Number(req.query.page)) || 1);
  const total = db.prepare(`SELECT COUNT(*) AS n FROM promo_codes`).get().n;
  const codes = db
    .prepare(
      `SELECT p.code, p.kind, p.months, p.discount_amount AS discountAmount, p.created_at AS createdAt, p.disabled_at AS disabledAt,
              (SELECT COUNT(*) FROM promo_redemptions r WHERE r.code = p.code) AS redemptions
       FROM promo_codes p ORDER BY p.created_at DESC LIMIT ? OFFSET ?`,
    )
    .all(pageSize, (page - 1) * pageSize);
  res.json({ codes, total, page, pageSize });
});

// 停用／重新啟用優惠碼：停用後不能再兌換或用來結帳，已經兌換的人不受影響
router.patch('/api/admin/promo-codes/:code', requireAuth, requireAdmin, (req, res) => {
  if (typeof req.body.disabled !== 'boolean') return res.status(400).json({ error: '不支援的操作' });
  const result = db.prepare(`UPDATE promo_codes SET disabled_at=? WHERE code=?`).run(req.body.disabled ? now() : null, req.params.code);
  if (!result.changes) return res.status(404).json({ error: '找不到這組優惠碼' });
  logAdminAction(req.user, req.body.disabled ? 'disable-promo-code' : 'enable-promo-code', null, { code: req.params.code });
  res.json({ ok: true });
});

// 刪除會員：連同專案、上傳檔案、自訂聲音與登入狀態；付款紀錄保留以維持營收報表正確
router.delete('/api/admin/users/:id', requireAuth, requireAdmin, async (req, res) => {
  const user = db.prepare(`SELECT * FROM users WHERE id=?`).get(req.params.id);
  if (!user) return res.status(404).json({ error: '找不到這個會員' });
  if (user.id === req.user.id) return res.status(400).json({ error: '不能刪除自己的帳號' });
  if (user.role === 'admin') return res.status(400).json({ error: '不能刪除管理者帳號' });
  const detail = await stopBeforeAdminAction(req, res, user.id);
  if (!detail) return;
  try {
    deleteUserCompletely(user, { uploadDir: UPLOAD_DIR });
  } catch (err) {
    return res.status(500).json({ error: '刪除失敗：' + err.message });
  }
  logAdminAction(req.user, 'delete-user', user, detail);
  res.json({ ok: true });
});

router.get('/api/admin/audit-log', requireAuth, requireAdmin, (req, res) => {
  const { page, pageSize } = paging(req.query);
  const action = String(req.query.action || '').slice(0, 40);
  const target = String(req.query.target || '').trim().slice(0, 100);
  const conditions = [];
  const args = [];
  if (action) (conditions.push('action = ?'), args.push(action));
  if (target) (conditions.push('target_email LIKE ?'), args.push(`%${target}%`));
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS n FROM admin_audit_log ${where}`).get(...args).n;
  const rows = db
    .prepare(
      `SELECT id, admin_email AS adminEmail, action, target_user_id AS targetUserId, target_email AS targetEmail, detail, created_at AS createdAt
       FROM admin_audit_log ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    )
    .all(...args, pageSize, (page - 1) * pageSize);
  res.json({
    entries: rows.map((r) => ({ ...r, detail: r.detail ? JSON.parse(r.detail) : null })),
    total,
    page,
    pageSize,
  });
});

export default router;

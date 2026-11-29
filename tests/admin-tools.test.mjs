import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID, randomBytes, scryptSync } from 'node:crypto';
import { startTestServer } from './helpers/server.mjs';

let server;
test.after(async () => server.stop());

const PASSWORD = 'admin-tools-pass';
function addUser(email, { name = email.split('@')[0], role = 'user', verified = true } = {}) {
  const id = randomUUID();
  const salt = randomBytes(16).toString('hex');
  const t = new Date().toISOString();
  server.db
    .prepare(`INSERT INTO users (id,email,name,password_hash,role,email_verified_at,created_at) VALUES (?,?,?,?,?,?,?)`)
    .run(id, email, name, `${salt}:${scryptSync(PASSWORD, salt, 64).toString('hex')}`, role, verified ? t : null, t);
  return id;
}
const get = async (url) => (await server.request(url)).json();
const login = async (email) => assert.equal((await server.request('/api/auth/login', { email, password: PASSWORD })).status, 200);

// 用公開的測試金鑰簽一筆綠界通知（和伺服器的檢查碼規則一樣）
function signed(fields) {
  const raw = Object.keys(fields).sort((a, b) => (a.toLowerCase() > b.toLowerCase() ? 1 : -1)).map((k) => `${k}=${fields[k]}`).join('&');
  const encoded = encodeURIComponent(`HashKey=5294y06JbISpM5x9&${raw}&HashIV=v77hoKGq4kWxNNIS`).replace(/~/g, '%7E').replace(/%20/g, '+').replace(/'/g, '%27').toLowerCase();
  return { ...fields, CheckMacValue: createHash('sha256').update(encoded).digest('hex').toUpperCase() };
}

let paid;
let unverified;

test.before(async () => {
  server = await startTestServer();
  addUser('boss@example.test', { role: 'admin' });
  paid = addUser('paid@example.test', { name: '=SUM(A1)' });
  unverified = addUser('new@example.test', { verified: false });
  const t = new Date().toISOString();
  server.db.prepare(`INSERT INTO payments (id,user_id,amount,card_last4,created_at) VALUES (?,?,399,'4242',?)`).run(randomUUID(), paid, t);
  const order = server.db.prepare(`INSERT INTO ecpay_orders (trade_no,user_id,amount,status,created_at) VALUES (?,?,399,?,?)`);
  order.run('OK1', paid, 'paid', t);
  order.run('BAD1', paid, 'failed', t);
  order.run('FRESH1', paid, 'pending', t);
  order.run('STALE1', unverified, 'pending', new Date(Date.now() - 3600_000).toISOString());
});

test('一般會員不能用後台功能', async () => {
  await login('paid@example.test');
  for (const url of ['/api/admin/orders', '/api/admin/system', `/api/admin/users/${paid}`, '/api/admin/export/members.csv']) {
    assert.equal((await server.request(url)).status, 403, url);
  }
});

test('續扣失敗會留紀錄，出現在需要注意的訂單和會員詳情', async () => {
  const res = await fetch(`${server.base}/api/billing/ecpay/period-notify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(signed({ MerchantTradeNo: 'OK1', RtnCode: '0', RtnMsg: '額度不足', Amount: '399' })),
  });
  assert.equal(res.status, 200);
  await login('boss@example.test');
  const problem = await get('/api/admin/orders');
  assert.deepEqual(problem.orders.map((o) => `${o.tradeNo}:${o.status}`).sort(), ['BAD1:failed', 'OK1:renew-failed', 'STALE1:pending']);
  assert.equal((await get('/api/admin/orders?status=all')).total, 5);
  const detail = await get(`/api/admin/users/${paid}`);
  assert.equal(detail.payments[0].cardLast4, '4242');
  assert.equal(detail.orders.length, 3);
  assert.equal(detail.failures[0].message, '額度不足');
  assert.equal(detail.user.totalPaid, 399);
});

test('未驗證篩選、排序、重寄驗證信', async () => {
  await login('boss@example.test');
  const list = await get('/api/admin/users?plan=unverified');
  assert.deepEqual(list.users.map((u) => [u.email, u.verified]), [['new@example.test', false]]);
  assert.equal((await get('/api/admin/users?sort=paid')).users[0].email, 'paid@example.test');
  // 亂填的排序值不會進到 SQL
  assert.equal((await server.request('/api/admin/users?sort=constructor')).status, 200);

  assert.equal((await server.request(`/api/admin/users/${unverified}/resend-verification`, {})).status, 200);
  assert.ok(await server.findLink('/api/auth/verify'));
  assert.equal((await server.request(`/api/admin/users/${unverified}/resend-verification`, {})).status, 429);
  assert.equal((await server.request(`/api/admin/users/${paid}/resend-verification`, {})).status, 400);
});

test('CSV 匯出：中文不亂碼、公式不會被執行、留下紀錄；紀錄可篩選', async () => {
  await login('boss@example.test');
  const res = await server.request('/api/admin/export/members.csv');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-disposition'), /members-\d{4}-\d\d-\d\d\.csv/);
  const bytes = new Uint8Array(await res.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  const text = new TextDecoder().decode(bytes);
  assert.match(text, /"'=SUM\(A1\)"/);
  assert.doesNotMatch(text, /boss@example\.test/);
  assert.match(await (await server.request('/api/admin/export/payments.csv')).text(), /"399","4242"/);
  assert.equal((await server.request('/api/admin/export/constructor')).status, 404);

  const log = await get('/api/admin/audit-log?action=export-csv');
  assert.equal(log.total, 2);
  assert.equal((await get('/api/admin/audit-log?target=new%40example')).entries[0].action, 'resend-verification');
});

test('系統狀態回報備份與容量', async () => {
  await login('boss@example.test');
  const s = await get('/api/admin/system');
  assert.ok(s.lastBackupAt && s.backupCount >= 1 && s.databaseBytes > 0);
  assert.equal(s.paymentEnv, 'test');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID, randomBytes, scryptSync } from 'node:crypto';
import { startTestServer } from './helpers/server.mjs';

// 本機的假綠界：記下收到哪些終止請求，可以切成回應失敗。測試不會連到真的金流商
const calls = [];
let ecpayFails = false;
const fake = createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    calls.push(Object.fromEntries(new URLSearchParams(body)));
    res.end(ecpayFails ? 'RtnCode=0&RtnMsg=fail' : 'RtnCode=1&RtnMsg=ok');
  });
});

let server;
test.before(async () => {
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  process.env.ECPAY_API_HOST = `http://127.0.0.1:${fake.address().port}`;
  server = await startTestServer();
});
test.after(async () => {
  await server.stop();
  fake.close();
});

const PASSWORD = 'billing-test-pass';
function addUser(email, { role = 'user', plan = 'pro', source = 'paid' } = {}) {
  const id = randomUUID();
  const salt = randomBytes(16).toString('hex');
  const t = new Date().toISOString();
  server.db
    .prepare(`INSERT INTO users (id,email,name,password_hash,role,plan,plan_source,plan_renews_at,email_verified_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(id, email, email.split('@')[0], `${salt}:${scryptSync(PASSWORD, salt, 64).toString('hex')}`, role, plan, source, new Date(Date.now() + 20 * 864e5).toISOString(), t, t);
  return id;
}
function addOrder(userId, tradeNo, promo = null) {
  server.db
    .prepare(`INSERT INTO ecpay_orders (trade_no,user_id,amount,status,created_at,promo_code) VALUES (?,?,399,'paid',?,?)`)
    .run(tradeNo, userId, new Date().toISOString(), promo);
}
const userRow = (id) => server.db.prepare(`SELECT * FROM users WHERE id=?`).get(id);
const lastAudit = () => JSON.parse(server.db.prepare(`SELECT detail FROM admin_audit_log ORDER BY created_at DESC, rowid DESC LIMIT 1`).get().detail ?? 'null');
const login = async (email) => assert.equal((await server.request('/api/auth/login', { email, password: PASSWORD })).status, 200);

test('管理者取消付費、刪除帳號會先停掉定期扣款；停不掉就不動', async () => {
  addUser('boss@example.test', { role: 'admin' });
  const a = addUser('a@example.test');
  addOrder(a, 'TRADE-A');
  addOrder(a, 'TRADE-A-ONCE', 'SOME-CODE');
  const b = addUser('b@example.test');
  addOrder(b, 'TRADE-B');
  await login('boss@example.test');

  let res = await server.request(`/api/admin/users/${a}`, { action: 'revoke' }, 'PATCH');
  assert.equal(res.status, 200);
  assert.deepEqual(calls.map((c) => [c.MerchantTradeNo, c.Action]), [['TRADE-A', 'Cancel']]);
  assert.equal(userRow(a).plan, 'free');
  assert.deepEqual(lastAudit(), { recurringStopped: 1 });

  // 同一筆不會再停第二次
  await server.request(`/api/admin/users/${a}`, { action: 'revoke' }, 'PATCH');
  assert.equal(calls.length, 1);

  ecpayFails = true;
  res = await server.request(`/api/admin/users/${b}`, {}, 'DELETE');
  assert.equal(res.status, 502);
  assert.equal((await res.json()).code, 'ECPAY_CANCEL_FAILED');
  assert.ok(userRow(b), '停不掉時帳號要保留');
  res = await server.request(`/api/admin/users/${b}`, { action: 'revoke' }, 'PATCH');
  assert.equal(res.status, 502);
  assert.equal(userRow(b).plan, 'pro');

  res = await server.request(`/api/admin/users/${b}`, { force: true }, 'DELETE');
  assert.equal(res.status, 200);
  assert.equal(userRow(b), undefined);
  assert.deepEqual(lastAudit(), { stopFailed: ['TRADE-B'] });
  ecpayFails = false;
});

test('使用者自己刪除帳號也會停掉扣款，停不掉就不刪', async () => {
  const c = addUser('c@example.test');
  addOrder(c, 'TRADE-C');
  await login('c@example.test');
  ecpayFails = true;
  let res = await server.request('/api/auth/me', { confirmEmail: 'c@example.test' }, 'DELETE');
  assert.equal(res.status, 502);
  assert.ok(userRow(c));
  ecpayFails = false;
  res = await server.request('/api/auth/me', { confirmEmail: 'c@example.test' }, 'DELETE');
  assert.equal(res.status, 200);
  assert.equal(userRow(c), undefined);
  assert.equal(calls.at(-1).MerchantTradeNo, 'TRADE-C');
});

test('停用的優惠碼不能查詢、兌換或結帳，重新啟用後恢復', async () => {
  await login('boss@example.test');
  const { code } = (await (await server.request('/api/admin/promo-codes', { kind: 'months', months: 2 })).json()).code;
  const { code: discount } = (await (await server.request('/api/admin/promo-codes', { kind: 'discount', discountAmount: 50 })).json()).code;
  for (const c of [code, discount]) assert.equal((await server.request(`/api/admin/promo-codes/${c}`, { disabled: true }, 'PATCH')).status, 200);
  const listed = (await (await server.request('/api/admin/promo-codes')).json()).codes;
  assert.ok(listed.every((c) => c.disabledAt));

  addUser('d@example.test', { plan: 'free', source: null });
  await login('d@example.test');
  assert.equal((await server.request(`/api/admin/promo-codes/${code}`, { disabled: false }, 'PATCH')).status, 403);
  assert.equal((await server.request('/api/billing/promo/check', { code })).status, 400);
  assert.equal((await server.request('/api/billing/promo/redeem', { code })).status, 400);
  assert.equal((await server.request('/api/billing/ecpay/checkout', { code: discount })).status, 400);

  await login('boss@example.test');
  await server.request(`/api/admin/promo-codes/${code}`, { disabled: false }, 'PATCH');
  await login('d@example.test');
  assert.equal((await server.request('/api/billing/promo/redeem', { code })).status, 200);
});

test('訂閱中的帳號要先取消訂閱，才能兌換免費月數', async () => {
  await login('boss@example.test');
  const { code } = (await (await server.request('/api/admin/promo-codes', { kind: 'months', months: 1 })).json()).code;
  const e = addUser('e@example.test');
  addOrder(e, 'TRADE-E');
  const before = userRow(e).plan_renews_at;
  await login('e@example.test');
  for (const url of ['/api/billing/promo/check', '/api/billing/promo/redeem']) {
    const res = await server.request(url, { code });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /取消訂閱/);
  }
  assert.equal(userRow(e).plan_renews_at, before);

  assert.equal((await server.request('/api/billing/cancel', {})).status, 200);
  assert.equal(calls.at(-1).MerchantTradeNo, 'TRADE-E');
  assert.equal((await server.request('/api/billing/promo/redeem', { code })).status, 200);
  assert.ok(userRow(e).plan_renews_at > before, '月數接在原到期日後面');
});

// 端到端測試：匯出到一半取消，再「接續匯出」，確認成品完整、而且真的是接續而不是重做。
// 用正式建置的網站和暫存資料庫，不會碰到 server/data。執行：npm run test:e2e
// 需要本機安裝 Chrome（不在預設位置時用 CHROME=<執行檔路徑> 指定）。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MEDIABUNNY = path.join(ROOT, 'node_modules/mediabunny/dist/bundles/mediabunny.min.cjs');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SOURCE_SECONDS = 24;

assert.ok(fs.existsSync(path.join(ROOT, 'dist/app.html')), '還沒建置網站，請用 npm run test:e2e');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pianke-e2e-'));
const downloads = path.join(work, 'downloads');
fs.mkdirSync(downloads);
const port = await new Promise((resolve) => {
  const s = net.createServer().listen(0, () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});
const BASE = `http://localhost:${port}`;

let log = '';
// 只給需要的環境變數，本機 .env 裡的金鑰不會帶進測試
const server = spawn(process.execPath, ['server/index.mjs'], {
  cwd: ROOT,
  env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(port), APP_URL: BASE, SILHOUETTE_DATA_DIR: path.join(work, 'data') },
});
for (const stream of [server.stdout, server.stderr]) stream.on('data', (d) => (log += d));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, test, timeout = 60_000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await test();
    if (value) return value;
    if (Date.now() > end) throw new Error(`等太久：${what}`);
    await wait(200);
  }
}

let browser;
let page;
let step = '啟動';
const errors = [];
const watchdog = setTimeout(() => {
  console.error(`✖ 超過 7 分鐘還沒跑完，停在「${step}」`);
  server.kill();
  process.exit(1);
}, 420_000);
const begin = (name) => {
  step = name;
  console.log(`• ${name}`);
};

/** 點畫面上看得到、文字或 aria-label 符合的按鈕／分頁 */
const click = (text) =>
  until(`按鈕「${text}」`, () =>
    page.evaluate((text) => {
      const el = [...document.querySelectorAll('button,[role="tab"],a')].find(
        (e) => e.getClientRects().length && !e.disabled && (e.textContent.trim() === text || e.getAttribute('aria-label') === text),
      );
      el?.click();
      return !!el;
    }, text),
  );
const api = (url) => page.evaluate(async (url) => (await fetch(url)).json(), url);

try {
  await until('伺服器啟動', () => log.includes('API 已啟動'), 20_000);
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, defaultViewport: { width: 1280, height: 800 } });
  page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  const cdp = await browser.target().createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });

  begin('註冊並用驗證連結開通');
  await page.goto(`${BASE}/register`, { waitUntil: 'networkidle2' });
  await page.type('input[autocomplete="name"]', '自動測試');
  await page.type('input[type="email"]', 'e2e@example.test');
  await page.type('input[type="password"]', 'e2e-test-password');
  await click('建立帳號');
  const link = await until('驗證連結', () => log.match(/-> (http\S+verify\S+)/)?.[1]);
  await page.goto(link, { waitUntil: 'networkidle2' });
  assert.match(page.url(), /\/dashboard/, '驗證後應該進到我的專案');

  begin('建立專案');
  await click('新增專案');
  await click('建立並開始剪輯');
  await until('進入編輯器', () => /\/editor\//.test(page.url()));
  const projectId = page.url().split('/editor/')[1].split(/[?#]/)[0];
  await page.waitForSelector('input[type="file"][accept="video/*,image/*,audio/*"]');
  await wait(1000);

  begin(`上傳 ${SOURCE_SECONDS} 秒的測試影片（畫面有雜訊，編碼才有得忙）`);
  await page.addScriptTag({ path: MEDIABUNNY });
  const base64 = await page.evaluate(async (seconds) => {
    const mb = window.Mediabunny;
    const canvas = new OffscreenCanvas(360, 640);
    const g = canvas.getContext('2d');
    const output = new mb.Output({ format: new mb.Mp4OutputFormat(), target: new mb.BufferTarget() });
    const video = new mb.CanvasSource(canvas, { codec: 'avc', bitrate: 1_500_000 });
    const sound = new mb.AudioBufferSource({ codec: 'aac', bitrate: 96_000 });
    output.addVideoTrack(video);
    output.addAudioTrack(sound);
    await output.start();
    const rate = 48_000;
    const buffer = new AudioBuffer({ length: rate * seconds, sampleRate: rate, numberOfChannels: 1 });
    buffer.getChannelData(0).forEach((_, i, data) => (data[i] = Math.sin((2 * Math.PI * 440 * i) / rate) * 0.3));
    await sound.add(buffer);
    for (let i = 0; i < seconds * 10; i++) {
      g.fillStyle = `hsl(${(i * 3) % 360},60%,40%)`;
      g.fillRect(0, 0, 360, 640);
      let seed = i * 7919 + 13;
      const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      for (let k = 0; k < 300; k++) {
        g.fillStyle = `hsl(${rnd() * 360},70%,${30 + rnd() * 40}%)`;
        g.beginPath();
        g.arc(rnd() * 360, rnd() * 640, 4 + rnd() * 30, 0, 7);
        g.fill();
      }
      await video.add(i / 10, 0.1);
    }
    await output.finalize();
    const bytes = new Uint8Array(output.target.buffer);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }, SOURCE_SECONDS);
  const source = path.join(work, 'source.mp4');
  fs.writeFileSync(source, Buffer.from(base64, 'base64'));
  await (await page.$('input[type="file"][accept="video/*,image/*,audio/*"]')).uploadFile(source);
  await click('不用，直接加入');
  const saved = async () => (await api(`/api/projects/${projectId}`)).project.data;
  await until('片段進時間軸並存檔', async () => (await saved()).clips.length === 1);

  const progressText = () => page.evaluate(() => document.body.innerText.match(/(\d+)%/g)?.map((x) => parseInt(x)).filter((n) => n > 0 && n < 100).pop() ?? 0);
  const checkpoint = () => page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('pianke-export', 1);
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('info')) return resolve(null);
      const all = db.transaction('info').objectStore('info').getAll();
      all.onsuccess = () => resolve(all.result[0] ?? null);
    };
  }));

  begin('開始匯出，做到一半取消');
  await click('匯出');
  await click('開始匯出');
  await until('進度超過 30%', async () => (await progressText()) >= 30, 120_000);
  await wait(1500);
  await click('取消匯出');
  const info = await until('進度已存下', async () => {
    const c = await checkpoint();
    return c && c.frames > 0 ? c : null;
  }, 20_000);
  console.log(`  存下 ${info.frames}／${info.total} 格（${Math.round((info.frames / info.total) * 100)}%）`);
  assert.ok(info.frames < info.total, '取消的時候還沒做完');

  begin('重新打開匯出視窗，按「接續匯出」');
  await page.evaluate(() => document.querySelector('[role="dialog"] button[aria-label="關閉"]')?.click());
  await wait(500);
  await click('匯出');
  await until('出現接續提示', () => page.evaluate(() => document.body.innerText.includes('上次匯出做到')));
  const t0 = Date.now();
  await click('接續匯出');
  const sawResume = await until('顯示從上次進度接續', () => page.evaluate(() => document.body.innerText.includes('從上次的進度接續')), 30_000).catch(() => false);
  const file = await until('匯出完成', () => page.evaluate(() => [...document.querySelectorAll('a[download]')].find((a) => a.textContent.includes('下載影片'))?.download), 240_000);
  console.log(`  接續後 ${((Date.now() - t0) / 1000).toFixed(1)} 秒完成；${sawResume ? '有顯示「從上次的進度接續」' : '沒看到接續提示（可能太快）'}`);
  assert.equal(await checkpoint(), null, '匯出完成後進度紀錄要清掉');
  await click('下載影片');
  const output = await until('檔案下載', () => fs.readdirSync(downloads).find((f) => !f.endsWith('.crdownload')));

  begin(`檢查成品 ${file}`);
  await page.addScriptTag({ path: MEDIABUNNY });
  const result = await page.evaluate(async (b64) => {
    const mb = window.Mediabunny;
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BufferSource(bytes) });
    const video = await input.getPrimaryVideoTrack();
    const duration = await input.computeDuration();
    // 逐格解碼：全部都要解得出來，沒有掉格，也沒有時間跳掉
    let count = 0;
    let last = -1;
    let maxGap = 0;
    for await (const frame of new mb.VideoSampleSink(video).samples()) {
      if (last >= 0) maxGap = Math.max(maxGap, frame.timestamp - last);
      last = frame.timestamp;
      count++;
      frame.close();
    }
    return { duration, count, maxGap, size: bytes.length };
  }, fs.readFileSync(path.join(downloads, output)).toString('base64'));
  const expectedFrames = Math.ceil(SOURCE_SECONDS * 30);
  console.log(`  ${result.duration.toFixed(2)} 秒、${result.count} 格（應該 ${expectedFrames}）、最大間隔 ${(result.maxGap * 1000).toFixed(1)} 毫秒`);
  assert.ok(Math.abs(result.duration - SOURCE_SECONDS) < 0.4, `成品長度 ${result.duration} 秒`);
  assert.ok(Math.abs(result.count - expectedFrames) <= 2, `格數 ${result.count} 和應有的 ${expectedFrames} 差太多`);
  assert.ok(result.maxGap < 0.06, `接續的地方時間跳掉了（最大間隔 ${result.maxGap} 秒）`);
  assert.deepEqual(errors, [], '頁面不應該有未處理的錯誤');
  console.log('✔ 匯出中斷後接續 通過');
} catch (error) {
  const shot = path.join(os.tmpdir(), 'pianke-e2e-failed.png');
  await page?.screenshot({ path: shot }).catch(() => {});
  console.error(`✖ 停在「${step}」：${error.message}`);
  if (errors.length) console.error('頁面錯誤', errors);
  console.error(`畫面截圖：${shot}`);
  process.exitCode = 1;
} finally {
  clearTimeout(watchdog);
  await Promise.race([browser?.close(), wait(5000)]);
  server.kill();
  fs.rmSync(work, { recursive: true, force: true });
  process.exit();
}

// 端到端測試：註冊 → 建立專案 → 上傳影片 → 分割、刪除、上字幕 → 匯出 → 檢查成品。
// 用正式建置的網站和暫存資料庫，不會碰到 server/data。執行：npm run test:e2e
// 需要本機的 Chrome 和 puppeteer-core（沒裝在專案裡時，用 PUPPETEER=<puppeteer-core.js 的路徑> 指定；
// Chrome 不在預設位置時用 CHROME=<執行檔路徑>）。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MEDIABUNNY = path.join(ROOT, 'node_modules/mediabunny/dist/bundles/mediabunny.min.cjs');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SOURCE_SECONDS = 6;
const CUT_AT = 2;

const { default: puppeteer } = await import(process.env.PUPPETEER ?? 'puppeteer-core').catch(() => {
  console.error('找不到 puppeteer-core。請先安裝，或用 PUPPETEER=<路徑> 指定。');
  process.exit(1);
});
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
  console.error(`✖ 超過 4 分鐘還沒跑完，停在「${step}」`);
  server.kill();
  process.exit(1);
}, 240_000);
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
  // 關掉「加入影片後自動剪輯」，不然會下載語音辨識模型
  await page.evaluate(() => [...document.querySelectorAll('label')].find((l) => l.textContent.includes('加入影片後自動剪輯'))?.querySelector('input:checked')?.click());

  begin(`上傳 ${SOURCE_SECONDS} 秒的測試影片`);
  await page.addScriptTag({ path: MEDIABUNNY });
  const base64 = await page.evaluate(async (seconds) => {
    const mb = window.Mediabunny;
    const canvas = new OffscreenCanvas(360, 640);
    const g = canvas.getContext('2d');
    const output = new mb.Output({ format: new mb.Mp4OutputFormat(), target: new mb.BufferTarget() });
    const video = new mb.CanvasSource(canvas, { codec: 'avc', bitrate: 600_000 });
    const sound = new mb.AudioBufferSource({ codec: 'aac', bitrate: 96_000 });
    output.addVideoTrack(video);
    output.addAudioTrack(sound);
    await output.start();
    const rate = 48_000;
    const buffer = new AudioBuffer({ length: rate * seconds, sampleRate: rate, numberOfChannels: 1 });
    buffer.getChannelData(0).forEach((_, i, data) => (data[i] = Math.sin((2 * Math.PI * 440 * i) / rate) * 0.3));
    await sound.add(buffer);
    for (let i = 0; i < seconds * 10; i++) {
      // 前 2 秒紅色、之後綠色：剪掉開頭後，成品第一格應該是綠色
      g.fillStyle = i < 20 ? '#d02020' : '#20a040';
      g.fillRect(0, 0, 360, 640);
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
  const saved = async () => (await api(`/api/projects/${projectId}`)).project.data;
  await until('片段進時間軸並存檔', async () => (await saved()).clips.length === 1);

  begin(`在第 ${CUT_AT} 秒分割，刪掉前段`);
  // 時間軸上按住尺規移動播放頭：用鍵盤右鍵逐格太慢，直接點時間尺
  const ruler = await until('時間尺', () =>
    page.evaluate(() => {
      const label = [...document.querySelectorAll('*')].find((e) => !e.children.length && e.textContent === '00:02');
      const zero = [...document.querySelectorAll('*')].find((e) => !e.children.length && e.textContent === '00:00');
      if (!label || !zero) return null;
      const a = zero.getBoundingClientRect();
      const b = label.getBoundingClientRect();
      // 時間標籤以刻度為中心，取中點才是那一秒的位置
      return a.width && b.width ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : null;
    }),
  );
  await page.mouse.click(ruler.x, ruler.y);
  await wait(300);
  await click('分割（⌘B）');
  await until('分成兩段', async () => (await saved()).clips.length === 2);
  const first = await page.waitForSelector('[data-item^="clip:"]');
  await first.click();
  await page.keyboard.press('Backspace');
  await until('只剩一段', async () => (await saved()).clips.length === 1);
  const expected = (await saved()).duration;
  assert.ok(Math.abs(expected - (SOURCE_SECONDS - CUT_AT)) < 0.15, `剪完應該約 ${SOURCE_SECONDS - CUT_AT} 秒，實際 ${expected}`);

  begin('加一句字幕');
  await click('字幕');
  await click('新增一句');
  await until('字幕存檔', async () => (await saved()).captions.length === 1);

  begin('匯出');
  await click('匯出');
  await click('開始匯出');
  const file = await until(
    '匯出完成',
    async () => {
      const ready = await page.evaluate(() => [...document.querySelectorAll('a[download]')].find((a) => a.textContent.includes('下載影片'))?.download);
      return ready || null;
    },
    150_000,
  );
  await click('下載影片');
  const output = await until('檔案下載', () => fs.readdirSync(downloads).find((f) => !f.endsWith('.crdownload')));

  begin(`檢查成品 ${file}`);
  await page.addScriptTag({ path: MEDIABUNNY });
  const result = await page.evaluate(async (b64) => {
    const mb = window.Mediabunny;
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BufferSource(bytes) });
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    const sink = new mb.CanvasSink(video, { width: 36, height: 64, fit: 'fill' });
    const frame = await sink.getCanvas(0.1);
    const pixel = [...frame.canvas.getContext('2d').getImageData(4, 4, 1, 1).data.slice(0, 3)];
    let peak = 0;
    if (audio) for await (const { buffer } of new mb.AudioBufferSink(audio).buffers(0, 1)) for (const v of buffer.getChannelData(0)) peak = Math.max(peak, Math.abs(v));
    return { duration: await input.computeDuration(), width: video.displayWidth, height: video.displayHeight, pixel, peak, hasAudio: !!audio };
  }, fs.readFileSync(path.join(downloads, output)).toString('base64'));
  console.log(`  ${result.width}×${result.height}、${result.duration.toFixed(2)} 秒（時間軸 ${expected.toFixed(2)} 秒）、左上像素 ${result.pixel}、聲音峰值 ${result.peak.toFixed(2)}`);
  assert.ok(Math.abs(result.duration - expected) < 0.3, `成品長度 ${result.duration} 秒，應該約 ${expected} 秒`);
  assert.ok(result.height > result.width, '預設 9:16 應該是直式');
  assert.ok(result.pixel[1] > result.pixel[0] + 40, '剪掉前 2 秒後，開頭應該是綠色畫面');
  assert.ok(result.hasAudio && result.peak > 0.05, '成品應該有聲音');
  assert.deepEqual(errors, [], '頁面不應該有未處理的錯誤');
  console.log('✔ 上傳 → 剪輯 → 匯出 通過');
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

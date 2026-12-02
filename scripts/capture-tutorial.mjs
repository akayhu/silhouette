/**
 * 產生使用教學的圖片和影片：自動操作編輯器，每個功能存一張「工具位置」圖和一段操作影片到 public/tutorial/。
 * 清單在 src/lib/tutorialSteps.json。介面改版後重跑一次即可更新。
 *
 * 需要：開發伺服器在跑（npm run dev）、本機 Chrome、puppeteer-core，和一個測試用的專業版帳號。
 *   PUPPETEER=/path/to/puppeteer-core.js TUTORIAL_EMAIL=… TUTORIAL_PASSWORD=… node scripts/capture-tutorial.mjs [功能id…]
 * 示範畫面是程式畫的插圖和內建配樂，不含任何使用者素材。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const { default: puppeteer } = await import(process.env.PUPPETEER ?? 'puppeteer-core');
const BASE = process.env.TUTORIAL_BASE ?? 'http://localhost:5173';
const OUT = path.join(root, 'public/tutorial');
const { items } = JSON.parse(fs.readFileSync(path.join(root, 'src/lib/tutorialSteps.json'), 'utf8'));
const only = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SIZE = { width: 1280, height: 900 };
// H.264 的寬高要是偶數
const VIDEO = { width: 960, height: 676, fps: 10 };
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutorial-'));

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  defaultViewport: SIZE,
  protocolTimeout: 600_000,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});

const page = await browser.newPage();
// 時間軸拉高，字幕到音訊每一軌都拍得到
await page.evaluateOnNewDocument(() => localStorage.setItem('pianke:editor-layout', JSON.stringify({ tools: 360, preview: 400, timeline: 410 })));
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const encoder = await browser.newPage();

async function login() {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.waitForSelector('input[type="email"]');
  await page.type('input[type="email"]', process.env.TUTORIAL_EMAIL);
  await page.type('input[type="password"]', process.env.TUTORIAL_PASSWORD);
  await page.keyboard.press('Enter');
  await wait(2500);
  await encoder.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
}

/** 畫兩支示範影片：插圖場景（配內建音樂）和綠幕 */
async function makeDemoMedia() {
  await encoder.bringToFront();
  const make = (green) =>
    encoder.evaluate(async (green) => {
      const mb = await import('/@id/mediabunny');
      const W = 540, H = 960, seconds = green ? 5 : 10;
      const canvas = new OffscreenCanvas(W, H);
      const g = canvas.getContext('2d');
      const output = new mb.Output({ format: new mb.Mp4OutputFormat(), target: new mb.BufferTarget() });
      const video = new mb.CanvasSource(canvas, { codec: 'avc', bitrate: 1_200_000 });
      output.addVideoTrack(video);
      const audio = new mb.AudioBufferSource({ codec: 'aac', bitrate: 96_000 });
      output.addAudioTrack(audio);
      await output.start();
      const music = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await (await fetch('/music/afternoon-coffee.m4a')).arrayBuffer());
      const part = new AudioBuffer({ length: 48000 * seconds, numberOfChannels: 2, sampleRate: 48000 });
      for (let c = 0; c < 2; c++) part.getChannelData(c).set(music.getChannelData(c).subarray(0, part.length));
      await audio.add(part);
      const circle = (x, y, r, color) => ((g.fillStyle = color), g.beginPath(), g.arc(x, y, r, 0, Math.PI * 2), g.fill());
      for (let f = 0; f < seconds * 15; f++) {
        const t = f / 15;
        if (green) {
          g.fillStyle = '#00ff00';
          g.fillRect(0, 0, W, H);
          circle(W / 2, 340 + Math.sin(t * 3) * 20, 110, '#f4b183');
          g.fillStyle = '#2f5fd0';
          g.beginPath();
          g.roundRect(W / 2 - 170, 470, 340, 420, 90);
          g.fill();
        } else {
          const scene = t < 3.4 ? 0 : t < 6.7 ? 1 : 2;
          const sky = [['#ffb36b', '#ffe3b0'], ['#6ec6ff', '#d9f1ff'], ['#8e7bef', '#f3c4e8']][scene];
          const bg = g.createLinearGradient(0, 0, 0, H);
          bg.addColorStop(0, sky[0]);
          bg.addColorStop(1, sky[1]);
          g.fillStyle = bg;
          g.fillRect(0, 0, W, H);
          circle(110 + t * 30, 180, 62, '#fff6c9');
          g.fillStyle = ['#c9643b', '#3f9d6b', '#5b4bb0'][scene];
          g.beginPath();
          g.moveTo(0, 700);
          g.quadraticCurveTo(150 + t * 8, 520, 320, 680);
          g.quadraticCurveTo(440, 560, W, 660);
          g.lineTo(W, H);
          g.lineTo(0, H);
          g.fill();
          for (let i = 0; i < 3; i++) circle(110 + i * 160, 800 + Math.sin(t * 4 + i) * 14, 46, ['#fff', '#ffe14a', '#ff7a59'][i]);
          g.fillStyle = '#16171b';
          g.font = '900 54px sans-serif';
          g.textAlign = 'center';
          g.fillText(['示範影片・清晨', '示範影片・午後', '示範影片・黃昏'][scene], W / 2, 400);
        }
        await video.add(t, 1 / 15);
      }
      await output.finalize();
      const out = new Uint8Array(output.target.buffer);
      let s = '';
      for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode(...out.subarray(i, i + 0x8000));
      return btoa(s);
    }, green);
  const demo = path.join(tmp, '示範影片.mp4');
  const green = path.join(tmp, '綠幕示範.mp4');
  fs.writeFileSync(demo, Buffer.from(await make(false), 'base64'));
  fs.writeFileSync(green, Buffer.from(await make(true), 'base64'));
  const voice = path.join(tmp, '我的口白.m4a');
  fs.copyFileSync(path.join(root, 'server/music/autumn-walk.m4a'), voice);
  return { demo, green, voice };
}

/** 在頁面裡找按鈕等目標（看得到的） */
const FIND = `window.__find = (kind, text) => {
  const seen = (e) => e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const all = (q) => [...document.querySelectorAll(q)].filter(seen);
  const name = (e) => (e.getAttribute('aria-label') || e.getAttribute('title') || '').trim();
  const body = (e) => e.textContent.replace(/\\s+/g, ' ').trim();
  const best = (list, f) => list.find((e) => f(e) === text) || list.find((e) => f(e).startsWith(text)) || list.find((e) => f(e).includes(text));
  if (kind === 'tab') return all('[role="tab"]').find((e) => body(e) === text);
  if (kind === 'itab') return all('[aria-label="片段屬性"] [role="tab"]').find((e) => body(e) === text);
  if (kind === 'label') return best(all('button'), name);
  if (kind === 'menu') return best(all('[role="menuitem"]'), body);
  if (kind === 'check') return all('label').find((e) => body(e).includes(text) && e.querySelector('input[type="checkbox"]'));
  if (kind === 'select') return all('select').find((e) => e.getAttribute('aria-label') === text);
  if (kind === 'slider') return all('input[type="range"]').find((e) => e.getAttribute('aria-label') === text || e.closest('label')?.textContent.startsWith(text));
  if (kind === 'input') return all('input,textarea').find((e) => e.getAttribute('aria-label') === text);
  const buttons = all('button,[role="button"],label');
  return buttons.find((e) => body(e) === text) || buttons.find((e) => name(e) === text) || best(buttons, body) || best(buttons, name)
    || all('p,div,span,h3,li').filter((e) => body(e).includes(text)).sort((a, b) => body(a).length - body(b).length)[0];
};`;

async function box(kind, text) {
  await page.evaluate(FIND);
  const handle = await page.waitForFunction((k, t) => window.__find(k, t), { timeout: 15_000 }, kind, text).catch(() => null);
  if (!handle) throw new Error(`找不到 ${kind}「${text}」`);
  await handle.evaluate((e) => e.scrollIntoView({ block: 'center', inline: 'center' }));
  await wait(150);
  const b = await handle.asElement().boundingBox();
  return { handle, x: b.x + b.width / 2, y: b.y + b.height / 2, rect: b };
}

const cursor = async (x, y, click = false) => {
  await page.evaluate(
    (x, y, click) => {
      let c = document.getElementById('__cursor');
      if (!c) {
        c = document.createElement('div');
        c.id = '__cursor';
        c.style.cssText = 'position:fixed;left:640px;top:400px;width:22px;height:22px;margin:-4px 0 0 -4px;z-index:100000;pointer-events:none;transition:left .45s ease,top .45s ease';
        c.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M4 2l16 9-7 2-3 7z" fill="#fff" stroke="#111" stroke-width="1.6"/></svg>';
        document.body.appendChild(c);
      }
      c.style.left = x + 'px';
      c.style.top = y + 'px';
      if (click) {
        const r = document.createElement('div');
        r.style.cssText = `position:fixed;left:${x - 22}px;top:${y - 22}px;width:44px;height:44px;border-radius:50%;border:4px solid #ff5a3c;z-index:99999;pointer-events:none;transition:transform .5s,opacity .5s`;
        document.body.appendChild(r);
        requestAnimationFrame(() => requestAnimationFrame(() => ((r.style.transform = 'scale(1.8)'), (r.style.opacity = '0'))));
        setTimeout(() => r.remove(), 700);
      }
    },
    x,
    y,
    click,
  );
};

const pressAt = async (target, options) => {
  await cursor(target.x, target.y);
  await wait(550);
  await cursor(target.x, target.y, true);
  await page.mouse.click(target.x, target.y, options);
  await wait(500);
};

const setValue = (handle, value, event) =>
  handle.evaluate(
    (el, value, event) => {
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, String(value));
      el.dispatchEvent(new Event(event, { bubbles: true }));
    },
    value,
    event,
  );

const store = (fn, ...args) => page.evaluate(`(async (args) => { const { useEditor } = await import('/src/editor/store.ts'); const s = useEditor.getState(); return (${fn})(s, ...args); })(${JSON.stringify(args)})`);

const showAudio = async () => {
  await page.evaluate(() => document.querySelector('[data-item^="audio:"]')?.scrollIntoView({ block: 'end', inline: 'nearest' }));
  await wait(300);
};

/** 每個功能開始前的專案狀態 */
async function prepare(setup, base) {
  const data = await page.evaluate(
    async (setup, base) => {
      const { newCaption } = await import('/src/lib/timeline.ts');
      const clip = (id, mediaId, from, to) => ({ id, mediaId, in: from, out: to, speed: 1, volume: 1 });
      const d = { aspect: '9:16', media: base.media, clips: [clip('c1', base.demo, 0, 10)], audio: [], captions: [], stickers: [], overlays: [], markers: [], duration: 10 };
      // 素材清單保留（網址才會是這一頁的），只清空時間軸
      if (setup === 'empty') return { ...d, clips: [], duration: 0 };
      if (setup === 'twoClips') d.clips = [clip('c1', base.demo, 0, 4), clip('c2', base.demo, 5, 9)];
      if (setup === 'greenSelected') d.clips = [clip('c1', base.green, 0, 5)];
      if (setup === 'overlaySelected') d.overlays = [{ id: 'o1', mediaId: base.demo, start: 0, in: 0, out: 6, speed: 1, volume: 0, lane: 0, opacity: 1 }];
      if (setup === 'keyframed') d.clips = [{ ...clip('c1', base.demo, 0, 10), keyframes: [{ t: 0, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, { t: 5, x: 0, y: 0, scale: 1.4, rotation: 0, opacity: 1 }] }];
      if (setup === 'captions' || setup === 'captionSelected') {
        d.captions = [['歡迎來到示範 Demo', 0.2, 3], ['這句要剪掉', 3.2, 6], ['記得按讚追蹤', 6.4, 9.5]].map(([text, a, b], i) => ({ ...newCaption(a, b, text), id: 'cap' + i }));
      }
      if (setup === 'music' || setup === 'musicSelected') d.audio = [{ id: 'm1', mediaId: base.music, start: 0, in: 0, out: 10, volume: 0.5 }];
      if (setup === 'voiceSelected') d.audio = [{ id: 'v1', mediaId: base.voice, start: 0, in: 0, out: 8, volume: 1 }];
      return d;
    },
    setup,
    base,
  );
  // 素材網址每次重新整理都不一樣：沿用目前這一頁的，舊網址會讓分析類功能讀不到檔案
  await store('(s, data) => { const fresh = new Map(s.data.media.map((m) => [m.id, m.url])); s.commit(() => ({ ...data, media: data.media.map((m) => ({ ...m, url: fresh.get(m.id) ?? m.url })) })); s.select(null); }', data);
  await wait(700);
  const pick = { selected: ['clip', 'c1'], greenSelected: ['clip', 'c1'], keyframed: ['clip', 'c1'], overlaySelected: ['overlay', 'o1'], captionSelected: ['caption', 'cap0'], musicSelected: ['audio', 'm1'], voiceSelected: ['audio', 'v1'] }[setup];
  if (pick) await store('(s, type, id) => s.select({ type, id })', ...pick);
  await wait(700);
  // 音訊軌在時間軸最下面，捲到看得到
  if (data.audio.length || ['music', 'detach', 'clean'].includes(setup)) await showAudio();
}

async function run(step, base) {
  const [kind, a, b] = step;
  switch (kind) {
    case 'tab':
    case 'itab':
    case 'click':
    case 'label':
    case 'menu':
      return pressAt(await box(kind, a));
    case 'sub':
      return pressAt(await box('click', a));
    case 'point': {
      const t = await box('click', a);
      await cursor(t.x, t.y);
      return wait(1200);
    }
    case 'check':
      return pressAt(await box('check', a));
    case 'select': {
      const t = await box('select', a);
      await cursor(t.x, t.y, true);
      await wait(600);
      await setValue(t.handle, b, 'change');
      return wait(700);
    }
    case 'slider': {
      const t = await box('slider', a);
      await cursor(t.x, t.y, true);
      await wait(600);
      const from = Number(await t.handle.evaluate((e) => e.value));
      for (let i = 1; i <= 6; i++) {
        await setValue(t.handle, Math.round(from + ((b - from) * i) / 6), 'input');
        await wait(110);
      }
      return wait(500);
    }
    case 'seek':
      await page.keyboard.press('Home');
      if (a >= 1) for (let i = 0; i < Math.floor(a); i++) await page.keyboard.press('l');
      return wait(700);
    case 'play':
      await page.keyboard.press('Space');
      await wait(a * 1000);
      return page.keyboard.press('Space');
    case 'wait':
      return wait(a * 1000);
    case 'deselect':
      await store('(s) => s.select(null)');
      return wait(500);
    case 'right': {
      const el = await page.waitForSelector('[data-item^="clip:"]');
      const r = await el.boundingBox();
      return pressAt({ x: r.x + 90, y: r.y + r.height / 2 }, { button: 'right' });
    }
    case 'load':
      await store('(s, base) => s.commit((d) => ({ ...d, clips: [{ id: "c1", mediaId: base.demo, in: 0, out: 10, speed: 1, volume: 1 }], duration: 10 }))', base);
      return wait(800);
    case 'junction':
      await pressAt(await box('label', '加入轉場'));
      return wait(500);
    case 'sticker': {
      const el = (await page.$$('button img'))[1];
      const r = await el.boundingBox();
      return pressAt({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
    }
    case 'add': {
      const t = await page.evaluateHandle(() => [...document.querySelectorAll('button')].find((e) => (e.getAttribute('aria-label') ?? '').endsWith('加到音訊軌') && e.getClientRects().length));
      const r = await t.asElement().boundingBox();
      return pressAt({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
    }
    case 'font': {
      const input = await page.waitForSelector('input[aria-label="匯入字型檔"]');
      await input.uploadFile('/System/Library/Fonts/Supplemental/Georgia.ttf');
      return wait(1200);
    }
    case 'until':
      return page.waitForFunction((t) => [...document.querySelectorAll('button')].some((e) => e.textContent.trim() === t), { timeout: 120_000 }, a);
    case 'dragFade': {
      const dots = await page.$$('[data-testid="fade-fadeIn"]');
      const dot = dots[dots.length - 1];
      await dot.evaluate((e) => e.scrollIntoView({ block: 'center', inline: 'nearest' }));
      await wait(300);
      const r = await dot.boundingBox();
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      await cursor(x, y);
      await wait(600);
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let i = 1; i <= 12; i++) {
        await cursor(x + i * 12, y);
        await page.mouse.move(x + i * 12, y);
        await wait(80);
      }
      return page.mouse.up();
    }
    case 'prompt': {
      const t = await box('input', '提詞稿');
      await pressAt(t);
      return page.keyboard.type('大家好，今天示範配音功能。', { delay: 40 });
    }
    case 'type': {
      const t = await box('input', a);
      await pressAt(t);
      return page.keyboard.type(b, { delay: 90 });
    }
    default:
      throw new Error('未知步驟 ' + kind);
  }
}

/** 位置圖：框出要按的地方並標號 */
async function highlight(rects) {
  await page.evaluate((rects) => {
    rects.forEach((r, i) => {
      const d = document.createElement('div');
      d.className = '__mark';
      d.style.cssText = `position:fixed;left:${r.x - 5}px;top:${r.y - 5}px;width:${r.width + 10}px;height:${r.height + 10}px;border:3px solid #ff3b30;border-radius:10px;box-shadow:0 0 0 3px #fff;z-index:99998;pointer-events:none`;
      const n = document.createElement('div');
      n.textContent = String(i + 1);
      n.style.cssText = 'position:absolute;left:-14px;top:-14px;width:28px;height:28px;border-radius:50%;background:#ff3b30;color:#fff;font:800 16px/28px sans-serif;text-align:center;box-shadow:0 0 0 3px #fff';
      // 很小的目標（淡入淡出圓點）把號碼移開，才不會整個蓋住
      if (r.width < 20) n.style.left = n.style.top = '-30px';
      d.appendChild(n);
      document.body.appendChild(d);
    });
  }, rects);
}

/** 走到「要按那個控制」的前一刻，框出沿路的按鈕 */
async function locate(item, base) {
  const marks = [];
  // 先記元素，等全部捲動完再量位置（右側面板捲動後，先量的框會對不到）
  const mark = async (kind, text) => marks.push((await box(kind, text)).handle);
  const add = async (handle) => {
    await handle.evaluate((e) => e.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
    await wait(150);
    marks.push(handle);
  };
  for (const step of item.steps) {
    const [kind, a] = step;
    if (kind === 'tab' || kind === 'sub') {
      await run(step, base);
      await mark(kind === 'tab' ? 'tab' : 'click', a);
      continue;
    }
    if (kind === 'itab') {
      await run(step, base);
      await mark('itab', a);
      continue;
    }
    if (kind === 'seek') {
      await run(step, base);
      continue;
    }
    if (['click', 'label', 'check', 'select', 'slider', 'point'].includes(kind)) await mark(kind === 'point' ? 'click' : kind, a);
    else if (kind === 'right') await add(await page.waitForSelector('[data-item^="clip:"]'));
    else if (kind === 'add') await add((await page.evaluateHandle(() => [...document.querySelectorAll('button')].find((e) => (e.getAttribute('aria-label') ?? '').endsWith('加到音訊軌') && e.getClientRects().length))).asElement());
    else if (kind === 'sticker') await add((await page.$$('button img'))[1]);
    else if (kind === 'junction') await mark('label', '加入轉場');
    else if (kind === 'dragFade') await showAudio(), await add((await page.$$('[data-testid="fade-fadeIn"]')).at(-1));
    else if (kind === 'prompt') await mark('input', '提詞稿');
    else if (kind === 'type') await mark('input', a);
    else if (kind === 'load' || kind === 'deselect' || kind === 'wait') continue;
    break;
  }
  // 字型、字幕等在右側面板的功能，沿路沒有分頁可框，只框控制本身
  await page.evaluate(() => document.getElementById('__cursor')?.remove());
  const rects = [];
  for (const handle of marks.slice(-3)) {
    const rect = await handle.boundingBox();
    if (rect) rects.push(rect);
  }
  await highlight(rects);
  await wait(200);
  await page.screenshot({ path: path.join(OUT, `${item.id}.webp`), type: 'webp', quality: 78 });
  await page.evaluate(() => document.querySelectorAll('.__mark').forEach((e) => e.remove()));
}

async function record(item, base) {
  const cdp = await page.createCDPSession();
  const frames = [];
  cdp.on('Page.screencastFrame', (f) => {
    frames.push({ data: f.data, at: f.metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cursor(640, 420);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 72, maxWidth: VIDEO.width, maxHeight: VIDEO.height, everyNthFrame: 1 });
  const started = Date.now() / 1000;
  await wait(700);
  for (const step of item.steps) await run(step, base);
  await wait(900);
  const ended = Date.now() / 1000;
  await cdp.send('Page.stopScreencast');
  await cdp.detach();
  if (!frames.length) throw new Error('沒有錄到畫面');
  // 固定格率：每一格取當下最新的畫面
  const seconds = Math.min(30, ended - Math.min(started, frames[0].at));
  const picks = [];
  for (let i = 0, j = 0; i < Math.ceil(seconds * VIDEO.fps); i++) {
    const t = frames[0].at + i / VIDEO.fps;
    while (j + 1 < frames.length && frames[j + 1].at <= t) j++;
    picks.push(j);
  }
  await encoder.bringToFront();
  const b64 = await encoder.evaluate(
    async (frames, picks, size) => {
      const mb = await import('/@id/mediabunny');
      const canvas = new OffscreenCanvas(size.width, size.height);
      const g = canvas.getContext('2d');
      const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
      const video = new mb.CanvasSource(canvas, { codec: 'avc', bitrate: 700_000, keyFrameInterval: 4 });
      output.addVideoTrack(video, { frameRate: size.fps });
      await output.start();
      let current = -1, bitmap;
      for (let i = 0; i < picks.length; i++) {
        if (picks[i] !== current) {
          current = picks[i];
          bitmap = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + frames[current])).blob());
          g.drawImage(bitmap, 0, 0, size.width, size.height);
        }
        await video.add(i / size.fps, 1 / size.fps);
      }
      await output.finalize();
      const out = new Uint8Array(output.target.buffer);
      let s = '';
      for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode(...out.subarray(i, i + 0x8000));
      return btoa(s);
    },
    frames.map((f) => f.data),
    picks,
    VIDEO,
  );
  fs.writeFileSync(path.join(OUT, `${item.id}.mp4`), Buffer.from(b64, 'base64'));
}

try {
  await login();
  const files = await makeDemoMedia();
  const id = await page.evaluate(async () => (await (await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '示範專案' }) })).json()).project.id);
  const open = async () => {
    // 背景分頁的影片載入和動畫會被瀏覽器暫停
    await page.bringToFront();
    await page.goto(`${BASE}/editor/${id}`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    await page.waitForSelector('[role="tab"]', { timeout: 60_000 });
    await wait(1800);
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '略過引導')?.click());
    await wait(400);
  };
  await open();
  await wait(800);
  let count = 0;
  for (const file of [files.demo, files.green, files.voice]) {
    const input = await page.waitForSelector('input[type="file"][accept="video/*,image/*,audio/*"]');
    await input.uploadFile(file);
    // 影片會先問要不要自動剪輯（聲音檔不會）
    await wait(800);
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '不用，直接加入')?.click());
    count++;
    for (let i = 0; i < 40; i++) {
      await wait(500);
      if ((await page.evaluate(async () => (await import('/src/editor/store.ts')).useEditor.getState().data.media.length)) >= count) break;
    }
  }
  for (let i = 0; ; i++) {
    await wait(1000);
    const names = await page.evaluate(async () => (await import('/src/editor/store.ts')).useEditor.getState().data.media.map((m) => m.name));
    if (names.length >= 3) break;
    if (i > 60) throw new Error('示範素材沒有加進去：' + names.join() + ' ｜ ' + (await page.evaluate(() => document.body.innerText.slice(0, 600))));
  }
  await wait(1500);
  const base = await page.evaluate(async () => {
    const media = (await import('/src/editor/store.ts')).useEditor.getState().data.media;
    const library = (await (await fetch('/api/music')).json().catch(() => null)) ?? null;
    const track = library?.items?.find((t) => t.category === 'music');
    const music = { id: 'lib', name: track?.title ?? '午後咖啡', kind: 'audio', url: track?.url ?? '/music/afternoon-coffee.m4a', duration: track?.duration ?? 60, origin: 'library', peaks: track?.peaks, bpm: track?.bpm ?? 90 };
    const by = (name) => media.find((m) => m.name.startsWith(name)).id;
    return { media: [...media.map((m) => (m.name.startsWith('我的口白') ? { ...m, origin: 'record' } : m)), music], demo: by('示範影片'), green: by('綠幕示範'), voice: by('我的口白'), music: 'lib' };
  });

  const todo = items.filter((i) => !only.length || only.includes(i.id));
  const failed = [];
  for (const item of todo) {
    try {
      await open();
      await prepare(item.setup, base);
      await locate(item, base);
      if (!item.locationOnly) {
        await open();
        await prepare(item.setup, base);
        await record(item, base);
      }
      const size = (ext) => (fs.existsSync(path.join(OUT, `${item.id}.${ext}`)) ? Math.round(fs.statSync(path.join(OUT, `${item.id}.${ext}`)).size / 1024) + 'KB' : '-');
      console.log('完成', item.id, '圖', size('webp'), '影片', item.locationOnly ? '（只標位置）' : size('mp4'));
    } catch (error) {
      failed.push(item.id);
      console.log('失敗', item.id, error.message.slice(0, 200));
    }
  }
  console.log('失敗清單', failed.join(' ') || '無', '頁面錯誤', JSON.stringify(errors.slice(0, 5)));
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

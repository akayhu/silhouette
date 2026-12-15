import test from 'node:test';
import assert from 'node:assert/strict';
import { animOut, captionOutText, fuzzyFix, hitsFace, isCjkText, isSpaced, maxCharsFor, moveAwayFromFaces, needsTraditional, parseAss, parseLang, parseLrc, translateTargetFor } from '../src/lib/captionExtra.ts';

test('辨識語言：預設中文、各語言的斷句長度與空白', () => {
  assert.equal(parseLang(null), 'chinese');
  assert.equal(parseLang('english'), 'english');
  assert.equal(parseLang('xx'), 'chinese');
  assert.equal(maxCharsFor('english', ''), 42);
  assert.equal(maxCharsFor('japanese', ''), 16);
  assert.equal(maxCharsFor('auto', 'hello world'), 42);
  assert.equal(maxCharsFor('auto', '你好'), 16);
  assert.ok(isSpaced('english', '') && !isSpaced('chinese', '') && isSpaced('auto', 'hello'));
  assert.ok(needsTraditional('chinese', 'a') && needsTraditional('auto', '你好') && !needsTraditional('auto', 'こんにちは世界') && !needsTraditional('english', '你好'));
});

test('字幕是中文翻英文，外語翻中文', () => {
  assert.ok(isCjkText('今天天氣很好'));
  assert.ok(!isCjkText('Hello 世 world today'));
  assert.equal(translateTargetFor('你好嗎'), 'en');
  assert.equal(translateTargetFor('How are you'), 'zh');
});

test('匯出內容：原文、翻譯、兩者', () => {
  const c = { text: '你好', translation: 'Hello' };
  assert.equal(captionOutText(c, 'both'), '你好\nHello');
  assert.equal(captionOutText(c, 'original'), '你好');
  assert.equal(captionOutText(c, 'translation'), 'Hello');
  assert.equal(captionOutText({ text: '嗨' }, 'translation'), null);
  assert.equal(captionOutText({ text: '嗨', translation: ' ' }, 'both'), '嗨');
});

test('匯入 ASS：只取時間和文字，去掉標記', () => {
  const ass = `[Script Info]\nTitle: x\n\n[V4+ Styles]\nFormat: Name, Fontname\nStyle: Default,Arial\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.50,0:00:03.00,Default,,0,0,0,,{\\an8\\b1}你好，世界\\N第二行\nComment: 0,0:00:04.00,0:00:05.00,Default,,0,0,0,,不要\nDialogue: 0,0:00:10.00,0:00:12.25,Default,,0,0,0,,最後, 一句\n`;
  const r = parseAss(ass);
  assert.equal(r.cues.length, 2);
  assert.deepEqual(r.cues[0], { start: 1.5, end: 3, text: '你好，世界\n第二行' });
  assert.equal(r.cues[1].text, '最後, 一句');
  assert.equal(r.cues[1].end, 12.25);
  assert.ok(r.warnings.length === 1);
  assert.throws(() => parseAss('[Events]\nFormat: Start, End, Text\n'));
});

test('匯入 LRC：結束時間用下一句、多個時間標籤、略過中繼資料', () => {
  const lrc = `[ti:歌名]\n[ar:誰]\n[00:01.00]第一句\n[00:05.50][01:00.00]重複的一句\n[00:09.00]\n[00:20.5]尾巴`;
  const r = parseLrc(lrc);
  assert.deepEqual(r.cues.map((c) => c.text), ['第一句', '重複的一句', '尾巴', '重複的一句']);
  assert.equal(r.cues[0].start, 1);
  assert.equal(r.cues[0].end, 5.5);
  assert.equal(r.cues[1].end, 13.5);
  assert.equal(r.cues[2].start, 20.5);
  assert.equal(r.cues.at(-1).start, 60);
  assert.equal(r.cues.at(-1).end, 63);
  assert.throws(() => parseLrc('沒有時間'));
});

test('出場動畫：結束前才開始、其他種類不動', () => {
  assert.deepEqual(animOut('fade', 1), { alpha: 1, zoom: 1, dy: 0 });
  assert.equal(animOut('fade', 0.14).alpha, 0.5);
  assert.equal(animOut('fade', 0).alpha, 0);
  assert.ok(animOut('pop', 0).zoom < 0.6);
  assert.ok(animOut('slide', 0).dy > 0.7);
  assert.deepEqual(animOut('typewriter', 0), { alpha: 1, zoom: 1, dy: 0 });
  assert.deepEqual(animOut(undefined, 0), { alpha: 1, zoom: 1, dy: 0 });
});

test('近似字校正：只差一個字才換，太短不比對', () => {
  assert.deepEqual(fuzzyFix('我買了新的蘋果電腦', ['蘋果電腦']), { text: '我買了新的蘋果電腦', changed: 0 });
  assert.deepEqual(fuzzyFix('我在咖啡店工作', ['咖啡廳']), { text: '我在咖啡廳工作', changed: 1 });
  assert.equal(fuzzyFix('他說你好', ['你們好']).changed, 0);
  assert.equal(fuzzyFix('我喜歡貓咪', ['貓']).changed, 0);
  assert.equal(fuzzyFix('台北一零一和台北一零二', ['台北一零一']).changed, 1);
});

test('字幕蓋到臉就挪到臉的上方或下方', () => {
  const cap = (id, y, text = '一句字幕') => ({ id, text, style: { size: 54, y } });
  const face = { x: 0.3, y: 0.55, w: 0.2, h: 0.25 };
  assert.ok(hitsFace(0.7, 0.1, [face]));
  assert.ok(!hitsFace(0.9, 0.05, [face]));
  const r = moveAwayFromFaces([cap('a', 0.7), cap('b', 0.9), cap('c', 0.3), { ...cap('d', 0.7), role: 'flower' }], (id) => (id === 'c' ? [] : [face]), 1080, 1920);
  assert.equal(r.moved, 1);
  const a = r.captions.find((c) => c.id === 'a');
  assert.ok(a.style.y > 0.8, `y=${a.style.y}`);
  assert.equal(r.captions.find((c) => c.id === 'b').style.y, 0.9);
  assert.equal(r.captions.find((c) => c.id === 'd').style.y, 0.7);
  const big = { x: 0, y: 0.02, w: 1, h: 0.96 };
  const s = moveAwayFromFaces([cap('z', 0.5)], () => [big], 1080, 1920);
  assert.deepEqual(s.skipped, ['z']);
  assert.equal(s.moved, 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { dubLines, speakersIn, needsDub, applyDub, fitCaptionsToVoice, voiceOverlaps, pushApart, importScript, DUB_NAME } from '../src/lib/dubbing.ts';

const cap = (id, start, end, text, extra = {}) => ({ id, start, end, text, style: { color: '#ffffff' }, ...extra });
const caps = [cap('a', 0, 2, 'A：你好'), cap('b', 2, 4, 'B: 嗨'), cap('t', 0, 1, '大標題', { role: 'card' }), cap('c', 5, 6, '  ')];

test('念哪些字：跳過圖卡花字與空白，拿掉說話者前綴', () => {
  const lines = dubLines(caps);
  assert.deepEqual(lines.map((l) => [l.id, l.text, l.speaker]), [['a', '你好', 0], ['b', '嗨', 1]]);
  assert.deepEqual(speakersIn(lines), [0, 1]);
  assert.deepEqual(dubLines(caps, { kind: 'selected', ids: ['b'] }).map((l) => l.id), ['b']);
  assert.deepEqual(dubLines(caps, { kind: 'range', start: 0, end: 1.5 }).map((l) => l.id), ['a']);
  assert.equal(dubLines([cap('x', 0, 1, '沒有標')])[0].speaker, undefined);
  const colored = dubLines([cap('x', 0, 1, '甲'), cap('y', 1, 2, '乙', { style: { color: '#ffe14a' } })]);
  assert.deepEqual(colored.map((l) => l.speaker), [0, 1]);
});

const clip = (id, start, len, dub, extra = {}) => ({ id, mediaId: 'm', start, in: 0, out: len, volume: 1, ...(dub ? { dub } : {}), ...extra });
const items = [{ id: 'a', start: 0, end: 2, text: '你好', key: 'k1' }, { id: 'b', start: 2, end: 4, text: '嗨', key: 'k2' }];

test('重按：沒改的保留、改過的換掉、舊版沒標記的也換掉', () => {
  const d = {
    media: [{ id: 'old', origin: 'tts', name: DUB_NAME }],
    captions: caps,
    audio: [clip('keep', 0, 1, { captionId: 'a', key: 'k1', at: 0 }, { volume: 0.5 }), clip('stale', 2, 1, { captionId: 'b', key: 'x', at: 2 }), { ...clip('legacy', 2, 1), mediaId: 'old' }, clip('gone', 9, 1, { captionId: 'zzz', key: 'k', at: 9 }), clip('bgm', 0, 9)],
  };
  assert.deepEqual(needsDub(d, items).map((i) => i.id), ['b']);
  const made = [clip('new', 2, 1, { captionId: 'b', key: 'k2', at: 2 })];
  const x = applyDub(d, items, made, true);
  assert.deepEqual(x.audio.map((a) => a.id), ['keep', 'bgm', 'new']);
  assert.equal(x.audio[0].volume, 0.5);
  assert.equal(needsDub(x, items).length, 0);
  assert.equal(applyDub(x, items, [], true).audio.length, 3);
  // 字幕移動後，保留的配音跟著移
  const moved = applyDub(x, [{ ...items[0], start: 1 }, items[1]], [], true);
  assert.deepEqual([moved.audio[0].start, moved.audio[0].dub.at], [1, 1]);
});

test('字幕結束時間跟著配音，不蓋到下一句', () => {
  const list = [cap('a', 0, 2, '一', { words: [{ text: '一', start: 0, end: 2 }] }), cap('b', 3, 4, '二')];
  const r = fitCaptionsToVoice(list, [clip('v1', 0, 2.5, { captionId: 'a', key: '', at: 0 }), clip('v2', 3, 0.5)]);
  assert.deepEqual(r.captions.map((c) => c.end), [2.5, 3.5]);
  assert.equal(r.captions[0].words[0].end, 2.5);
  assert.equal(fitCaptionsToVoice(list, [clip('v', 0, 9)]).captions[0].end, 3);
  assert.equal(r.changed, 2);
});

test('重疊檢查與順延', () => {
  const audio = [clip('x', 0, 3), clip('y', 2, 2), clip('z', 4.2, 1)];
  assert.deepEqual(voiceOverlaps(audio).map((o) => [o.first, o.second, o.seconds]), [['x', 'y', 1]]);
  const r = pushApart({ audio, captions: [cap('c', 2, 3, '句')], media: [] }, new Set(['x', 'y', 'z']));
  assert.deepEqual(r.data.audio.map((a) => a.start), [0, 3.05, 5.1]);
  assert.deepEqual([r.data.captions[0].start, r.data.captions[0].end], [3.05, 4.05]);
  assert.equal(voiceOverlaps(r.data.audio).length, 0);
  assert.equal(pushApart(r.data, new Set(['x', 'y', 'z'])).moved, 0);
});

test('匯入稿子', () => {
  const srt = '﻿1\r\n00:00:01,000 --> 00:00:02,000\r\n<i>大家好</i>\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\n歡迎\r\n';
  assert.deepEqual(importScript('a.srt', srt), { text: '大家好\n歡迎', cut: false });
  assert.equal(importScript('a.txt', '  稿子 \n').text, '稿子');
  assert.deepEqual([importScript('a.txt', '字'.repeat(2100)).text.length, importScript('a.txt', '字'.repeat(2100)).cut], [2000, true]);
});

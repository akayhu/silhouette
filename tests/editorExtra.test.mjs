import test from 'node:test';
import assert from 'node:assert/strict';
import { allMuted, muteItems, unmuteItems } from '../src/lib/trackMute.ts';
import { ACTIONS, buildCommands, scoreCommand, searchCommands, searchProject } from '../src/lib/commands.ts';

test('靜音：記住原本音量，取消後精準還原，重新整理（記憶存在資料裡）也一樣', () => {
  const items = [{ id: 'a', volume: 0.35 }, { id: 'b', volume: 1.5 }, { id: 'c', volume: 0.8 }];
  const m = muteItems(items, new Set(['a', 'b']));
  assert.deepEqual(m.items.map((i) => i.volume), [0, 0, 0.8]);
  assert.deepEqual(m.memory, { a: 0.35, b: 1.5 });
  assert.equal(allMuted(m.items.slice(0, 2)), true);
  // 重新整理 = 只剩資料（items 與 memory 都來自存檔）
  const saved = JSON.parse(JSON.stringify(m));
  const u = unmuteItems(saved.items, new Set(['a', 'b']), saved.memory);
  assert.deepEqual(u.items.map((i) => i.volume), [0.35, 1.5, 0.8]);
  assert.deepEqual(u.memory, {});
});

test('靜音：本來就是 0 的不蓋掉記憶、沒有記憶還原成 100%、沒片段不算靜音', () => {
  const again = muteItems([{ id: 'a', volume: 0 }], new Set(['a']), { a: 0.6 });
  assert.equal(again.memory.a, 0.6);
  assert.equal(unmuteItems([{ id: 'x', volume: 0 }], new Set(['x']), {}).items[0].volume, 1);
  assert.equal(unmuteItems([{ id: 'x', volume: 0 }], new Set(['x']), { x: 99 }).items[0].volume, 1);
  assert.equal(allMuted([]), false);
  const pruned = unmuteItems([{ id: 'x', volume: 0 }], new Set(['x']), { x: 0.5, gone: 0.4, keep: 0.3 }, new Set(['x', 'keep']));
  assert.deepEqual(pruned.memory, { keep: 0.3 });
  const u = unmuteItems([{ id: 'x', volume: 0.7 }], new Set(['x']), { x: 0.2 });
  assert.equal(u.items[0].volume, 0.7);
});

const TABS = [{ id: 'denoise', label: '降噪' }, { id: 'erase', label: '智能全消' }, { id: 'text', label: '字幕' }, { id: 'filter', label: '濾鏡' }];
const CMDS = buildCommands(TABS);

test('命令搜尋：用平常的說法找得到功能', () => {
  const top = (q) => searchCommands(CMDS, q)[0]?.id;
  assert.equal(top('降噪'), 'tab:denoise');
  assert.equal(top('風聲'), 'tab:denoise');
  assert.equal(top('浮水印'), 'tab:erase');
  assert.equal(top('馬賽克'), 'tab:erase');
  assert.equal(top('調色'), 'tab:filter');
  assert.equal(top('匯出'), 'export');
  assert.equal(top('深色'), 'theme');
  assert.equal(top('慢動作'), 'speedHalf');
  assert.equal(top('分割'), 'split');
  assert.deepEqual(searchCommands(CMDS, '這個不存在的功能'), []);
  assert.equal(searchCommands(CMDS, '').length, 8);
});

test('命令搜尋：多個詞要全部符合、大小寫不分', () => {
  assert.equal(searchCommands(CMDS, '預覽 2倍')[0].id, 'speed2');
  assert.equal(searchCommands(CMDS, 'lut')[0].id, 'tab:filter');
  assert.equal(scoreCommand(ACTIONS[0], '分割 浮水印'), 0);
});

test('專案內搜尋：字幕、翻譯、標記、素材', () => {
  const d = {
    captions: [{ id: 'c1', text: '今天介紹新手機', start: 3, translation: 'Today: the new phone' }, { id: 'c2', text: '價格很划算', start: 8 }, { id: 'f', text: '手機花字', start: 1, role: 'flower' }],
    markers: [{ id: 'm1', time: 5, label: '手機開箱', note: '補鏡頭' }, { id: 'm2', time: 9, label: '結尾' }],
    media: [{ id: 'v1', name: '手機特寫.mp4' }, { id: 'v2', name: '未使用.mp4' }],
    placed: [{ mediaId: 'v1', start: 12 }],
  };
  const r = searchProject(d, '手機');
  assert.deepEqual(r.map((x) => [x.kind, x.time]), [['marker', 5], ['caption', 3], ['media', 12]]);
  assert.equal(searchProject(d, 'PHONE')[0].kind, 'translation');
  assert.equal(searchProject(d, '補鏡頭')[0].id, 'm1');
  assert.deepEqual(searchProject(d, '未使用'), []);
  assert.deepEqual(searchProject(d, '  '), []);
  assert.equal(searchProject(d, '手機', 2).length, 2);
});

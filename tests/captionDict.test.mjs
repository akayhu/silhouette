import test from 'node:test';
import assert from 'node:assert/strict';
import { applyRulesToCaptions, applyToText, diffMiddle, exportCsv, findMatches, importRules, mergeRules, parseRulesLenient, parseStoredRules, previewRules, ruleHits, serializeRules, suggestRules, validateRows } from '../src/lib/captionDict.ts';

const cap = (id, text, role) => ({ id, text, role });

test('逐行解析：壞的行記行號、好的行留下、重複只留第一筆、旗標讀得回來', () => {
  const r = parseRulesLenient('麥克風 => 麥克風牌\n壞掉的一行\nMac Book => MacBook ||忽略大小寫\n麥克風 => 重複\n => 空\n\n李 => 黎 ||句首,整詞');
  assert.deepEqual(r.rules.map((x) => x.from), ['麥克風', 'Mac Book', '李']);
  assert.deepEqual(r.errors.map((e) => e.line), [2, 4, 5]);
  assert.equal(r.rules[1].ignoreCase, true);
  assert.deepEqual([r.rules[2].edge, r.rules[2].word], ['start', true]);
  assert.equal(parseRulesLenient('a => b ||不存在的旗標').rules[0].to, 'b ||不存在的旗標'); // 不認得的旗標當成正文
});

test('序列化再解析會回到原樣', () => {
  const rules = [{ from: 'a', to: 'b', word: true, ignoreCase: true, edge: 'end', off: true }, { from: '李', to: '黎' }];
  assert.deepEqual(parseRulesLenient(serializeRules(rules)).rules, rules);
});

test('比對：英文詞預設整詞、可關；不分大小寫；句首句尾；中文照舊', () => {
  assert.equal(applyToText('Mac Book 和 MacBookPro', [{ from: 'Mac Book', to: 'MacBook' }]), 'MacBook 和 MacBookPro');
  assert.equal(applyToText('cat 和 category', [{ from: 'cat', to: 'dog' }]), 'dog 和 category');
  assert.equal(applyToText('cat 和 category', [{ from: 'cat', to: 'dog', word: false }]), 'dog 和 dogegory');
  assert.equal(applyToText('IPHONE iphone', [{ from: 'iPhone', to: 'iPhone', ignoreCase: true }]), 'iPhone iPhone');
  assert.equal(applyToText('IPHONE iphone', [{ from: 'iPhone', to: 'X' }]), 'IPHONE iphone');
  assert.equal(applyToText('李白 李', [{ from: '李', to: '黎', edge: 'end' }]), '李白 黎');
  assert.equal(applyToText('李白 李', [{ from: '李', to: '黎', edge: 'start' }]), '黎白 李');
  assert.equal(applyToText('台北 台北市', [{ from: '台北', to: '臺北' }, { from: '台北市', to: '臺北市' }]), '臺北 臺北市');
  assert.equal(applyToText('甲乙', [{ from: '甲', to: '乙', off: true }]), '甲乙');
});

test('同一處只改一次、不會連環改', () => {
  assert.equal(applyToText('甲', [{ from: '甲', to: '乙' }, { from: '乙', to: '丙' }]), '乙');
  assert.deepEqual(findMatches('甲甲', [{ from: '甲', to: 'x' }]).length, 2);
});

test('套用到字幕：範圍、只套用勾選的、花字不動、命中統計與預覽一致', () => {
  const caps = [cap('a', '麥克風很好'), cap('b', '麥克風'), cap('c', '麥克風', 'flower'), cap('d', '沒有')];
  const rules = [{ from: '麥克風', to: '麥克風牌' }, { from: '沒', to: '無', off: true }];
  assert.equal(applyRulesToCaptions(caps, undefined, rules).changed, 2);
  assert.equal(applyRulesToCaptions(caps, new Set(['a']), rules).changed, 1);
  const only = applyRulesToCaptions(caps, undefined, rules, new Set(['b']));
  assert.deepEqual(only.captions.map((c) => c.text), ['麥克風很好', '麥克風牌', '麥克風', '沒有']);
  assert.deepEqual(ruleHits(caps, rules), [2, 0]);
  const p = previewRules(caps, undefined, rules);
  assert.deepEqual(p.map((x) => [x.id, x.after, x.marks[0]]), [['a', '麥克風牌很好', [0, 3]], ['b', '麥克風牌', [0, 3]]]);
  assert.equal(applyRulesToCaptions(caps, undefined, []).captions, caps);
});

test('驗證表格列：空白、重複、太長', () => {
  const v = validateRows([{ from: 'a', to: '1' }, { from: '', to: 'x' }, { from: 'a', to: '2' }, { from: 'b', to: 'y'.repeat(600) }, { from: 'A', to: '3', ignoreCase: true }, { from: 'a', to: 'z', edge: 'end' }]);
  assert.deepEqual(Object.keys(v).sort(), ['1', '2', '3', '4']);
  assert.equal(v[1], '錯字不能空白');
});

test('全域＋專案：專案蓋掉全域同一個錯字、讀存檔容錯', () => {
  const m = mergeRules([{ from: 'a', to: 'P' }], [{ from: 'a', to: 'G' }, { from: 'b', to: 'G2' }]);
  assert.deepEqual(m.map((r) => r.to), ['P', 'G2']);
  assert.deepEqual(mergeRules(undefined, undefined), []);
  assert.deepEqual(parseStoredRules('壞掉'), []);
  assert.deepEqual(parseStoredRules(JSON.stringify([{ from: 'a', to: 'b', edge: 'x', junk: 1 }, { from: '', to: 'c' }, 5])), [{ from: 'a', to: 'b' }]);
});

test('CSV 匯出入：引號與逗號、重複略過、也吃「=>」文字、壞檔丟錯', () => {
  const rules = [{ from: 'a,b', to: '說"好"', word: false, ignoreCase: true, edge: 'start' }, { from: '李', to: '黎' }];
  const back = importRules(exportCsv(rules), []);
  assert.deepEqual(back.added, rules);
  const again = importRules(exportCsv(rules), [{ from: '李', to: 'x' }]);
  assert.deepEqual([again.added.length, again.skipped], [1, 1]);
  assert.equal(importRules('\uFEFF錯字,正確\r\n甲,乙\r\n', []).added[0].to, '乙');
  assert.equal(importRules('甲 => 乙\n壞行', []).errors.length, 1);
  assert.throws(() => importRules('   ', []), /空的/);
  assert.throws(() => importRules('只有一欄', []), /讀不出/);
});

test('從修改學習：取中間不同的那段、合併計次、已在字典的不再建議', () => {
  assert.equal(diffMiddle('我喜歡麥克風牌的產品', '我喜歡麥克風牌子的產品'), null); // 純新增沒有「錯字」可記
  assert.deepEqual(diffMiddle('敷衍很賺錢', '副業很賺錢'), { from: '敷衍', to: '副業' });
  assert.equal(diffMiddle('一樣', '一樣'), null);
  assert.equal(diffMiddle('今天天氣很好我們去玩', '完全不同的另外一整句話在這裡'), null);
  assert.equal(diffMiddle('你好，', '你好。'), null); // 只動標點
  const s = suggestRules([
    { before: '敷衍很賺錢', after: '副業很賺錢' }, { before: '做敷衍', after: '做副業' }, { before: '馬克杯', after: '馬可杯' }, { before: '已有詞', after: '已有字' },
  ], [{ from: '詞', to: '字' }]);
  assert.deepEqual(s, [{ from: '敷衍', to: '副業', count: 2 }, { from: '克', to: '可', count: 1 }]);
});

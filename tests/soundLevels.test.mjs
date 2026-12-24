import test from 'node:test';
import assert from 'node:assert/strict';
import { addScene, balanceAdvice, captureScene, cleanScenes, groupStates, loudnessVerdict, muteSummary, previewRows, removeScene, restoreSolo, sceneToPreset, scaleGroup, soloData } from '../src/lib/soundLevels.ts';
import { applyMixPreset, MIX_PRESETS } from '../src/lib/mixPresets.ts';

const catOf = (id) => (id.startsWith('mu') ? 'music' : id.startsWith('fx') ? 'sfx' : 'voice');
const au = (id, mediaId, volume) => ({ id, mediaId, start: 0, in: 0, out: 1, volume });
const d = () => ({
  media: [{ id: 'v1', kind: 'video' }, { id: 'img', kind: 'image' }],
  clips: [{ id: 'c1', mediaId: 'v1', volume: 1 }, { id: 'c2', mediaId: 'img', volume: 1 }],
  overlays: [{ id: 'o1', mediaId: 'v1', volume: 0 }],
  audio: [au('a1', 'mu1', 0.5), au('a2', 'mu2', 0.3), au('a3', 'fx1', 0.8), au('a4', 'vo1', 1)],
});

test('各組現在的音量：影片原聲只算影片素材；靜音數', () => {
  const s = groupStates(d(), catOf);
  assert.deepEqual([s.video.count, s.video.avg, s.video.muted], [2, 0.5, 1]);
  assert.deepEqual([s.music.count, s.music.avg], [2, 0.4]);
  assert.equal(groupStates({ ...d(), audio: [] }, catOf).music.avg, null);
});

test('靜音總覽：整組靜音與部分靜音分開講', () => {
  const x = d();
  x.audio[2].volume = 0;
  const m = muteSummary(x, catOf);
  assert.deepEqual(m.whole, ['sfx']);
  assert.deepEqual(m.partial.map((p) => p.group), ['video']);
  assert.match(m.text, /音效整組靜音/);
  assert.equal(muteSummary({ ...d(), overlays: [] }, catOf).text, '');
});

test('場景預覽：每一組現在 → 套用後', () => {
  const after = applyMixPreset(d(), MIX_PRESETS[0], catOf).data;
  const rows = previewRows(d(), after, catOf);
  const music = rows.find((r) => r.group === 'music');
  assert.deepEqual([music.from, music.to, music.changed], [0.4, 0.2, true]);
  assert.equal(rows.find((r) => r.group === 'voice').changed, false);
  assert.ok(!previewRows({ ...d(), audio: [] }, d(), catOf).some((r) => r.group === 'music'));
});

test('獨奏與還原：只留一組、結束時還原，獨奏中又改過的不覆蓋', () => {
  const { data, saved } = soloData(d(), catOf, 'music');
  assert.equal(data.audio.find((a) => a.id === 'a4').volume, 0);
  assert.equal(data.audio.find((a) => a.id === 'a1').volume, 0.5);
  assert.equal(data.clips[0].volume, 0);
  assert.equal(saved.o1, undefined); // 原本就靜音的不用記
  const back = restoreSolo(data, saved);
  assert.deepEqual(back.audio.map((a) => a.volume), [0.5, 0.3, 0.8, 1]);
  assert.equal(back.clips[0].volume, 1);
  const edited = { ...data, audio: data.audio.map((a) => (a.id === 'a4' ? { ...a, volume: 0.6 } : a)) };
  assert.equal(restoreSolo(edited, saved).audio.find((a) => a.id === 'a4').volume, 0.6);
});

test('整組調倍率：靜音的不動、有上下限', () => {
  const x = scaleGroup(d(), catOf, 'music', 0.5);
  assert.deepEqual(x.audio.slice(0, 2).map((a) => a.volume), [0.25, 0.15]);
  const y = d();
  y.audio[0].volume = 0;
  assert.equal(scaleGroup(y, catOf, 'music', 2).audio[0].volume, 0);
  assert.equal(scaleGroup(d(), catOf, 'sfx', 99).audio[2].volume, 2);
});

test('人聲與配樂差距：太近建議調小、太遠建議調大、剛好不動；缺資料沒建議', () => {
  const a = balanceAdvice({ voice: -16, music: -18 });
  assert.equal(a.kind, 'musicLoud');
  assert.equal(a.gapDb, 2);
  assert.equal(a.musicFactor, 0.4); // 調小 8 dB
  assert.match(a.text, /調小 8 dB/);
  const b = balanceAdvice({ voice: -14, music: -40 });
  assert.equal(b.kind, 'musicQuiet');
  assert.ok(b.musicFactor > 1);
  assert.equal(balanceAdvice({ video: -20, music: -30 }).kind, 'ok');
  assert.equal(balanceAdvice({ video: -20, music: -30 }).voiceGroup, 'video');
  assert.equal(balanceAdvice({ voice: -16 }), null);
  assert.equal(balanceAdvice({ music: -16 }), null);
});

test('整體響度對目標：剛好、太大聲（可能爆音）、太小聲、量不出', () => {
  assert.equal(loudnessVerdict(-14.5, -14).kind, 'ok');
  const loud = loudnessVerdict(-8, -14);
  assert.equal(loud.kind, 'loud');
  assert.match(loud.text, /爆音/);
  assert.equal(loud.gain, 0.5);
  assert.doesNotMatch(loudnessVerdict(-12, -14).text, /爆音/);
  const q = loudnessVerdict(-26, -14);
  assert.equal(q.kind, 'quiet');
  assert.equal(q.gain, 3);
  assert.equal(loudnessVerdict(null, -14).kind, 'unknown');
});

test('存場景：存各組平均音量與閃避，套用只動有存的組別', () => {
  const x = { ...d(), duck: { amount: 0.5 } };
  const sc = captureScene(x, catOf, '  我的口播  ', 's1', 0.35);
  assert.deepEqual([sc.name, sc.music, sc.sfx, sc.voice, sc.video, sc.duck], ['我的口播', 0.4, 0.8, 1, 0.5, { off: false, amount: 0.5 }]);
  const noMusic = captureScene({ ...d(), audio: [au('a4', 'vo1', 1)] }, catOf, '', 's2', 0.35);
  assert.equal(noMusic.name, '我的場景');
  assert.equal('music' in noMusic, false);
  // 套用：沒存配樂的場景不會改動現有配樂音量
  const applied = applyMixPreset(d(), sceneToPreset(noMusic), catOf).data;
  assert.deepEqual(applied.audio.slice(0, 3).map((a) => a.volume), [0.5, 0.3, 0.8]);
  const full = applyMixPreset(d(), sceneToPreset({ ...sc, music: 0.1, voice: 0.9 }), catOf).data;
  assert.deepEqual(full.audio.map((a) => a.volume), [0.1, 0.1, 0.8, 0.9]);
  assert.deepEqual(full.duck, { off: false, amount: 0.5 });
  // 同名取代、上限、刪除
  let l = addScene([], sc);
  l = addScene(l, { ...sc, id: 's9', music: 0.7 });
  assert.equal(l.length, 1);
  assert.equal(l[0].music, 0.7);
  for (let i = 0; i < 12; i++) l = addScene(l, { ...sc, id: 'z' + i, name: 'n' + i });
  assert.equal(l.length, 8);
  assert.equal(removeScene(l, 'z11').length, 7);
});

test('讀回來的場景：壞資料丟掉、數字夾在範圍內', () => {
  assert.deepEqual(cleanScenes('x'), []);
  const r = cleanScenes([{ id: 'a', name: '好', music: 9, sfx: -3, voice: 'x', duck: { off: 'y', amount: 5 } }, { id: '', name: 'x' }, { id: 'b', name: '  ' }, null]);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].music, r[0].sfx, 'voice' in r[0], r[0].duck], [2, 0, false, { off: false, amount: 2 }]);
});

import { useState } from 'react';
import { Activity, Clapperboard, Copy, Loader2, Palette, ShieldAlert, Type, Users } from 'lucide-react';
import { findSensitive, KIND_LABELS, maskText, muteRanges, type Hit } from '../../lib/sensitive';
import { makeCopy, type Copy as CopyResult } from '../../lib/copywrite';
import { paceReport, type PaceReport } from '../../lib/pace';
import { assignSpeakers, mergeTurns, segmentF0, type Turn } from '../../lib/speakerTurns';
import { statOf, unifyAdjust } from '../../lib/colorUnify';
import { sampleHistogram } from '../../lib/colorSample';
import { decodeAudio } from '../../lib/media';
import { addCard } from '../../lib/cards';
import { ctaFor, PLATFORMS } from '../../lib/platforms';
import { DEFAULT_CLIP_FILTER } from '../../lib/filters';
import { layoutMain, mainDuration, splitMainAt } from '../../lib/timeline';
import { removeRange } from '../../lib/range';
import { formatTime } from '../../lib/format';
import type { ProjectData } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { snapshotNow } from '../snapshot';
import { useEditor } from '../store';
import { AssistCard as Card } from './AssistCard';

const chip = (on: boolean) => `rounded-lg px-2.5 py-1 text-[11px] font-bold ${on ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`;

/** 把 [a,b] 範圍內的主軌片段改成 patch（會先在邊界切開） */
function patchRanges(d: ProjectData, ranges: [number, number][], patch: (c: ProjectData['clips'][number]) => ProjectData['clips'][number]): ProjectData {
  let x = d;
  for (const [a, b] of ranges) x = splitMainAt(splitMainAt(x, a), b);
  const placed = layoutMain(x.clips);
  const ids = new Set(placed.filter((p) => ranges.some(([a, b]) => p.start >= a - 0.05 && p.end <= b + 0.05)).map((p) => p.id));
  return { ...x, clips: x.clips.map((c) => (ids.has(c.id) ? patch(c) : c)) };
}

const copyText = async (t: string, ok: () => void) => {
  try {
    await navigator.clipboard.writeText(t);
    ok();
  } catch {
    /* 瀏覽器不讓複製就算了 */
  }
};

export function AssistMore({ seek }: { seek: (t: number) => void }) {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const hasClips = data.clips.length > 0;
  const duration = mainDuration(data.clips);
  const speech = data.captions.filter((c) => !c.role);

  // 敏感詞
  const [custom, setCustom] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const scan = () => {
    const extra = custom.split(/[,，、\s]+/).filter(Boolean);
    const base = findSensitive(speech);
    const more = extra.length ? findSensitive(speech, { words: extra, kinds: ['word'] }) : [];
    const all = [...base, ...more.filter((m) => !base.some((b) => b.captionId === m.captionId && b.from === m.from))].sort((a, b) => a.start - b.start);
    setHits(all);
    if (!all.length) toast('字幕裡沒有找到敏感詞、電話或 Email', 'success');
  };
  const applySensitive = (mode: 'mute' | 'cut') => {
    if (!hits?.length || !ensureUnlocked('main', 'caption')) return;
    void snapshotNow('處理敏感詞前');
    const ranges = muteRanges(hits);
    useEditor.getState().commit((d) => {
      let x: ProjectData = d;
      if (mode === 'mute') {
        x = patchRanges(x, ranges, (c) => ({ ...c, volume: 0 }));
        x = { ...x, captions: x.captions.map((c) => { const hs = hits.filter((h) => h.captionId === c.id); return hs.length ? { ...c, text: maskText(c.text, hs), words: undefined, spans: undefined } : c; }) };
      } else {
        for (const [a, b] of [...ranges].reverse()) x = removeRange(x, { start: a, end: b });
      }
      return x;
    });
    setHits(null);
    toast(mode === 'mute' ? `已消音 ${ranges.length} 處，字幕裡的字換成＊（沒有逐字時間的整句字幕，消音會涵蓋整句）` : `已剪掉 ${ranges.length} 處，後面的內容往前補`, 'success');
  };

  // 文案
  const [platform, setPlatform] = useState<string | null>(null);
  const [copy, setCopy] = useState<CopyResult | null>(null);
  const makeIt = (p: string | null) => {
    setPlatform(p);
    setCopy(makeCopy(speech, p));
  };

  // 節奏
  const [pace, setPace] = useState<PaceReport | null>(null);
  const runPace = () => {
    const placed = layoutMain(useEditor.getState().data.clips);
    setPace(paceReport(useEditor.getState().data.captions, placed.slice(1).map((p) => p.start), mainDuration(useEditor.getState().data.clips)));
  };

  // 色彩統一
  const [busy, setBusy] = useState<string | null>(null);
  const unify = async () => {
    if (!ensureUnlocked('main')) return;
    const d = useEditor.getState().data;
    const placed = layoutMain(d.clips);
    setBusy('color');
    try {
      const items = [];
      for (const c of placed) {
        const m = d.media.find((x) => x.id === c.mediaId);
        if (!m || (m.kind !== 'video' && m.kind !== 'image')) continue;
        items.push({ id: c.id, stat: statOf(await sampleHistogram(m, c.in + (c.out - c.in) / 2)) });
      }
      if (items.length < 2) return toast('主軌至少要有兩段畫面才需要統一', 'info');
      const adj = unifyAdjust(items.map((i) => i.stat));
      const byId = new Map(items.map((i, k) => [i.id, adj[k]]));
      if (!adj.some((a) => a.brightness || a.temperature)) return toast('各段的亮度和色溫已經很接近，不用調整', 'success');
      void snapshotNow('統一色彩前');
      useEditor.getState().commit((x) => ({
        ...x,
        clips: x.clips.map((c) => {
          const a = byId.get(c.id);
          return a && (a.brightness || a.temperature) ? { ...c, filter: { ...DEFAULT_CLIP_FILTER, ...c.filter, brightness: a.brightness, temperature: a.temperature } } : c;
        }),
      }));
      toast(`已微調 ${adj.filter((a) => a.brightness || a.temperature).length} 段的亮度與色溫，往大家的中間值靠`, 'success');
    } catch {
      toast('讀不到素材畫面，請確認素材檔案都還在', 'error');
    } finally {
      setBusy(null);
    }
  };

  // 說話者換人
  const [turns, setTurns] = useState<Turn[] | null | 'none'>(null);
  const findTurns = async () => {
    const d = useEditor.getState().data;
    const placed = layoutMain(d.clips);
    setBusy('turn');
    try {
      const bufs = new Map<string, { s: Float32Array; sr: number }>();
      const segs = [];
      for (const cap of d.captions.filter((c) => !c.role)) {
        const p = placed.find((x) => cap.start >= x.start && cap.start < x.end);
        const m = p && d.media.find((x) => x.id === p.mediaId);
        let f0: number | null = null;
        if (p && m && m.kind === 'video') {
          if (!bufs.has(m.id)) {
            const buf = await decodeAudio(m.url);
            const raw = buf.getChannelData(0);
            const k = Math.max(1, Math.floor(buf.sampleRate / 11025));
            bufs.set(m.id, { s: Float32Array.from({ length: Math.floor(raw.length / k) }, (_, i) => raw[i * k]), sr: buf.sampleRate / k });
          }
          const b = bufs.get(m.id)!;
          const t0 = p.in + (cap.start - p.start) * p.speed;
          f0 = segmentF0(b.s, b.sr, t0, t0 + Math.min(4, (cap.end - cap.start) * p.speed));
        }
        segs.push({ start: cap.start, end: cap.end, f0 });
      }
      const t = assignSpeakers(segs);
      setTurns(t ? mergeTurns(t) : 'none');
    } catch {
      toast('讀不到音訊，請確認素材檔案都還在', 'error');
    } finally {
      setBusy(null);
    }
  };
  const applyTurns = () => {
    if (!Array.isArray(turns) || !ensureUnlocked('main')) return;
    void snapshotNow('說話者特寫前');
    const a = turns.filter((t) => t.speaker === 0).map((t) => [t.start, t.end] as [number, number]);
    const b = turns.filter((t) => t.speaker === 1).map((t) => [t.start, t.end] as [number, number]);
    useEditor.getState().commit((d) => patchRanges(patchRanges(d, a, (c) => ({ ...c, motion: 'zoomIn' as const })), b, (c) => ({ ...c, motion: 'zoomOut' as const })));
    toast('已依說話的人交替放大與縮小，換人時畫面會有變化', 'success');
  };

  // CTA
  const [ctaPlatform, setCtaPlatform] = useState<string | null>(null);
  const addCta = (p: string | null) => {
    setCtaPlatform(p);
    if (!ensureUnlocked('caption')) return;
    useEditor.getState().commit((d) => {
      const out = addCard(d, 'end', duration).data;
      const text = ctaFor(p);
      return { ...out, captions: out.captions.map((c) => (c.cardKind === 'end' ? { ...c, text, words: undefined, spans: undefined } : c)) };
    });
    toast(`已在結尾加上「${ctaFor(p)}」，可以點字幕改文字`, 'success');
  };

  return (
    <>
      <Card icon={ShieldAlert} title="敏感詞消音" desc="找出字幕裡的髒話、電話、身分證字號、Email（也可以加自己的詞），一鍵消音並把字幕遮成＊，或直接剪掉。">
        <div className="flex gap-2">
          <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="自訂詞，用逗號分開（選填）" aria-label="自訂敏感詞" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px]" />
          <Button size="sm" variant="secondary" disabled={!hasClips} onClick={scan} data-testid="scan-sensitive">掃描</Button>
        </div>
        {hits && hits.length > 0 && (
          <>
            <ul className="mt-2 space-y-1" data-testid="sensitive-list">
              {hits.map((h, i) => (
                <li key={i} className="flex items-center gap-2 rounded-lg bg-sunken/60 px-2 py-1.5 text-[11px]">
                  <button type="button" className="font-bold tabular-nums hover:text-brand" onClick={() => seek(h.start)}>{formatTime(h.start)}</button>
                  <span className="rounded bg-coral/15 px-1.5 py-0.5 font-bold text-coral">{KIND_LABELS[h.kind]}</span>
                  <span className="truncate text-ink-soft">{maskText(h.text, [{ from: 1, to: h.text.length }]) || h.text}</span>
                  {!h.precise && <span className="ml-auto shrink-0 text-ink-mute">整句</span>}
                </li>
              ))}
            </ul>
            <div className="mt-2 flex gap-2">
              <Button size="sm" onClick={() => applySensitive('mute')} data-testid="apply-mute">消音並遮字幕</Button>
              <Button size="sm" variant="secondary" onClick={() => applySensitive('cut')}>直接剪掉</Button>
            </div>
          </>
        )}
      </Card>

      <Card icon={Type} title="貼文文案" desc="依字幕統計出標題、描述和 hashtag（統計關鍵詞，不是 AI 寫作，產生後請自己改），長度依平台建議。">
        <div className="flex flex-wrap gap-1.5">
          {PLATFORMS.map((p) => (
            <button key={p.id} type="button" aria-pressed={platform === p.id} className={chip(platform === p.id)} onClick={() => makeIt(p.id)} disabled={!speech.length} data-testid={`copy-${p.id}`}>{p.label}</button>
          ))}
        </div>
        {!speech.length && <p className="mt-1.5 text-[11px] text-ink-mute">需要先有字幕。</p>}
        {copy && (
          <div className="mt-2 space-y-2" data-testid="copy-result">
            {copy.titles.length === 0 && <p className="text-[11px] text-ink-mute">字幕太少，湊不出標題。</p>}
            {copy.titles.map((t) => (
              <button key={t} type="button" onClick={() => void copyText(t, () => toast('已複製標題', 'success'))} className="flex w-full items-center gap-2 rounded-lg bg-sunken/60 px-2.5 py-1.5 text-left text-[11px] hover:bg-sunken">
                <span className="flex-1">{t}</span>
                <Copy className="size-3 shrink-0 text-ink-mute" />
              </button>
            ))}
            {copy.description && (
              <>
                <pre className="whitespace-pre-wrap rounded-lg bg-sunken/60 p-2.5 text-[11px] leading-relaxed">{copy.description}</pre>
                <Button size="sm" variant="secondary" onClick={() => void copyText(copy.description, () => toast('已複製描述與 hashtag', 'success'))}>複製描述</Button>
              </>
            )}
          </div>
        )}
      </Card>

      <Card icon={Activity} title="剪輯節奏報告" desc="看每 10 秒的字幕語速與剪接次數，找出太拖、太趕、剪太碎的地方。">
        <Button size="sm" variant="secondary" disabled={!hasClips} onClick={runPace} data-testid="run-pace">產生報告</Button>
        {pace && (
          <div className="mt-2" data-testid="pace-result">
            <div className="flex h-14 items-end gap-0.5" role="img" aria-label="每 10 秒語速">
              {pace.buckets.map((b) => {
                const bad = pace.issues.find((i) => b.start >= i.start - 0.01 && b.end <= i.end + 0.01);
                return <button key={b.start} type="button" title={`${formatTime(b.start)}　${b.cps.toFixed(1)} 字/秒　${b.cuts} 次剪接`} onClick={() => seek(b.start)} className={`min-w-1 flex-1 rounded-t ${bad ? 'bg-coral' : 'bg-brand/70'}`} style={{ height: `${Math.max(6, Math.min(100, (b.cps / 8) * 100))}%` }} />;
              })}
            </div>
            <p className="mt-1.5 text-[11px] text-ink-mute">平均每秒 {pace.avgCps.toFixed(1)} 字，平均每個鏡頭 {pace.avgShot.toFixed(1)} 秒（珊瑚色是有問題的時段）</p>
            {pace.issues.length === 0 ? <p className="mt-1 text-[11px] text-mint">✓ 節奏沒有明顯問題</p> : pace.issues.map((i) => (
              <button key={`${i.kind}${i.start}`} type="button" onClick={() => seek(i.start)} className="mt-1 block w-full text-left text-[11px] text-coral hover:underline">⚠ {formatTime(i.start)}–{formatTime(i.end)}　{i.text}</button>
            ))}
          </div>
        )}
      </Card>

      <Card icon={Palette} title="多素材色彩統一" desc="不同時間、不同手機拍的片段，亮度和色溫常常不一樣。取各段的平均值，往中間值微調（只動亮度和色溫，可以復原）。">
        <Button size="sm" variant="secondary" disabled={data.clips.length < 2 || busy !== null} onClick={() => void unify()} data-testid="unify-color">
          {busy === 'color' ? <><Loader2 className="size-3.5 animate-spin" /> 分析中</> : '分析並統一'}
        </Button>
      </Card>

      <Card icon={Users} title="換人說話加特寫" desc="用每句話的平均音高分出兩個說話的人，換人時交替放大與縮小畫面。兩個人音高差太少就分不出來，也不是聲紋辨識。">
        <Button size="sm" variant="secondary" disabled={!speech.length || busy !== null} onClick={() => void findTurns()} data-testid="find-turns">
          {busy === 'turn' ? <><Loader2 className="size-3.5 animate-spin" /> 分析中</> : '偵測說話的人'}
        </Button>
        {turns === 'none' && <p className="mt-2 text-[11px] text-ink-mute" data-testid="turns-none">聽起來只有一個人，或兩人音高太接近，沒有偵測到換人。</p>}
        {Array.isArray(turns) && (
          <div className="mt-2" data-testid="turns-result">
            <p className="text-[11px] text-ink-soft">偵測到 {turns.length} 段，其中換人 {Math.max(0, turns.length - 1)} 次：{turns.slice(0, 6).map((t) => `${t.speaker ? 'B' : 'A'} ${formatTime(t.start)}`).join('、')}{turns.length > 6 ? '…' : ''}</p>
            <Button size="sm" className="mt-2" onClick={applyTurns}>換人時交替特寫</Button>
          </div>
        )}
      </Card>

      <Card icon={Clapperboard} title="結尾行動呼籲" desc="在影片最後 2.5 秒加一張行動呼籲卡，文字依平台習慣；之後可以點字幕改文字和樣式。">
        <div className="flex flex-wrap gap-1.5">
          {PLATFORMS.map((p) => (
            <button key={p.id} type="button" aria-pressed={ctaPlatform === p.id} className={chip(ctaPlatform === p.id)} disabled={!hasClips} onClick={() => addCta(p.id)} data-testid={`cta-${p.id}`}>{p.label}</button>
          ))}
        </div>
      </Card>
    </>
  );
}

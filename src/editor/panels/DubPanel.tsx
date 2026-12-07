import { useState } from 'react';
import { Loader2, Play } from 'lucide-react';
import { applyDub, DUB_NAME, dubLines, fitCaptionsToVoice, needsDub, pushApart, speakersIn, voiceOverlaps, type DubItem, type DubScope } from '../../lib/dubbing';
import { SPEAKER_NAMES } from '../../lib/captionSpeakers';
import { uid } from '../../lib/format';
import { mixAudio } from '../../lib/offlineExport';
import { audioCategoryOf, captionLocked, totalDuration } from '../../lib/timeline';
import type { AudioClip, MediaItem, ProjectData, Voice } from '../../lib/types';
import { ttsKey, voiceOnly } from '../../lib/voiceAssist';
import { fitToCaptions } from '../../lib/voiceScript';
import { encodeWav } from '../../lib/wav';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';
import { runVoiceJob, setVoiceProgress, useVoiceJob } from './voiceJob';
import { synthSentences, VOICE_SR, voiceMedia } from './voiceSynth';

export interface VoiceSettings {
  voices: Voice[];
  voice: string;
  rate: number;
  isAI: (id: string) => boolean;
  /** 套用讀音字典和數字念法 */
  reading: (text: string) => string;
  label: (v: Voice) => string;
  guard: () => boolean;
}

/** 音訊軌上的人聲片段 */
const voiceClips = (d: ProjectData): AudioClip[] => {
  const media = new Map(d.media.map((m) => [m.id, m]));
  return d.audio.filter((a) => audioCategoryOf(media.get(a.mediaId)) === 'voice');
};

export function DubSection({ voices, voice, rate, isAI, reading, label, guard }: VoiceSettings) {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const selected = useEditor((s) => s.selected);
  const range = useEditor((s) => s.range);
  const busy = useVoiceJob((s) => s.busy);
  const [kind, setKind] = useState<DubScope['kind']>('all');
  const [speakerVoice, setSpeakerVoice] = useState<Record<number, string>>({});

  const pickedIds = selected.filter((s) => s.type === 'caption').map((s) => s.id);
  const scope: DubScope = kind === 'selected' ? { kind, ids: pickedIds } : kind === 'range' && range ? { kind, start: range.start, end: range.end } : { kind: 'all' };
  // 選了「入出點」但還沒設時，不要默默配全部
  const lines = kind === 'range' && !range ? [] : dubLines(data.captions, scope);
  const speakers = speakersIn(dubLines(data.captions));
  const itemsFor = (d: ProjectData): DubItem[] =>
    dubLines(d.captions, scope).map((l) => {
      const v = (l.speaker !== undefined && speakerVoice[l.speaker]) || voice;
      const text = reading(l.text);
      return { ...l, text, key: ttsKey(v, isAI(v) ? null : rate, text) };
    });
  const todo = needsDub(data, itemsFor(data)).length;

  const dub = () => {
    if (!guard() || !ensureUnlocked('audio-voice')) return;
    void runVoiceJob(
      'captions',
      async (signal) => {
        const { data: before, projectId } = useEditor.getState();
        const wanted = itemsFor(before);
        const missing = needsDub(before, wanted);
        let made: { id: string; seg: { start: number; end: number }; item: DubItem }[] = [];
        let media: MediaItem | undefined;
        if (missing.length) {
          const r = await synthSentences(
            projectId!,
            missing.map((i) => {
              const [v, speed, text] = JSON.parse(i.key) as [string, number | null, string];
              return { voice: v, rate: speed, text };
            }),
            { signal, onProgress: setVoiceProgress },
          );
          const built = await voiceMedia(r.parts, DUB_NAME);
          media = built.media;
          made = built.segments.map((seg, n) => ({ id: uid(), seg, item: missing[n] }));
        }
        signal.throwIfAborted();
        const state = useEditor.getState();
        if (state.projectId !== projectId) return;
        // 生成期間字幕可能移動或刪掉，用最新的位置
        const now = new Map(dubLines(state.data.captions).map((l) => [l.id, l.start]));
        const items = wanted.filter((i) => now.has(i.id)).map((i) => ({ ...i, start: now.get(i.id)! }));
        const clips: AudioClip[] = made
          .filter((m) => now.has(m.item.id))
          .map((m) => {
            const start = now.get(m.item.id)!;
            return { id: m.id, mediaId: media!.id, start, in: m.seg.start, out: m.seg.end, volume: 1, dub: { captionId: m.item.id, key: m.item.key, at: start } };
          });
        const added = media;
        state.commit((d) => applyDub(added ? { ...d, media: [...d.media, added] } : d, items, clips, scope.kind === 'all'));
        const kept = items.length - clips.length;
        toast(clips.length ? `已念 ${clips.length} 句${kept > 0 ? `，${kept} 句沒改過直接保留` : ''}` : '字幕都沒有改過，配音位置已對好', 'success');
      },
      (m) => toast(m, 'error'),
    );
  };

  const fitVoice = () => {
    if (!ensureUnlocked('audio-voice')) return;
    const d = useEditor.getState().data;
    const spoken = new Set(d.media.filter((m) => m.origin === 'tts' || m.origin === 'record').map((m) => m.id));
    const r = fitToCaptions(d.audio.filter((a) => spoken.has(a.mediaId)), d.captions.filter((c) => !c.role));
    if (!r.speeds.size) return toast('配音都放得進字幕時間，不需要調整', 'info');
    useEditor.getState().commit((x) => ({ ...x, audio: x.audio.map((a) => (r.speeds.has(a.id) ? { ...a, speed: r.speeds.get(a.id) } : a)) }));
    toast(r.stillLong.length ? `已加快 ${r.speeds.size} 段；其中 ${r.stillLong.length} 段加到上限還是比字幕長，要自己調字幕或改稿` : `已加快 ${r.speeds.size} 段配音`, r.stillLong.length ? 'info' : 'success');
  };

  const fitCaptions = () => {
    const d = useEditor.getState().data;
    const r = fitCaptionsToVoice(d.captions, voiceClips(d), (id) => captionLocked(d, id));
    if (!r.changed) return toast('字幕長度已經和配音一致（鎖定的字幕軌不會動）', 'info');
    useEditor.getState().commit((x) => ({ ...x, captions: r.captions }));
    toast(`已調整 ${r.changed} 句字幕的結束時間`, 'success');
  };

  const overlaps = voiceOverlaps(voiceClips(data));
  const separate = () => {
    if (!ensureUnlocked('audio-voice')) return;
    const d = useEditor.getState().data;
    const r = pushApart(d, new Set(voiceClips(d).map((a) => a.id)), (id) => captionLocked(d, id));
    if (!r.moved) return;
    useEditor.getState().commit(() => r.data);
    toast(`已把 ${r.moved} 段往後順延，對應的字幕一起移`, 'success');
  };

  const exportVoice = () =>
    void runVoiceJob(
      'export-voice',
      async (signal) => {
        const d = useEditor.getState().data;
        const only = voiceOnly(d);
        if (!only.count) return toast('音訊軌上沒有配音或錄音', 'error');
        const mixed = await mixAudio(only.data, totalDuration(d), signal);
        const url = URL.createObjectURL(encodeWav(mixed.getChannelData(0), mixed.getChannelData(1), mixed.sampleRate));
        const a = document.createElement('a');
        a.href = url;
        a.download = `${useEditor.getState().name.replace(/[\\/:*?"<>|]/g, '-') || '專案'}-人聲.wav`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast(`已匯出 ${only.count} 段人聲（不含配樂和原聲）`, 'success');
      },
      (m) => toast(m, 'error'),
    );

  const chip = (active: boolean) => `rounded-xl border-2 py-1.5 text-xs font-bold transition ${active ? 'border-brand bg-brand-soft/60 text-brand' : 'border-line text-ink-soft hover:border-ink-mute/40'}`;
  const hint = 'mt-1 text-[11px] leading-relaxed text-ink-mute';
  const current = voices.find((v) => v.id === voice);

  return (
    <div>
      <h2 className="text-sm font-extrabold">字幕轉語音</h2>
      <p className="mt-1 text-xs text-ink-soft">把每一句字幕各自產生配音，對齊字幕的開始時間。花字、圖卡和「A：」這類前綴不會念。</p>

      <div className="mt-3 grid grid-cols-3 gap-1.5">
        {([['all', '全部'], ['selected', `選取的${pickedIds.length ? ` ${pickedIds.length}` : ''}`], ['range', '入出點之間']] as const).map(([id, text]) => (
          <button key={id} className={chip(kind === id)} aria-pressed={kind === id} onClick={() => setKind(id)}>
            {text}
          </button>
        ))}
      </div>
      {kind === 'selected' && !pickedIds.length && <p className={hint}>先在時間軸點選字幕（按住 Shift 可多選）。</p>}
      {kind === 'range' && !range && <p className={hint}>先用時間軸上方的「入」「出」設定範圍。</p>}

      <p className={hint}>聲音：{current ? label(current) : '載入中…'}（在「文字朗讀」改）</p>
      {speakers.length > 0 && (
        <div className="mt-2 space-y-1.5" data-testid="speaker-voices">
          {speakers.map((n) => (
            <label key={n} className="flex items-center gap-2 text-[11px] font-bold">
              <span className="w-14 shrink-0">說話者 {SPEAKER_NAMES[n]}</span>
              <select aria-label={`說話者 ${SPEAKER_NAMES[n]} 的聲音`} className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-1.5 text-xs text-ink" value={speakerVoice[n] ?? ''} onChange={(e) => setSpeakerVoice({ ...speakerVoice, [n]: e.target.value })}>
                <option value="">用上面的聲音</option>
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {label(v)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}

      <Button variant="secondary" size="sm" className="mt-3 w-full" data-testid="dub-run" onClick={dub} disabled={!!busy || !lines.length}>
        {busy === 'captions' && <Loader2 className="size-3.5 animate-spin" />}
        {busy === 'captions' ? '產生中…' : !lines.length ? '沒有可以念的字幕' : todo ? `朗讀 ${todo} 句字幕` : `${lines.length} 句都念過了，重新對位`}
      </Button>
      <p className={hint}>重按只會念新增或改過的句子，舊的配音會換掉，不會疊在一起。</p>

      <div className="mt-4 border-t border-line pt-3">
        <div className="text-xs font-extrabold text-ink-soft">配音和字幕對時間</div>
        <Button variant="secondary" size="sm" className="mt-2 w-full" data-testid="fit-voice" onClick={fitVoice}>
          依字幕時間微調配音速度
        </Button>
        <p className={hint}>配音比字幕長就加快（最多 1.15 倍，音高不變），比字幕短的不動。</p>
        <Button variant="secondary" size="sm" className="mt-2 w-full" data-testid="fit-captions" onClick={fitCaptions}>
          字幕跟著配音長度
        </Button>
        <p className={hint}>字幕的結束時間改成配音念完的時間，不蓋到下一句。</p>
      </div>

      <div className="mt-4 border-t border-line pt-3" data-testid="voice-overlaps">
        <div className="text-xs font-extrabold text-ink-soft">配音重疊檢查</div>
        {overlaps.length ? (
          <>
            <ul className="mt-2 space-y-1">
              {overlaps.slice(0, 8).map((o) => (
                <li key={o.second}>
                  <button className="w-full rounded-lg border border-line px-2 py-1.5 text-left text-xs hover:border-brand/40" onClick={() => useEditor.getState().select({ type: 'audio', id: o.second })}>
                    第 {o.at.toFixed(1)} 秒，兩段重疊 <b className="text-amber-700">{o.seconds.toFixed(1)} 秒</b>
                  </button>
                </li>
              ))}
            </ul>
            <Button size="sm" className="mt-2 w-full" onClick={separate}>
              全部往後順延（{overlaps.length} 處）
            </Button>
          </>
        ) : (
          <p className={hint}>目前沒有兩段人聲撞在一起。</p>
        )}
      </div>

      <Button variant="secondary" size="sm" className="mt-4 w-full" data-testid="export-voice" disabled={!!busy} onClick={exportVoice}>
        {busy === 'export-voice' && <Loader2 className="size-3.5 animate-spin" />}單獨匯出人聲（WAV）
      </Button>
    </div>
  );
}

/** 同一句話用幾個聲音各念一次，聽完再選 */
export function VoiceCompare({ voices, rate, isAI, reading, label, guard, sample, onPick }: VoiceSettings & { sample: string; onPick: (id: string) => void }) {
  const toast = useToast();
  const projectId = useEditor((s) => s.projectId)!;
  const busy = useVoiceJob((s) => s.busy);
  const [chosen, setChosen] = useState<string[]>([]);
  const [made, setMade] = useState<{ voice: string; url: string }[]>([]);
  const text = sample.trim() || '大家好，今天要跟你分享一個好地方。';

  const run = () => {
    if (!guard()) return;
    void runVoiceJob(
      'compare',
      async (signal) => {
        const r = await synthSentences(projectId, chosen.map((v) => ({ voice: v, rate: isAI(v) ? null : rate, text: reading(text) })), { signal, onProgress: setVoiceProgress });
        made.forEach((m) => URL.revokeObjectURL(m.url));
        setMade(r.parts.map((x, i) => ({ voice: chosen[i], url: URL.createObjectURL(encodeWav(x, x, VOICE_SR)) })));
      },
      (m) => toast(m, 'error'),
    );
  };

  return (
    <details className="text-xs" data-testid="voice-compare">
      <summary className="cursor-pointer font-semibold text-ink-soft">聲音比一比</summary>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">勾 2～4 個聲音，各念一次「{text.slice(0, 20)}{text.length > 20 ? '…' : ''}」。AI 人聲每個要等 30–60 秒。</p>
      <div className="mt-1.5 max-h-36 space-y-1 overflow-y-auto rounded-lg border border-line p-2">
        {voices.map((v) => (
          <label key={v.id} className="flex items-center gap-2">
            <input type="checkbox" className="accent-brand" checked={chosen.includes(v.id)} disabled={!chosen.includes(v.id) && chosen.length >= 4} onChange={(e) => setChosen(e.target.checked ? [...chosen, v.id] : chosen.filter((x) => x !== v.id))} />
            {label(v)}
          </label>
        ))}
      </div>
      <Button variant="secondary" size="sm" className="mt-2 w-full" disabled={!!busy || chosen.length < 2} onClick={run}>
        {busy === 'compare' && <Loader2 className="size-3.5 animate-spin" />}
        各念一次
      </Button>
      {made.map((m) => {
        const v = voices.find((x) => x.id === m.voice);
        return (
          <div key={m.voice} className="mt-1.5 flex items-center gap-2">
            <button className="rounded-lg border border-line p-1.5" aria-label={`試聽 ${v ? label(v) : m.voice}`} onClick={() => void new Audio(m.url).play()}>
              <Play className="size-3.5" />
            </button>
            <span className="min-w-0 flex-1 truncate">{v ? label(v) : m.voice}</span>
            <button className="font-bold text-brand" onClick={() => onPick(m.voice)}>
              用這個
            </button>
          </div>
        );
      })}
    </details>
  );
}

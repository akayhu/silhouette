import { useState } from 'react';
import { Crop, Eye, Loader2, ScanSearch, SquareDashedMousePointer, Trash2 } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { detectWatermarks } from '../../lib/erase';
import { addRegions, checkErase, cropOut, detectedDefaults, detectWindow, isCovered, placeName, placeOnly, PRESET_MAX, regionAt, regionName, SENSITIVITY_LABELS, type Sensitivity } from '../../lib/eraseTools';
import { formatTime, uid } from '../../lib/format';
import { overlayTransform, transformOf } from '../../lib/timeline';
import { canTrack } from '../../lib/trackObject';
import { trackRegionRelay } from '../../lib/trackErase';
import type { EraseMode, EraseRegion, MediaItem } from '../../lib/types';
import { Button, ProBadge, useToast, useUpgrade } from '../../components/ui';
import { Chips, Slider } from '../Inspector';
import { eraseTarget, updateErase } from '../EraseOverlay';
import { useEditor } from '../store';
import { ensureUnlocked } from '../locks';
import { cancelEraseJob, runEraseJob, savePresets, toggleFound, useErase } from './eraseJob';

const MODES: { id: EraseMode; label: string }[] = [
  { id: 'blur', label: '模糊' },
  { id: 'mosaic', label: '馬賽克' },
  { id: 'color', label: '色塊' },
];

const kindName = regionName;
const small = 'rounded-lg border border-line px-2 py-1 text-[11px] font-bold text-ink-soft hover:bg-sunken disabled:opacity-40';

export function ErasePanel({ onCompare }: { onCompare: (on: boolean) => void }) {
  const { user } = useAuth();
  const upgrade = useUpgrade();
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const time = useEditor((s) => s.time);
  const selection = useEditor((s) => s.selection);
  const editing = useEditor((s) => s.eraseEdit);
  const job = useErase((s) => s.job);
  const found = useErase((s) => s.found);
  const isPro = user?.plan === 'pro';
  const [sens, setSens] = useState<Sensitivity>('normal');
  const [scope, setScope] = useState<'all' | 'near'>('all');

  const target = eraseTarget(data, selection, time);
  const media = target ? data.media.find((m) => m.id === target.mediaId) : undefined;
  const regions = media?.erase ?? [];
  const uses = media ? [...data.clips, ...data.overlays].filter((c) => c.mediaId === media.id).length : 0;
  const isVideo = media?.kind === 'video';
  const issues = media ? checkErase([media], [...data.clips, ...data.overlays].map((c) => ({ mediaId: c.mediaId, in: c.in, out: c.out }))) : [];

  const guard = () => {
    if (!isPro) upgrade('智能全消是專業版功能。');
    return isPro && ensureUnlocked(target?.kind === 'overlay' ? 'overlay' : 'main');
  };
  const edit = (r: EraseRegion, patch: Partial<EraseRegion>) => {
    if (media && guard()) updateErase(media.id, (rs) => rs.map((x) => (x.id === r.id ? { ...x, ...patch } : x)));
  };

  const detect = () => {
    if (!guard() || !media || !target) return;
    useErase.setState({ found: null });
    const { id, url } = media;
    const { item } = target;
    void runEraseJob({ kind: 'detect', mediaId: id }, async (signal, progress) => {
      const [from, to] = detectWindow(item.in, item.out, target.source, scope);
      const { regions: hits, mostlyStatic } = await detectWatermarks(url, from, to, progress, signal, sens);
      signal.throwIfAborted();
      const existing = useEditor.getState().data.media.find((m) => m.id === id)?.erase ?? [];
      const fresh = hits.filter((r) => !isCovered(r, existing)).map((r) => ({ ...r, id: uid(), ...detectedDefaults(r.kind) }));
      if (!fresh.length) {
        toast(
          hits.length ? '找到的位置都已經框起來了' : mostlyStatic ? '畫面幾乎沒有變動，無法自動判斷，請改用手動框選' : '沒有偵測到固定的浮水印或字幕帶，可以改用手動框選',
          'info',
        );
        return;
      }
      useErase.setState({ found: { mediaId: id, items: fresh, checked: new Set(fresh.map((r) => r.id)) } });
      useEditor.getState().setEraseEdit(id);
    }, (message) => toast(message, 'error'));
  };

  const addFound = () => {
    if (!found || !guard()) return;
    const picked = found.items.filter((r) => found.checked.has(r.id));
    updateErase(found.mediaId, (rs) => [...rs, ...picked]);
    useErase.setState({ found: null });
    toast(`已加上 ${picked.length} 個框`, 'success');
  };

  return (
    <div className="p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-extrabold">智能全消</h2>
        {!isPro && <ProBadge />}
      </div>
      <p className="mt-1 text-xs text-ink-mute">框住要蓋掉的地方：浮水印、燒錄字幕，或車牌、路人臉、手機畫面。</p>

      {!media || !target || media.kind === 'audio' ? (
        <div className="mt-4 rounded-2xl border-2 border-dashed border-line p-6 text-center text-xs leading-relaxed text-ink-soft">
          把播放頭移到要處理的影片上，
          <br />
          或在時間軸點選主軌、疊加軌的片段。
        </div>
      ) : (
        <>
          <div className="mt-4 flex items-center gap-3 rounded-2xl bg-sunken/70 p-2.5">
            {media.thumb && <img src={media.thumb} alt="" className="h-10 w-14 rounded-lg object-cover" />}
            <div className="min-w-0">
              <div className="truncate text-sm font-bold">{media.name}</div>
              <div className="text-[11px] text-ink-mute">
                {target.kind === 'overlay' ? '疊加軌・' : ''}套用到這支素材的 {uses} 個片段
              </div>
            </div>
          </div>

          {job?.kind === 'detect' ? (
            <div className="mt-3 flex items-center gap-2 rounded-xl bg-brand-soft/60 p-2.5 text-xs" role="status" data-testid="erase-job">
              <Loader2 className="size-4 animate-spin text-brand" />
              <span className="flex-1">分析中 {Math.round(job.progress * 100)}%</span>
              <button type="button" className="font-bold text-brand hover:underline" onClick={cancelEraseJob}>取消</button>
            </div>
          ) : (
            <>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs" data-testid="detect-opts">
                <label className="block">
                  <span className="mb-1 block font-semibold text-ink-soft">靈敏度</span>
                  <select data-testid="detect-sens" className="h-8 w-full rounded-lg border border-line bg-surface px-1.5" value={sens} onChange={(e) => setSens(e.target.value as Sensitivity)}>
                    {(Object.keys(SENSITIVITY_LABELS) as Sensitivity[]).map((k) => <option key={k} value={k}>{SENSITIVITY_LABELS[k]}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-ink-soft">掃描範圍</span>
                  <select data-testid="detect-scope" className="h-8 w-full rounded-lg border border-line bg-surface px-1.5" value={scope} onChange={(e) => setScope(e.target.value as 'all' | 'near')}>
                    <option value="all">整個片段</option>
                    <option value="near">播放頭前後 10 秒</option>
                  </select>
                </label>
              </div>
              <Button variant="secondary" className="mt-2 w-full" onClick={detect} disabled={!!job || !isVideo}>
                <ScanSearch className="size-4" /> 自動偵測浮水印與字幕
              </Button>
              {sens === 'loose' && <p className="mt-1 text-[11px] text-ink-mute">寬鬆會多找到一些，也比較容易把背景誤當成浮水印，請勾選確認。</p>}
            </>
          )}
          {found?.mediaId === media.id && (
            <div className="mt-3 rounded-2xl bg-sun/20 p-3" data-testid="erase-found">
              <div className="text-xs font-extrabold">找到 {found.items.length} 個，勾選要蓋掉的</div>
              <ul className="mt-2 space-y-1">
                {found.items.map((r, i) => (
                  <li key={r.id}>
                    <label className="flex items-center gap-2 text-xs">
                      <input type="checkbox" className="accent-brand" checked={found.checked.has(r.id)} onChange={() => toggleFound(r.id)} />
                      偵測 {i + 1}：{kindName(r)}・{placeName(r)}
                    </label>
                  </li>
                ))}
              </ul>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Button variant="secondary" size="sm" onClick={() => useErase.setState({ found: null })}>不要</Button>
                <Button size="sm" onClick={addFound} disabled={!found.checked.size}>加上 {found.checked.size} 個</Button>
              </div>
            </div>
          )}
          <Button
            variant={editing === media.id ? 'primary' : 'secondary'}
            className="mt-2 w-full"
            onClick={() => guard() && useEditor.getState().setEraseEdit(editing === media.id ? null : media.id)}
          >
            <SquareDashedMousePointer className="size-4" />
            {editing === media.id ? '完成框選' : '手動框選'}
          </Button>

          {regions.length > 0 && (
            <>
              <ul className="mt-4 space-y-2">
                {regions.map((r, i) => (
                  <RegionCard key={r.id} region={r} index={i} media={media} target={target} guard={guard} edit={edit} />
                ))}
              </ul>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-line py-2 text-xs font-bold text-ink-soft select-none hover:bg-sunken active:bg-brand-soft active:text-brand"
                  onPointerDown={() => onCompare(true)}
                  onPointerUp={() => onCompare(false)}
                  onPointerLeave={() => onCompare(false)}
                >
                  <Eye className="size-3.5" /> 按住比較原圖
                </button>
                <button className="rounded-xl border border-line py-2 text-xs font-bold text-red-600 hover:bg-red-50" onClick={() => guard() && updateErase(media.id, () => [])}>
                  全部清除
                </button>
              </div>
            </>
          )}

          {issues.length > 0 && (
            <ul className="mt-3 space-y-0.5 rounded-xl bg-sun/20 px-3 py-2 text-[11px] font-bold text-[#8a6100]" data-testid="erase-issues">
              {issues.map((it, i) => <li key={i}>{it.name}：{it.reason}</li>)}
            </ul>
          )}

          <Reuse key={media.id} media={media} regions={regions} guard={guard} />

          <ul className="mt-4 space-y-1.5 text-[11px] leading-relaxed text-ink-soft">
            <li>・框稍微比要蓋的東西大一點，效果會更好</li>
            <li>・字幕帶面積大，用<b>色塊</b>比模糊乾淨，也可以直接讓新字幕加底色蓋過去</li>
            <li>・遮臉、車牌請用<b>色塊</b>或加強的<b>馬賽克</b>，匯出後自己看過一遍：跟隨可能跟丟</li>
          </ul>
        </>
      )}

      <p className="mt-4 rounded-xl bg-sun/20 px-3 py-2 text-[11px] leading-relaxed text-[#8a6100]">
        請只處理你自己拍攝、或已取得授權的影片。移除他人作品的浮水印再發佈，可能侵害著作權。
      </p>
    </div>
  );
}

type Target = NonNullable<ReturnType<typeof eraseTarget>>;

function RegionCard({ region: r, index, media, target, guard, edit }: { region: EraseRegion; index: number; media: MediaItem; target: Target; guard: () => boolean; edit: (r: EraseRegion, patch: Partial<EraseRegion>) => void }) {
  const toast = useToast();
  const job = useErase((s) => s.job);
  const { item, source } = target;
  const mode = r.mode === 'fill' ? 'mosaic' : r.mode;
  const timed = r.from !== undefined || r.to !== undefined;
  const tracking = job?.kind === 'track' && job.regionId === r.id ? job : null;
  /** 素材秒數 → 目前這個片段在時間軸上的時間 */
  const shown = (t: number) => formatTime(item.start + (Math.min(item.out, Math.max(item.in, t)) - item.in) / item.speed, true);
  const history = () => useEditor.getState().checkpoint();
  const slide = (patch: Partial<EraseRegion>) => updateErase(media.id, (rs) => rs.map((x) => (x.id === r.id ? { ...x, ...patch } : x)), false);
  const crop = !timed && !r.track ? cropOut(r, target.transform.crop) : null;

  const setRange = (patch: { from?: number; to?: number }) => {
    const from = 'from' in patch ? patch.from : r.from;
    const to = 'to' in patch ? patch.to : r.to;
    if (from !== undefined && to !== undefined && to - from < 0.1) return toast('結束要比開始晚', 'error');
    edit(r, patch);
  };

  const follow = () => {
    if (!guard()) return;
    const at = source;
    void runEraseJob({ kind: 'track', mediaId: media.id, regionId: r.id }, async (signal, progress) => {
      const result = await trackRegionRelay(media, r, at, item.in, item.out, progress, signal);
      signal.throwIfAborted();
      // 追蹤期間框被改過就不套用
      const now = useEditor.getState().data.media.find((m) => m.id === media.id)?.erase?.find((x) => x.id === r.id);
      if (!now || JSON.stringify(now) !== JSON.stringify(r)) return toast('追蹤期間這個框改過了，請再按一次', 'info');
      updateErase(media.id, (rs) => rs.map((x) => (x.id === r.id ? { ...x, track: result.track, lost: result.lost.length ? result.lost : undefined } : x)));
      if (result.lost.length) toast(`在 ${result.lost.map(shown).join('、')} 附近跟丟了，之後框停在原地，請檢查`, 'info');
      else toast(`已跟著移動（${shown(result.from)}–${shown(result.to)}）`, 'success');
    }, (message) => toast(message, 'error'));
  };

  /** 放大裁切：每個用到這支素材的片段都裁，框就不需要了 */
  const applyCrop = () => {
    const { data, commit } = useEditor.getState();
    const tracks: ('main' | 'overlay')[] = [];
    if (data.clips.some((c) => c.mediaId === media.id)) tracks.push('main');
    if (data.overlays.some((o) => o.mediaId === media.id)) tracks.push('overlay');
    if (!guard() || !ensureUnlocked(...tracks)) return;
    commit((d) => ({
      ...d,
      media: d.media.map((m) => (m.id === media.id ? { ...m, erase: (m.erase ?? []).filter((x) => x.id !== r.id) } : m)),
      clips: d.clips.map((c) => (c.mediaId !== media.id ? c : { ...c, transform: { ...transformOf(c), crop: cropOut(r, transformOf(c).crop) ?? transformOf(c).crop } })),
      overlays: d.overlays.map((o) => (o.mediaId !== media.id ? o : { ...o, transform: { ...overlayTransform(o), crop: cropOut(r, overlayTransform(o).crop) ?? overlayTransform(o).crop } })),
    }));
    toast('已放大裁切，不要的話可以按 ⌘Z 復原', 'success');
  };

  return (
    <li className="rounded-xl border border-line p-2.5" data-testid="erase-region">
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs font-bold">
          <span className="grid size-4 place-items-center rounded bg-coral text-[10px] text-white">{index + 1}</span>
          {kindName(r)}・{placeName(regionAt(r, source) ?? r)}
        </span>
        <button
          onClick={() => guard() && updateErase(media.id, (rs) => rs.filter((x) => x.id !== r.id))}
          className="rounded p-1 text-ink-mute hover:bg-red-50 hover:text-red-600"
          aria-label={`刪除區域 ${index + 1}`}
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
      <Chips options={MODES} value={mode} onChange={(next) => edit(r, { mode: next })} />
      <div className="mt-2 flex items-center gap-2 text-xs">
        <input aria-label={`框 ${index + 1} 的名字`} data-testid="erase-label" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs" placeholder="取個名字（選填）" maxLength={20} defaultValue={r.label ?? ''} onBlur={(e) => { const v = e.target.value.trim(); if (v !== (r.label ?? '')) edit(r, { label: v || undefined }); }} />
        <label className="flex shrink-0 items-center gap-1 font-semibold text-ink-soft">
          <input type="checkbox" className="accent-brand" data-testid="erase-off" checked={!!r.off} onChange={(e) => edit(r, { off: e.target.checked || undefined })} /> 暫時不蓋
        </label>
      </div>
      <details className="mt-2">
        <summary className="cursor-pointer text-[11px] font-bold text-brand">
          更多設定{timed ? '・限時' : ''}{r.track ? '・跟隨中' : ''}
        </summary>
        <div className="mt-2 space-y-3">
          <div>
            <div className="mb-1 text-xs font-semibold text-ink-soft">形狀</div>
            <Chips options={[{ id: 'rect', label: '矩形' }, { id: 'ellipse', label: '橢圓' }]} value={r.shape ?? 'rect'} onChange={(shape) => edit(r, { shape: shape === 'rect' ? undefined : shape })} />
          </div>
          {mode === 'color' ? (
            <label className="flex items-center gap-2 text-xs font-semibold text-ink-soft">
              顏色
              <input type="color" aria-label="色塊顏色" value={r.color ?? '#000000'} onFocus={history} onChange={(e) => slide({ color: e.target.value })} />
            </label>
          ) : (
            <Slider label={mode === 'blur' ? '模糊程度' : '格子大小'} value={r.strength ?? 1} min={0.5} max={3} step={0.1} format={(v) => `${Math.round(v * 100)}%`} onStart={history} onChange={(strength) => slide({ strength })} />
          )}
          <Slider label="邊緣柔化" value={r.feather ?? 0} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onStart={history} onChange={(feather) => slide({ feather })} />
          {media.kind === 'video' && (
            <div>
              <div className="mb-1 text-xs font-semibold text-ink-soft" data-testid="erase-time">
                出現時間：{timed ? `${shown(r.from ?? item.in)}–${shown(r.to ?? item.out)}` : '整支'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className={small} onClick={() => setRange({ from: source })}>從播放頭開始</button>
                <button type="button" className={small} onClick={() => setRange({ to: source })}>到播放頭結束</button>
                {timed && <button type="button" className={small} onClick={() => edit(r, { from: undefined, to: undefined })}>整支</button>}
              </div>
            </div>
          )}
          {timed && (
            <Slider label="出現與消失的漸變" value={r.fade ?? 0} min={0} max={2} step={0.1} format={(v) => (v ? `${v.toFixed(1)} 秒` : '直接出現')} onStart={history} onChange={(fade) => slide({ fade: fade || undefined })} />
          )}
          {media.kind === 'video' && (
            <div>
              <div className="mb-1 text-xs font-semibold text-ink-soft">跟著移動</div>
              {tracking ? (
                <div className="flex items-center gap-2 text-xs" role="status">
                  <Loader2 className="size-3.5 animate-spin text-brand" /> 追蹤中 {Math.round(tracking.progress * 100)}%
                  <button type="button" className="font-bold text-brand hover:underline" onClick={cancelEraseJob}>取消</button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" className={small} disabled={!!job || !canTrack(media)} onClick={follow}>
                    {r.track ? '從播放頭重新追蹤' : '開始追蹤'}
                  </button>
                  {r.track && <button type="button" className={small} onClick={() => edit(r, { ...(regionAt(r, source) ?? r), track: undefined, lost: undefined })}>停止跟隨</button>}
                </div>
              )}
              {!!r.lost?.length && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5" data-testid="erase-lost">
                  <span className="text-[11px] font-bold text-coral">跟丟的地方：</span>
                  {r.lost.slice(0, 6).map((t) => (
                    <button key={t} type="button" className={small} onClick={() => useEditor.getState().setTime(item.start + (Math.min(item.out, Math.max(item.in, t)) - item.in) / item.speed)}>{shown(t)}</button>
                  ))}
                </div>
              )}
              <p className="mt-1 text-[11px] text-ink-mute">先暫停在看得清楚的那一格、把框對準，再按追蹤；會一路接力追到片段頭尾（前後各最多約 90 秒），跟丟就停。</p>
            </div>
          )}
          {crop && (
            <button type="button" className={`${small} flex items-center gap-1`} onClick={applyCrop} data-testid="erase-crop">
              <Crop className="size-3" /> 改用放大裁掉（畫面放大 {Math.round((1 / (1 - Math.max(crop.l + crop.r, crop.t + crop.b)) - 1) * 100)}%）
            </button>
          )}
        </div>
      </details>
    </li>
  );
}

/** 把框套到其他素材，或存成常用位置 */
function Reuse({ media, regions, guard }: { media: MediaItem; regions: EraseRegion[]; guard: () => boolean }) {
  const toast = useToast();
  const all = useEditor((s) => s.data.media);
  const presets = useErase((s) => s.presets);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [name, setName] = useState('');
  const others = all.filter((m) => m.id !== media.id && m.kind !== 'audio' && !m.sticker);
  if (!regions.length && !presets.length) return null;

  const addTo = (ids: string[], incoming: EraseRegion[]) => {
    if (!guard()) return;
    useEditor.getState().commit((d) => ({ ...d, media: d.media.map((m) => (ids.includes(m.id) ? { ...m, erase: addRegions(m.erase ?? [], incoming, uid) } : m)) }));
  };

  return (
    <div className="mt-4 space-y-2">
      {regions.length > 0 && others.length > 0 && (
        <details className="rounded-xl border border-line p-2.5" data-testid="erase-copy">
          <summary className="cursor-pointer text-xs font-bold">套到其他素材</summary>
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
            {others.map((m) => (
              <li key={m.id}>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    className="accent-brand"
                    checked={picked.has(m.id)}
                    onChange={() => {
                      const next = new Set(picked);
                      next.has(m.id) ? next.delete(m.id) : next.add(m.id);
                      setPicked(next);
                    }}
                  />
                  <span className="min-w-0 truncate">{m.name}</span>
                </label>
              </li>
            ))}
          </ul>
          <Button
            size="sm"
            className="mt-2 w-full"
            disabled={!picked.size}
            onClick={() => {
              addTo([...picked], regions);
              toast(`已套到 ${picked.size} 支素材`, 'success');
              setPicked(new Set());
            }}
          >
            套到勾選的 {picked.size} 支
          </Button>
          <p className="mt-1 text-[11px] text-ink-mute">只帶位置和樣式，不帶出現時間和追蹤路徑。畫面比例不同的素材請檢查位置。</p>
        </details>
      )}
      <details className="rounded-xl border border-line p-2.5" data-testid="erase-presets">
        <summary className="cursor-pointer text-xs font-bold">常用位置（{presets.length}）</summary>
        {regions.length > 0 && (
          <form
            className="mt-2 flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              const label = name.trim() || `常用位置 ${presets.length + 1}`;
              if (presets.length >= PRESET_MAX && !presets.some((p) => p.name === label)) return toast(`最多存 ${PRESET_MAX} 組，先刪掉不用的`, 'info');
              savePresets([...presets.filter((p) => p.name !== label), { name: label, regions: regions.map(placeOnly) }]);
              setName('');
              toast(`已存成「${label}」`, 'success');
            }}
          >
            <input aria-label="常用位置名稱" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs outline-none focus:border-brand" placeholder="名稱" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className={small}>儲存目前的框</button>
          </form>
        )}
        <ul className="mt-2 space-y-1">
          {presets.map((p) => (
            <li key={p.name} className="flex items-center gap-1.5 text-xs">
              <span className="min-w-0 flex-1 truncate">{p.name}（{p.regions.length} 框）</span>
              <button type="button" className={small} onClick={() => addTo([media.id], p.regions)}>套用</button>
              <button type="button" className="rounded p-1 text-ink-mute hover:bg-red-50 hover:text-red-600" aria-label={`刪除常用位置 ${p.name}`} onClick={() => savePresets(presets.filter((x) => x.name !== p.name))}>
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

import { useState } from 'react';
import { Button, Modal, useToast } from '../components/ui';
import { BLOCK_MAX, BLOCK_MIN, BLOCK_PRESETS, blockName, clampSeconds, cleanHex, gradientLine, type BlockSpec } from '../lib/colorBlock';
import { uid } from '../lib/format';
import { saveLocalFile } from '../lib/localMedia';
import type { MediaItem } from '../lib/types';
import { addToTimeline } from './panels/MediaPanel';
import { useEditor } from './store';

const W = 1280;
const H = 720;

/** 把色塊畫成一張圖，之後當一般圖片素材用（所以可以調位置、加濾鏡、疊字幕） */
function render(spec: BlockSpec): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  if (spec.kind === 'solid') ctx.fillStyle = spec.color;
  else {
    const l = gradientLine(spec.angle);
    const g = ctx.createLinearGradient(l.x0 * W, l.y0 * H, l.x1 * W, l.y1 * H);
    g.addColorStop(0, spec.color);
    g.addColorStop(1, spec.color2);
    ctx.fillStyle = g;
  }
  ctx.fillRect(0, 0, W, H);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('畫不出色塊'))), 'image/png'));
}

/** 加入色塊或黑場：選純色或漸層、長度，放到主軌最後面 */
export function ColorBlockDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [spec, setSpec] = useState<BlockSpec>({ ...BLOCK_PRESETS[0].spec, seconds: 3 });
  const [busy, setBusy] = useState(false);
  const patch = (p: Partial<BlockSpec>) => setSpec((s) => ({ ...s, ...p }));
  const preview = spec.kind === 'solid' ? spec.color : `linear-gradient(${spec.angle}deg, ${spec.color}, ${spec.color2})`;

  const add = async () => {
    setBusy(true);
    try {
      const blob = await render(spec);
      const id = uid();
      const name = blockName(spec);
      const saved = await saveLocalFile(id, blob, `${name}.png`);
      const item: MediaItem = { id, name, kind: 'image', url: saved.url, duration: spec.seconds, width: W, height: H, origin: 'upload', local: saved.local };
      useEditor.getState().commit((d) => ({ ...d, media: [...d.media, item] }));
      addToTimeline(item, undefined, { in: 0, out: spec.seconds });
      toast(`已加入 ${spec.seconds} 秒的「${name}」，拖片段右緣可以調長短`, 'success');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose}>
      <h2 className="text-lg font-bold">加入色塊或黑場</h2>
      <p className="mt-1 text-xs text-ink-mute">純色或漸層的空白片段，可以當停頓、片頭底色，或疊上字幕當標題卡。</p>
      <div data-testid="block-preview" className="mt-3 h-24 rounded-xl border border-line" style={{ background: preview }} />
      <div className="mt-3 flex flex-wrap gap-1.5">
        {BLOCK_PRESETS.map((p) => (
          <button key={p.label} type="button" onClick={() => patch(p.spec)} data-testid={`block-preset-${p.label}`} className="rounded-lg border border-line px-2.5 py-1 text-xs font-semibold hover:border-brand">
            {p.label}
          </button>
        ))}
      </div>
      <div className="mt-3 flex gap-2" role="group" aria-label="色塊種類">
        {(['solid', 'gradient'] as const).map((k) => (
          <button key={k} type="button" aria-pressed={spec.kind === k} onClick={() => patch({ kind: k })} className={`flex-1 rounded-lg border px-3 py-1.5 text-sm font-semibold ${spec.kind === k ? 'border-brand bg-brand-soft text-brand' : 'border-line'}`}>
            {k === 'solid' ? '純色' : '漸層'}
          </button>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          {spec.kind === 'solid' ? '顏色' : '起點'}
          <input type="color" aria-label="顏色" value={spec.color} onChange={(e) => patch({ color: cleanHex(e.target.value, spec.color) })} className="h-8 w-10 cursor-pointer rounded border border-line" />
        </label>
        {spec.kind === 'gradient' && (
          <>
            <label className="flex items-center gap-2">
              終點
              <input type="color" aria-label="漸層終點顏色" value={spec.color2} onChange={(e) => patch({ color2: cleanHex(e.target.value, spec.color2) })} className="h-8 w-10 cursor-pointer rounded border border-line" />
            </label>
            <label className="flex flex-1 items-center gap-2">
              角度
              <input type="range" min={0} max={360} step={15} value={spec.angle} onChange={(e) => patch({ angle: Number(e.target.value) })} className="flex-1" aria-label="漸層角度" />
            </label>
          </>
        )}
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm">
        長度
        <input type="number" min={BLOCK_MIN} max={BLOCK_MAX} step={0.5} value={spec.seconds} onChange={(e) => patch({ seconds: clampSeconds(Number(e.target.value)) })} aria-label="色塊長度（秒）" className="h-9 w-20 rounded-lg border border-line bg-surface px-2" />
        秒
      </label>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>取消</Button>
        <Button onClick={() => void add()} disabled={busy} data-testid="block-add">加到時間軸</Button>
      </div>
    </Modal>
  );
}

/** 把片段的調色設定烘成 .cube：讓每一種顏色走一次跟預覽相同的流程，再讀回結果 */
import { gradeLut } from './colorCurves';
import { drawFilterOverlays, filterCss, resolveFilter, type ClipFilter } from './filters';
import { withTonal } from './filterExtra.ts';
import { scaleAdjust } from './adjustKit.ts';
import { cubeText, identityPixels } from './lookTools';
import { applyLut, loadLut, lutNow } from './luts';

const N = 33;

export async function lookToCube(filter: ClipFilter, title: string): Promise<string> {
  const input = document.createElement('canvas');
  input.width = N * N;
  input.height = N;
  input.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(identityPixels(N)), N * N, N), 0, 0);
  let source: CanvasImageSource = input;
  if (filter.lut) await loadLut(filter.lut);
  const cube = filter.lut ? lutNow(filter.lut) : undefined;
  if (filter.lut && !cube) throw new Error('找不到匯入的調色檔');
  const sf = scaleAdjust(filter);
  const grade = gradeLut(withTonal(sf.curves, sf.highlights, sf.shadows, sf), cube, sf.lutAmount ?? 1, sf.hsl, sf.wheels, { vibrance: (sf.vibrance ?? 0) / 100, dehaze: (sf.dehaze ?? 0) / 100 });
  if (grade) source = applyLut(input, N * N, N, grade.lut, grade.amount);
  const out = document.createElement('canvas');
  out.width = N * N;
  out.height = N;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  // 暗角、顆粒、銳化和位置有關，不是顏色對照表能表達的，匯出時不含
  const params = resolveFilter(filter);
  const colorOnly = params && { ...params, vignette: 0, grain: 0 };
  ctx.filter = filterCss(colorOnly) || 'none';
  ctx.drawImage(source, 0, 0);
  ctx.filter = 'none';
  drawFilterOverlays(ctx, 0, 0, out.width, out.height, colorOnly);
  return cubeText(ctx.getImageData(0, 0, out.width, out.height).data, N, title);
}

import { aspectSize } from './timeline';
import type { Aspect, ClipTransform } from './types';

/**
 * 分割畫面版型：一鍵把主軌片段跟疊加片段各自定位到畫面的一個區域（上下對分、左右對分、子母畫面），
 * 不用自己手動算位置和縮放。純幾何計算，跟畫面內容無關。
 */

export interface SplitRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SplitPreset {
  id: string;
  name: string;
  main: (W: number, H: number) => SplitRegion;
  overlay: (W: number, H: number) => SplitRegion;
  /** 第三格以後（三分、四宮格用）：依疊加軌的層數由低到高對應 */
  extra?: ((W: number, H: number) => SplitRegion)[];
}

export const SPLIT_PRESETS: SplitPreset[] = [
  { id: 'top-bottom', name: '上下對分', main: (W, H) => ({ x: 0, y: 0, w: W, h: H / 2 }), overlay: (W, H) => ({ x: 0, y: H / 2, w: W, h: H / 2 }) },
  { id: 'left-right', name: '左右對分', main: (W, H) => ({ x: 0, y: 0, w: W / 2, h: H }), overlay: (W, H) => ({ x: W / 2, y: 0, w: W / 2, h: H }) },
  { id: 'pip-br', name: '子母畫面（右下）', main: (W, H) => ({ x: 0, y: 0, w: W, h: H }), overlay: (W, H) => ({ x: W * 0.58, y: H * 0.58, w: W * 0.38, h: H * 0.38 }) },
  { id: 'pip-bl', name: '子母畫面（左下）', main: (W, H) => ({ x: 0, y: 0, w: W, h: H }), overlay: (W, H) => ({ x: W * 0.04, y: H * 0.58, w: W * 0.38, h: H * 0.38 }) },
  {
    id: 'three-rows',
    name: '上中下三等分',
    main: (W, H) => ({ x: 0, y: 0, w: W, h: H / 3 }),
    overlay: (W, H) => ({ x: 0, y: H / 3, w: W, h: H / 3 }),
    extra: [(W, H) => ({ x: 0, y: (H * 2) / 3, w: W, h: H / 3 })],
  },
  {
    id: 'three-cols',
    name: '左中右三等分',
    main: (W, H) => ({ x: 0, y: 0, w: W / 3, h: H }),
    overlay: (W, H) => ({ x: W / 3, y: 0, w: W / 3, h: H }),
    extra: [(W, H) => ({ x: (W * 2) / 3, y: 0, w: W / 3, h: H })],
  },
  {
    id: 'big-top-two',
    name: '上大下二',
    main: (W, H) => ({ x: 0, y: 0, w: W, h: H / 2 }),
    overlay: (W, H) => ({ x: 0, y: H / 2, w: W / 2, h: H / 2 }),
    extra: [(W, H) => ({ x: W / 2, y: H / 2, w: W / 2, h: H / 2 })],
  },
  {
    id: 'two-big-bottom',
    name: '上二下大',
    main: (W, H) => ({ x: 0, y: 0, w: W / 2, h: H / 2 }),
    overlay: (W, H) => ({ x: W / 2, y: 0, w: W / 2, h: H / 2 }),
    extra: [(W, H) => ({ x: 0, y: H / 2, w: W, h: H / 2 })],
  },
  {
    id: 'big-left-two',
    name: '左大右二',
    main: (W, H) => ({ x: 0, y: 0, w: W / 2, h: H }),
    overlay: (W, H) => ({ x: W / 2, y: 0, w: W / 2, h: H / 2 }),
    extra: [(W, H) => ({ x: W / 2, y: H / 2, w: W / 2, h: H / 2 })],
  },
  {
    id: 'grid-4',
    name: '四宮格',
    main: (W, H) => ({ x: 0, y: 0, w: W / 2, h: H / 2 }),
    overlay: (W, H) => ({ x: W / 2, y: 0, w: W / 2, h: H / 2 }),
    extra: [(W, H) => ({ x: 0, y: H / 2, w: W / 2, h: H / 2 }), (W, H) => ({ x: W / 2, y: H / 2, w: W / 2, h: H / 2 })],
  },
];

/** 版型一共有幾格（主軌 1 格 + 疊加幾格） */
export const splitCount = (p: SplitPreset) => 2 + (p.extra?.length ?? 0);

/** 把某個區域換算成「填滿（cover）那個區域」所需的 ClipTransform；sw/sh 是素材原始尺寸。
 * 一定要帶 clipRegion：來源長寬比跟區域差很多時（例如橫式素材配直式分割），單純縮放蓋不住、
 * 也可能蓋出區域外，一定要裁切才不會蓋到隔壁區域。 */
export function regionTransform(region: SplitRegion, sw: number, sh: number, W: number, H: number): ClipTransform {
  const coverBase = Math.max(W / sw, H / sh);
  const requiredBase = Math.max(region.w / sw, region.h / sh);
  const scale = coverBase > 0 ? requiredBase / coverBase : 1;
  const cx = region.x + region.w / 2;
  const cy = region.y + region.h / 2;
  return { x: (cx - W / 2) / W, y: (cy - H / 2) / H, scale, rotation: 0, fit: 'cover', clipRegion: { x: region.x / W, y: region.y / H, w: region.w / W, h: region.h / H } };
}

/** 算出套用某個版型時，主軌片段與疊加片段各自要用的 transform */
export function splitTransforms(preset: SplitPreset, aspect: Aspect, mainSize: { w: number; h: number }, overlaySize: { w: number; h: number }) {
  const { width: W, height: H } = aspectSize(aspect, 1080);
  return {
    main: regionTransform(preset.main(W, H), mainSize.w, mainSize.h, W, H),
    overlay: regionTransform(preset.overlay(W, H), overlaySize.w, overlaySize.h, W, H),
  };
}

/** 所有格子的區域（第 0 格是主軌，其餘依序是疊加片段） */
export function splitRegions(preset: SplitPreset, aspect: Aspect): SplitRegion[] {
  const { width: W, height: H } = aspectSize(aspect, 1080);
  return [preset.main(W, H), preset.overlay(W, H), ...(preset.extra ?? []).map((r) => r(W, H))];
}

/** 一次算出每一格要用的 transform：sizes[0] 是主軌素材尺寸，其餘是疊加素材尺寸 */
export function splitAll(preset: SplitPreset, aspect: Aspect, sizes: { w: number; h: number }[]): ClipTransform[] {
  const { width: W, height: H } = aspectSize(aspect, 1080);
  return splitRegions(preset, aspect).map((r, i) => regionTransform(r, sizes[i]?.w || W, sizes[i]?.h || H, W, H));
}

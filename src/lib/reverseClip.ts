/** 倒放的資料規則：換成倒過來編碼的新素材，並記住怎麼換回原本的 */
import type { Keyframe, VideoClip } from './types';

const mirror = (keyframes: Keyframe[] | undefined, at: (t: number) => number) => keyframes?.map((k) => ({ ...k, t: at(k.t) })).sort((a, b) => a.t - b.t);

/** clip 換成倒放素材（涵蓋原素材的 clip.in～clip.out） */
export function toReversed(clip: VideoClip, mediaId: string, duration: number): VideoClip {
  return {
    ...clip,
    mediaId,
    in: 0,
    out: duration,
    keyframes: mirror(clip.keyframes, (t) => clip.out - t),
    vocals: undefined,
    curve: undefined,
    reversed: { mediaId: clip.mediaId, from: clip.in, to: clip.out, vocals: clip.vocals },
  };
}

/** 還原：倒放之後裁短、分割過的部分，也對應回原素材的同一段 */
export function fromReversed(clip: VideoClip): VideoClip {
  const r = clip.reversed;
  if (!r) return clip;
  const { reversed: _, ...rest } = clip;
  return {
    ...rest,
    mediaId: r.mediaId,
    in: Math.max(r.from, r.to - clip.out),
    out: r.to - clip.in,
    keyframes: mirror(clip.keyframes, (t) => r.to - t),
    vocals: r.vocals,
    curve: undefined,
  };
}

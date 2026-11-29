/** 取出影片某一秒的原始畫面（定格用）：不含濾鏡和字幕，那些由片段自己套用 */
export function captureSourceFrame(url: string, at: number): Promise<{ blob: Blob; width: number; height: number; thumb: string }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    video.playsInline = true;
    const fail = () => reject(new Error('讀不到這一格畫面'));
    const timer = setTimeout(fail, 15_000);
    video.onerror = fail;
    video.onloadeddata = () => {
      video.currentTime = Math.max(0.001, Math.min(at, video.duration - 0.05));
    };
    video.onseeked = () => {
      clearTimeout(timer);
      // 長邊最多 1920，和匯出畫質相當
      const scale = Math.min(1, 1920 / Math.max(video.videoWidth, video.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
      const small = document.createElement('canvas');
      small.width = Math.max(1, Math.round((canvas.width * 240) / Math.max(canvas.width, canvas.height)));
      small.height = Math.max(1, Math.round((canvas.height * 240) / Math.max(canvas.width, canvas.height)));
      small.getContext('2d')!.drawImage(canvas, 0, 0, small.width, small.height);
      canvas.toBlob(
        (blob) => (blob ? resolve({ blob, width: canvas.width, height: canvas.height, thumb: small.toDataURL('image/jpeg', 0.7) }) : fail()),
        'image/jpeg',
        0.92,
      );
      video.removeAttribute('src');
    };
    video.src = url;
  });
}

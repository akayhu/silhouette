/** 預覽畫面的截圖：編輯器在畫面準備好時登記，素材面板要存目前這一格時呼叫 */
let capture: (() => Promise<Blob | null>) | null = null;

export const setFrameCapture = (fn: (() => Promise<Blob | null>) | null) => {
  capture = fn;
};

export const captureFrame = async (): Promise<Blob | null> => (capture ? capture() : null);

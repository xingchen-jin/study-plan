import { BG_BLOB_KEY } from './localfs';
import { idbDelKey, idbGetKey, idbSetKey } from '../db';

export const MAX_BG_EDGE = 2560;

async function decodeImage(file: Blob): Promise<{ src: CanvasImageSource; w: number; h: number; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      return { src: bmp, w: bmp.width, h: bmp.height, cleanup: () => bmp.close?.() };
    } catch {
      /* 回落到 <img> 解码 */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法读取图片'));
      el.src = url;
    });
    return {
      src: img,
      w: img.naturalWidth || img.width,
      h: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(url)
    };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/** 把用户选择的背景图压缩为 JPEG Blob（最长边不超过 2560，减小 IndexedDB 与复制体积） */
export async function prepareBackground(file: Blob): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件');
  const { src, w, h, cleanup } = await decodeImage(file);
  try {
    if (!w || !h) throw new Error('图片尺寸无效');
    const scale = Math.min(1, MAX_BG_EDGE / Math.max(w, h));
    const tw = Math.max(1, Math.round(w * scale));
    const th = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('当前环境无法处理图片');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, tw, th);
    ctx.drawImage(src, 0, 0, tw, th);
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    if (!out) throw new Error('图片压缩失败');
    return out;
  } finally {
    cleanup();
  }
}

export async function loadBackgroundBlob(): Promise<Blob | null> {
  const b = await idbGetKey<Blob>(BG_BLOB_KEY);
  return b instanceof Blob ? b : null;
}

export async function saveBackgroundBlob(blob: Blob): Promise<boolean> {
  return idbSetKey(BG_BLOB_KEY, blob);
}

export async function deleteBackgroundBlob(): Promise<void> {
  await idbDelKey(BG_BLOB_KEY);
}

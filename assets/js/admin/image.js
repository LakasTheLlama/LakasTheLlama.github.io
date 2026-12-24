/* =============================================================================
   Photo and PDF uploads.
   -----------------------------------------------------------------------------
   Photos are shrunk in the browser before upload (phone photos are often 5 MB+)
   so the public site stays fast: the longest side is limited to
   CONFIG.imageUpload.maxWidth and the photo is re-saved as WebP (or JPEG on
   older browsers). The rotation stored by phone cameras is applied first.
   PNG logos keep their transparent background.
   ============================================================================= */
import { CONFIG } from '../../../config.js';
import { slugify } from '../lib/format.js';
import { uploadBlob } from './api.js';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf' };

function checkSize(file) {
  const max = CONFIG.imageUpload.maxSizeMB;
  if (file.size > max * 1024 * 1024) {
    throw new Error(`That file is ${(file.size / 1048576).toFixed(1)} MB. The limit is ${max} MB - please choose a smaller one.`);
  }
}

const canvasBlob = (canvas, type, quality) => new Promise((r) => canvas.toBlob(r, type, quality));

/** Resize/compress an image File. Returns { blob, type, width, height }. */
export async function prepareImage(file) {
  if (!IMAGE_TYPES.includes(file.type)) {
    throw new Error('Please choose a photo in JPG, PNG, WebP or GIF format. (iPhone HEIC photos: share or export them as JPG first.)');
  }
  checkSize(file);
  // Animated GIFs would lose their animation, so they're uploaded as they are.
  if (file.type === 'image/gif') return { blob: file, type: file.type };

  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('That image couldn\'t be opened. It may be damaged - please try another.');
  }
  const max = CONFIG.imageUpload.maxWidth;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  let blob = await canvasBlob(canvas, 'image/webp', CONFIG.imageUpload.quality);
  if (!blob || blob.type !== 'image/webp') {
    // Browser can't make WebP: keep PNGs as PNG (transparency), others as JPEG.
    const fallback = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    blob = await canvasBlob(canvas, fallback, CONFIG.imageUpload.quality);
  }
  // If shrinking didn't help (already small and optimised), keep the original.
  if (scale === 1 && blob.size >= file.size) return { blob: file, type: file.type, width, height };
  return { blob, type: blob.type, width, height };
}

function storagePath(folder, name, type) {
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const base = slugify(name.replace(/\.[a-z0-9]+$/i, '')) || 'file';
  const rand = Math.random().toString(36).slice(2, 8);
  return `${folder}/${month}/${base}-${rand}.${EXT[type]}`;
}

/** Resize and upload a photo. Returns its public URL. */
export async function uploadImage(file, folder = 'images') {
  const { blob, type } = await prepareImage(file);
  return uploadBlob(blob, storagePath(folder, file.name, type), type);
}

/** Upload a PDF (policies, info pack). Returns its public URL. */
export async function uploadPdf(file, folder = 'documents') {
  if (file.type !== 'application/pdf') throw new Error('Please choose a PDF file.');
  checkSize(file);
  return uploadBlob(file, storagePath(folder, file.name, file.type), file.type);
}

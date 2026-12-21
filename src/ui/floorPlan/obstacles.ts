import { prepareInk, type InkImage } from '../../domain/wallDetection';
import { loadImageElement } from './loadFloorPlan';

/** Longest side of the analysed raster in px. */
const MAX_SIDE = 2500;

export interface PlanInk {
  image: InkImage;
  /** Raster px per plan px. */
  scale: number;
}

/** Analyse a floor plan image for wall detection (ink mask and stroke statistics). */
export async function analyzePlanInk(src: string): Promise<PlanInk> {
  const img = await loadImageElement(src);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D is not available');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  const lum = new Uint8Array(width * height);
  for (let i = 0, j = 0; j < lum.length; i += 4, j++) {
    lum[j] = Math.round(
      0.299 * (data[i] ?? 255) + 0.587 * (data[i + 1] ?? 255) + 0.114 * (data[i + 2] ?? 255),
    );
  }
  return { image: prepareInk(lum, width, height), scale };
}

import { detectWalls, prepareInk } from '../../domain/wallDetection';
import { loadImageElement } from './loadFloorPlan';

/** Longest side of the analysed raster in px. */
export const MAX_SIDE = 2500;

/** A plan prepared for wall detection; `detect` is cheap enough to re-run on slider changes. */
export interface WallSource {
  /** Raster size in px. */
  width: number;
  height: number;
  /** Raster px per plan px. */
  scale: number;
  /** Estimated minimum wall stroke (raster) or line width (vector) in plan px. */
  autoStroke: number | null;
  /** Wall mask of the raster for a minimum stroke / line width in plan px. */
  detect: (minStroke: number) => Uint8Array;
  /** Thick strokes of a raster image, or heavy lines of a vector PDF. */
  kind: 'raster' | 'vector';
}

/** Raster px per plan px for a plan of this size. */
export function analysisScale(width: number, height: number): number {
  return Math.min(1, MAX_SIDE / Math.max(width, height));
}

/** Analyse a floor plan image for wall detection (thick dark strokes). */
export async function analyzeRasterWalls(src: string): Promise<WallSource> {
  const img = await loadImageElement(src);
  const scale = analysisScale(img.naturalWidth, img.naturalHeight);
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
  const image = prepareInk(lum, width, height);
  return {
    width,
    height,
    scale,
    autoStroke: image.autoThickness === null ? null : image.autoThickness / scale,
    detect: (minStroke) => detectWalls(image, minStroke * scale),
    kind: 'raster',
  };
}

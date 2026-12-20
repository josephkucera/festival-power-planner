import { darknessByCell } from '../../domain/routing';
import { loadImageElement } from './loadFloorPlan';

/** Luminance below which a sample counts as dark drawing (0–255). */
const DARK_LUMINANCE = 110;
/** Canvas side limit for sampling. */
const MAX_SIDE = 4096;

/**
 * Darkness (0–1) of each grid cell of a floor plan image. The image is sampled at up to
 * 4×4 samples per cell; each sample is dark or light.
 */
export async function sampleDarkness(
  src: string,
  cols: number,
  rows: number,
  /** Cell size in image px. */
  cell: number,
): Promise<Float32Array> {
  const img = await loadImageElement(src);
  const factor = Math.max(1, Math.min(4, Math.floor(MAX_SIDE / cols), Math.floor(MAX_SIDE / rows)));
  const width = cols * factor;
  const height = rows * factor;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D is not available');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // The grid may extend past the image by part of a cell; keep the image scale exact.
  const samplesPerPx = factor / cell;
  ctx.drawImage(img, 0, 0, img.naturalWidth * samplesPerPx, img.naturalHeight * samplesPerPx);
  const { data } = ctx.getImageData(0, 0, width, height);
  const samples = new Uint8Array(width * height);
  for (let i = 0, j = 0; j < samples.length; i += 4, j++) {
    const lum =
      0.299 * (data[i] ?? 255) + 0.587 * (data[i + 1] ?? 255) + 0.114 * (data[i + 2] ?? 255);
    samples[j] = lum < DARK_LUMINANCE ? 1 : 0;
  }
  return darknessByCell(samples, cols, rows, factor);
}

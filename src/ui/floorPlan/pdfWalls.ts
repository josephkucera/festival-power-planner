import { removeShort, wallLineWeight, type LineWeight } from '../../domain/wallDetection';
import { documentFor } from './pdfDetail';
import type { WallSource } from './obstacles';

/** Record px per plan px: line widths are measured well above pdf.js's 1 px minimum. */
const RECORD_FACTOR = 4;
/** Luminance (0–255) below which a line counts as dark drawing; colours are annotations. */
const DARK_LUMINANCE = 100;
/** Detected wall lines are drawn at least this wide in the analysed raster (px). */
const MIN_DRAWN_WIDTH = 1.5;
/** A wall line must be at least this many times longer than it is wide. */
const MIN_LENGTH_FACTOR = 8;
/** Vector drawings with fewer dark lines are treated as scans. */
const MIN_LINES = 50;

interface Line {
  path: Path2D;
  /** Canvas transform at stroke time, in record px. */
  transform: DOMMatrix;
  /** Line width in plan px; Infinity for filled shapes. */
  width: number;
  fill: boolean;
}

function luminance(style: unknown): number | null {
  if (typeof style !== 'string') return null;
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(style);
  if (m?.[1] && m[2] && m[3]) {
    return 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16);
  }
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(style);
  if (rgb) return 0.299 * Number(rgb[1]) + 0.587 * Number(rgb[2]) + 0.114 * Number(rgb[3]);
  return null;
}

const scaleOf = (t: DOMMatrix) => Math.sqrt(Math.abs(t.a * t.d - t.b * t.c));

/**
 * Collect the dark, solid lines and dark fills of a PDF page with their real widths. The page
 * is "rendered" into a 1×1 canvas whose drawing calls are intercepted, so nothing is
 * rasterised; widths are measured at RECORD_FACTOR × the plan resolution.
 */
async function recordLines(data: string, pageNumber: number, planWidth: number): Promise<Line[]> {
  const doc = await documentFor(data);
  const page = await doc.getPage(pageNumber);
  const unit = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: (planWidth / unit.width) * RECORD_FACTOR });
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');
  const lines: Line[] = [];
  const dark = (style: unknown) => {
    const lum = luminance(style);
    return lum !== null && lum < DARK_LUMINANCE;
  };
  // pdf.js draws through this very context object, so instance methods intercept its calls.
  ctx.stroke = function (this: CanvasRenderingContext2D, path?: Path2D) {
    if (!path || this.getLineDash().length > 0 || !dark(this.strokeStyle)) return;
    const transform = this.getTransform();
    const width = (this.lineWidth * scaleOf(transform)) / RECORD_FACTOR;
    lines.push({ path, transform, width, fill: false });
  } as CanvasRenderingContext2D['stroke'];
  ctx.fill = function (this: CanvasRenderingContext2D, path?: Path2D | CanvasFillRule) {
    if (!(path instanceof Path2D) || !dark(this.fillStyle)) return;
    lines.push({ path, transform: this.getTransform(), width: Infinity, fill: true });
  } as CanvasRenderingContext2D['fill'];
  ctx.fillText = () => undefined;
  ctx.strokeText = () => undefined;
  ctx.drawImage = () => undefined;
  await page.render({ canvas, viewport, background: 'white' }).promise;
  page.cleanup();
  return lines;
}

/** Line widths (rounded to 1/8 plan px) and how often they are used. */
function lineWeights(lines: readonly Line[]): LineWeight[] {
  const counts = new Map<number, number>();
  for (const l of lines) {
    if (l.fill) continue;
    const w = Math.round(l.width * 8) / 8;
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  return [...counts].map(([width, count]) => ({ width, count }));
}

/**
 * Walls of a vector PDF: lines drawn with the heavier pen (and dark filled shapes), rendered
 * into a raster of the analysis size. Null for a scanned PDF without enough vector lines.
 */
export async function analyzePdfWalls(params: {
  data: string;
  pageNumber: number;
  planWidth: number;
  planHeight: number;
  /** Raster px per plan px. */
  scale: number;
}): Promise<WallSource | null> {
  const { data, pageNumber, planWidth, planHeight, scale } = params;
  const lines = await recordLines(data, pageNumber, planWidth);
  if (lines.filter((l) => !l.fill).length < MIN_LINES) return null;
  const autoStroke = wallLineWeight(lineWeights(lines));
  const width = Math.max(1, Math.round(planWidth * scale));
  const height = Math.max(1, Math.round(planHeight * scale));
  const toRaster = new DOMMatrix().scale(scale / RECORD_FACTOR);

  const detect = (minWidth: number): Uint8Array => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D is not available');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'black';
    ctx.fillStyle = 'black';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const line of lines) {
      if (line.width < minWidth) continue;
      const t = toRaster.multiply(line.transform);
      ctx.setTransform(t);
      if (line.fill) {
        ctx.fill(line.path);
      } else {
        ctx.lineWidth = Math.max(line.width * scale, MIN_DRAWN_WIDTH) / scaleOf(t);
        ctx.stroke(line.path);
      }
    }
    const pixels = ctx.getImageData(0, 0, width, height).data;
    const mask = new Uint8Array(width * height);
    for (let i = 0; i < mask.length; i++) mask[i] = (pixels[i * 4] ?? 255) < 128 ? 1 : 0;
    const drawn = Math.max(minWidth * scale, MIN_DRAWN_WIDTH);
    removeShort(mask, width, height, MIN_LENGTH_FACTOR * drawn);
    return mask;
  };

  return { width, height, scale, autoStroke, detect, kind: 'vector' };
}

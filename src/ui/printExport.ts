import {
  PAPER_SIZES,
  printableArea,
  tileGrid,
  tileName,
  type PaperFormat,
  type PaperSize,
  type PlanPrintLayout,
  type PrintTile,
} from '../domain/printLayout';

/** One A4 sheet of a plan split into sheets. Sizes in mm. */
export interface PrintSheet extends PrintTile {
  name: string;
  src: string;
}

/** The plan prepared for printing: images as object URLs, sizes in mm. */
export interface PrintPlan {
  format: PaperFormat;
  paper: PaperSize;
  title: string;
  /** Whole plan (an overview when split into sheets). */
  image: string;
  widthMm: number;
  heightMm: number;
  /** A4 sheets; empty when the plan is printed on one page. */
  sheets: PrintSheet[];
}

/** Overview images do not need print resolution. */
const OVERVIEW_WIDTH = 3000;

function toUrl(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve) =>
    canvas.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : canvas.toDataURL())),
  );
}

function part(source: HTMLCanvasElement, x: number, y: number, w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  canvas.getContext('2d')?.drawImage(source, x, y, w, h, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function buildPrintPlan(
  canvas: HTMLCanvasElement,
  layout: PlanPrintLayout,
  format: PaperFormat,
  split: boolean,
  title: string,
): Promise<PrintPlan> {
  const base = {
    format,
    paper: PAPER_SIZES[format],
    title,
    widthMm: layout.widthMm,
    heightMm: layout.heightMm,
  };
  if (!split) return { ...base, image: await toUrl(canvas), sheets: [] };
  const pxPerMm = canvas.width / layout.widthMm;
  const sheets: PrintSheet[] = [];
  for (const tile of tileGrid(layout.widthMm, layout.heightMm, printableArea(PAPER_SIZES.A4))) {
    const src = await toUrl(
      part(canvas, tile.x * pxPerMm, tile.y * pxPerMm, tile.width * pxPerMm, tile.height * pxPerMm),
    );
    sheets.push({ ...tile, name: tileName(tile), src });
  }
  const scale = Math.min(1, OVERVIEW_WIDTH / canvas.width);
  const overview = document.createElement('canvas');
  overview.width = Math.round(canvas.width * scale);
  overview.height = Math.round(canvas.height * scale);
  overview.getContext('2d')?.drawImage(canvas, 0, 0, overview.width, overview.height);
  return { ...base, image: await toUrl(overview), sheets };
}

export function releasePrintPlan(plan: PrintPlan | null) {
  if (!plan) return;
  for (const url of [plan.image, ...plan.sheets.map((s) => s.src)]) {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
  }
}

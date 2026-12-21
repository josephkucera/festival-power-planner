import type { Rect } from './geometry';

/**
 * Print layout of the plan: which paper, at what scale, how large the exported image is and,
 * optionally, how it is split into A4 sheets. Sizes on paper are in mm.
 */

export type PaperFormat = 'A4' | 'A3' | 'A2' | 'A1';

export const PAPER_FORMATS: readonly PaperFormat[] = ['A4', 'A3', 'A2', 'A1'];

export interface PaperSize {
  /** mm, landscape */
  width: number;
  height: number;
}

/** Landscape sizes in mm. */
export const PAPER_SIZES: Record<PaperFormat, PaperSize> = {
  A4: { width: 297, height: 210 },
  A3: { width: 420, height: 297 },
  A2: { width: 594, height: 420 },
  A1: { width: 841, height: 594 },
};

/** Page margin in mm (all sides). */
export const PRINT_MARGIN_MM = 8;
/** Height reserved for the caption above the plan, in mm. */
export const PRINT_CAPTION_MM = 7;
/** Overlap of neighbouring A4 sheets when the plan is split, in mm. */
export const TILE_OVERLAP_MM = 10;

/**
 * Size of one "screen pixel" of plan symbols on paper, in mm. Symbols, labels and line widths
 * are drawn this large whatever the zoom, so a larger paper gives the plan more room.
 */
export const SYMBOL_PX_MM = 0.3;

/** Area left for the plan on a landscape page, in mm. */
export function printableArea(paper: PaperSize): PaperSize {
  return {
    width: paper.width - 2 * PRINT_MARGIN_MM,
    height: paper.height - 2 * PRINT_MARGIN_MM - PRINT_CAPTION_MM,
  };
}

export interface PlanPrintLayout {
  /** Paper mm per plan px. */
  mmPerPlanPx: number;
  /** Size of the plan on paper in mm. */
  widthMm: number;
  heightMm: number;
  /** Size of the exported image in px. */
  imageWidth: number;
  imageHeight: number;
  /** Plan px per symbol px: the size of markers in the export. */
  symbolPx: number;
}

export interface ImageLimits {
  /** Resolution never exceeds this. */
  maxDpi: number;
  /** Maximum image area in px (memory and browser canvas limits). */
  maxPixels: number;
  /** Maximum image side in px. */
  maxSide: number;
}

export const DEFAULT_IMAGE_LIMITS: ImageLimits = {
  maxDpi: 300,
  maxPixels: 40_000_000,
  maxSide: 16_000,
};

/** Fit a plan region (plan px) onto the printable area of a landscape page. */
export function planPrintLayout(
  region: Rect,
  paper: PaperSize,
  limits: ImageLimits = DEFAULT_IMAGE_LIMITS,
): PlanPrintLayout {
  const area = printableArea(paper);
  const mmPerPlanPx = Math.min(area.width / region.width, area.height / region.height);
  const widthMm = region.width * mmPerPlanPx;
  const heightMm = region.height * mmPerPlanPx;
  const inches = (widthMm / 25.4) * (heightMm / 25.4);
  const dpi = Math.min(
    limits.maxDpi,
    Math.sqrt(limits.maxPixels / inches),
    (limits.maxSide * 25.4) / Math.max(widthMm, heightMm),
  );
  return {
    mmPerPlanPx,
    widthMm,
    heightMm,
    imageWidth: Math.max(1, Math.round((widthMm / 25.4) * dpi)),
    imageHeight: Math.max(1, Math.round((heightMm / 25.4) * dpi)),
    symbolPx: SYMBOL_PX_MM / mmPerPlanPx,
  };
}

export interface PrintTile {
  row: number;
  column: number;
  /** Part of the plan image on this sheet, in mm from its top-left corner. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Split an image of `widthMm` × `heightMm` into sheets of at most `sheet` (mm) each, neighbours
 * overlapping by `overlap` mm so the sheets can be taped together. The grid is centred: all
 * sheets of a row or column have the same size.
 */
export function tileGrid(
  widthMm: number,
  heightMm: number,
  sheet: PaperSize,
  overlap: number = TILE_OVERLAP_MM,
): PrintTile[] {
  const split = (total: number, size: number) => {
    const count = total <= size ? 1 : Math.ceil((total - overlap) / (size - overlap));
    const part = count === 1 ? total : (total + (count - 1) * overlap) / count;
    return Array.from({ length: count }, (_, i) => ({ start: i * (part - overlap), size: part }));
  };
  const columns = split(widthMm, sheet.width);
  const rows = split(heightMm, sheet.height);
  return rows.flatMap((r, row) =>
    columns.map((c, column) => ({
      row,
      column,
      x: c.start,
      y: r.start,
      width: c.size,
      height: r.size,
    })),
  );
}

/** Sheet name like "B3": row letter, column number. */
export function tileName(tile: Pick<PrintTile, 'row' | 'column'>): string {
  return `${String.fromCharCode(65 + tile.row)}${tile.column + 1}`;
}

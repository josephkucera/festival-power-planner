import { describe, expect, it } from 'vitest';
import {
  PAPER_SIZES,
  planPrintLayout,
  printableArea,
  SYMBOL_PX_MM,
  tileGrid,
  tileName,
} from '../src/domain/printLayout';

describe('plan print layout', () => {
  it('fits a wide region to the printable width of the page', () => {
    const area = printableArea(PAPER_SIZES.A3);
    const layout = planPrintLayout({ x: 0, y: 0, width: 2000, height: 500 }, PAPER_SIZES.A3);
    expect(layout.widthMm).toBeCloseTo(area.width);
    expect(layout.heightMm).toBeCloseTo(area.width / 4);
    // Symbols keep their size on paper: one symbol px is SYMBOL_PX_MM.
    expect(layout.symbolPx * layout.mmPerPlanPx).toBeCloseTo(SYMBOL_PX_MM);
  });

  it('fits a tall region to the printable height', () => {
    const area = printableArea(PAPER_SIZES.A4);
    const layout = planPrintLayout({ x: 0, y: 0, width: 100, height: 1000 }, PAPER_SIZES.A4);
    expect(layout.heightMm).toBeCloseTo(area.height);
  });

  it('gives larger paper more room: smaller symbols relative to the plan', () => {
    const region = { x: 0, y: 0, width: 3000, height: 2000 };
    const a4 = planPrintLayout(region, PAPER_SIZES.A4);
    const a1 = planPrintLayout(region, PAPER_SIZES.A1);
    expect(a1.symbolPx).toBeLessThan(a4.symbolPx / 2.5);
  });

  it('limits the image resolution and size', () => {
    const region = { x: 0, y: 0, width: 3000, height: 2000 };
    const a4 = planPrintLayout(region, PAPER_SIZES.A4);
    expect(a4.imageWidth).toBeCloseTo((a4.widthMm / 25.4) * 300, -1);
    const a1 = planPrintLayout(region, PAPER_SIZES.A1);
    expect(a1.imageWidth * a1.imageHeight).toBeLessThanOrEqual(40_000_000 * 1.001);
    expect(a1.imageWidth / a1.imageHeight).toBeCloseTo(1.5, 2);
  });
});

describe('tile grid', () => {
  const sheet = { width: 281, height: 187 };

  it('uses one sheet when the plan fits', () => {
    expect(tileGrid(200, 100, sheet)).toEqual([
      { row: 0, column: 0, x: 0, y: 0, width: 200, height: 100 },
    ]);
  });

  it('covers the plan with overlapping, equal sheets', () => {
    const tiles = tileGrid(800, 400, sheet, 10);
    const columns = Math.max(...tiles.map((t) => t.column)) + 1;
    const rows = Math.max(...tiles.map((t) => t.row)) + 1;
    expect([rows, columns]).toEqual([3, 3]);
    for (const t of tiles) {
      expect(t.width).toBeLessThanOrEqual(sheet.width);
      expect(t.height).toBeLessThanOrEqual(sheet.height);
    }
    const last = tiles.at(-1);
    expect((last?.x ?? 0) + (last?.width ?? 0)).toBeCloseTo(800);
    expect((last?.y ?? 0) + (last?.height ?? 0)).toBeCloseTo(400);
    const [a, b] = tiles;
    expect((a?.x ?? 0) + (a?.width ?? 0) - (b?.x ?? 0)).toBeCloseTo(10);
  });

  it('names sheets by row letter and column number', () => {
    expect(tileName({ row: 1, column: 2 })).toBe('B3');
  });
});

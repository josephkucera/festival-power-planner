import { describe, expect, it } from 'vitest';
import {
  detectWalls,
  distanceTransform,
  estimateWallThickness,
  maskCoverage,
  otsuThreshold,
  prepareInk,
  removeShort,
  wallLineWeight,
} from '../src/domain/wallDetection';

/** White raster with black rectangles drawn on it. */
class Raster {
  readonly lum: Uint8Array;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.lum = new Uint8Array(width * height).fill(255);
  }
  rect(x: number, y: number, w: number, h: number, value = 0) {
    for (let yy = y; yy < y + h; yy++)
      for (let xx = x; xx < x + w; xx++) this.lum[yy * this.width + xx] = value;
    return this;
  }
}

const count = (mask: Uint8Array, x: number, y: number, w: number, h: number, width: number) => {
  let n = 0;
  for (let yy = y; yy < y + h; yy++)
    for (let xx = x; xx < x + w; xx++) n += mask[yy * width + xx] ?? 0;
  return n;
};

/**
 * A room: 10 px walls with a door, plus what must not count as walls: thin lines
 * (dimensions, furniture, hatching), bold "letters" and dots.
 */
function room(): Raster {
  const r = new Raster(400, 300);
  r.rect(20, 20, 360, 10); // top wall
  r.rect(20, 270, 360, 10); // bottom wall
  r.rect(20, 20, 10, 260); // left wall
  r.rect(370, 20, 10, 260); // right wall
  r.rect(200, 20, 10, 100); // inner wall …
  r.rect(200, 170, 10, 110); // … with a door at y 120–170
  r.rect(40, 60, 140, 1); // thin dimension line
  r.rect(40, 200, 1, 50); // thin furniture outline
  for (let i = 0; i < 12; i++) r.rect(230 + i * 6, 200, 2, 50); // hatching
  for (let i = 0; i < 5; i++) r.rect(60 + i * 16, 100, 8, 24); // bold letters
  r.rect(300, 100, 12, 12); // dot / column symbol
  return r;
}

describe('wall detection', () => {
  it('splits dark drawing from the background', () => {
    const lum = Uint8Array.from([0, 10, 20, 240, 250, 255]);
    const t = otsuThreshold(lum);
    expect(t).toBeGreaterThanOrEqual(20);
    expect(t).toBeLessThan(240);
  });

  it('measures the distance to the background', () => {
    // A vertical 5 px wide stroke, 11 rows high: the centre is 3 px from the background.
    const mask = new Uint8Array(7 * 11);
    for (let y = 0; y < 11; y++) for (let x = 1; x <= 5; x++) mask[y * 7 + x] = 1;
    const d = distanceTransform(mask, 7, 11);
    expect([...d.slice(5 * 7, 6 * 7)]).toEqual([0, 3, 6, 9, 6, 3, 0]);
    // Outside the image counts as background unless told otherwise.
    expect(d[3]).toBe(3);
    expect(distanceTransform(mask, 7, 11, true)[3]).toBe(9);
  });

  it('estimates the wall stroke between thin lines and thick walls', () => {
    const r = room();
    const ink = prepareInk(r.lum, r.width, r.height);
    const t = estimateWallThickness(ink.dist, r.width, r.height);
    expect(t).toBe(ink.autoThickness);
    // Thin lines are 1–2 px, walls 10 px.
    expect(t).toBeGreaterThanOrEqual(3);
    expect(t).toBeLessThanOrEqual(8);
  });

  it('keeps thick walls and drops thin lines, letters and dots', () => {
    const r = room();
    const ink = prepareInk(r.lum, r.width, r.height);
    const mask = detectWalls(ink, ink.autoThickness ?? 0);
    const w = r.width;
    expect(count(mask, 20, 20, 360, 10, w)).toBe(3600); // whole top wall
    expect(count(mask, 200, 30, 10, 90, w)).toBe(900); // inner wall
    expect(count(mask, 200, 125, 10, 40, w)).toBe(0); // door stays open
    expect(count(mask, 40, 60, 140, 1, w)).toBe(0); // dimension line
    expect(count(mask, 40, 200, 1, 50, w)).toBe(0); // furniture
    expect(count(mask, 230, 200, 72, 50, w)).toBe(0); // hatching
    expect(count(mask, 60, 100, 72, 24, w)).toBe(0); // bold letters
    expect(count(mask, 300, 100, 12, 12, w)).toBe(0); // dot
  });

  it('detects walls on a plan with no thin lines at all', () => {
    const r = new Raster(200, 200).rect(10, 10, 180, 8).rect(10, 10, 8, 180);
    const ink = prepareInk(r.lum, r.width, r.height);
    const mask = detectWalls(ink, ink.autoThickness ?? 0);
    expect(count(mask, 10, 10, 180, 8, r.width)).toBe(1440);
  });

  it('finds no walls on a plan of thin lines only', () => {
    const r = new Raster(200, 200);
    for (let i = 0; i < 10; i++) r.rect(10, 10 + i * 18, 180, 1).rect(10 + i * 18, 10, 1, 180);
    const ink = prepareInk(r.lum, r.width, r.height);
    expect([...detectWalls(ink, ink.autoThickness ?? 0)].some(Boolean)).toBe(false);
  });

  it('follows a manual thickness', () => {
    const r = room();
    const ink = prepareInk(r.lum, r.width, r.height);
    // Thicker than the walls: nothing left.
    expect([...detectWalls(ink, 14)].some(Boolean)).toBe(false);
  });

  it('maps the mask to cell coverage', () => {
    // 4×2 mask at 2 samples per plan px, cells of 1 plan px: 2×1 cells.
    const mask = Uint8Array.from([1, 1, 0, 0, 1, 0, 0, 0]);
    expect([...maskCoverage(mask, 4, 2, 2, 2, 1, 1)]).toEqual([0.75, 0]);
    // Cells smaller than a sample take the sample under their centre.
    expect([...maskCoverage(Uint8Array.from([1, 0]), 2, 1, 0.5, 4, 1, 1)]).toEqual([1, 1, 0, 0]);
  });

  it('finds the heavy pen of a vector drawing', () => {
    // Widths measured in a real plan: thin lines, a few odd ones, walls with the heavy pen.
    const t = wallLineWeight([
      { width: 0.25, count: 13252 },
      { width: 0.375, count: 4 },
      { width: 0.625, count: 1 },
      { width: 0.8125, count: 924 },
    ]);
    expect(t).toBeGreaterThan(0.375);
    expect(t).toBeLessThan(0.8125);
    // One pen only, or no clearly heavier group: no walls to find.
    expect(wallLineWeight([{ width: 0.25, count: 100 }])).toBeNull();
    expect(
      wallLineWeight([
        { width: 0.25, count: 100 },
        { width: 0.3, count: 100 },
      ]),
    ).toBeNull();
    expect(wallLineWeight([])).toBeNull();
  });

  it('drops short marks from a line mask', () => {
    const w = 50;
    const mask = new Uint8Array(w * 10);
    for (let x = 0; x < 40; x++) mask[2 * w + x] = 1; // long line
    mask[7 * w + 3] = 1; // dot
    for (let x = 10; x < 14; x++) mask[7 * w + x] = 1; // short tick
    removeShort(mask, w, 10, 8);
    expect(mask.reduce((a, b) => a + b, 0)).toBe(40);
  });
});

import { describe, expect, it } from 'vitest';
import {
  boundingRect,
  clipRect,
  polylineLength,
  rectContains,
  rectFromPoints,
  routeLengthMeters,
  scaleFromCalibration,
} from '../src/domain/geometry';

describe('geometry', () => {
  it('measures a polyline', () => {
    expect(polylineLength([])).toBe(0);
    expect(
      polylineLength([
        { x: 0, y: 0 },
        { x: 3, y: 4 },
        { x: 3, y: 10 },
      ]),
    ).toBe(11);
  });

  it('calibrates scale from a known segment', () => {
    const scale = scaleFromCalibration({ x: 0, y: 0 }, { x: 200, y: 0 }, 10);
    expect(scale.metersPerPixel).toBe(0.05);
    expect(
      routeLengthMeters(
        [
          { x: 0, y: 0 },
          { x: 0, y: 100 },
        ],
        scale,
      ),
    ).toBe(5);
  });

  it('rejects a degenerate calibration', () => {
    expect(() => scaleFromCalibration({ x: 1, y: 1 }, { x: 1, y: 1 }, 5)).toThrow(RangeError);
    expect(() => scaleFromCalibration({ x: 0, y: 0 }, { x: 1, y: 0 }, 0)).toThrow(RangeError);
  });
});

describe('rectangles', () => {
  it('builds a rect from points in any drag direction', () => {
    expect(rectFromPoints({ x: 50, y: 40 }, { x: 10, y: 100 })).toEqual({
      x: 10,
      y: 40,
      width: 40,
      height: 60,
    });
  });

  it('clips a rect to bounds', () => {
    const bounds = { x: 0, y: 0, width: 100, height: 100 };
    expect(clipRect({ x: -20, y: 50, width: 50, height: 80 }, bounds)).toEqual({
      x: 0,
      y: 50,
      width: 30,
      height: 50,
    });
    expect(clipRect({ x: 200, y: 0, width: 10, height: 10 }, bounds)).toBeNull();
  });

  it('computes the bounding rect', () => {
    expect(boundingRect([])).toBeNull();
    expect(
      boundingRect([
        { x: 10, y: 10, width: 10, height: 10 },
        { x: 50, y: 0, width: 20, height: 5 },
      ]),
    ).toEqual({ x: 10, y: 0, width: 60, height: 20 });
  });

  it('tests containment', () => {
    const r = { x: 0, y: 0, width: 10, height: 10 };
    expect(rectContains(r, { x: 10, y: 5 })).toBe(true);
    expect(rectContains(r, { x: 11, y: 5 })).toBe(false);
  });
});

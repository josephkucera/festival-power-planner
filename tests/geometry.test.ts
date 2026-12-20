import { describe, expect, it } from 'vitest';
import {
  boundingRect,
  clipRect,
  distanceToSegment,
  longestSegmentLabel,
  longestSegmentMidpoint,
  nearestSegmentIndex,
  polylineLength,
  rectContains,
  rectFromPoints,
  routeLengthMeters,
  scaleFromCalibration,
  snapAngle,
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

describe('polyline helpers', () => {
  const line = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 300 },
  ];

  const [a, b] = [line[0] ?? { x: 0, y: 0 }, line[1] ?? { x: 0, y: 0 }];

  it('measures distance to a segment', () => {
    expect(distanceToSegment({ x: 50, y: 10 }, a, b)).toBe(10);
    expect(distanceToSegment({ x: -30, y: 40 }, a, b)).toBe(50);
  });

  it('finds the nearest segment', () => {
    expect(nearestSegmentIndex(line, { x: 40, y: 5 })).toBe(0);
    expect(nearestSegmentIndex(line, { x: 110, y: 200 })).toBe(1);
    expect(nearestSegmentIndex([{ x: 0, y: 0 }], { x: 1, y: 1 })).toBe(-1);
  });

  it('keeps label text upright', () => {
    expect(
      longestSegmentLabel([
        { x: 0, y: 0 },
        { x: -10, y: 0 },
      ])?.angle,
    ).toBe(0);
    expect(
      longestSegmentLabel([
        { x: 0, y: 0 },
        { x: 0, y: 10 },
      ])?.angle,
    ).toBe(90);
    expect(
      longestSegmentLabel([
        { x: 0, y: 10 },
        { x: 0, y: 0 },
      ])?.angle,
    ).toBe(90);
    expect(
      longestSegmentLabel([
        { x: 0, y: 0 },
        { x: -10, y: 10 },
      ])?.angle,
    ).toBeCloseTo(-45);
  });

  it('places a label on the longest segment', () => {
    expect(longestSegmentMidpoint(line)).toEqual({ x: 100, y: 150 });
    expect(longestSegmentMidpoint([])).toBeNull();
  });
});

describe('snapAngle', () => {
  it('snaps a direction to multiples of 45°', () => {
    const p = snapAngle({ x: 0, y: 0 }, { x: 10, y: 1 });
    expect(p.x).toBeCloseTo(Math.hypot(10, 1));
    expect(p.y).toBeCloseTo(0);
    const d = snapAngle({ x: 0, y: 0 }, { x: 10, y: 9 });
    expect(d.x).toBeCloseTo(d.y);
  });
});

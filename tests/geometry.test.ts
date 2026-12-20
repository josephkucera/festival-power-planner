import { describe, expect, it } from 'vitest';
import { polylineLength, routeLengthMeters, scaleFromCalibration } from '../src/domain/geometry';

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

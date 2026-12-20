import type { Point, Scale } from './model';

/** Length of a polyline in pixels. */
export function polylineLength(points: readonly Point[]): number {
  let length = 0;
  points.forEach((b, i) => {
    const a = points[i - 1];
    if (a) {
      length += Math.hypot(b.x - a.x, b.y - a.y);
    }
  });
  return length;
}

/** Scale from a calibration segment of known real length. */
export function scaleFromCalibration(a: Point, b: Point, realLengthMeters: number): Scale {
  const pixels = Math.hypot(b.x - a.x, b.y - a.y);
  if (pixels === 0) {
    throw new RangeError('Calibration segment must have non-zero length');
  }
  if (!(realLengthMeters > 0)) {
    throw new RangeError(`Real length must be positive, got ${realLengthMeters}`);
  }
  return { metersPerPixel: realLengthMeters / pixels };
}

/** Route length in metres. */
export function routeLengthMeters(route: readonly Point[], scale: Scale): number {
  return polylineLength(route) * scale.metersPerPixel;
}

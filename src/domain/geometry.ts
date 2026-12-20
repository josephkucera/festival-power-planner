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

/** Axis-aligned rectangle in plan pixels (width and height are non-negative). */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Rectangle spanned by two corner points, in any drag direction. */
export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

/** Intersection of a rectangle with bounds; null when they do not overlap. */
export function clipRect(rect: Rect, bounds: Rect): Rect | null {
  const x1 = Math.max(rect.x, bounds.x);
  const y1 = Math.max(rect.y, bounds.y);
  const x2 = Math.min(rect.x + rect.width, bounds.x + bounds.width);
  const y2 = Math.min(rect.y + rect.height, bounds.y + bounds.height);
  if (x2 <= x1 || y2 <= y1) {
    return null;
  }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/** Smallest rectangle containing all given rectangles; null for an empty list. */
export function boundingRect(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) {
    return null;
  }
  const x1 = Math.min(...rects.map((r) => r.x));
  const y1 = Math.min(...rects.map((r) => r.y));
  const x2 = Math.max(...rects.map((r) => r.x + r.width));
  const y2 = Math.max(...rects.map((r) => r.y + r.height));
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

export function rectContains(rect: Rect, p: Point): boolean {
  return (
    p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height
  );
}

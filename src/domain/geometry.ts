import type { Point, Scale } from './model';

/** Length of a polyline in pixels. */
export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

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

/** Distance from point p to segment a–b. */
export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Index i of the polyline segment (points[i]–points[i+1]) closest to p; -1 if none. */
export function nearestSegmentIndex(points: readonly Point[], p: Point): number {
  let best = -1;
  let bestDistance = Infinity;
  points.forEach((b, i) => {
    const a = points[i - 1];
    if (!a) return;
    const d = distanceToSegment(p, a, b);
    if (d < bestDistance) {
      bestDistance = d;
      best = i - 1;
    }
  });
  return best;
}

/** Point in the middle of the longest segment (a good place for a label). */
export function longestSegmentMidpoint(points: readonly Point[]): Point | null {
  return longestSegmentLabel(points)?.position ?? null;
}

/**
 * Label placement on the longest segment: its midpoint and the segment angle in degrees,
 * normalised to (−90, 90] so text is never upside down.
 */
export function longestSegmentLabel(
  points: readonly Point[],
): { position: Point; angle: number; length: number } | null {
  let best: { position: Point; angle: number; length: number } | null = null;
  points.forEach((b, i) => {
    const a = points[i - 1];
    if (!a) return;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (best && length <= best.length) return;
    let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    if (angle > 90) angle -= 180;
    if (angle <= -90) angle += 180;
    best = { position: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, angle, length };
  });
  return best;
}

/** `p` moved so that the direction a→p is a multiple of `stepDeg` (keeps the distance). */
export function snapAngle(a: Point, p: Point, stepDeg = 45): Point {
  const length = Math.hypot(p.x - a.x, p.y - a.y);
  if (length === 0) return p;
  const step = (stepDeg * Math.PI) / 180;
  const angle = Math.round(Math.atan2(p.y - a.y, p.x - a.x) / step) * step;
  return { x: a.x + length * Math.cos(angle), y: a.y + length * Math.sin(angle) };
}

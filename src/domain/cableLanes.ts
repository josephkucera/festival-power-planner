import type { Id, Point } from './model';

/**
 * Cables that run on top of each other (e.g. several cables routed along the same wall) are
 * drawn side by side in parallel "lanes" and in different colours, so each one can be followed
 * on the printed plan.
 */

/** Segments within this angle are treated as parallel. */
const MAX_ANGLE_SIN = Math.sin((10 * Math.PI) / 180);

interface Segment {
  a: Point;
  b: Point;
}

function segmentsOf(points: readonly Point[]): Segment[] {
  const result: Segment[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Point;
    const b = points[i] as Point;
    if (a.x !== b.x || a.y !== b.y) result.push({ a, b });
  }
  return result;
}

/**
 * Whether two segments run along each other: nearly parallel, at most `tolerance` apart and
 * sharing more than `tolerance` of their length.
 */
export function segmentsOverlap(s: Segment, t: Segment, tolerance: number): boolean {
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const length = Math.hypot(dx, dy);
  const tLength = Math.hypot(t.b.x - t.a.x, t.b.y - t.a.y);
  if (length === 0 || tLength === 0) return false;
  const ux = dx / length;
  const uy = dy / length;
  const cross = Math.abs(ux * (t.b.y - t.a.y) - uy * (t.b.x - t.a.x)) / tLength;
  if (cross > MAX_ANGLE_SIN) return false;
  const side = (p: Point) => Math.abs(ux * (p.y - s.a.y) - uy * (p.x - s.a.x));
  if (side(t.a) > tolerance || side(t.b) > tolerance) return false;
  const along = (p: Point) => ux * (p.x - s.a.x) + uy * (p.y - s.a.y);
  const from = Math.max(0, Math.min(along(t.a), along(t.b)));
  const to = Math.min(length, Math.max(along(t.a), along(t.b)));
  return to - from > tolerance;
}

/** Whether two polylines run along each other somewhere. */
export function polylinesOverlap(
  p: readonly Point[],
  q: readonly Point[],
  tolerance: number,
): boolean {
  const qs = segmentsOf(q);
  return segmentsOf(p).some((s) => qs.some((t) => segmentsOverlap(s, t, tolerance)));
}

export interface CableLane {
  /** Lane number: 0 on the route, then 1, −1, 2, −2 … line widths to the side. */
  offset: number;
  /** Index into a colour palette; differs from every cable that shares a stretch with it. */
  color: number;
}

/** Lane offsets in order of use: the route itself first, then alternately to either side. */
const laneOffset = (lane: number) => (lane % 2 === 1 ? (lane + 1) / 2 : lane === 0 ? 0 : -lane / 2);

/**
 * Lanes and colours for cables (in a stable order). Cables that share a stretch get different
 * lanes and colours; other cables cycle through the palette so neighbours differ too.
 */
export function assignCableLanes(
  cables: readonly { id: Id; points: readonly Point[] }[],
  tolerance: number,
  paletteSize: number,
): Map<Id, CableLane> {
  const neighbours = cables.map((c, i) =>
    cables
      .map((_, j) => j)
      .filter(
        (j) =>
          j !== i &&
          polylinesOverlap(c.points, (cables[j] as (typeof cables)[number]).points, tolerance),
      ),
  );
  const lanes: number[] = [];
  const colors: number[] = [];
  cables.forEach((_, i) => {
    const taken = (values: number[]) =>
      new Set((neighbours[i] ?? []).filter((j) => j < i).map((j) => values[j]));
    const usedLanes = taken(lanes);
    let lane = 0;
    while (usedLanes.has(lane)) lane++;
    lanes.push(lane);
    const usedColors = taken(colors);
    let color = i % paletteSize;
    for (let k = 0; k < paletteSize && usedColors.has(color); k++) {
      color = (color + 1) % paletteSize;
    }
    colors.push(color);
  });
  return new Map(
    cables.map((c, i) => [c.id, { offset: laneOffset(lanes[i] ?? 0), color: colors[i] ?? 0 }]),
  );
}

/**
 * The polyline shifted sideways by `distance`. The side is the same for segments of any
 * direction (normals are taken for the segment oriented left to right, or top to bottom), so
 * cables overlapping in opposite directions still end up next to each other.
 */
export function offsetPolyline(points: readonly Point[], distance: number): Point[] {
  const pts = points.filter((p, i) => {
    const prev = points[i - 1];
    return !prev || prev.x !== p.x || prev.y !== p.y;
  });
  if (distance === 0 || pts.length < 2) return [...pts];
  const normals = segmentsOf(pts).map(({ a, b }) => {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    if (dx < 0 || (dx === 0 && dy < 0)) {
      dx = -dx;
      dy = -dy;
    }
    const length = Math.hypot(dx, dy);
    return { x: -dy / length, y: dx / length };
  });
  const shift = (p: Point, n: Point): Point => ({
    x: p.x + n.x * distance,
    y: p.y + n.y * distance,
  });
  const result: Point[] = [shift(pts[0] as Point, normals[0] as Point)];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i] as Point;
    const n1 = normals[i - 1] as Point;
    const n2 = normals[i] as Point;
    // Intersection of the two shifted lines (directions are perpendicular to the normals).
    const a = shift(p, n1);
    const b = shift(p, n2);
    const d1 = { x: -n1.y, y: n1.x };
    const d2 = { x: -n2.y, y: n2.x };
    const denom = d1.x * d2.y - d1.y * d2.x;
    let corner = b;
    if (Math.abs(denom) > 1e-6) {
      const t = ((b.x - a.x) * d2.y - (b.y - a.y) * d2.x) / denom;
      const candidate = { x: a.x + d1.x * t, y: a.y + d1.y * t };
      // Very sharp corners would shoot far away: keep them close to the route.
      if (Math.hypot(candidate.x - p.x, candidate.y - p.y) <= 4 * Math.abs(distance)) {
        corner = candidate;
      }
    }
    result.push(corner);
  }
  result.push(shift(pts.at(-1) as Point, normals.at(-1) as Point));
  return result;
}

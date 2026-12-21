import { distanceToSegment, rectContains, type Rect } from './geometry';
import type { Point } from './model';

/**
 * Obstacle grid over the floor plan and cable routing around walls.
 *
 * The plan is divided into square cells (`cell` plan px). A cell is a wall when part of it
 * is covered by a detected wall (see wallDetection.ts) or by a hand-drawn wall.
 */
export interface ObstacleGrid {
  cols: number;
  rows: number;
  /** Cell size in plan px. */
  cell: number;
  /** 1 = wall (detected or drawn). */
  walls: Uint8Array;
  /** 1 = outside the visible (cropped) area; cables are not routed there. */
  outside: Uint8Array;
}

/** User-editable routing data stored with the project. */
export interface RoutingSettings {
  /** Detect walls from the floor plan image. */
  autoDetect: boolean;
  /**
   * Minimum stroke thickness of detected walls in plan px; thinner lines (text, dimensions,
   * furniture) are ignored. Null = estimated from the plan.
   */
  wallStroke: number | null;
  /** Grid cell size in m (≈ thinnest wall that is still detected). */
  cellSize: number;
  /** Route newly drawn cables around walls automatically. */
  autoRoute: boolean;
  /** Walls drawn by hand (polylines in plan px). */
  walls: Point[][];
  /** Areas forced passable, e.g. a door the detection closed (plan px). */
  passages: Rect[];
}

export const DEFAULT_ROUTING: RoutingSettings = {
  autoDetect: true,
  wallStroke: null,
  cellSize: 0.1,
  autoRoute: true,
  walls: [],
  passages: [],
};

/** Grids are kept below this many cells (larger cells are used for big plans). */
export const MAX_CELLS = 1_000_000;

/**
 * Cell size in plan px for a plan: `cellSize` m when the scale is known, otherwise a fraction
 * of the plan; enlarged when the grid would be too big.
 */
export function gridCellPx(
  plan: { width: number; height: number },
  metersPerPixel: number | null,
  cellSize: number,
): number {
  let cell = metersPerPixel ? cellSize / metersPerPixel : Math.max(plan.width, plan.height) / 600;
  cell = Math.max(cell, 1);
  const cells = (plan.width / cell) * (plan.height / cell);
  if (cells > MAX_CELLS) cell *= Math.sqrt(cells / MAX_CELLS);
  return cell;
}

/** Share of a cell covered by a detected wall from which the cell is a wall. */
export const WALL_COVERAGE = 0.1;

export function emptyGrid(cols: number, rows: number, cell: number): ObstacleGrid {
  return {
    cols,
    rows,
    cell,
    walls: new Uint8Array(cols * rows),
    outside: new Uint8Array(cols * rows),
  };
}

const center = (grid: ObstacleGrid, c: number, r: number): Point => ({
  x: (c + 0.5) * grid.cell,
  y: (r + 0.5) * grid.cell,
});

/**
 * Build the grid: detected walls, then passages (cleared), then hand-drawn walls, then the
 * area outside the crop regions.
 */
export function buildObstacleGrid(params: {
  cols: number;
  rows: number;
  cell: number;
  /** Share of each cell covered by detected walls (0–1), null without detection. */
  coverage: Float32Array | null;
  passages: readonly Rect[];
  walls: readonly Point[][];
  /** Wall line thickness in plan px. */
  wallThickness: number;
  cropRegions: readonly Rect[];
}): ObstacleGrid {
  const { cols, rows, cell, coverage, passages, walls, cropRegions } = params;
  const grid = emptyGrid(cols, rows, cell);
  if (coverage) {
    for (let i = 0; i < grid.walls.length; i++) {
      if ((coverage[i] ?? 0) >= WALL_COVERAGE) grid.walls[i] = 1;
    }
  }
  for (const rect of passages) forCellsIn(grid, rect, (i) => (grid.walls[i] = 0));
  const half = Math.max(params.wallThickness / 2, cell * 0.75);
  for (const wall of walls) {
    for (let k = 1; k < wall.length; k++) {
      const a = wall[k - 1];
      const b = wall[k];
      if (!a || !b) continue;
      const box = {
        x: Math.min(a.x, b.x) - half,
        y: Math.min(a.y, b.y) - half,
        width: Math.abs(a.x - b.x) + 2 * half,
        height: Math.abs(a.y - b.y) + 2 * half,
      };
      forCellsIn(grid, box, (i, p) => {
        if (distanceToSegment(p, a, b) <= half) grid.walls[i] = 1;
      });
    }
  }
  if (cropRegions.length > 0) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const p = center(grid, c, r);
        if (!cropRegions.some((region) => rectContains(region, p))) grid.outside[r * cols + c] = 1;
      }
    }
  }
  return grid;
}

/** Call `fn` for every cell whose centre lies in `rect`. */
function forCellsIn(grid: ObstacleGrid, rect: Rect, fn: (index: number, p: Point) => void) {
  const c0 = Math.max(0, Math.floor(rect.x / grid.cell));
  const r0 = Math.max(0, Math.floor(rect.y / grid.cell));
  const c1 = Math.min(grid.cols - 1, Math.floor((rect.x + rect.width) / grid.cell));
  const r1 = Math.min(grid.rows - 1, Math.floor((rect.y + rect.height) / grid.cell));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const p = center(grid, c, r);
      if (rectContains(rect, p)) fn(r * grid.cols + c, p);
    }
  }
}

const isBlocked = (grid: ObstacleGrid, i: number) => grid.walls[i] === 1 || grid.outside[i] === 1;

function cellIndexOf(grid: ObstacleGrid, p: Point): number | null {
  const c = Math.floor(p.x / grid.cell);
  const r = Math.floor(p.y / grid.cell);
  if (c < 0 || r < 0 || c >= grid.cols || r >= grid.rows) return null;
  return r * grid.cols + c;
}

/** Nearest passable cell (breadth-first, at most `maxSteps` cells away). */
function nearestFree(grid: ObstacleGrid, start: number, maxSteps: number): number | null {
  if (!isBlocked(grid, start)) return start;
  const seen = new Uint8Array(grid.cols * grid.rows);
  let frontier = [start];
  seen[start] = 1;
  for (let step = 0; step < maxSteps && frontier.length > 0; step++) {
    const next: number[] = [];
    for (const i of frontier) {
      const c = i % grid.cols;
      const r = (i - c) / grid.cols;
      for (const [dc, dr] of NEIGHBOURS4) {
        const nc = c + dc;
        const nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= grid.cols || nr >= grid.rows) continue;
        const j = nr * grid.cols + nc;
        if (seen[j]) continue;
        seen[j] = 1;
        if (!isBlocked(grid, j)) return j;
        next.push(j);
      }
    }
    frontier = next;
  }
  return null;
}

const NEIGHBOURS4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const NEIGHBOURS8: readonly [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/** Binary min-heap of cell indices ordered by a priority array. */
class Heap {
  private items: number[] = [];
  constructor(private readonly priority: Float64Array) {}
  get size() {
    return this.items.length;
  }
  push(i: number) {
    const items = this.items;
    items.push(i);
    let k = items.length - 1;
    while (k > 0) {
      const parent = (k - 1) >> 1;
      if (this.p(items[parent]) <= this.p(i)) break;
      items[k] = items[parent] ?? 0;
      k = parent;
    }
    items[k] = i;
  }
  pop(): number | undefined {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length > 0 && last !== undefined) {
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        if (l >= items.length) break;
        const r = l + 1;
        const child = r < items.length && this.p(items[r]) < this.p(items[l]) ? r : l;
        if (this.p(items[child]) >= this.p(last)) break;
        items[k] = items[child] ?? 0;
        k = child;
      }
      items[k] = last;
    }
    return top;
  }
  private p(i: number | undefined) {
    return i === undefined ? Infinity : (this.priority[i] ?? Infinity);
  }
}

/** Cables prefer to run along walls: a cell this many cells from a wall or more costs most. */
const WALL_PREFERENCE_CELLS = 5;
/** Extra cost per cell length in the open (2 = three times the cost of running along a wall). */
const OPEN_FLOOR_PENALTY = 2;

const distanceCache = new WeakMap<ObstacleGrid, Uint16Array>();

/**
 * Distance of each cell from the nearest wall in cells (8-neighbourhood; 0 = wall, 1 = next
 * to a wall), capped at WALL_PREFERENCE_CELLS + 1. Without walls every cell is at the cap.
 */
export function wallDistance(grid: ObstacleGrid): Uint16Array {
  const cached = distanceCache.get(grid);
  if (cached) return cached;
  const cap = WALL_PREFERENCE_CELLS + 1;
  const n = grid.cols * grid.rows;
  const dist = new Uint16Array(n).fill(cap);
  let frontier: number[] = [];
  for (let i = 0; i < n; i++) {
    if (grid.walls[i] === 1) {
      dist[i] = 0;
      frontier.push(i);
    }
  }
  for (let d = 1; d < cap && frontier.length > 0; d++) {
    const next: number[] = [];
    for (const i of frontier) {
      const c = i % grid.cols;
      const r = (i - c) / grid.cols;
      for (const [dc, dr] of NEIGHBOURS8) {
        const nc = c + dc;
        const nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= grid.cols || nr >= grid.rows) continue;
        const j = nr * grid.cols + nc;
        if ((dist[j] ?? 0) <= d) continue;
        dist[j] = d;
        next.push(j);
      }
    }
    frontier = next;
  }
  distanceCache.set(grid, dist);
  return dist;
}

/**
 * Cheapest path between two points over passable cells (8 directions, no cutting of wall
 * corners). Cells along walls are cheaper than open floor, so cables follow walls unless a
 * shortcut across the room saves a lot. Points inside a wall (e.g. a node drawn on a wall line) start from the nearest
 * free cell. Returns the cell centres from start to goal, or null when unreachable.
 */
export function findCellPath(grid: ObstacleGrid, from: Point, to: Point): Point[] | null {
  const snap = 30; // cells searched around a node that sits on a wall
  const s0 = cellIndexOf(grid, from);
  const g0 = cellIndexOf(grid, to);
  if (s0 === null || g0 === null) return null;
  const start = nearestFree(grid, s0, snap);
  const goal = nearestFree(grid, g0, snap);
  if (start === null || goal === null) return null;

  const n = grid.cols * grid.rows;
  const g = new Float64Array(n).fill(Infinity);
  const f = new Float64Array(n).fill(Infinity);
  const parent = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const gc = goal % grid.cols;
  const gr = (goal - gc) / grid.cols;
  const h = (i: number) => {
    const dc = Math.abs((i % grid.cols) - gc);
    const dr = Math.abs(Math.floor(i / grid.cols) - gr);
    return Math.max(dc, dr) + (Math.SQRT2 - 1) * Math.min(dc, dr);
  };
  const distance = wallDistance(grid);
  const open = new Heap(f);
  g[start] = 0;
  f[start] = h(start);
  open.push(start);

  while (open.size > 0) {
    const i = open.pop();
    if (i === undefined) break;
    if (closed[i]) continue;
    if (i === goal) break;
    closed[i] = 1;
    const c = i % grid.cols;
    const r = (i - c) / grid.cols;
    for (const [dc, dr, cost] of NEIGHBOURS8) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= grid.cols || nr >= grid.rows) continue;
      const j = nr * grid.cols + nc;
      if (closed[j] || isBlocked(grid, j)) continue;
      // Diagonal moves may not squeeze between two blocked cells.
      if (dc !== 0 && dr !== 0) {
        if (isBlocked(grid, r * grid.cols + nc) || isBlocked(grid, nr * grid.cols + c)) continue;
      }
      const away = Math.max(0, (distance[j] ?? 0) - 1) / WALL_PREFERENCE_CELLS;
      const tentative = (g[i] ?? Infinity) + cost * (1 + OPEN_FLOOR_PENALTY * Math.min(1, away));
      if (tentative < (g[j] ?? Infinity)) {
        g[j] = tentative;
        f[j] = tentative + h(j);
        parent[j] = i;
        open.push(j);
      }
    }
  }
  if (start !== goal && parent[goal] === -1) return null;

  const cells: number[] = [];
  for (let i = goal; i !== -1; i = parent[i] ?? -1) {
    cells.push(i);
    if (i === start) break;
  }
  cells.reverse();
  return cells.map((i) => center(grid, i % grid.cols, Math.floor(i / grid.cols)));
}

/** Whether the straight segment a–b stays on passable cells. */
export function segmentFree(grid: ObstacleGrid, a: Point, b: Point, ignore?: Point[]): boolean {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.max(1, Math.ceil(length / (grid.cell / 3)));
  const near = grid.cell * 1.5;
  for (let k = 0; k <= steps; k++) {
    const p = { x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps };
    if (ignore?.some((q) => Math.hypot(q.x - p.x, q.y - p.y) <= near)) continue;
    const i = cellIndexOf(grid, p);
    if (i === null || isBlocked(grid, i)) return false;
  }
  return true;
}

/** Remove points that a straight segment can skip (keeps the path clear of walls). */
export function simplifyPath(grid: ObstacleGrid, points: Point[], ignore?: Point[]): Point[] {
  const first = points[0];
  if (!first || points.length <= 2) return points;
  const result: Point[] = [first];
  let anchor = 0;
  while (anchor < points.length - 1) {
    let next = anchor + 1;
    for (let j = anchor + 2; j < points.length; j++) {
      const a = points[anchor];
      const b = points[j];
      if (!a || !b || !segmentFree(grid, a, b, ignore)) break;
      next = j;
    }
    const p = points[next];
    if (p) result.push(p);
    anchor = next;
  }
  return result;
}

/**
 * Fewer points on a path without leaving it: a point is dropped only when it lies within
 * `tolerance` of the straight segment that replaces it (Douglas–Peucker) and that segment is
 * clear of walls. Unlike simplifyPath, the path keeps following walls.
 */
export function straightenPath(
  grid: ObstacleGrid,
  points: Point[],
  tolerance: number,
  ignore?: Point[],
): Point[] {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [i, j] = stack.pop() as [number, number];
    if (j - i < 2) continue;
    const a = points[i] as Point;
    const b = points[j] as Point;
    let worst = -1;
    let worstIndex = (i + j) >> 1;
    for (let k = i + 1; k < j; k++) {
      const d = distanceToSegment(points[k] as Point, a, b);
      if (d > worst) {
        worst = d;
        worstIndex = k;
      }
    }
    if (worst <= tolerance && segmentFree(grid, a, b, ignore)) continue;
    keep[worstIndex] = 1;
    stack.push([i, worstIndex], [worstIndex, j]);
  }
  return points.filter((_, k) => keep[k] === 1);
}

/**
 * Cable route from `from` to `to`: intermediate waypoints only (the branch starts and ends at
 * its nodes). The route goes around walls and runs along them rather than across open floor;
 * empty when the straight cable is the best way; null when the target cannot be reached.
 */
export function routeAroundWalls(grid: ObstacleGrid, from: Point, to: Point): Point[] | null {
  const ends = [from, to];
  const cells = findCellPath(grid, from, to);
  if (!cells) return null;
  // Round before simplifying, so the segments checked are exactly the ones stored.
  const rounded = cells.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  const path = straightenPath(grid, [from, ...rounded, to], grid.cell * 1.5, ends);
  return path.slice(1, -1);
}

/** Whether a cable polyline passes through a wall (outside the cropped area does not count). */
export function crossesWall(grid: ObstacleGrid, polyline: readonly Point[]): boolean {
  const ends = [polyline[0], polyline.at(-1)].filter((p): p is Point => p !== undefined);
  const wallsOnly: ObstacleGrid = { ...grid, outside: new Uint8Array(0) };
  for (let k = 1; k < polyline.length; k++) {
    const a = polyline[k - 1];
    const b = polyline[k];
    if (a && b && !segmentFree(wallsOnly, a, b, ends)) return true;
  }
  return false;
}

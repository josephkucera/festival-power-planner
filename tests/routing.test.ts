import { describe, expect, it } from 'vitest';
import type { Point } from '../src/domain/model';
import {
  buildObstacleGrid,
  crossesWall,
  findCellPath,
  gridCellPx,
  routeAroundWalls,
  segmentFree,
  type ObstacleGrid,
} from '../src/domain/routing';
import { polylineLength } from '../src/domain/geometry';

/** Grid from an ASCII map: '#' wall, '.' free, 'o' outside; 10 px cells. */
function gridFrom(map: string[]): ObstacleGrid {
  const rows = map.length;
  const cols = map[0]?.length ?? 0;
  const coverage = new Float32Array(cols * rows);
  map.forEach((line, r) =>
    [...line].forEach((ch, c) => (coverage[r * cols + c] = ch === '#' ? 1 : 0)),
  );
  const grid = buildObstacleGrid({
    cols,
    rows,
    cell: 10,
    coverage,
    passages: [],
    walls: [],
    wallThickness: 0,
    cropRegions: [],
  });
  map.forEach((line, r) =>
    [...line].forEach((ch, c) => {
      if (ch === 'o') grid.outside[r * cols + c] = 1;
    }),
  );
  return grid;
}

const at = (c: number, r: number): Point => ({ x: c * 10 + 5, y: r * 10 + 5 });

// A wall across the room with a door (gap) at the bottom.
const ROOM = ['..........', '.....#....', '.....#....', '.....#....', '.....#....', '..........'];

describe('wall detection', () => {
  it('marks cells partly covered by a detected wall', () => {
    const grid = buildObstacleGrid({
      cols: 3,
      rows: 1,
      cell: 10,
      coverage: Float32Array.from([0.05, 0.1, 1]),
      passages: [],
      walls: [],
      wallThickness: 0,
      cropRegions: [],
    });
    expect([...grid.walls]).toEqual([0, 1, 1]);
  });

  it('applies passages, drawn walls and the crop area', () => {
    const grid = buildObstacleGrid({
      cols: 4,
      rows: 1,
      cell: 10,
      coverage: Float32Array.from([1, 1, 0, 0]),
      passages: [{ x: 0, y: 0, width: 10, height: 10 }],
      walls: [
        [
          { x: 35, y: -5 },
          { x: 35, y: 15 },
        ],
      ],
      wallThickness: 2,
      cropRegions: [{ x: 0, y: 0, width: 20, height: 10 }],
    });
    expect([...grid.walls]).toEqual([0, 1, 0, 1]);
    expect([...grid.outside]).toEqual([0, 0, 1, 1]);
  });

  it('uses the scale for the cell size and keeps big grids bounded', () => {
    expect(gridCellPx({ width: 1000, height: 500 }, 0.02, 0.1)).toBeCloseTo(5);
    expect(gridCellPx({ width: 1200, height: 600 }, null, 0.1)).toBe(2);
    const huge = gridCellPx({ width: 40000, height: 40000 }, 0.001, 0.1);
    expect((40000 / huge) ** 2).toBeLessThanOrEqual(1_000_001);
  });
});

describe('routing', () => {
  const grid = gridFrom(ROOM);

  it('goes through the door instead of the wall', () => {
    const route = routeAroundWalls(grid, at(2, 2), at(8, 2));
    if (!route) throw new Error('no route');
    expect(route.length).toBeGreaterThan(0);
    const all = [at(2, 2), ...route, at(8, 2)];
    expect(crossesWall(grid, all)).toBe(false);
    // Through the gap in row 5 (y 50–60) or row 0 (y 0–10).
    expect(route.some((p) => p.y >= 45 || p.y <= 10)).toBe(true);
    // Simplified: a few corners, not a cell staircase.
    expect(route.length).toBeLessThanOrEqual(3);
  });

  it('keeps straight cables when nothing is in the way', () => {
    expect(routeAroundWalls(grid, at(0, 0), at(4, 5))).toEqual([]);
  });

  it('finds the shortest way', () => {
    const route = routeAroundWalls(grid, at(4, 4), at(6, 4));
    if (!route) throw new Error('no route');
    const length = polylineLength([at(4, 4), ...route, at(6, 4)]);
    // Around the wall end at row 5: about 2 cells down + 2 across + 2 up.
    expect(length).toBeLessThan(45);
  });

  it('starts from the nearest free cell when a node sits on a wall', () => {
    const cells = findCellPath(grid, at(5, 2), at(8, 2));
    expect(cells).not.toBeNull();
  });

  it('runs along walls instead of across the open room', () => {
    // A 30 × 20 room with walls around; corners of the room are 10 px cells.
    const room = Array.from({ length: 20 }, (_, r) =>
      r === 0 || r === 19 ? '#'.repeat(30) : `#${'.'.repeat(28)}#`,
    );
    const hall = gridFrom(room);
    const from = at(3, 3);
    const to = at(26, 16);
    const route = routeAroundWalls(hall, from, to);
    if (!route) throw new Error('no route');
    expect(route.length).toBeGreaterThan(0);
    // The cable turns in a room corner rather than cutting diagonally through the middle.
    const inCorner = (p: Point) => (p.x > 230 && p.y < 70) || (p.x < 70 && p.y > 130);
    expect(route.some(inCorner)).toBe(true);
    // No point of the route is in the middle of the room.
    const path = [from, ...route, to];
    for (let k = 1; k < path.length; k++) {
      const a = path[k - 1] as Point;
      const b = path[k] as Point;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const fromWall = Math.min(mid.x, 300 - mid.x, mid.y, 200 - mid.y);
      expect(fromWall).toBeLessThan(45);
    }
  });

  it('still goes straight when a cable runs along a wall anyway', () => {
    const room = Array.from({ length: 10 }, (_, r) =>
      r === 0 || r === 9 ? '#'.repeat(30) : `#${'.'.repeat(28)}#`,
    );
    expect(routeAroundWalls(gridFrom(room), at(2, 1), at(27, 1))).toEqual([]);
  });

  it('does not cut wall corners diagonally', () => {
    const corner = gridFrom(['.#', '#.']);
    expect(findCellPath(corner, at(0, 0), at(1, 1))).toBeNull();
  });

  it('does not leave the cropped area', () => {
    const cropped = gridFrom(['..o..', '..o..', '..o..']);
    expect(routeAroundWalls(cropped, at(0, 1), at(4, 1))).toBeNull();
  });

  it('detects cables crossing a wall but not the crop edge', () => {
    expect(crossesWall(grid, [at(2, 2), at(8, 2)])).toBe(true);
    expect(segmentFree(grid, at(2, 2), at(8, 2))).toBe(false);
    const cropped = gridFrom(['..o..']);
    expect(crossesWall(cropped, [at(0, 0), at(4, 0)])).toBe(false);
  });
});

describe('wall crossing issues', () => {
  it('warns about cables drawn through walls', async () => {
    const { wallCrossingIssues } = await import('../src/domain/analysis');
    const grid = gridFrom(ROOM);
    const node = (id: string, p: Point) => ({
      kind: 'distributor' as const,
      id,
      name: id,
      position: p,
      inputConnectorId: 'cee-400-32',
      outputs: [
        { id: 'o', socketConnectorId: 'cee-400-16', breakerCurrent: 16, phase: 'L123' as const },
      ],
    });
    const nodes = [node('a', at(2, 2)), node('b', at(8, 2))];
    const branch = {
      id: 'x',
      from: { nodeId: 'a', outputId: 'o' },
      to: { nodeId: 'b' },
      route: [] as Point[],
      cableTypeId: 'h07rnf-5g2.5',
      fromConnectorId: 'cee-400-16',
      toConnectorId: 'cee-400-32',
    };
    expect(wallCrossingIssues(grid, nodes, [branch]).map((i) => i.code)).toEqual(['crosses-wall']);
    const around = routeAroundWalls(grid, at(2, 2), at(8, 2)) ?? [];
    expect(wallCrossingIssues(grid, nodes, [{ ...branch, route: around }])).toEqual([]);
  });

  it('never returns a route that the wall check rejects', () => {
    // Cell sizes that are not whole pixels; a wall with a free end to route around.
    let routed = 0;
    for (const cell of [4.98837, 5.3, 7.3, 9.71]) {
      const cols = 60;
      const rows = 50;
      const coverage = new Float32Array(cols * rows);
      for (let r = 0; r < 30; r++) coverage[r * cols + 30] = 1;
      for (let r = 0; r < 30; r++) coverage[r * cols + 31] = 1;
      const grid = buildObstacleGrid({
        cols,
        rows,
        cell,
        coverage,
        passages: [],
        walls: [],
        wallThickness: 0,
        cropRegions: [],
      });
      for (let k = 0; k < 400; k++) {
        const from = { x: 3 + ((k * 37.7) % (28 * cell)), y: 3 + ((k * 53.3) % (45 * cell)) };
        const to = { x: 33 * cell + ((k * 29.1) % (25 * cell)), y: 3 + ((k * 71.9) % (28 * cell)) };
        const route = routeAroundWalls(grid, from, to);
        if (!route || route.length === 0) continue;
        routed++;
        expect(crossesWall(grid, [from, ...route, to])).toBe(false);
      }
    }
    expect(routed).toBeGreaterThan(100);
  });
});

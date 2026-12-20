import { describe, expect, it } from 'vitest';
import type { Point } from '../src/domain/model';
import {
  buildObstacleGrid,
  crossesWall,
  darknessByCell,
  darknessThreshold,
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
  const darkness = new Float32Array(cols * rows);
  map.forEach((line, r) =>
    [...line].forEach((ch, c) => (darkness[r * cols + c] = ch === '#' ? 1 : 0)),
  );
  const grid = buildObstacleGrid({
    cols,
    rows,
    cell: 10,
    darkness,
    sensitivity: 0.5,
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
  it('averages dark samples per cell', () => {
    // 2×1 cells, 2×2 samples each: left cell 3/4 dark, right cell 1/4 dark.
    const samples = Uint8Array.from([1, 1, 0, 0, 1, 0, 0, 1]);
    expect([...darknessByCell(samples, 2, 1, 2)]).toEqual([0.75, 0.25]);
  });

  it('detects more as walls with higher sensitivity', () => {
    expect(darknessThreshold(1)).toBeLessThan(darknessThreshold(0));
    const darkness = Float32Array.from([0.3, 0.6]);
    const build = (sensitivity: number) =>
      buildObstacleGrid({
        cols: 2,
        rows: 1,
        cell: 10,
        darkness,
        sensitivity,
        passages: [],
        walls: [],
        wallThickness: 0,
        cropRegions: [],
      }).walls;
    expect([...build(0.5)]).toEqual([0, 1]);
    expect([...build(1)]).toEqual([1, 1]);
    expect([...build(0)]).toEqual([0, 0]);
  });

  it('applies passages, drawn walls and the crop area', () => {
    const grid = buildObstacleGrid({
      cols: 4,
      rows: 1,
      cell: 10,
      darkness: Float32Array.from([1, 1, 0, 0]),
      sensitivity: 0.5,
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
});

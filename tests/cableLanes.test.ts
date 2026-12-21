import { describe, expect, it } from 'vitest';
import {
  assignCableLanes,
  offsetPolyline,
  polylinesOverlap,
  segmentsOverlap,
} from '../src/domain/cableLanes';
import type { Point } from '../src/domain/model';

const at = (x: number, y: number): Point => ({ x, y });

describe('segmentsOverlap', () => {
  const s = { a: at(0, 0), b: at(100, 0) };

  it('detects parallel segments that share a stretch, in either direction', () => {
    expect(segmentsOverlap(s, { a: at(50, 2), b: at(150, 2) }, 5)).toBe(true);
    expect(segmentsOverlap(s, { a: at(80, 0), b: at(20, 0) }, 5)).toBe(true);
  });

  it('ignores crossings, distant parallels and mere touching', () => {
    expect(segmentsOverlap(s, { a: at(50, -50), b: at(50, 50) }, 5)).toBe(false);
    expect(segmentsOverlap(s, { a: at(0, 20), b: at(100, 20) }, 5)).toBe(false);
    expect(segmentsOverlap(s, { a: at(98, 0), b: at(200, 0) }, 5)).toBe(false);
  });
});

describe('assignCableLanes', () => {
  // Three cables along the same corridor, one elsewhere.
  const corridor = [at(0, 0), at(100, 0), at(100, 100)];
  const cables = [
    { id: 'a', points: corridor },
    { id: 'b', points: [at(0, 0), at(100, 0), at(200, 0)] },
    { id: 'c', points: [at(100, 100), at(100, 0), at(0, 0)] },
    { id: 'd', points: [at(0, 500), at(100, 500)] },
  ];
  const lanes = assignCableLanes(cables, 3, 8);

  it('puts cables sharing a stretch into different lanes and colours', () => {
    expect(polylinesOverlap(corridor, cables[2]?.points ?? [], 3)).toBe(true);
    const shared = ['a', 'b', 'c'].map((id) => lanes.get(id));
    expect(new Set(shared.map((l) => l?.offset)).size).toBe(3);
    expect(new Set(shared.map((l) => l?.color)).size).toBe(3);
    expect(shared.map((l) => l?.offset)).toEqual([0, 1, -1]);
  });

  it('keeps a lone cable on its route', () => {
    expect(lanes.get('d')?.offset).toBe(0);
  });
});

describe('offsetPolyline', () => {
  it('shifts every segment by the distance and meets at corners', () => {
    const shifted = offsetPolyline([at(0, 0), at(100, 0), at(100, 100)], 5);
    expect(shifted).toEqual([at(0, 5), at(95, 5), at(95, 100)]);
  });

  it('shifts to the same side whatever the direction', () => {
    expect(offsetPolyline([at(100, 0), at(0, 0)], 5)).toEqual([at(100, 5), at(0, 5)]);
  });

  it('returns the route unchanged for no offset', () => {
    expect(offsetPolyline([at(0, 0), at(0, 0), at(10, 0)], 0)).toEqual([at(0, 0), at(10, 0)]);
  });
});

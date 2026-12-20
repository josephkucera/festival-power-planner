import { describe, expect, it } from 'vitest';
import { MAX_ZOOM, fitView, zoomAt } from '../src/ui/viewport';

describe('zoomAt', () => {
  it('keeps the plan point under the pointer fixed', () => {
    const view = { x: 50, y: 20, scale: 2 };
    const pointer = { x: 250, y: 220 };
    const next = zoomAt(view, pointer, 1.5);
    const before = { x: (pointer.x - view.x) / view.scale, y: (pointer.y - view.y) / view.scale };
    const after = { x: (pointer.x - next.x) / next.scale, y: (pointer.y - next.y) / next.scale };
    expect(next.scale).toBe(3);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('clamps the zoom', () => {
    expect(zoomAt({ x: 0, y: 0, scale: MAX_ZOOM }, { x: 0, y: 0 }, 2).scale).toBe(MAX_ZOOM);
  });
});

describe('fitView', () => {
  it('fits and centres the content', () => {
    const view = fitView({ width: 1000, height: 500 }, { width: 548, height: 548 }, 24);
    expect(view.scale).toBeCloseTo(0.5);
    expect(view.x).toBeCloseTo(24);
    expect(view.y).toBeCloseTo(149);
  });

  it('fits an offset region', () => {
    const view = fitView(
      { x: 200, y: 100, width: 500, height: 250 },
      { width: 548, height: 548 },
      24,
    );
    expect(view.scale).toBeCloseTo(1);
    expect(view.x).toBeCloseTo(24 - 200);
    expect(view.y).toBeCloseTo(149 - 100);
  });
});

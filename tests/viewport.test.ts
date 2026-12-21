import { describe, expect, it } from 'vitest';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  WHEEL_ZOOM_STEP,
  fitView,
  sliderToZoom,
  wheelAction,
  zoomAt,
  zoomToSlider,
} from '../src/ui/viewport';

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

describe('wheelAction', () => {
  const base = { deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false };

  it('zooms one gentle step per mouse-wheel notch', () => {
    expect(wheelAction({ ...base, deltaY: -100, wheelDeltaY: 120 })).toEqual({
      kind: 'zoom',
      factor: WHEEL_ZOOM_STEP,
    });
    expect(wheelAction({ ...base, deltaY: 3, deltaMode: 1 })).toEqual({
      kind: 'zoom',
      factor: 1 / WHEEL_ZOOM_STEP,
    });
    expect(WHEEL_ZOOM_STEP).toBeLessThan(1.1);
  });

  it('pans on a two-finger trackpad scroll', () => {
    expect(wheelAction({ ...base, deltaY: 4, wheelDeltaY: -12 })).toEqual({
      kind: 'pan',
      dx: -0,
      dy: -4,
    });
    expect(wheelAction({ ...base, deltaX: 7, deltaY: 2 })).toEqual({ kind: 'pan', dx: -7, dy: -2 });
    expect(wheelAction({ ...base, deltaY: 6 })).toMatchObject({ kind: 'pan' });
  });

  it('zooms smoothly on a pinch, limited per event', () => {
    const small = wheelAction({ ...base, deltaY: -5, ctrlKey: true });
    expect(small.kind).toBe('zoom');
    if (small.kind === 'zoom') {
      expect(small.factor).toBeGreaterThan(1);
      expect(small.factor).toBeLessThan(1.05);
    }
    const big = wheelAction({ ...base, deltaY: 500, ctrlKey: true });
    if (big.kind === 'zoom') expect(big.factor).toBeCloseTo(1 / 1.25);
  });
});

describe('zoom slider', () => {
  it('maps zoom logarithmically to 0–1 and back', () => {
    expect(zoomToSlider(MIN_ZOOM)).toBeCloseTo(0);
    expect(zoomToSlider(MAX_ZOOM)).toBeCloseTo(1);
    expect(sliderToZoom(zoomToSlider(1.7))).toBeCloseTo(1.7);
    expect(sliderToZoom(2)).toBe(MAX_ZOOM);
  });
});

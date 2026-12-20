import { describe, expect, it } from 'vitest';
import { initialPlanState, planReducer, type FloorPlan } from '../src/state/planState';

const plan: FloorPlan = {
  src: 'data:image/png;base64,',
  width: 1000,
  height: 800,
  fileName: 'hala.png',
  sourceKind: 'image',
};

describe('planReducer', () => {
  it('sets the scale from a calibration segment', () => {
    const state = planReducer(initialPlanState, {
      type: 'calibrationSet',
      calibration: { a: { x: 0, y: 0 }, b: { x: 0, y: 400 }, realLength: 20 },
    });
    expect(state.scale?.metersPerPixel).toBe(0.05);
  });

  it('resets the scale when a new floor plan is loaded', () => {
    const calibrated = planReducer(initialPlanState, {
      type: 'calibrationSet',
      calibration: { a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, realLength: 5 },
    });
    const state = planReducer(calibrated, { type: 'floorPlanLoaded', floorPlan: plan });
    expect(state).toEqual({
      floorPlan: plan,
      calibration: null,
      scale: null,
      cropRegions: [],
      nodes: [],
    });
  });

  it('clears the calibration', () => {
    const calibrated = planReducer(initialPlanState, {
      type: 'calibrationSet',
      calibration: { a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, realLength: 5 },
    });
    expect(planReducer(calibrated, { type: 'calibrationCleared' }).scale).toBeNull();
  });
});

describe('crop regions', () => {
  const loaded = planReducer(initialPlanState, { type: 'floorPlanLoaded', floorPlan: plan });
  const r1 = { x: 10, y: 10, width: 100, height: 100 };
  const r2 = { x: 500, y: 300, width: 200, height: 100 };

  it('replaces the selection without shift and adds with shift', () => {
    let state = planReducer(loaded, { type: 'cropRegionAdded', region: r1, replace: true });
    state = planReducer(state, { type: 'cropRegionAdded', region: r2, replace: false });
    expect(state.cropRegions).toEqual([r1, r2]);
    state = planReducer(state, { type: 'cropRegionAdded', region: r2, replace: true });
    expect(state.cropRegions).toEqual([r2]);
  });

  it('clips regions to the plan and ignores regions outside it', () => {
    let state = planReducer(loaded, {
      type: 'cropRegionAdded',
      region: { x: 900, y: -50, width: 300, height: 100 },
      replace: true,
    });
    expect(state.cropRegions).toEqual([{ x: 900, y: 0, width: 100, height: 50 }]);
    state = planReducer(state, {
      type: 'cropRegionAdded',
      region: { x: 2000, y: 0, width: 10, height: 10 },
      replace: true,
    });
    expect(state.cropRegions).toHaveLength(1);
  });

  it('removes one region, clears all, and keeps the scale', () => {
    let state = planReducer(loaded, {
      type: 'calibrationSet',
      calibration: { a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, realLength: 5 },
    });
    state = planReducer(state, { type: 'cropRegionAdded', region: r1, replace: true });
    state = planReducer(state, { type: 'cropRegionAdded', region: r2, replace: false });
    state = planReducer(state, { type: 'cropRegionRemoved', index: 0 });
    expect(state.cropRegions).toEqual([r2]);
    state = planReducer(state, { type: 'cropCleared' });
    expect(state.cropRegions).toEqual([]);
    expect(state.scale?.metersPerPixel).toBe(0.05);
  });

  it('a new floor plan clears the crop', () => {
    const cropped = planReducer(loaded, { type: 'cropRegionAdded', region: r1, replace: true });
    expect(
      planReducer(cropped, { type: 'floorPlanLoaded', floorPlan: { ...plan } }).cropRegions,
    ).toEqual([]);
  });
});

describe('nodes', () => {
  const consumer = {
    kind: 'consumer' as const,
    id: 'c1',
    name: 'Kávovar',
    power: 3000,
    powerFactor: 1,
    phases: 1 as const,
    plugConnectorId: 'schuko-230-16',
    position: { x: 1, y: 2 },
  };

  it('adds, updates and removes nodes', () => {
    let state = planReducer(initialPlanState, { type: 'nodeAdded', node: consumer });
    state = planReducer(state, {
      type: 'nodeUpdated',
      node: { ...consumer, position: { x: 50, y: 60 } },
    });
    expect(state.nodes).toEqual([{ ...consumer, position: { x: 50, y: 60 } }]);
    state = planReducer(state, { type: 'nodeRemoved', id: 'c1' });
    expect(state.nodes).toEqual([]);
  });

  it('keeps nodes when a new floor plan is loaded', () => {
    const state = planReducer(initialPlanState, { type: 'nodeAdded', node: consumer });
    expect(planReducer(state, { type: 'floorPlanLoaded', floorPlan: plan }).nodes).toHaveLength(1);
  });
});

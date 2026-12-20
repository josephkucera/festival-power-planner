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
    expect(state).toEqual({ floorPlan: plan, calibration: null, scale: null });
  });

  it('clears the calibration', () => {
    const calibrated = planReducer(initialPlanState, {
      type: 'calibrationSet',
      calibration: { a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, realLength: 5 },
    });
    expect(planReducer(calibrated, { type: 'calibrationCleared' }).scale).toBeNull();
  });
});

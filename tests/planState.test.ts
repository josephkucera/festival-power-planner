import { describe, expect, it } from 'vitest';
import { defaultCatalog } from '../src/catalog';
import { createFurniture } from '../src/domain/furniture';
import { createSource } from '../src/domain/nodes';
import { DEFAULT_ROUTING } from '../src/domain/routing';
import { createHistory } from '../src/state/history';
import {
  initialPlanState,
  planHistoryReducer,
  planReducer,
  type FloorPlan,
} from '../src/state/planState';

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
      branches: [],
      routing: DEFAULT_ROUTING,
      furniture: [],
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
    typeId: 't1',
    icon: '☕',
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

  it('starts a new project when a floor plan is loaded', () => {
    let state = planReducer(initialPlanState, { type: 'floorPlanLoaded', floorPlan: plan });
    state = planReducer(state, { type: 'nodeAdded', node: consumer });
    state = planReducer(state, {
      type: 'cropRegionAdded',
      region: { x: 0, y: 0, width: 10, height: 10 },
      replace: true,
    });
    const next = { ...plan, fileName: 'jiny.pdf' };
    expect(planReducer(state, { type: 'floorPlanLoaded', floorPlan: next })).toEqual({
      ...initialPlanState,
      floorPlan: next,
    });
  });

  it('updates instances when their type changes', () => {
    const state = planReducer(initialPlanState, { type: 'nodeAdded', node: consumer });
    const updated = planReducer(state, {
      type: 'consumerTypeUpdated',
      catalog: defaultCatalog,
      consumerType: {
        id: 't1',
        name: 'Kávovar',
        icon: '🔥',
        plugConnectorId: 'cee-400-16',
        power: 6000,
        powerFactor: 1,
      },
    });
    expect(updated.nodes[0]).toMatchObject({ icon: '🔥', power: 6000, phases: 3, name: 'Kávovar' });
  });
});

describe('furniture actions', () => {
  it('adds, moves (one undo step per item) and removes furniture', () => {
    const [tent] = defaultCatalog.furnitureTypes;
    if (!tent) throw new Error('missing furniture');
    const item = createFurniture(tent, { id: 'F', position: { x: 10, y: 10 } });
    let h = createHistory(initialPlanState);
    h = planHistoryReducer(h, { type: 'apply', action: { type: 'furnitureAdded', item }, at: 0 });
    for (const [x, at] of [
      [20, 100],
      [30, 200],
    ] as const) {
      h = planHistoryReducer(h, {
        type: 'apply',
        action: { type: 'furnitureUpdated', item: { ...item, position: { x, y: 10 } } },
        at,
      });
    }
    expect(h.present.furniture[0]?.position.x).toBe(30);
    expect(h.past).toHaveLength(2);
    h = planHistoryReducer(h, {
      type: 'apply',
      action: { type: 'furnitureRemoved', id: 'F' },
      at: 5000,
    });
    expect(h.present.furniture).toEqual([]);
    h = planHistoryReducer(h, { type: 'undo' });
    expect(h.present.furniture[0]?.position.x).toBe(30);
  });

  it('applies edited furniture types to every undo snapshot', () => {
    const [tent] = defaultCatalog.furnitureTypes;
    if (!tent) throw new Error('missing furniture');
    const item = createFurniture(tent, { id: 'F', position: { x: 10, y: 10 } });
    let h = createHistory(initialPlanState);
    h = planHistoryReducer(h, { type: 'apply', action: { type: 'furnitureAdded', item }, at: 0 });
    h = planHistoryReducer(h, {
      type: 'apply',
      action: { type: 'furnitureTypesUpdated', types: [{ ...tent, name: 'Stan 3×3 bílý' }] },
      at: 100,
    });
    expect(h.past).toHaveLength(1);
    expect(h.present.furniture[0]?.name).toBe('Stan 3×3 bílý');
    h = planHistoryReducer(h, { type: 'undo' });
    h = planHistoryReducer(h, { type: 'redo' });
    expect(h.present.furniture[0]?.name).toBe('Stan 3×3 bílý');
  });

  it('clears furniture with a new floor plan', () => {
    const [tent] = defaultCatalog.furnitureTypes;
    if (!tent) throw new Error('missing furniture');
    const item = createFurniture(tent, { id: 'F', position: { x: 10, y: 10 } });
    const state = planReducer(initialPlanState, { type: 'furnitureAdded', item });
    expect(planReducer(state, { type: 'floorPlanLoaded', floorPlan: plan }).furniture).toEqual([]);
  });
});

describe('planHistoryReducer', () => {
  it('undoes placing a node and clears history on a new floor plan', () => {
    const node = createSource(defaultCatalog, { id: 'S', name: 'P', position: { x: 0, y: 0 } });
    let h = createHistory(initialPlanState);
    h = planHistoryReducer(h, { type: 'apply', action: { type: 'nodeAdded', node }, at: 0 });
    h = planHistoryReducer(h, {
      type: 'apply',
      action: { type: 'nodeUpdated', node: { ...node, name: 'P1' } },
      at: 100,
    });
    h = planHistoryReducer(h, {
      type: 'apply',
      action: { type: 'nodeUpdated', node: { ...node, name: 'P12' } },
      at: 300,
    });
    expect(h.past).toHaveLength(2);
    h = planHistoryReducer(h, { type: 'undo' });
    expect(h.present.nodes).toEqual([node]);
    h = planHistoryReducer(h, { type: 'undo' });
    expect(h.present.nodes).toEqual([]);
    h = planHistoryReducer(h, {
      type: 'apply',
      action: { type: 'floorPlanLoaded', floorPlan: plan },
      at: 400,
    });
    expect(h.past).toEqual([]);
    expect(h.future).toEqual([]);
  });
});

describe('routing state', () => {
  it('adds and removes walls and passages and changes settings', () => {
    let state = planReducer(initialPlanState, {
      type: 'wallAdded',
      wall: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
    });
    state = planReducer(state, { type: 'wallAdded', wall: [{ x: 0, y: 0 }] });
    state = planReducer(state, {
      type: 'passageAdded',
      rect: { x: 0, y: 0, width: 5, height: 5 },
    });
    state = planReducer(state, { type: 'routingChanged', patch: { wallStroke: 8 } });
    expect(state.routing.walls).toHaveLength(1);
    expect(state.routing.passages).toHaveLength(1);
    expect(state.routing.wallStroke).toBe(8);
    state = planReducer(state, { type: 'wallRemoved', index: 0 });
    state = planReducer(state, { type: 'passageRemoved', index: 0 });
    expect(state.routing).toEqual({ ...DEFAULT_ROUTING, wallStroke: 8 });
  });
});

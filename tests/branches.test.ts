import { describe, expect, it } from 'vitest';
import { defaultCatalog as catalog, exampleConsumerTypes } from '../src/catalog';
import {
  branchCables,
  branchPolyline,
  createBranch,
  defaultCableType,
  reconcileBranches,
  resolveConnection,
  withBranchOutput,
} from '../src/domain/branches';
import { findConnector } from '../src/domain/catalog';
import { createConsumerFromType } from '../src/domain/consumerTypes';
import type { Branch, ConsumerType, Distributor, PlanNode } from '../src/domain/model';
import { createDistributor, createSource } from '../src/domain/nodes';
import { planReducer, initialPlanState } from '../src/state/planState';

let n = 0;
const newId = () => `id${++n}`;
const at = (x: number, y: number) => ({ x, y });

const kettle = exampleConsumerTypes.find((t) => t.plugConnectorId === 'schuko-230-16');
if (!kettle) throw new Error('missing example');
const espresso: ConsumerType = { ...kettle, id: 'esp', plugConnectorId: 'cee-400-16' };

const source = createSource(catalog, { id: 'src', name: 'P', position: at(0, 0) });
const board: Distributor = createDistributor(
  catalog,
  { id: 'rb', name: 'R', position: at(100, 0) },
  newId,
);
const c1 = createConsumerFromType(catalog, kettle, {
  id: 'c1',
  name: 'K1',
  position: at(100, 100),
});
const c2 = createConsumerFromType(catalog, espresso, { id: 'c2', name: 'E', position: at(200, 0) });
const nodes: PlanNode[] = [source, board, c1, c2];

function connect(
  branches: Branch[],
  startId: string,
  endId: string,
  route = [] as Branch['route'],
) {
  const r = resolveConnection(catalog, nodes, branches, startId, endId);
  if (!r.ok) throw new Error(r.problem);
  return createBranch(catalog, nodes, { id: newId(), from: r.from, toNodeId: endId, route });
}

describe('defaultCableType', () => {
  it('picks the thinnest cable with enough cores and ampacity', () => {
    expect(defaultCableType(catalog, findConnector(catalog, 'schuko-230-16')).id).toBe(
      'h07rnf-3g1.5',
    );
    expect(defaultCableType(catalog, findConnector(catalog, 'cee-400-32')).id).toBe('h07rnf-5g4');
    expect(defaultCableType(catalog, findConnector(catalog, 'cee-400-63')).id).toBe('h07rnf-5g10');
  });
});

describe('resolveConnection', () => {
  const feed = connect([], 'src', 'rb');

  it('connects a source to a board', () => {
    expect(feed).toMatchObject({
      from: { nodeId: 'src' },
      to: { nodeId: 'rb' },
      fromConnectorId: 'cee-400-32',
      toConnectorId: 'cee-400-32',
      cableTypeId: 'h07rnf-5g4',
    });
  });

  it('picks a free board output matching the consumer plug', () => {
    const toKettle = connect([feed], 'rb', 'c1');
    const output = board.outputs.find((o) => o.id === toKettle.from.outputId);
    expect(output?.socketConnectorId).toBe('schuko-230-16');
    const toEspresso = connect([feed, toKettle], 'rb', 'c2');
    expect(board.outputs.find((o) => o.id === toEspresso.from.outputId)?.socketConnectorId).toBe(
      'cee-400-16',
    );
  });

  it('rejects invalid connections', () => {
    const toKettle = connect([feed], 'rb', 'c1');
    const branches = [feed, toKettle];
    const problem = (s: string, e: string, out?: string) => {
      const r = resolveConnection(catalog, nodes, branches, s, e, out);
      return r.ok ? null : r.problem;
    };
    expect(problem('c1', 'rb')).toBe('invalid-start');
    expect(problem('rb', 'src')).toBe('invalid-end');
    expect(problem('rb', 'rb')).toBe('same-node');
    expect(problem('src', 'c1')).toBe('input-taken');
    expect(problem('src', 'c2')).toBe('output-taken');
    expect(problem('rb', 'c2', toKettle.from.outputId)).toBe('output-taken');
  });

  it('prevents cycles between boards', () => {
    const board2 = {
      ...createDistributor(catalog, { id: 'rb2', name: 'R2', position: at(0, 50) }, newId),
      inputConnectorId: 'cee-400-16',
    };
    const all = [...nodes, board2];
    const r1 = resolveConnection(catalog, all, [], 'rb', 'rb2');
    if (!r1.ok) throw new Error();
    const b = createBranch(catalog, all, { id: 'x', from: r1.from, toNodeId: 'rb2', route: [] });
    const back = resolveConnection(catalog, all, [b], 'rb2', 'rb');
    expect(back).toEqual({ ok: false, problem: 'cycle' });
  });

  it('never feeds a 3-phase consumer from a 1-phase socket', () => {
    // Default board: CEE 400 V 16 A + 3× Schuko. Three 3-phase coffee machines:
    const machines = ['m1', 'm2', 'm3'].map((id, i) =>
      createConsumerFromType(catalog, espresso, { id, name: id, position: at(300, i * 50) }),
    );
    const all = [...nodes, ...machines];
    const first = resolveConnection(catalog, all, [feed], 'rb', 'm1');
    if (!first.ok) throw new Error(first.problem);
    expect(board.outputs.find((o) => o.id === first.from.outputId)?.socketConnectorId).toBe(
      'cee-400-16',
    );
    const b1 = createBranch(catalog, all, {
      id: 'b1',
      from: first.from,
      toNodeId: 'm1',
      route: [],
    });
    expect(resolveConnection(catalog, all, [feed, b1], 'rb', 'm2')).toEqual({
      ok: false,
      problem: 'no-suitable-output',
    });
    const schukoOutput = board.outputs.find((o) => o.socketConnectorId === 'schuko-230-16');
    expect(resolveConnection(catalog, all, [feed, b1], 'rb', 'm2', schukoOutput?.id)).toEqual({
      ok: false,
      problem: 'phase-mismatch',
    });
  });

  it('never feeds a plug from a socket of another type (no adapters)', () => {
    const cee = board.outputs.find((o) => o.socketConnectorId === 'cee-400-16');

    const schukoOnlyTaken = board.outputs
      .filter((o) => o.socketConnectorId === 'schuko-230-16')
      .map((o, i) =>
        createBranch(catalog, nodes, {
          id: `s${i}`,
          from: { nodeId: 'rb', outputId: o.id },
          toNodeId: 'c1',
          route: [],
        }),
      );
    // With all Schuko outputs taken, the free CEE socket does not fit the kettle's Schuko plug.
    const kettle2 = createConsumerFromType(catalog, kettle, {
      id: 'k2',
      name: 'K2',
      position: at(0, 0),
    });
    const r = resolveConnection(
      catalog,
      [...nodes, kettle2],
      [feed, ...schukoOnlyTaken],
      'rb',
      'k2',
    );
    expect(r).toEqual({ ok: false, problem: 'no-suitable-output' });
    const forced = resolveConnection(
      catalog,
      [...nodes, kettle2],
      [feed, ...schukoOnlyTaken],
      'rb',
      'k2',
      cee?.id,
    );
    expect(forced).toEqual({ ok: false, problem: 'connector-mismatch' });
  });

  it('never feeds a plug from a socket with a lower rating', () => {
    // Default board: 16 A outputs only; a sub-board with a 32 A input plug.
    const sub = createDistributor(catalog, { id: 'sub', name: 'S', position: at(0, 80) }, newId);
    const all = [...nodes, sub];
    expect(resolveConnection(catalog, all, [feed], 'rb', 'sub')).toEqual({
      ok: false,
      problem: 'no-suitable-output',
    });
    const cee = board.outputs.find((o) => o.socketConnectorId === 'cee-400-16');
    expect(resolveConnection(catalog, all, [feed], 'rb', 'sub', cee?.id)).toEqual({
      ok: false,
      problem: 'current-mismatch',
    });
    // A 16 A source cannot feed the 32 A board input either.
    const weak = { ...source, id: 'weak', connectorId: 'cee-400-16' };
    expect(resolveConnection(catalog, [weak, board], [], 'weak', 'rb')).toEqual({
      ok: false,
      problem: 'current-mismatch',
    });
    // A stronger socket of another type is refused too: a 63 A source for the 32 A input.
    const strong = { ...source, id: 'strong', connectorId: 'cee-400-63' };
    expect(resolveConnection(catalog, [strong, board], [], 'strong', 'rb')).toEqual({
      ok: false,
      problem: 'connector-mismatch',
    });
    expect(resolveConnection(catalog, nodes, [], 'src', 'rb').ok).toBe(true);
  });

  it('picks the socket of the same type as the input plug', () => {
    const big: Distributor = {
      ...board,
      id: 'big',
      outputs: [
        { ...board.outputs[0], id: 'o63', socketConnectorId: 'cee-400-63' },
        { ...board.outputs[0], id: 'o32', socketConnectorId: 'cee-400-32' },
      ] as Distributor['outputs'],
    };
    const sub = createDistributor(catalog, { id: 'sub', name: 'S', position: at(0, 80) }, newId);
    expect(resolveConnection(catalog, [big, sub], [], 'big', 'sub')).toEqual({
      ok: true,
      from: { nodeId: 'big', outputId: 'o32' },
    });
  });

  it('rejects a 1-phase source for a 3-phase board', () => {
    const small = { ...source, id: 's1', connectorId: 'schuko-230-16', phases: 1 as const };
    expect(resolveConnection(catalog, [small, board], [], 's1', 'rb')).toEqual({
      ok: false,
      problem: 'phase-mismatch',
    });
  });

  it('reports a board without free outputs', () => {
    const empty = { ...board, outputs: [] };
    expect(resolveConnection(catalog, [source, empty, c1], [], 'rb', 'c1')).toEqual({
      ok: false,
      problem: 'no-free-output',
    });
  });
});

describe('branch geometry and cables', () => {
  const feed = connect([], 'src', 'rb', [at(0, 50), at(100, 50)]);

  it('runs from the start node through waypoints to the end node', () => {
    expect(branchPolyline(feed, nodes)).toEqual([at(0, 0), at(0, 50), at(100, 50), at(100, 0)]);
  });

  it('needs a scale for lengths', () => {
    expect(branchCables(catalog, feed, nodes, null)).toBeNull();
  });

  it('computes route, required length and pieces', () => {
    // 200 px route at 0.1 m/px = 20 m, +10 % = 22 m → 400 V: 25 m
    const cables = branchCables(catalog, feed, nodes, { metersPerPixel: 0.1 });
    expect(cables?.routeLength).toBeCloseTo(20);
    expect(cables?.required).toBeCloseTo(22);
    expect(cables?.selection).toMatchObject({ ok: true, pieces: [25] });
  });

  it('uses 230 V lengths for a Schuko branch and honours overrides', () => {
    const toKettle = connect([feed], 'rb', 'c1');
    // 100 px × 0.12 = 12 m, +10 % = 13.2 m → 10 + 5
    expect(
      branchCables(catalog, toKettle, nodes, { metersPerPixel: 0.12 })?.selection,
    ).toMatchObject({ pieces: [10, 5] });
    const manual = { ...toKettle, override: { pieces: [10, 10] } };
    expect(branchCables(catalog, manual, nodes, { metersPerPixel: 0.12 })?.selection).toMatchObject(
      { pieces: [10, 10], manual: true },
    );
  });
});

describe('keeping branches consistent', () => {
  const feed = connect([], 'src', 'rb');
  const toKettle = connect([feed], 'rb', 'c1');

  it('drops branches of removed nodes and outputs', () => {
    expect(reconcileBranches([source, board], [feed, toKettle])).toEqual([feed]);
    const withoutOutput = {
      ...board,
      outputs: board.outputs.filter((o) => o.id !== toKettle.from.outputId),
    };
    expect(reconcileBranches([source, withoutOutput, c1], [feed, toKettle])).toEqual([feed]);
  });

  it('refreshes connectors when an end changes', () => {
    const replugged = { ...c1, plugConnectorId: 'cee-230-16' };
    expect(reconcileBranches([source, board, replugged], [toKettle])[0]?.toConnectorId).toBe(
      'cee-230-16',
    );
  });

  it('moves a branch to another output', () => {
    const target = board.outputs.find((o) => o.socketConnectorId === 'cee-400-16');
    if (!target) throw new Error();
    const moved = withBranchOutput(catalog, toKettle, board, target.id);
    expect(moved).toMatchObject({ fromConnectorId: 'cee-400-16', cableTypeId: 'h07rnf-5g2.5' });
  });

  it('reducer removes branches together with their node', () => {
    let state = initialPlanState;
    for (const node of nodes) state = planReducer(state, { type: 'nodeAdded', node });
    state = planReducer(state, { type: 'branchAdded', branch: feed });
    state = planReducer(state, { type: 'branchAdded', branch: toKettle });
    state = planReducer(state, { type: 'nodeRemoved', id: 'c1' });
    expect(state.branches).toEqual([feed]);
  });
});

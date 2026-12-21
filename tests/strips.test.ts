import { describe, expect, it } from 'vitest';
import { defaultCatalog as catalog } from '../src/catalog';
import { analyzeNetwork } from '../src/domain/analysis';
import { createBranch, isDirectPlug, resolveConnection } from '../src/domain/branches';
import { bomToCsv, buildBom } from '../src/domain/bom';
import { buildInventory } from '../src/domain/inventory';
import { createConsumerFromType } from '../src/domain/consumerTypes';
import type { Branch, ConsumerType, PlanNode, Scale } from '../src/domain/model';
import { createDistributor, createSource, createStrip, isStrip, PHASES } from '../src/domain/nodes';
import { applyStripSuggestion, stripGroups, suggestStrips } from '../src/domain/strips';
import { initialPlanState, planReducer } from '../src/state/planState';

const at = (x: number, y: number) => ({ x, y });
// 1 px = 1 cm
const scale: Scale = { metersPerPixel: 0.01 };
let n = 0;
const newId = () => `n${++n}`;

const type = (id: string, power: number, plug = 'schuko-230-16'): ConsumerType => ({
  id,
  name: id,
  icon: '🔌',
  plugConnectorId: plug,
  power,
  powerFactor: 1,
});
const consumer = (id: string, x: number, y: number, power = 100, plug?: string) =>
  createConsumerFromType(catalog, type(id, power, plug), { id, name: id, position: at(x, y) });

const source = createSource(catalog, { id: 'P', name: 'P', position: at(0, 0) });
// Board with 6 Schuko outputs.
const board = {
  ...createDistributor(catalog, { id: 'R', name: 'R', position: at(0, 1000) }, newId),
};
board.outputs = Array.from({ length: 6 }, (_, i) => ({
  id: `R-o${i}`,
  socketConnectorId: 'schuko-230-16',
  breakerCurrent: 16,
  phase: PHASES[i % 3] ?? 'L1',
}));

function wire(nodes: PlanNode[], ends: string[]): Branch[] {
  const branches: Branch[] = [];
  for (const [from, to] of [['P', 'R'], ...ends.map((e) => ['R', e])] as [string, string][]) {
    const r = resolveConnection(catalog, nodes, branches, from, to);
    if (!r.ok) throw new Error(r.problem);
    branches.push(
      createBranch(catalog, nodes, { id: `${from}-${to}`, from: r.from, toNodeId: to, route: [] }),
    );
  }
  return branches;
}

describe('power strips', () => {
  it('creates a strip from the catalog defaults', () => {
    const strip = createStrip(catalog, { id: 's', name: 'L', position: at(0, 0) }, newId);
    expect(isStrip(strip)).toBe(true);
    expect(strip.inputConnectorId).toBe(catalog.defaults.stripConnectorId);
    expect(strip.outputs).toHaveLength(catalog.settings.stripSocketCount);
  });

  it('suggests a strip for nearby consumers on separate cables from one board', () => {
    // Laptop, grinder and POS next to each other, a kettle far away.
    const nodes: PlanNode[] = [
      source,
      board,
      consumer('laptop', 2000, 0),
      consumer('grinder', 2100, 50, 800),
      consumer('pos', 2050, 120),
      consumer('kettle', 5000, 3000, 2000),
    ];
    const branches = wire(nodes, ['laptop', 'grinder', 'pos', 'kettle']);
    const [s, ...rest] = suggestStrips(catalog, nodes, branches, scale);
    expect(rest).toHaveLength(0);
    expect(s?.consumerIds.sort()).toEqual(['grinder', 'laptop', 'pos']);
    expect(s?.distributorId).toBe('R');
    expect(s?.current).toBeCloseTo(1000 / 230, 2);
    // No suggestion without a scale (distances unknown).
    expect(suggestStrips(catalog, nodes, branches, null)).toEqual([]);
  });

  it('does not suggest groups that a strip could not carry', () => {
    // Two 2.5 kW kettles: 21.7 A > 16 A strip.
    const nodes: PlanNode[] = [
      source,
      board,
      consumer('k1', 2000, 0, 2500),
      consumer('k2', 2050, 0, 2500),
    ];
    expect(suggestStrips(catalog, nodes, wire(nodes, ['k1', 'k2']), scale)).toEqual([]);
    // 3-phase consumers never go on a strip.
    const machines: PlanNode[] = [
      source,
      {
        ...board,
        outputs: board.outputs.map((o) => ({
          ...o,
          socketConnectorId: 'cee-400-16',
          phase: 'L123' as const,
        })),
      },
      consumer('m1', 2000, 0, 1000, 'cee-400-16'),
      consumer('m2', 2050, 0, 1000, 'cee-400-16'),
    ];
    expect(suggestStrips(catalog, machines, wire(machines, ['m1', 'm2']), scale)).toEqual([]);
  });

  it('replaces the cables by one cable and a strip with plugged-in consumers', () => {
    const nodes: PlanNode[] = [source, board, consumer('a', 2000, 0), consumer('b', 2100, 0)];
    const branches = wire(nodes, ['a', 'b']);
    const [s] = suggestStrips(catalog, nodes, branches, scale);
    if (!s) throw new Error('no suggestion');
    const change = applyStripSuggestion(catalog, nodes, s, { name: 'Lišta 1', newId });
    let state = { ...initialPlanState, nodes, branches };
    state = planReducer(state, { type: 'stripInserted', change });
    expect(state.nodes).toContain(change.strip);
    expect(state.branches.map((b) => b.id)).not.toContain('R-a');
    // P→R, R→strip, strip→a, strip→b
    expect(state.branches).toHaveLength(4);
    const plugged = state.branches.filter((b) => isDirectPlug(b, state.nodes));
    expect(plugged.map((b) => b.to.nodeId).sort()).toEqual(['a', 'b']);

    // Only the cable to the strip is in the cable list; loads add up on the strip's phase.
    const bom = buildBom(catalog, state.nodes, state.branches, scale);
    const cablesOnly = state.branches.filter((b) => !plugged.includes(b));
    expect(bom.pieceCount).toBe(buildBom(catalog, state.nodes, cablesOnly, scale).pieceCount);
    expect(bom.unresolvedBranchIds).toEqual([]);
    const analysis = analyzeNetwork(catalog, state.nodes, state.branches, scale);
    expect(analysis.nodes.get(change.strip.id)?.current).toBeCloseTo(200 / 230, 3);
    const codes = analysis.issues
      .filter((i) => plugged.some((b) => b.id === i.branchId))
      .map((i) => i.code);
    expect(codes).not.toContain('breaker-above-cable');
    expect(suggestStrips(catalog, state.nodes, state.branches, scale)).toEqual([]);
    // The strip is part of its cable: the last piece of the feed is a PES.
    const pes = bom.lines.filter((l) => l.stripSockets !== null);
    expect(pes).toEqual([
      expect.objectContaining({ stripSockets: catalog.settings.stripSocketCount, count: 1 }),
    ]);
    expect(bomToCsv(catalog, bom)).toMatch(/PES H07RN-F 3G1,5;.*lišta 5× Schuko/);
    // Only strips without a feed are listed separately.
    const inventory = buildInventory(catalog, state.nodes, state.branches, analysis, []);
    expect(inventory.strips).toEqual([]);
    const loose = buildInventory(
      catalog,
      state.nodes,
      state.branches.filter((b) => b.to.nodeId !== change.strip.id),
      analysis,
      [],
    );
    expect(loose.strips).toHaveLength(1);
    expect(stripGroups(state.nodes, state.branches).get(change.strip.id)?.sort()).toEqual([
      'a',
      'b',
    ]);
  });

  it('moves several nodes in one step', () => {
    const nodes: PlanNode[] = [consumer('a', 0, 0), consumer('b', 10, 0)];
    const state = planReducer(
      { ...initialPlanState, nodes },
      {
        type: 'nodesMoved',
        moves: [
          { id: 'a', position: at(5, 5) },
          { id: 'b', position: at(15, 5) },
        ],
      },
    );
    expect(state.nodes.map((n) => n.position)).toEqual([at(5, 5), at(15, 5)]);
  });
});

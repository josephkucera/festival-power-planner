import { describe, expect, it } from 'vitest';
import { defaultCatalog as catalog } from '../src/catalog';
import { analyzeNetwork, severityById, voltageDropPercent } from '../src/domain/analysis';
import { createBranch, resolveConnection } from '../src/domain/branches';
import { createConsumerFromType } from '../src/domain/consumerTypes';
import type { Branch, ConsumerType, Distributor, PlanNode, Point } from '../src/domain/model';
import { createOutput, createSource } from '../src/domain/nodes';

const at = (x: number, y: number): Point => ({ x, y });
const type = (id: string, plug: string, power: number): ConsumerType => ({
  id,
  name: id,
  icon: '🔌',
  plugConnectorId: plug,
  power,
  powerFactor: 1,
});

/** Board with CEE 32 A input and the given output sockets. */
function board(id: string, sockets: string[], position = at(100, 0)): Distributor {
  const outputs: Distributor['outputs'] = [];
  sockets.forEach((s, i) => outputs.push(createOutput(catalog, `${id}-o${i}`, s, outputs)));
  return { kind: 'distributor', id, name: id, inputConnectorId: 'cee-400-32', outputs, position };
}

function wire(nodes: PlanNode[], pairs: [string, string, string?][]): Branch[] {
  const branches: Branch[] = [];
  for (const [from, to, outputId] of pairs) {
    const r = resolveConnection(catalog, nodes, branches, from, to, outputId);
    if (!r.ok) throw new Error(`${from}->${to}: ${r.problem}`);
    branches.push(
      createBranch(catalog, nodes, { id: `${from}-${to}`, from: r.from, toNodeId: to, route: [] }),
    );
  }
  return branches;
}

const source = createSource(catalog, { id: 'P', name: 'P', position: at(0, 0) });
const kettle = (id: string, power = 2300) =>
  createConsumerFromType(catalog, type('kettle', 'schuko-230-16', power), {
    id,
    name: id,
    position: at(200, 0),
  });

describe('voltageDropPercent', () => {
  it('matches hand calculation', () => {
    // 1f: 2 · 25 m · 10 A / (56 · 1.5 mm²) = 5.95 V → 2.59 % of 230 V
    expect(
      voltageDropPercent({
        length: 25,
        current: 10,
        crossSection: 1.5,
        voltage: 230,
        threePhase: false,
        conductivity: 56,
      }),
    ).toBeCloseTo(2.59, 2);
    // 3f: √3 · 50 · 30 / (56 · 6) = 7.73 V → 1.93 % of 400 V
    expect(
      voltageDropPercent({
        length: 50,
        current: 30,
        crossSection: 6,
        voltage: 400,
        threePhase: true,
        conductivity: 56,
      }),
    ).toBeCloseTo(1.93, 2);
  });
});

describe('analyzeNetwork – load flow', () => {
  const r = board('R', ['schuko-230-16', 'schuko-230-16', 'schuko-230-16', 'cee-400-16']);
  const espresso = createConsumerFromType(catalog, type('esp', 'cee-400-16', 6928), {
    id: 'E',
    name: 'E',
    position: at(300, 0),
  });
  const nodes: PlanNode[] = [source, r, kettle('K1'), kettle('K2', 1150), espresso];
  const branches = wire(nodes, [
    ['P', 'R'],
    ['R', 'K1', 'R-o0'],
    ['R', 'K2', 'R-o1'],
    ['R', 'E', 'R-o3'],
  ]);
  const a = analyzeNetwork(catalog, nodes, branches, null);

  it('puts 1-phase loads on their output phase and 3-phase loads on all', () => {
    // K1 10 A on L1, K2 5 A on L2, espresso 10 A per phase
    expect(a.branches.get('R-K1')?.phaseLoads).toEqual({ L1: 10, L2: 0, L3: 0 });
    expect(a.branches.get('R-K2')?.phaseLoads.L2).toBeCloseTo(5);
    expect(a.branches.get('R-E')?.current).toBeCloseTo(10, 1);
    const feed = a.branches.get('P-R')?.phaseLoads;
    expect(feed?.L1).toBeCloseTo(20, 1);
    expect(feed?.L2).toBeCloseTo(15, 1);
    expect(feed?.L3).toBeCloseTo(10, 1);
  });

  it('reports node loads and imbalance', () => {
    const board = a.nodes.get('R');
    expect(board?.current).toBeCloseTo(20, 1);
    expect(board?.imbalance).toBeCloseTo(0.5, 2);
    expect(a.issues).toContainEqual(
      expect.objectContaining({ code: 'phase-imbalance', nodeId: 'R' }),
    );
    expect(a.nodes.get('K2')?.phaseLoads.L2).toBeCloseTo(5);
  });

  it('uses the weakest of breaker, cable and connector as the limit', () => {
    // Feed: source 32 A, cable 5G4 32 A, connectors 32 A → breaker wins ties (listed first)
    expect(a.branches.get('P-R')).toMatchObject({ limit: 32, limitedBy: 'breaker' });
    // Kettle: B16 breaker, 3G1,5 16 A, Schuko 16 A → breaker wins ties (listed first)
    expect(a.branches.get('R-K1')).toMatchObject({ limit: 16, limitedBy: 'breaker' });
  });

  it('flags imbalance on source and board', () => {
    expect(a.issues.map((i) => [i.code, i.nodeId ?? i.branchId])).toEqual([
      ['phase-imbalance', 'P'],
      ['phase-imbalance', 'R'],
    ]);
  });
});

describe('analyzeNetwork – problems', () => {
  it('detects overload and near-limit branches', () => {
    const r = board('R', ['schuko-230-16', 'schuko-230-16']);
    const nodes: PlanNode[] = [source, r, kettle('K1', 3910), kettle('K2', 3000)];
    const branches = wire(nodes, [
      ['P', 'R'],
      ['R', 'K1', 'R-o0'],
      ['R', 'K2', 'R-o1'],
    ]);
    const issues = analyzeNetwork(catalog, nodes, branches, null).issues;
    // K1: 17 A > 16 A plug and branch; K2: 13 A = 82 % of 16 A
    expect(issues).toContainEqual(
      expect.objectContaining({ code: 'branch-overload', branchId: 'R-K1' }),
    );
    expect(issues).toContainEqual(
      expect.objectContaining({ code: 'consumer-over-plug', nodeId: 'K1' }),
    );
    expect(issues).toContainEqual(
      expect.objectContaining({ code: 'branch-near-limit', branchId: 'R-K2', severity: 'info' }),
    );
  });

  it('ranks problems: unconnected and overloaded high, imbalance medium, unused low', () => {
    const r = board('R', ['schuko-230-16', 'schuko-230-16']);
    const lonelyBoard = board('R2', ['schuko-230-16'], at(500, 0));
    const spare = createSource(catalog, { id: 'P2', name: 'P2', position: at(0, 300) });
    const nodes: PlanNode[] = [
      source,
      spare,
      r,
      lonelyBoard,
      kettle('K1', 3910),
      kettle('K2', 3000),
      kettle('K3'),
    ];
    const branches = wire(nodes, [
      ['P', 'R'],
      ['R', 'K1', 'R-o0'],
      ['R', 'K2', 'R-o1'],
    ]);
    const severity = (code: string, id: string) =>
      analyzeNetwork(catalog, nodes, branches, null).issues.find(
        (i) => i.code === code && (i.nodeId ?? i.branchId) === id,
      )?.severity;
    expect(severity('consumer-unconnected', 'K3')).toBe('error');
    expect(severity('distributor-unconnected', 'R2')).toBe('error');
    expect(severity('branch-overload', 'R-K1')).toBe('error');
    expect(severity('phase-imbalance', 'R')).toBe('warning');
    expect(severity('branch-near-limit', 'R-K2')).toBe('info');
    expect(severity('source-unused', 'P2')).toBe('info');
  });

  it('detects a breaker stronger than the cable and connector mismatch', () => {
    const r = board('R', ['schuko-230-16']);
    const nodes: PlanNode[] = [source, r, kettle('K1')];
    const [feed, toKettle] = wire(nodes, [
      ['P', 'R'],
      ['R', 'K1'],
    ]);
    if (!feed || !toKettle) throw new Error();
    const weakCable = { ...toKettle, cableTypeId: 'h07rnf-3g1.5' };
    const r2 = { ...r, outputs: r.outputs.map((o) => ({ ...o, breakerCurrent: 25 })) };
    const mismatch = { ...feed, toConnectorId: 'cee-400-16' };
    const codes = analyzeNetwork(
      catalog,
      [source, r2, kettle('K1')],
      [mismatch, weakCable],
      null,
    ).issues.map((i) => i.code);
    expect(codes).toContain('breaker-above-cable');
    expect(codes).toContain('connector-mismatch');
  });

  it('reports different connectors at the ends of an existing cable as an error', () => {
    const r = board('R', ['schuko-230-16']);
    const nodes: PlanNode[] = [source, r];
    const [feed] = wire(nodes, [['P', 'R']]);
    if (!feed) throw new Error();
    const issues = analyzeNetwork(
      catalog,
      nodes,
      [{ ...feed, fromConnectorId: 'cee-400-63' }],
      null,
    ).issues;
    expect(issues).toContainEqual(
      expect.objectContaining({ code: 'connector-mismatch', severity: 'error' }),
    );
  });

  it('reports a 3-phase consumer on a 1-phase socket as an error', () => {
    const r = board('R', ['schuko-230-16']);
    const machine = createConsumerFromType(catalog, type('esp', 'cee-400-16', 5000), {
      id: 'M',
      name: 'M',
      position: at(200, 0),
    });
    const nodes: PlanNode[] = [source, r, machine];
    const [feed] = wire(nodes, [['P', 'R']]);
    if (!feed) throw new Error();
    // E.g. the output socket was changed to Schuko after the cable was drawn.
    const forced = createBranch(catalog, nodes, {
      id: 'R-M',
      from: { nodeId: 'R', outputId: 'R-o0' },
      toNodeId: 'M',
      route: [],
    });
    const issues = analyzeNetwork(catalog, nodes, [feed, forced], null).issues;
    expect(issues).toContainEqual(
      expect.objectContaining({ code: 'phase-mismatch', severity: 'error', branchId: 'R-M' }),
    );
    expect(issues.filter((i) => i.branchId === 'R-M').map((i) => i.code)).not.toContain(
      'connector-mismatch',
    );
  });

  it('reports a plug on a weaker socket as an error', () => {
    const r = board('R', ['cee-400-16']);
    const sub = board('S', ['schuko-230-16'], at(200, 0));
    const nodes: PlanNode[] = [source, r, sub];
    const [feed] = wire(nodes, [['P', 'R']]);
    if (!feed) throw new Error();
    // E.g. the board input was changed to 32 A after the cable was drawn.
    const forced = createBranch(catalog, nodes, {
      id: 'R-S',
      from: { nodeId: 'R', outputId: 'R-o0' },
      toNodeId: 'S',
      route: [],
    });
    const issues = analyzeNetwork(catalog, nodes, [feed, forced], null).issues;
    expect(issues).toContainEqual(
      expect.objectContaining({
        code: 'current-mismatch',
        severity: 'error',
        branchId: 'R-S',
        values: { socket: 16, plug: 32 },
      }),
    );
  });

  it('reports unconnected and unsupplied elements', () => {
    const r = board('R', ['schuko-230-16']);
    const nodes: PlanNode[] = [source, r, kettle('K1'), kettle('K2')];
    const branches = wire(nodes, [['R', 'K1']]);
    const a = analyzeNetwork(catalog, nodes, branches, null);
    const byNode = (code: string) => a.issues.filter((i) => i.code === code).map((i) => i.nodeId);
    expect(byNode('not-supplied')).toEqual(['K1']);
    expect(byNode('consumer-unconnected')).toEqual(['K2']);
    expect(byNode('distributor-unconnected')).toEqual(['R']);
    expect(byNode('source-unused')).toEqual(['P']);
    expect(a.nodes.get('K1')?.supplied).toBe(false);
  });

  it('accumulates voltage drop from the source', () => {
    const r = board('R', ['schuko-230-16'], at(1000, 0));
    const far = { ...kettle('K1', 3450), position: at(2000, 0) };
    const nodes: PlanNode[] = [source, r, far];
    const branches = wire(nodes, [
      ['P', 'R'],
      ['R', 'K1'],
    ]);
    // 0.025 m/px: 25 m routes (+10 % → 27.5 m); kettle 15 A on 1.5 mm² over 30 m (10+10+10):
    // 2 · 30 · 15 / (56 · 1.5) = 10.7 V → 4.66 %; plus the feed drop → over 5 %
    const a = analyzeNetwork(catalog, nodes, branches, { metersPerPixel: 0.025 });
    const last = a.branches.get('R-K1');
    expect(last?.voltageDrop).toBeCloseTo(4.66, 2);
    expect(last?.cumulativeVoltageDrop).toBeGreaterThan(last?.voltageDrop ?? 0);
    expect(a.issues).toContainEqual(
      expect.objectContaining({ code: 'voltage-drop', branchId: 'R-K1' }),
    );
  });

  it('ranks severities per element', () => {
    const map = severityById([
      { severity: 'warning', code: 'branch-near-limit', branchId: 'b' },
      { severity: 'error', code: 'branch-overload', branchId: 'b' },
      { severity: 'info', code: 'source-unused', nodeId: 'n' },
    ]);
    expect(map.get('b')).toBe('error');
    expect(map.get('n')).toBe('info');
  });
});

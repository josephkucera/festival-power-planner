import { describe, expect, it } from 'vitest';
import { defaultCatalog as catalog } from '../src/catalog';
import { bomToCsv, buildBom } from '../src/domain/bom';
import { createBranch, resolveConnection } from '../src/domain/branches';
import { createConsumerFromType } from '../src/domain/consumerTypes';
import type { Branch, ConsumerType, PlanNode } from '../src/domain/model';
import { createDistributor, createSource } from '../src/domain/nodes';

let n = 0;
const newId = () => `id${++n}`;
const kettle: ConsumerType = {
  id: 'k',
  name: 'Konvice',
  icon: '💧',
  plugConnectorId: 'schuko-230-16',
  power: 2000,
  powerFactor: 1,
};
const source = createSource(catalog, { id: 'P', name: 'P', position: { x: 0, y: 0 } });
const board = createDistributor(
  catalog,
  { id: 'R', name: 'R', position: { x: 0, y: 1000 } },
  newId,
);
const consumer = (id: string, x: number, y: number) =>
  createConsumerFromType(catalog, kettle, { id, name: id, position: { x, y } });
// Scale 0.01 m/px: P→R 10 m (+10 % → 11 m: 400 V → 25 m),
// R→K1 3 m (→ 5 m), R→K2 12 m (13.2 m → 10 + 5), R→K3 4 m (→ 5 m)
const nodes: PlanNode[] = [
  source,
  board,
  consumer('K1', 0, 1300),
  consumer('K2', 1200, 1000),
  consumer('K3', 0, 600),
];

function wire(): Branch[] {
  const branches: Branch[] = [];
  for (const [from, to] of [
    ['P', 'R'],
    ['R', 'K1'],
    ['R', 'K2'],
    ['R', 'K3'],
  ] as const) {
    const r = resolveConnection(catalog, nodes, branches, from, to);
    if (!r.ok) throw new Error(r.problem);
    branches.push(
      createBranch(catalog, nodes, { id: `${from}-${to}`, from: r.from, toNodeId: to, route: [] }),
    );
  }
  return branches;
}

describe('buildBom', () => {
  const branches = wire();
  const bom = buildBom(catalog, nodes, branches, { metersPerPixel: 0.01 });

  it('groups identical pieces by cable, connectors and length', () => {
    expect(bom.lines.map((l) => [l.cableTypeId, l.socketConnectorId, l.length, l.count])).toEqual([
      ['h07rnf-3g1.5', 'schuko-230-16', 5, 3],
      ['h07rnf-3g1.5', 'schuko-230-16', 10, 1],
      ['h07rnf-5g10', 'cee-400-32', 25, 1],
    ]);
    expect(bom.pieceCount).toBe(5);
    expect(bom.metersByCableType.get('h07rnf-3g1.5')).toBe(25);
  });

  it('gives the last piece the connector the load needs', () => {
    const feed = bom.lines.find((l) => l.cableTypeId === 'h07rnf-5g10');
    expect(feed).toMatchObject({ plugConnectorId: 'cee-400-63', socketConnectorId: 'cee-400-32' });
  });

  it('lists branches without a scale as unresolved, except manual pieces', () => {
    const manual = branches.map((b) =>
      b.id === 'R-K1' ? { ...b, override: { pieces: [10] } } : b,
    );
    const noScale = buildBom(catalog, nodes, manual, null);
    expect(noScale.unresolvedBranchIds).toEqual(['P-R', 'R-K2', 'R-K3']);
    expect(noScale.lines).toHaveLength(1);
  });
});

describe('bomToCsv', () => {
  it('writes a Czech Excel friendly CSV', () => {
    const csv = bomToCsv(catalog, buildBom(catalog, nodes, wire(), { metersPerPixel: 0.01 }));
    const lines = csv.replace('\uFEFF', '').trim().split('\r\n');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(lines[0]).toBe('Kabel;Průřez (mm²);Zástrčka;Zásuvka;Délka (m);Počet (ks);Celkem (m)');
    expect(lines[1]).toBe('H07RN-F 3G1,5;1,5;Schuko 230 V 16 A;Schuko 230 V 16 A;5;3;15');
    expect(lines).toHaveLength(4);
  });
});

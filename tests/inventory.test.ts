import { describe, expect, it } from 'vitest';
import { defaultCatalog as catalog } from '../src/catalog';
import { analyzeNetwork } from '../src/domain/analysis';
import { createBranch, resolveConnection } from '../src/domain/branches';
import { createConsumerFromType } from '../src/domain/consumerTypes';
import {
  buildInventory,
  consumersToCsv,
  distributorsToCsv,
  feedLabel,
  socketsLabel,
  sourcesToCsv,
} from '../src/domain/inventory';
import type { Branch, ConsumerType, Distributor, PlanNode } from '../src/domain/model';
import { createOutput, createSource } from '../src/domain/nodes';

const at = (x: number, y: number) => ({ x, y });
const kettleType: ConsumerType = {
  id: 'kettle',
  name: 'Konvice',
  icon: '💧',
  plugConnectorId: 'schuko-230-16',
  power: 2300,
  powerFactor: 1,
};

function board(id: string, sockets: string[]): Distributor {
  const outputs: Distributor['outputs'] = [];
  sockets.forEach((s, i) => outputs.push(createOutput(catalog, `${id}-o${i}`, s, outputs)));
  return {
    kind: 'distributor',
    id,
    name: id,
    inputConnectorId: 'cee-400-32',
    outputs,
    position: at(0, 0),
  };
}

function wire(nodes: PlanNode[], pairs: [string, string][]): Branch[] {
  const branches: Branch[] = [];
  for (const [from, to] of pairs) {
    const r = resolveConnection(catalog, nodes, branches, from, to);
    if (!r.ok) throw new Error(r.problem);
    branches.push(
      createBranch(catalog, nodes, { id: `${from}-${to}`, from: r.from, toNodeId: to, route: [] }),
    );
  }
  return branches;
}

const source = createSource(catalog, { id: 'P', name: 'Přípojka 1', position: at(0, 0) });
const r = board('Rozvaděč 1', ['cee-400-16', 'schuko-230-16', 'schuko-230-16']);
const k = (id: string) =>
  createConsumerFromType(catalog, kettleType, { id, name: id, position: at(0, 0) });
const own = { ...k('Vlastní'), typeId: 'gone', power: 500 };
const nodes: PlanNode[] = [source, r, k('K2'), k('K10'), own];
const branches = wire(nodes, [
  ['P', 'Rozvaděč 1'],
  ['Rozvaděč 1', 'K2'],
  ['Rozvaděč 1', 'K10'],
]);
const analysis = analyzeNetwork(catalog, nodes, branches, null);
const inv = buildInventory(catalog, nodes, branches, analysis, [kettleType]);

describe('inventory', () => {
  it('lists sources with loads and what they feed', () => {
    expect(inv.sources).toHaveLength(1);
    const s = inv.sources[0];
    expect(s?.feeds).toBe('Rozvaděč 1');
    expect(s?.current).toBeCloseTo(10, 0);
    expect(s?.utilization).toBeCloseTo(10 / 63, 2);
  });

  it('lists boards with socket groups, used outputs and feed', () => {
    const d = inv.distributors[0];
    if (!d) throw new Error();
    expect(socketsLabel(catalog, d)).toBe('1× CEE 400 V 16 A (5pól), 2× Schuko 230 V 16 A');
    expect(d.usedOutputs).toBe(2);
    expect(feedLabel(d.feed)).toBe('Přípojka 1');
  });

  it('lists consumers in natural order with their feed and sums them by type', () => {
    expect(inv.consumers.map((c) => c.node.name)).toEqual(['K2', 'K10', 'Vlastní']);
    expect(feedLabel(inv.consumers[0]?.feed ?? null)).toMatch(/^Rozvaděč 1 \/ výstup \d \(L\d\)$/);
    expect(inv.consumers[2]?.feed).toBeNull();
    expect(inv.consumerTypes).toEqual([
      expect.objectContaining({ name: 'Konvice', count: 2, power: 4600 }),
      expect.objectContaining({ name: 'Vlastní', count: 1, power: 500 }),
    ]);
  });

  it('exports each list to CSV', () => {
    expect(sourcesToCsv(catalog, inv.sources).split('\r\n')[1]).toMatch(
      /^Přípojka 1;CEE 400 V 63 A.*;400;3;63;/,
    );
    expect(distributorsToCsv(catalog, inv.distributors)).toContain(';2/3;');
    const consumers = consumersToCsv(catalog, inv.consumers, inv.consumerTypes);
    expect(consumers).toContain('K2;Konvice;Schuko 230 V 16 A;2300;10;1;Rozvaděč 1 / výstup');
    expect(consumers).toContain('Konvice;2;4600');
  });
});

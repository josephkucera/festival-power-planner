import type { NetworkAnalysis } from './analysis';
import type { Catalog } from './catalog';
import { findConnector } from './catalog';
import type { PhaseLoads } from './current';
import { csvNumber, toCsv } from './csv';
import type {
  Branch,
  Consumer,
  ConsumerType,
  Distributor,
  Id,
  PhaseAssignment,
  PhaseCount,
  PlanNode,
  Source,
} from './model';
import { consumerCurrent } from './nodes';

/** Where a node is plugged in. */
export interface Feed {
  nodeId: Id;
  name: string;
  /** 1-based output number on a board, null for a source. */
  output: number | null;
  phase: PhaseAssignment | null;
}

export interface SourceRow {
  node: Source;
  loads: PhaseLoads;
  /** Highest phase current in A. */
  current: number;
  /** current / maxCurrent */
  utilization: number;
  /** Name of what the source feeds, null if unused. */
  feeds: string | null;
}

export interface DistributorRow {
  node: Distributor;
  /** Output sockets grouped by type, in order of first appearance. */
  sockets: { connectorId: Id; count: number }[];
  usedOutputs: number;
  loads: PhaseLoads;
  current: number;
  feed: Feed | null;
}

export interface ConsumerRow {
  node: Consumer;
  typeName: string | null;
  current: number;
  phases: PhaseCount;
  feed: Feed | null;
}

/** Consumers of one type: count and total power. */
export interface ConsumerTypeSummary {
  typeId: Id;
  name: string;
  icon: string;
  count: number;
  /** Total power in W. */
  power: number;
}

/** Power strips without a feed cable, of one kind (connector and socket count). */
export interface StripGroup {
  connectorId: Id;
  sockets: number;
  count: number;
}

export interface Inventory {
  strips: StripGroup[];
  sources: SourceRow[];
  distributors: DistributorRow[];
  consumers: ConsumerRow[];
  consumerTypes: ConsumerTypeSummary[];
}

const zero = (): PhaseLoads => ({ L1: 0, L2: 0, L3: 0 });
const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, 'cs', { numeric: true });

/** Lists of sources, boards and consumers with their loads and feeds. */
export function buildInventory(
  catalog: Catalog,
  nodes: readonly PlanNode[],
  branches: readonly Branch[],
  analysis: NetworkAnalysis,
  types: readonly ConsumerType[],
): Inventory {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const feedOf = (node: PlanNode): Feed | null => {
    const branch = branches.find((b) => b.to.nodeId === node.id);
    const start = branch && byId.get(branch.from.nodeId);
    if (!branch || !start) return null;
    if (start.kind !== 'distributor') {
      return { nodeId: start.id, name: start.name, output: null, phase: null };
    }
    const index = start.outputs.findIndex((o) => o.id === branch.from.outputId);
    return {
      nodeId: start.id,
      name: start.name,
      output: index >= 0 ? index + 1 : null,
      phase: start.outputs[index]?.phase ?? null,
    };
  };
  const loadsOf = (id: Id) => analysis.nodes.get(id)?.phaseLoads ?? zero();
  const currentOf = (id: Id) => analysis.nodes.get(id)?.current ?? 0;

  const sources: SourceRow[] = [];
  const distributors: DistributorRow[] = [];
  const consumers: ConsumerRow[] = [];
  const summaries = new Map<Id, ConsumerTypeSummary>();

  for (const node of nodes) {
    if (node.kind === 'source') {
      const out = branches.find((b) => b.from.nodeId === node.id);
      const current = currentOf(node.id);
      sources.push({
        node,
        loads: loadsOf(node.id),
        current,
        utilization: node.maxCurrent > 0 ? current / node.maxCurrent : 0,
        feeds: (out && byId.get(out.to.nodeId)?.name) ?? null,
      });
    } else if (node.kind === 'distributor') {
      const sockets: DistributorRow['sockets'] = [];
      for (const o of node.outputs) {
        const group = sockets.find((s) => s.connectorId === o.socketConnectorId);
        if (group) group.count += 1;
        else sockets.push({ connectorId: o.socketConnectorId, count: 1 });
      }
      distributors.push({
        node,
        sockets,
        usedOutputs: branches.filter((b) => b.from.nodeId === node.id).length,
        loads: loadsOf(node.id),
        current: currentOf(node.id),
        feed: feedOf(node),
      });
    } else {
      const type = types.find((t) => t.id === node.typeId);
      consumers.push({
        node,
        typeName: type?.name ?? null,
        current: consumerCurrent(catalog, node),
        phases: node.phases,
        feed: feedOf(node),
      });
      // Consumers edited apart from their type are listed under their own name.
      const key = type ? type.id : `own:${node.name}`;
      const summary = summaries.get(key);
      if (summary) {
        summary.count += 1;
        summary.power += node.power;
      } else {
        summaries.set(key, {
          typeId: key,
          name: type?.name ?? node.name,
          icon: type?.icon ?? node.icon,
          count: 1,
          power: node.power,
        });
      }
    }
  }
  const strips: StripGroup[] = [];
  // Fed strips are part of their cable (PES) in the cable list; only loose ones are listed.
  for (const d of distributors) {
    if (!d.node.strip || d.feed) continue;
    const sockets = d.node.outputs.length;
    const group = strips.find(
      (g) => g.connectorId === d.node.inputConnectorId && g.sockets === sockets,
    );
    if (group) group.count += 1;
    else strips.push({ connectorId: d.node.inputConnectorId, sockets, count: 1 });
  }
  return {
    strips: strips.sort((a, b) => a.sockets - b.sockets),
    sources: sources.sort((a, b) => byName(a.node, b.node)),
    distributors: distributors.sort((a, b) => byName(a.node, b.node)),
    consumers: consumers.sort((a, b) => byName(a.node, b.node)),
    consumerTypes: [...summaries.values()].sort(byName),
  };
}

/** Feed as text, e.g. "Rozvaděč 1 / výstup 2 (L1)". */
export function feedLabel(feed: Feed | null): string {
  if (!feed) return '';
  if (feed.output === null) return feed.name;
  const phase = feed.phase === null ? '' : ` (${feed.phase === 'L123' ? '3f' : feed.phase})`;
  return `${feed.name} / výstup ${feed.output}${phase}`;
}

/** Socket groups as text, e.g. "1× CEE 400 V 16 A, 3× Schuko 230 V 16 A". */
export function socketsLabel(catalog: Catalog, row: DistributorRow): string {
  return row.sockets
    .map((s) => `${s.count}× ${findConnector(catalog, s.connectorId).name}`)
    .join(', ');
}

const amps = (n: number) => csvNumber(Math.round(n * 10) / 10);

export function sourcesToCsv(catalog: Catalog, rows: readonly SourceRow[]): string {
  return toCsv([
    [
      'Přípojka',
      'Konektor',
      'Napětí (V)',
      'Fáze',
      'Max. proud (A)',
      'L1 (A)',
      'L2 (A)',
      'L3 (A)',
      'Využití (%)',
      'Napájí',
    ],
    ...rows.map((r) => [
      r.node.name,
      findConnector(catalog, r.node.connectorId).name,
      String(r.node.voltage),
      String(r.node.phases),
      csvNumber(r.node.maxCurrent),
      amps(r.loads.L1),
      amps(r.loads.L2),
      amps(r.loads.L3),
      String(Math.round(r.utilization * 100)),
      r.feeds ?? '',
    ]),
  ]);
}

export function distributorsToCsv(catalog: Catalog, rows: readonly DistributorRow[]): string {
  return toCsv([
    [
      'Rozvaděč',
      'Druh',
      'Vstup',
      'Výstupy',
      'Obsazeno',
      'L1 (A)',
      'L2 (A)',
      'L3 (A)',
      'Napájeno z',
    ],
    ...rows.map((r) => [
      r.node.name,
      r.node.strip ? 'lišta' : 'rozvaděč',
      findConnector(catalog, r.node.inputConnectorId).name,
      socketsLabel(catalog, r),
      `${r.usedOutputs}/${r.node.outputs.length}`,
      amps(r.loads.L1),
      amps(r.loads.L2),
      amps(r.loads.L3),
      feedLabel(r.feed),
    ]),
  ]);
}

export function consumersToCsv(
  catalog: Catalog,
  rows: readonly ConsumerRow[],
  summary: readonly ConsumerTypeSummary[],
): string {
  return toCsv([
    ['Spotřebič', 'Typ', 'Zástrčka', 'Příkon (W)', 'Proud (A)', 'Fáze', 'Napájeno z'],
    ...rows.map((r) => [
      r.node.name,
      r.typeName ?? '',
      findConnector(catalog, r.node.plugConnectorId).name,
      csvNumber(r.node.power),
      amps(r.current),
      String(r.phases),
      feedLabel(r.feed),
    ]),
    [],
    ['Typ', 'Počet (ks)', 'Příkon celkem (W)'],
    ...summary.map((s) => [s.name, String(s.count), csvNumber(s.power)]),
  ]);
}

import type { BreakerSpec, Catalog, ConnectorSpec } from './catalog';
import { findConnector } from './catalog';
import { loadCurrent } from './current';
import type {
  Consumer,
  Distributor,
  DistributorOutput,
  Id,
  Phase,
  PlanNode,
  Point,
  Source,
} from './model';

export const PHASES: readonly Phase[] = ['L1', 'L2', 'L3'];

export interface NewNodeParams {
  id: Id;
  position: Point;
  name: string;
}

/** Source whose voltage, phases and max current follow its connector. */
export function withSourceConnector(source: Source, connector: ConnectorSpec): Source {
  return {
    ...source,
    connectorId: connector.id,
    voltage: connector.voltage,
    phases: connector.phases,
    maxCurrent: connector.ratedCurrent,
  };
}

export function createSource(catalog: Catalog, params: NewNodeParams): Source {
  const connector = findConnector(catalog, catalog.defaults.sourceConnectorId);
  return withSourceConnector(
    { kind: 'source', ...params, connectorId: '', voltage: 0, phases: 1, maxCurrent: 0 },
    connector,
  );
}

/**
 * Breaker for a socket: one matching the socket rating, otherwise the largest one below it,
 * otherwise the smallest available. Prefers characteristic B for 1-phase, C for 3-phase sockets.
 */
export function defaultBreakerFor(catalog: Catalog, socket: ConnectorSpec): BreakerSpec {
  const preferred = socket.phases === 3 ? 'C' : 'B';
  const byPreference = (a: BreakerSpec, b: BreakerSpec) =>
    Number(b.characteristic === preferred) - Number(a.characteristic === preferred);
  const exact = catalog.breakers
    .filter((b) => b.ratedCurrent === socket.ratedCurrent)
    .sort(byPreference);
  if (exact[0]) return exact[0];
  const below = catalog.breakers
    .filter((b) => b.ratedCurrent < socket.ratedCurrent)
    .sort((a, b) => b.ratedCurrent - a.ratedCurrent || byPreference(a, b));
  if (below[0]) return below[0];
  const smallest = [...catalog.breakers].sort((a, b) => a.ratedCurrent - b.ratedCurrent)[0];
  if (!smallest) throw new Error('Catalog has no breakers');
  return smallest;
}

/** 1-phase outputs are spread over L1, L2, L3 by count; 3-phase outputs use all phases. */
export function nextOutputPhase(
  socket: ConnectorSpec,
  outputs: readonly DistributorOutput[],
): DistributorOutput['phase'] {
  if (socket.phases === 3) return 'L123';
  const counts = PHASES.map((p) => outputs.filter((o) => o.phase === p).length);
  const min = Math.min(...counts);
  return PHASES[counts.indexOf(min)] ?? 'L1';
}

export function createOutput(
  catalog: Catalog,
  id: Id,
  socketConnectorId: Id,
  existing: readonly DistributorOutput[],
): DistributorOutput {
  const socket = findConnector(catalog, socketConnectorId);
  return {
    id,
    socketConnectorId,
    breakerCurrent: defaultBreakerFor(catalog, socket).ratedCurrent,
    phase: nextOutputPhase(socket, existing),
  };
}

/** Change an output's socket; phase and breaker are re-derived when they no longer fit. */
export function withOutputSocket(
  catalog: Catalog,
  output: DistributorOutput,
  socketConnectorId: Id,
  siblings: readonly DistributorOutput[],
): DistributorOutput {
  const socket = findConnector(catalog, socketConnectorId);
  const phaseFits = (socket.phases === 3) === (output.phase === 'L123');
  return {
    ...output,
    socketConnectorId,
    breakerCurrent: defaultBreakerFor(catalog, socket).ratedCurrent,
    phase: phaseFits ? output.phase : nextOutputPhase(socket, siblings),
  };
}

export function createDistributor(
  catalog: Catalog,
  params: NewNodeParams,
  newId: () => Id,
): Distributor {
  const outputs: DistributorOutput[] = [];
  for (const socketId of catalog.defaults.distributorOutputConnectorIds) {
    outputs.push(createOutput(catalog, newId(), socketId, outputs));
  }
  return {
    kind: 'distributor',
    ...params,
    inputConnectorId: catalog.defaults.distributorInputConnectorId,
    outputs,
  };
}

/**
 * Power strip: the strip connector as input and sockets, no breakers (an output's limit is the
 * socket rating; protection is the breaker of the board output feeding the strip).
 */
export function createStrip(catalog: Catalog, params: NewNodeParams, newId: () => Id): Distributor {
  const connector = findConnector(catalog, catalog.defaults.stripConnectorId);
  const outputs: DistributorOutput[] = [];
  for (let i = 0; i < catalog.settings.stripSocketCount; i++) {
    outputs.push({
      id: newId(),
      socketConnectorId: connector.id,
      breakerCurrent: connector.ratedCurrent,
      phase: connector.phases === 3 ? 'L123' : 'L1',
    });
  }
  return { kind: 'distributor', ...params, strip: true, inputConnectorId: connector.id, outputs };
}

export function isStrip(node: PlanNode | undefined): boolean {
  return node?.kind === 'distributor' && node.strip === true;
}

/** Current drawn by a consumer at its plug voltage, in A (per phase for 3-phase). */
export function consumerCurrent(catalog: Catalog, consumer: Consumer): number {
  const plug = findConnector(catalog, consumer.plugConnectorId);
  return loadCurrent(consumer, plug.voltage);
}

/** Next free default name like "Spotřebič 3" (the prefix comes from the UI). */
export function nextNodeName(prefix: string, nodes: readonly PlanNode[]): string {
  const pattern = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} (\\d+)$`);
  const used = nodes
    .map((n) => pattern.exec(n.name)?.[1])
    .filter((m): m is string => m !== undefined)
    .map(Number);
  return `${prefix} ${used.length ? Math.max(...used) + 1 : 1}`;
}

/** Name for a copy: "Kávovar 2" → next free "Kávovar N"; an unnumbered name gets " 2" and up. */
export function duplicateName(name: string, nodes: readonly PlanNode[]): string {
  const base = name.replace(/\s+\d+$/, '');
  const next = nextNodeName(base, nodes);
  return next === `${base} 1` && nodes.some((n) => n.name === base) ? `${base} 2` : next;
}

/** Copy of a node (without its cables) at a new position; distributor outputs get new ids. */
export function duplicateNode(node: PlanNode, params: NewNodeParams, newId: () => Id): PlanNode {
  if (node.kind === 'distributor') {
    return { ...node, ...params, outputs: node.outputs.map((o) => ({ ...o, id: newId() })) };
  }
  return { ...node, ...params };
}

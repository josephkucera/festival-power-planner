import type { CableTypeSpec, Catalog, ConnectorSpec } from './catalog';
import { findConnector, standardLengthsFor } from './catalog';
import { requiredLength, selectCablesWithOverride, type CableSelection } from './cableSelection';
import { polylineLength } from './geometry';
import type {
  Branch,
  BranchStart,
  Distributor,
  DistributorOutput,
  Id,
  PlanNode,
  Point,
  Scale,
} from './model';

/** Connector of the socket a branch starts from (source socket or board output socket). */
export function startConnectorId(node: PlanNode, outputId: Id | undefined): Id | null {
  if (node.kind === 'source') return node.connectorId;
  if (node.kind === 'distributor') {
    return node.outputs.find((o) => o.id === outputId)?.socketConnectorId ?? null;
  }
  return null;
}

/** Connector of the input a branch ends at (board input plug or consumer plug). */
export function endConnectorId(node: PlanNode): Id | null {
  if (node.kind === 'distributor') return node.inputConnectorId;
  if (node.kind === 'consumer') return node.plugConnectorId;
  return null;
}

/**
 * Default cable for a connector: the thinnest cable with enough cores (3 for 1-phase, 5 for
 * 3-phase) whose ampacity covers the connector rating; otherwise the strongest such cable.
 */
export function defaultCableType(catalog: Catalog, connector: ConnectorSpec): CableTypeSpec {
  const cores = connector.phases === 3 ? 5 : 3;
  const candidates = catalog.cableTypes
    .filter((c) => c.cores >= cores)
    .sort((a, b) => a.crossSection - b.crossSection || a.cores - b.cores);
  const fitting = candidates.find((c) => c.ampacity >= connector.ratedCurrent);
  const chosen = fitting ?? candidates.at(-1) ?? catalog.cableTypes[0];
  if (!chosen) throw new Error('Catalog has no cable types');
  return chosen;
}

export type ConnectProblem =
  | 'invalid-start'
  | 'invalid-end'
  | 'same-node'
  | 'input-taken'
  | 'no-free-output'
  | 'output-taken'
  /** A 3-phase input cannot be fed from the chosen 1-phase socket. */
  | 'phase-mismatch'
  /** The chosen socket is rated for less current than the input plug. */
  | 'current-mismatch'
  /** The board has free outputs, but none can feed this input (phases or rating). */
  | 'no-suitable-output'
  | 'cycle';

function isReachable(branches: readonly Branch[], fromId: Id, targetId: Id): boolean {
  const seen = new Set<Id>();
  const stack = [fromId];
  while (stack.length > 0) {
    const id = stack.pop() as Id;
    if (id === targetId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const b of branches) if (b.from.nodeId === id) stack.push(b.to.nodeId);
  }
  return false;
}

export function freeOutputs(distributor: Distributor, branches: readonly Branch[]) {
  return distributor.outputs.filter(
    (o) => !branches.some((b) => b.from.nodeId === distributor.id && b.from.outputId === o.id),
  );
}

export type SupplyProblem = 'phase' | 'current';

/**
 * Why a socket cannot feed an input, or null if it can. A 3-phase input (consumer or board)
 * cannot run from a 1-phase socket, and a socket rated below the input plug (e.g. a 16 A
 * socket for a 32 A plug) cannot feed it. A 1-phase input on a 3-phase socket, or a smaller
 * plug on a stronger socket, works with an adapter.
 */
export function supplyProblem(socket: ConnectorSpec, input: ConnectorSpec): SupplyProblem | null {
  if (input.phases === 3 && socket.phases === 1) return 'phase';
  if (socket.ratedCurrent < input.ratedCurrent) return 'current';
  return null;
}

export function canSupply(socket: ConnectorSpec, input: ConnectorSpec): boolean {
  return supplyProblem(socket, input) === null;
}

/**
 * Free output of a board for an input: the same socket type first, then a socket with the
 * same phases and voltage, then any socket that can feed the input; among equals the one
 * with the smallest rating. Null if none can.
 */
export function pickOutput(
  catalog: Catalog,
  distributor: Distributor,
  branches: readonly Branch[],
  endConnectorId: Id | null,
): DistributorOutput | null {
  const free = freeOutputs(distributor, branches);
  const input = catalog.connectors.find((c) => c.id === endConnectorId);
  if (!input) return free[0] ?? null;
  const socketOf = (o: DistributorOutput) =>
    catalog.connectors.find((c) => c.id === o.socketConnectorId);
  const rank = (o: DistributorOutput): number => {
    const socket = socketOf(o);
    if (!socket || !canSupply(socket, input)) return Infinity;
    if (socket.id === input.id) return 0;
    if (socket.phases === input.phases && socket.voltage === input.voltage) return 1;
    return 2;
  };
  let best: DistributorOutput | null = null;
  let bestRank = Infinity;
  for (const o of free) {
    // Rating as a fraction keeps the category order and prefers the smallest adequate socket.
    const r = rank(o) + (socketOf(o)?.ratedCurrent ?? 0) / 1e4;
    if (r < bestRank) {
      best = o;
      bestRank = r;
    }
  }
  return best;
}

export type ConnectResult =
  { ok: true; from: BranchStart } | { ok: false; problem: ConnectProblem };

/** Check whether a branch from `start` to `end` may be drawn and resolve its start output. */
export function resolveConnection(
  catalog: Catalog,
  nodes: readonly PlanNode[],
  branches: readonly Branch[],
  startId: Id,
  endId: Id,
  outputId?: Id,
): ConnectResult {
  const start = nodes.find((n) => n.id === startId);
  const end = nodes.find((n) => n.id === endId);
  if (!start || start.kind === 'consumer') return { ok: false, problem: 'invalid-start' };
  if (!end || end.kind === 'source') return { ok: false, problem: 'invalid-end' };
  if (start.id === end.id) return { ok: false, problem: 'same-node' };
  if (branches.some((b) => b.to.nodeId === end.id)) return { ok: false, problem: 'input-taken' };
  if (isReachable(branches, end.id, start.id)) return { ok: false, problem: 'cycle' };

  const inputId = endConnectorId(end);
  const input = catalog.connectors.find((c) => c.id === inputId);
  const mismatch = (socketId: Id | null): ConnectProblem | null => {
    const socket = catalog.connectors.find((c) => c.id === socketId);
    if (!socket || !input) return null;
    const p = supplyProblem(socket, input);
    return p === 'phase' ? 'phase-mismatch' : p === 'current' ? 'current-mismatch' : null;
  };

  if (start.kind === 'source') {
    if (branches.some((b) => b.from.nodeId === start.id)) {
      return { ok: false, problem: 'output-taken' };
    }
    const problem = mismatch(start.connectorId);
    if (problem) return { ok: false, problem };
    return { ok: true, from: { nodeId: start.id } };
  }
  if (outputId !== undefined) {
    const taken = branches.some((b) => b.from.nodeId === start.id && b.from.outputId === outputId);
    if (taken) return { ok: false, problem: 'output-taken' };
    const problem = mismatch(startConnectorId(start, outputId));
    if (problem) return { ok: false, problem };
    return { ok: true, from: { nodeId: start.id, outputId } };
  }
  if (freeOutputs(start, branches).length === 0) return { ok: false, problem: 'no-free-output' };
  const output = pickOutput(catalog, start, branches, inputId);
  if (!output) return { ok: false, problem: 'no-suitable-output' };
  return { ok: true, from: { nodeId: start.id, outputId: output.id } };
}

/** New branch with connectors from both ends and a cable matching the supply socket. */
export function createBranch(
  catalog: Catalog,
  nodes: readonly PlanNode[],
  params: { id: Id; from: BranchStart; toNodeId: Id; route: Point[] },
): Branch {
  const start = nodes.find((n) => n.id === params.from.nodeId);
  const end = nodes.find((n) => n.id === params.toNodeId);
  const fromConnectorId = start ? startConnectorId(start, params.from.outputId) : null;
  const toConnectorId = end ? endConnectorId(end) : null;
  if (!fromConnectorId || !toConnectorId) throw new Error('Invalid branch ends');
  return {
    id: params.id,
    from: params.from,
    to: { nodeId: params.toNodeId },
    route: params.route,
    cableTypeId: defaultCableType(catalog, findConnector(catalog, fromConnectorId)).id,
    fromConnectorId,
    toConnectorId,
  };
}

/** Move a branch to another output of its board; connector and cable follow the new socket. */
export function withBranchOutput(
  catalog: Catalog,
  branch: Branch,
  distributor: Distributor,
  outputId: Id,
): Branch {
  const output = distributor.outputs.find((o) => o.id === outputId);
  if (!output) return branch;
  const connector = findConnector(catalog, output.socketConnectorId);
  return {
    ...branch,
    from: { nodeId: distributor.id, outputId },
    fromConnectorId: connector.id,
    cableTypeId: defaultCableType(catalog, connector).id,
  };
}

/** Full polyline of a branch in plan pixels, or null if an end node is missing. */
export function branchPolyline(branch: Branch, nodes: readonly PlanNode[]): Point[] | null {
  const start = nodes.find((n) => n.id === branch.from.nodeId);
  const end = nodes.find((n) => n.id === branch.to.nodeId);
  if (!start || !end) return null;
  return [start.position, ...branch.route, end.position];
}

/** Drop branches whose nodes or board outputs no longer exist; refresh end connectors. */
export function reconcileBranches(
  nodes: readonly PlanNode[],
  branches: readonly Branch[],
): Branch[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const result: Branch[] = [];
  for (const b of branches) {
    const start = byId.get(b.from.nodeId);
    const end = byId.get(b.to.nodeId);
    if (!start || !end) continue;
    const from = startConnectorId(start, b.from.outputId);
    const to = endConnectorId(end);
    if (!from || !to) continue;
    result.push(
      from === b.fromConnectorId && to === b.toConnectorId
        ? b
        : { ...b, fromConnectorId: from, toConnectorId: to },
    );
  }
  return result;
}

export interface BranchCables {
  /** Route length in m (scale applied). */
  routeLength: number;
  /** Route length × (1 + reserve), or the manual override. */
  required: number;
  selection: CableSelection;
}

/** Cable pieces for a branch; null when the plan has no scale yet. */
/** A branch from a power strip: the consumer plugs in directly, there is no cable. */
export function isDirectPlug(branch: Branch, nodes: readonly PlanNode[]): boolean {
  const start = nodes.find((n) => n.id === branch.from.nodeId);
  return start?.kind === 'distributor' && start.strip === true;
}

export function branchCables(
  catalog: Catalog,
  branch: Branch,
  nodes: readonly PlanNode[],
  scale: Scale | null,
): BranchCables | null {
  if (isDirectPlug(branch, nodes)) return null;
  const polyline = branchPolyline(branch, nodes);
  if (!polyline || !scale) return null;
  const routeLength = polylineLength(polyline) * scale.metersPerPixel;
  const computed = requiredLength(routeLength, catalog.settings.lengthReserve);
  const required = branch.override?.requiredLength ?? computed;
  const voltage = findConnector(catalog, branch.fromConnectorId).voltage;
  const options = {
    maxPieces: catalog.settings.maxPiecesPerBranch,
    surplusInfoRatio: catalog.settings.surplusInfoRatio,
  };
  // A zero-length route (nodes on top of each other) still needs the shortest cable.
  const selection = selectCablesWithOverride(
    Math.max(computed, Number.EPSILON),
    branch.override,
    standardLengthsFor(catalog, voltage),
    options,
  );
  return { routeLength, required, selection };
}

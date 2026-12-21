import { canSupply, createBranch } from './branches';
import type { Catalog } from './catalog';
import { findConnector } from './catalog';
import { distance } from './geometry';
import type { Branch, Consumer, Distributor, Id, PlanNode, Point, Scale } from './model';
import { consumerCurrent, createStrip } from './nodes';

/**
 * Cables from one board to consumers close to each other that could be replaced by a single
 * cable with a power strip.
 */
export interface StripSuggestion {
  distributorId: Id;
  /** Board output that will feed the strip (one of the replaced cables' outputs). */
  outputId: Id;
  consumerIds: Id[];
  /** Cables the strip replaces. */
  branchIds: Id[];
  /** Total current of the consumers in A. */
  current: number;
  /** Where to put the strip (plan px). */
  position: Point;
}

interface Candidate {
  branch: Branch;
  consumer: Consumer;
  current: number;
}

const centroid = (points: readonly Point[]): Point => ({
  x: points.reduce((s, p) => s + p.x, 0) / points.length,
  y: points.reduce((s, p) => s + p.y, 0) / points.length,
});

/**
 * Groups of at least two 1-phase consumers fed by separate cables from the same board that lie
 * within `stripRadius` of each other and that one strip can carry (socket count, strip rating
 * and the breaker of the output that would feed it). Needs a scale to know distances.
 */
export function suggestStrips(
  catalog: Catalog,
  nodes: readonly PlanNode[],
  branches: readonly Branch[],
  scale: Scale | null,
): StripSuggestion[] {
  if (!scale) return [];
  const strip = catalog.connectors.find((c) => c.id === catalog.defaults.stripConnectorId);
  if (!strip) return [];
  const maxSockets = catalog.settings.stripSocketCount;
  const maxGap = (2 * catalog.settings.stripRadius) / scale.metersPerPixel;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const suggestions: StripSuggestion[] = [];

  for (const board of nodes) {
    if (board.kind !== 'distributor' || board.strip) continue;
    const outputOf = (b: Branch) => board.outputs.find((o) => o.id === b.from.outputId);
    const candidates: Candidate[] = [];
    for (const branch of branches) {
      if (branch.from.nodeId !== board.id) continue;
      const consumer = byId.get(branch.to.nodeId);
      if (consumer?.kind !== 'consumer' || consumer.phases !== 1) continue;
      if (!canSupply(strip, findConnector(catalog, consumer.plugConnectorId))) continue;
      candidates.push({ branch, consumer, current: consumerCurrent(catalog, consumer) });
    }

    const remaining = [...candidates];
    while (remaining.length >= 2) {
      const seed = remaining.shift() as Candidate;
      const group = [seed];
      // Grow by the nearest consumer that keeps the group compact and within the strip's limits.
      for (;;) {
        if (group.length >= maxSockets) break;
        const total = group.reduce((s, c) => s + c.current, 0);
        let bestIndex = -1;
        let bestDistance = Infinity;
        for (const [index, c] of remaining.entries()) {
          const gaps = group.map((g) => distance(g.consumer.position, c.consumer.position));
          if (Math.max(...gaps) > maxGap || total + c.current > strip.ratedCurrent) continue;
          const d = Math.min(...gaps);
          if (d < bestDistance) {
            bestIndex = index;
            bestDistance = d;
          }
        }
        if (bestIndex < 0) break;
        group.push(...remaining.splice(bestIndex, 1));
      }
      if (group.length < 2) continue;
      const current = group.reduce((s, c) => s + c.current, 0);
      // Feed the strip from the strongest replaced output that takes its plug and its load.
      const feed = group
        .map((c) => outputOf(c.branch))
        .filter((o): o is Distributor['outputs'][number] => o !== undefined)
        .filter((o) => canSupply(findConnector(catalog, o.socketConnectorId), strip))
        .filter((o) => o.breakerCurrent >= current)
        .sort((a, b) => b.breakerCurrent - a.breakerCurrent)[0];
      if (!feed) {
        // Put the others back; the seed alone cannot start a group.
        remaining.push(...group.slice(1));
        continue;
      }
      const points = group.map((c) => c.consumer.position);
      const center = centroid(points);
      // Just outside the group, towards the board, so it does not cover the consumers.
      const spread = Math.max(...points.map((p) => distance(p, center)));
      suggestions.push({
        distributorId: board.id,
        outputId: feed.id,
        consumerIds: group.map((c) => c.consumer.id),
        branchIds: group.map((c) => c.branch.id),
        current,
        position: stripPosition(center, board.position, spread + 0.75 / scale.metersPerPixel),
      });
    }
  }
  return suggestions;
}

/** Strip position: the consumers' centre moved by `shift` towards the board (at most halfway). */
function stripPosition(center: Point, board: Point, wanted: number): Point {
  const d = distance(center, board);
  if (d === 0) return center;
  const shift = Math.min(wanted, d / 2);
  return {
    x: center.x + ((board.x - center.x) / d) * shift,
    y: center.y + ((board.y - center.y) / d) * shift,
  };
}

/** Strip and the cables replacing the suggested ones. */
export interface StripChange {
  strip: Distributor;
  removedBranchIds: Id[];
  branches: Branch[];
}

/** Build the change for a suggestion: new strip, one cable to it, consumers plugged into it. */
export function applyStripSuggestion(
  catalog: Catalog,
  nodes: readonly PlanNode[],
  suggestion: StripSuggestion,
  params: { name: string; newId: () => Id },
): StripChange {
  const strip = createStrip(
    catalog,
    { id: params.newId(), name: params.name, position: suggestion.position },
    params.newId,
  );
  const all = [...nodes, strip];
  const feed = createBranch(catalog, all, {
    id: params.newId(),
    from: { nodeId: suggestion.distributorId, outputId: suggestion.outputId },
    toNodeId: strip.id,
    route: [],
  });
  const plugged = suggestion.consumerIds.map((consumerId, i) => {
    const output = strip.outputs[i];
    if (!output) throw new Error('Strip has too few sockets');
    return createBranch(catalog, all, {
      id: params.newId(),
      from: { nodeId: strip.id, outputId: output.id },
      toNodeId: consumerId,
      route: [],
    });
  });
  return { strip, removedBranchIds: suggestion.branchIds, branches: [feed, ...plugged] };
}

/** Consumers plugged into each power strip (strip id → consumer ids). */
export function stripGroups(
  nodes: readonly PlanNode[],
  branches: readonly Branch[],
): Map<Id, Id[]> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const groups = new Map<Id, Id[]>();
  for (const b of branches) {
    const start = byId.get(b.from.nodeId);
    const end = byId.get(b.to.nodeId);
    if (start?.kind !== 'distributor' || !start.strip || end?.kind !== 'consumer') continue;
    groups.set(start.id, [...(groups.get(start.id) ?? []), end.id]);
  }
  return groups;
}

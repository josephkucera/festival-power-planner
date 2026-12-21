import { branchCables, branchPolyline, isDirectPlug, supplyProblem } from './branches';
import { crossesWall, type ObstacleGrid } from './routing';
import type { Catalog } from './catalog';
import { findCableType, findConnector } from './catalog';
import { phaseImbalance, type PhaseLoads } from './current';
import type { Branch, Id, PhaseAssignment, PlanNode, Scale } from './model';
import { consumerCurrent, PHASES } from './nodes';

/**
 * Electrical analysis of the whole plan: currents per phase through the supply tree, branch
 * limits, phase balance, voltage drop and wiring problems.
 *
 * Simplifications (documented for the user as a planning aid): currents of different loads are
 * added arithmetically (ignoring phase angles, which over-estimates), voltage drop uses
 * resistance only with cos φ = 1.
 */

/** Demand seen at an input: per-phase currents; `singlePhase` loads use the L1 slot. */
interface Demand {
  loads: PhaseLoads;
  singlePhase: boolean;
}

export type LimitedBy = 'breaker' | 'cable' | 'connector';

export interface BranchAnalysis {
  /** Currents per phase carried by the branch (in the supply frame). */
  phaseLoads: PhaseLoads;
  /** Highest phase current in A. */
  current: number;
  limit: number;
  limitedBy: LimitedBy;
  /** current / limit */
  utilization: number;
  /** Voltage drop on this branch in %, null without scale. */
  voltageDrop: number | null;
  /** Voltage drop from the source to the end of this branch in %, null without scale. */
  cumulativeVoltageDrop: number | null;
}

export interface NodeAnalysis {
  /** Currents per phase at the node input (for sources: the total supplied). */
  phaseLoads: PhaseLoads;
  current: number;
  /** Phase imbalance (0–1) for 3-phase nodes, otherwise null. */
  imbalance: number | null;
  /** Fed (directly or indirectly) from a source. */
  supplied: boolean;
}

export type IssueCode =
  | 'branch-overload'
  | 'branch-near-limit'
  | 'breaker-above-cable'
  | 'connector-mismatch'
  | 'phase-mismatch'
  | 'current-mismatch'
  | 'crosses-wall'
  | 'cable-too-long'
  | 'pieces-too-short'
  | 'voltage-drop'
  | 'phase-imbalance'
  | 'consumer-unconnected'
  | 'distributor-unconnected'
  | 'not-supplied'
  | 'source-unused'
  | 'consumer-over-plug';

/**
 * Issue priority: `error` = high (unconnected consumer or board, overload, wiring that cannot
 * work), `warning` = medium (phase imbalance, voltage drop, cable through a wall),
 * `info` = low (unused source, load over the warning ratio, 80 % by default).
 */
export interface Issue {
  severity: 'error' | 'warning' | 'info';
  code: IssueCode;
  nodeId?: Id;
  branchId?: Id;
  /** Values for the message (A, %, m …). */
  values?: Record<string, number>;
}

export interface NetworkAnalysis {
  branches: Map<Id, BranchAnalysis>;
  nodes: Map<Id, NodeAnalysis>;
  issues: Issue[];
}

const zero = (): PhaseLoads => ({ L1: 0, L2: 0, L3: 0 });
const maxPhase = (l: PhaseLoads) => Math.max(l.L1, l.L2, l.L3);
const total = (l: PhaseLoads) => l.L1 + l.L2 + l.L3;

/** Map a child's demand onto the phases of the output (or source) that feeds it. */
function mapToSupply(demand: Demand, supplyPhase: PhaseAssignment): PhaseLoads {
  if (supplyPhase === 'L123') {
    // A 1-phase load on a 3-phase socket (adapter) is assumed on L1.
    return demand.singlePhase ? { ...zero(), L1: demand.loads.L1 } : { ...demand.loads };
  }
  const loads = zero();
  // A 3-phase load on a 1-phase socket cannot really work; count all of it on that phase.
  loads[supplyPhase] = demand.singlePhase ? demand.loads.L1 : total(demand.loads);
  return loads;
}

function supplyPhaseOf(branch: Branch, start: PlanNode, catalog: Catalog): PhaseAssignment {
  if (start.kind === 'distributor') {
    return start.outputs.find((o) => o.id === branch.from.outputId)?.phase ?? 'L1';
  }
  return findConnector(catalog, branch.fromConnectorId).phases === 3 ? 'L123' : 'L1';
}

/** Voltage drop in % of a branch (resistive, cos φ = 1). */
export function voltageDropPercent(params: {
  length: number;
  current: number;
  crossSection: number;
  voltage: number;
  threePhase: boolean;
  conductivity: number;
}): number {
  const { length, current, crossSection, voltage, threePhase, conductivity } = params;
  const factor = threePhase ? Math.sqrt(3) : 2;
  return ((factor * length * current) / (conductivity * crossSection) / voltage) * 100;
}

export function analyzeNetwork(
  catalog: Catalog,
  nodes: readonly PlanNode[],
  branches: readonly Branch[],
  scale: Scale | null,
): NetworkAnalysis {
  const settings = catalog.settings;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const incoming = new Map(branches.map((b) => [b.to.nodeId, b]));
  const outgoing = new Map<Id, Branch[]>();
  for (const b of branches) {
    outgoing.set(b.from.nodeId, [...(outgoing.get(b.from.nodeId) ?? []), b]);
  }

  const branchResults = new Map<Id, BranchAnalysis>();
  const nodeResults = new Map<Id, NodeAnalysis>();
  const issues: Issue[] = [];

  // Demand at each node input, computed bottom-up (the graph is a forest, cycles are prevented).
  const demandCache = new Map<Id, Demand>();
  const branchLoads = new Map<Id, PhaseLoads>();
  const demandOf = (node: PlanNode, guard: Set<Id>): Demand => {
    const cached = demandCache.get(node.id);
    if (cached) return cached;
    if (guard.has(node.id)) return { loads: zero(), singlePhase: false };
    guard.add(node.id);
    let demand: Demand;
    if (node.kind === 'consumer') {
      const current = consumerCurrent(catalog, node);
      demand =
        node.phases === 3
          ? { loads: { L1: current, L2: current, L3: current }, singlePhase: false }
          : { loads: { ...zero(), L1: current }, singlePhase: true };
    } else {
      const loads = zero();
      for (const b of outgoing.get(node.id) ?? []) {
        const child = byId.get(b.to.nodeId);
        if (!child) continue;
        const mapped = mapToSupply(demandOf(child, guard), supplyPhaseOf(b, node, catalog));
        branchLoads.set(b.id, mapped);
        for (const p of PHASES) loads[p] += mapped[p];
      }
      const inputPhases =
        node.kind === 'distributor'
          ? findConnector(catalog, node.inputConnectorId).phases
          : node.phases;
      demand =
        inputPhases === 3
          ? { loads, singlePhase: false }
          : { loads: { ...zero(), L1: total(loads) }, singlePhase: true };
    }
    demandCache.set(node.id, demand);
    return demand;
  };

  // Root of each node's supply chain.
  const rootOf = (node: PlanNode): PlanNode => {
    let current = node;
    const seen = new Set<Id>();
    for (;;) {
      const feed = incoming.get(current.id);
      const parent = feed ? byId.get(feed.from.nodeId) : undefined;
      if (!parent || seen.has(parent.id)) return current;
      seen.add(current.id);
      current = parent;
    }
  };

  for (const node of nodes) {
    const demand = demandOf(node, new Set());
    // For a 1-phase node, report the load on the phase that actually feeds it.
    let loads = demand.loads;
    const feed = incoming.get(node.id);
    const parent = feed ? byId.get(feed.from.nodeId) : undefined;
    if (demand.singlePhase && feed && parent) {
      loads = mapToSupply(demand, supplyPhaseOf(feed, parent, catalog));
    }
    const threePhase = !demand.singlePhase && node.kind !== 'consumer';
    const imbalance = threePhase ? phaseImbalance(loads) : null;
    const supplied = rootOf(node).kind === 'source';
    nodeResults.set(node.id, { phaseLoads: loads, current: maxPhase(loads), imbalance, supplied });

    if (
      imbalance !== null &&
      maxPhase(loads) >= settings.phaseImbalanceMinCurrent &&
      imbalance > settings.phaseImbalanceWarnRatio
    ) {
      issues.push({
        severity: 'warning',
        code: 'phase-imbalance',
        nodeId: node.id,
        values: { imbalance: imbalance * 100, L1: loads.L1, L2: loads.L2, L3: loads.L3 },
      });
    }
    if (node.kind === 'consumer') {
      const plug = findConnector(catalog, node.plugConnectorId);
      const current = consumerCurrent(catalog, node);
      if (current > plug.ratedCurrent) {
        issues.push({
          severity: 'error',
          code: 'consumer-over-plug',
          nodeId: node.id,
          values: { current, limit: plug.ratedCurrent },
        });
      }
      if (!feed) issues.push({ severity: 'error', code: 'consumer-unconnected', nodeId: node.id });
      else if (!supplied) issues.push({ severity: 'error', code: 'not-supplied', nodeId: node.id });
    }
    if (node.kind === 'distributor' && !feed) {
      issues.push({ severity: 'error', code: 'distributor-unconnected', nodeId: node.id });
    }
    if (node.kind === 'source' && !outgoing.get(node.id)?.length) {
      issues.push({ severity: 'info', code: 'source-unused', nodeId: node.id });
    }
  }

  // Branch limits and voltage drop, top-down so cumulative drop can be added.
  const visit = (branch: Branch, upstreamDrop: number | null) => {
    const start = byId.get(branch.from.nodeId);
    const end = byId.get(branch.to.nodeId);
    if (!start || !end) return;
    const loads = branchLoads.get(branch.id) ?? zero();
    const current = maxPhase(loads);
    const cable = findCableType(catalog, branch.cableTypeId);
    const from = findConnector(catalog, branch.fromConnectorId);
    const to = findConnector(catalog, branch.toConnectorId);
    const breaker =
      start.kind === 'source'
        ? start.maxCurrent
        : ((start.kind === 'distributor'
            ? start.outputs.find((o) => o.id === branch.from.outputId)?.breakerCurrent
            : undefined) ?? Infinity);
    // Consumers on a power strip plug in directly: no cable to limit or to lose voltage on.
    const direct = isDirectPlug(branch, nodes);
    const candidates: [LimitedBy, number][] = [
      ['breaker', breaker],
      ['cable', direct ? Infinity : cable.ampacity],
      ['connector', Math.min(from.ratedCurrent, to.ratedCurrent)],
    ];
    const [limitedBy, limit] = candidates.reduce((a, b) => (b[1] < a[1] ? b : a));
    const utilization = limit > 0 ? current / limit : Infinity;

    const cables = branchCables(catalog, branch, nodes, scale);
    let voltageDrop: number | null = direct && scale ? 0 : null;
    if (cables) {
      const length = cables.selection.ok ? cables.selection.total : cables.required;
      voltageDrop = voltageDropPercent({
        length,
        current,
        crossSection: cable.crossSection,
        voltage: from.voltage,
        threePhase: from.phases === 3,
        conductivity: settings.conductivity,
      });
    }
    const cumulative = voltageDrop === null ? null : (upstreamDrop ?? 0) + voltageDrop;
    branchResults.set(branch.id, {
      phaseLoads: loads,
      current,
      limit,
      limitedBy,
      utilization,
      voltageDrop,
      cumulativeVoltageDrop: cumulative,
    });

    const b = { branchId: branch.id };
    if (current > limit) {
      issues.push({ severity: 'error', code: 'branch-overload', ...b, values: { current, limit } });
    } else if (utilization >= settings.utilizationWarnRatio) {
      issues.push({
        severity: 'info',
        code: 'branch-near-limit',
        ...b,
        values: { current, limit, utilization: utilization * 100 },
      });
    }
    if (!direct && Number.isFinite(breaker) && breaker > cable.ampacity) {
      issues.push({
        severity: 'error',
        code: 'breaker-above-cable',
        ...b,
        values: { breaker, ampacity: cable.ampacity },
      });
    }
    const supply = supplyProblem(from, to);
    if (supply === 'phase') issues.push({ severity: 'error', code: 'phase-mismatch', ...b });
    else if (supply === 'current') {
      issues.push({
        severity: 'error',
        code: 'current-mismatch',
        ...b,
        values: { socket: from.ratedCurrent, plug: to.ratedCurrent },
      });
    } else if (supply === 'connector')
      issues.push({ severity: 'error', code: 'connector-mismatch', ...b });
    if (cables && !cables.selection.ok) {
      issues.push({
        severity: 'error',
        code: 'cable-too-long',
        ...b,
        values: { required: cables.required },
      });
    }
    if (cables?.selection.ok && cables.selection.surplus < 0) {
      issues.push({
        severity: 'error',
        code: 'pieces-too-short',
        ...b,
        values: { total: cables.selection.total, required: cables.required },
      });
    }
    if (cumulative !== null && cumulative > settings.voltageDropWarnPercent) {
      issues.push({
        severity: 'warning',
        code: 'voltage-drop',
        ...b,
        values: { drop: cumulative, limit: settings.voltageDropWarnPercent },
      });
    }

    for (const child of outgoing.get(end.id) ?? []) visit(child, cumulative);
  };
  // Start from roots (branches whose start node has no feed), so every branch is visited once.
  for (const b of branches) {
    if (!incoming.has(b.from.nodeId)) visit(b, null);
  }

  return { branches: branchResults, nodes: nodeResults, issues };
}

/** Worst severity per node / branch, for highlighting on the canvas. */
export function severityById(issues: readonly Issue[]): Map<Id, Issue['severity']> {
  const rank = { info: 0, warning: 1, error: 2 } as const;
  const result = new Map<Id, Issue['severity']>();
  for (const issue of issues) {
    const id = issue.nodeId ?? issue.branchId;
    if (!id) continue;
    const prev = result.get(id);
    if (!prev || rank[issue.severity] > rank[prev]) result.set(id, issue.severity);
  }
  return result;
}

/** Warnings for cables drawn straight through walls (needs the obstacle grid of the plan). */
export function wallCrossingIssues(
  grid: ObstacleGrid,
  nodes: readonly PlanNode[],
  branches: readonly Branch[],
): Issue[] {
  return branches.flatMap((b): Issue[] => {
    const points = branchPolyline(b, nodes);
    return points && crossesWall(grid, points)
      ? [{ severity: 'warning', code: 'crosses-wall', branchId: b.id }]
      : [];
  });
}

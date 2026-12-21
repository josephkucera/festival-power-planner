/**
 * Core domain model. Units: W, A, V, m. Canvas positions are in pixels.
 */

export type Id = string;

export type PhaseCount = 1 | 3;

/** A single line conductor. */
export type Phase = 'L1' | 'L2' | 'L3';

/** Phase assignment of an output: one line conductor, or all three for a 3-phase output. */
export type PhaseAssignment = Phase | 'L123';

export interface Point {
  x: number;
  y: number;
}

/** Power supply connection point (přípojka). */
export interface Source {
  kind: 'source';
  id: Id;
  name: string;
  /** Nominal voltage in V (line-to-line for 3-phase, line-to-neutral for 1-phase). */
  voltage: number;
  phases: PhaseCount;
  /** Maximum current per phase in A. */
  maxCurrent: number;
  /** Connector (socket) the source provides; references the catalog. */
  connectorId: Id;
  position: Point;
}

/** One output socket of a distribution board. */
export interface DistributorOutput {
  id: Id;
  /** Socket type; references the catalog. */
  socketConnectorId: Id;
  /** Breaker rated current in A. */
  breakerCurrent: number;
  phase: PhaseAssignment;
}

/**
 * Distribution board (rozvaděč). A power strip (zásuvková lišta) is a board without breakers
 * whose consumers plug in directly, without cables.
 */
export interface Distributor {
  kind: 'distributor';
  id: Id;
  name: string;
  /** Power strip instead of a board. */
  strip?: boolean;
  /** Input plug; references the catalog. */
  inputConnectorId: Id;
  outputs: DistributorOutput[];
  position: Point;
}

/**
 * Type of consumer in the user's library (e.g. "Kávovar 2 páky"). Placed consumers are
 * instances of a type and take power, plug and icon from it.
 */
export interface ConsumerType {
  id: Id;
  name: string;
  /** Short symbol (emoji) shown on the plan. */
  icon: string;
  /** Plug type; references the catalog. */
  plugConnectorId: Id;
  /** Active power in W. */
  power: number;
  /** cos φ, in (0, 1]. */
  powerFactor: number;
}

/** Electrical consumer (spotřebič), an instance of a consumer type. */
export interface Consumer {
  kind: 'consumer';
  id: Id;
  /** Instance name, e.g. "Kávovar 2". */
  name: string;
  typeId: Id;
  /** Copied from the type. */
  icon: string;
  /** Active power in W. */
  power: number;
  /** cos φ, in (0, 1]. */
  powerFactor: number;
  phases: PhaseCount;
  /** Plug type; references the catalog. */
  plugConnectorId: Id;
  position: Point;
}

export type PlanNode = Source | Distributor | Consumer;

/** Where a branch starts: a source, or a specific output of a distribution board. */
export interface BranchStart {
  nodeId: Id;
  /** Output id when the start node is a distribution board. */
  outputId?: Id;
}

/** Where a branch ends: the input of a distribution board or a consumer. */
export interface BranchEnd {
  nodeId: Id;
}

/** Manual override of the computed cable length or piece combination. */
export interface CableOverride {
  /** Required length in m used instead of the route-based length. */
  requiredLength?: number;
  /** Explicit piece lengths in m used instead of the automatic selection. */
  pieces?: number[];
}

/** Branch (větev) = cable run between an output and an input. */
export interface Branch {
  id: Id;
  from: BranchStart;
  to: BranchEnd;
  /**
   * Intermediate waypoints over the floor plan, in pixels. The full polyline runs from the
   * start node through these points to the end node, so it follows nodes when they move.
   */
  route: Point[];
  /** Cable type; references the catalog. */
  cableTypeId: Id;
  /** Connector at the supply end (plug of the cable). */
  fromConnectorId: Id;
  /** Connector at the load end (socket of the cable). */
  toConnectorId: Id;
  override?: CableOverride;
}

/** Floor plan scale: how many metres one pixel represents. */
export interface Scale {
  metersPerPixel: number;
}

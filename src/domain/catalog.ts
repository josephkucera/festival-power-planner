import type { FurnitureType } from './furniture';
import type { Id, PhaseCount } from './model';

/** Catalog types. The data itself lives in src/catalog/. */

export interface ConnectorSpec {
  id: Id;
  /** Czech display name. */
  name: string;
  family: 'CEE' | 'Schuko';
  /** Nominal voltage in V. */
  voltage: number;
  phases: PhaseCount;
  /** Number of pins (CEE 5-pin = 3P+N+PE). */
  poles: number;
  /** Rated current in A. */
  ratedCurrent: number;
}

export interface CableTypeSpec {
  id: Id;
  name: string;
  /** Number of cores, e.g. 3 (L+N+PE) or 5 (3L+N+PE). */
  cores: number;
  /** Conductor cross-section in mm². */
  crossSection: number;
  /** Approximate current-carrying capacity in A (must be verified for the actual installation). */
  ampacity: number;
}

export interface BreakerSpec {
  /** Rated current in A. */
  ratedCurrent: number;
  characteristic: 'B' | 'C' | 'D';
}

export interface StandardLengths {
  /** Voltage class in V (230 or 400). */
  voltage: number;
  /** Available pre-made cable lengths in m. */
  lengths: number[];
}

export interface PlanningSettings {
  /** Length reserve as a fraction, e.g. 0.1 = 10 %. */
  lengthReserve: number;
  /** Total/required ratio from which a joined alternative is suggested. */
  surplusInfoRatio: number;
  /** Maximum number of cable pieces joined in one branch. */
  maxPiecesPerBranch: number;
  /** Load / limit ratio from which a branch is reported as close to its limit. */
  utilizationWarnRatio: number;
  /** Phase imbalance (max − min) / max from which a 3-phase node is reported. */
  phaseImbalanceWarnRatio: number;
  /** Imbalance is ignored below this phase current in A (small loads are always uneven). */
  phaseImbalanceMinCurrent: number;
  /** Cumulative voltage drop from the source in % from which a warning is shown. */
  voltageDropWarnPercent: number;
  /** Conductor conductivity in m/(Ω·mm²), 56 for copper. */
  conductivity: number;
  /** Sockets of a newly placed power strip. */
  stripSocketCount: number;
  /** Consumers within this distance (m) of each other are suggested to share a power strip. */
  stripRadius: number;
}

/** Defaults for newly placed elements (references into the catalog, not parameters). */
export interface ElementDefaults {
  sourceConnectorId: Id;
  distributorInputConnectorId: Id;
  distributorOutputConnectorIds: Id[];
  consumerPlugConnectorId: Id;
  /** W */
  consumerPower: number;
  consumerPowerFactor: number;
  /** Power strip connector: its plug and its sockets. */
  stripConnectorId: Id;
}

export interface Catalog {
  connectors: ConnectorSpec[];
  cableTypes: CableTypeSpec[];
  breakers: BreakerSpec[];
  standardLengths: StandardLengths[];
  settings: PlanningSettings;
  defaults: ElementDefaults;
  /** Tents, tables etc. that can be placed on the plan (may be empty). */
  furnitureTypes: FurnitureType[];
}

export function findConnector(catalog: Catalog, id: Id): ConnectorSpec {
  const connector = catalog.connectors.find((c) => c.id === id);
  if (!connector) {
    throw new Error(`Unknown connector: ${id}`);
  }
  return connector;
}

export function findCableType(catalog: Catalog, id: Id): CableTypeSpec {
  const cable = catalog.cableTypes.find((c) => c.id === id);
  if (!cable) {
    throw new Error(`Unknown cable type: ${id}`);
  }
  return cable;
}

export function standardLengthsFor(catalog: Catalog, voltage: number): number[] {
  const entry = catalog.standardLengths.find((s) => s.voltage === voltage);
  if (!entry) {
    throw new Error(`No standard cable lengths for voltage class ${voltage} V`);
  }
  return entry.lengths;
}

import type { ConnectorSpec } from './catalog';
import type { Phase, PhaseAssignment, PhaseCount } from './model';

export interface LoadSpec {
  /** Active power in W. */
  power: number;
  /** cos φ, in (0, 1]. */
  powerFactor: number;
  phases: PhaseCount;
}

function assertValidLoad(load: LoadSpec, voltage: number): void {
  if (!Number.isFinite(load.power) || load.power < 0) {
    throw new RangeError(`Power must be a non-negative number, got ${load.power}`);
  }
  if (!(load.powerFactor > 0 && load.powerFactor <= 1)) {
    throw new RangeError(`Power factor must be in (0, 1], got ${load.powerFactor}`);
  }
  if (!(voltage > 0)) {
    throw new RangeError(`Voltage must be positive, got ${voltage}`);
  }
}

/**
 * Current drawn by a load, in A (per phase for 3-phase loads).
 * 1-phase: I = P / (U · cosφ), U = line-to-neutral voltage.
 * 3-phase: I = P / (√3 · U · cosφ), U = line-to-line voltage.
 */
export function loadCurrent(load: LoadSpec, voltage: number): number {
  assertValidLoad(load, voltage);
  const divisor = load.phases === 3 ? Math.sqrt(3) * voltage : voltage;
  return load.power / (divisor * load.powerFactor);
}

/** Maximum apparent power of a connector in VA. */
export function connectorMaxApparentPower(connector: ConnectorSpec): number {
  const factor = connector.phases === 3 ? Math.sqrt(3) : 1;
  return factor * connector.voltage * connector.ratedCurrent;
}

/** Current limit of a branch: the weaker of the breaker and the cable. */
export function branchCurrentLimit(breakerCurrent: number, cableAmpacity: number): number {
  return Math.min(breakerCurrent, cableAmpacity);
}

export interface LoadCheck {
  current: number;
  limit: number;
  /** current / limit */
  utilization: number;
  overloaded: boolean;
}

/** Compare the summed current on a branch with its limit. */
export function checkBranchLoad(currents: readonly number[], limit: number): LoadCheck {
  if (!(limit > 0)) {
    throw new RangeError(`Limit must be positive, got ${limit}`);
  }
  const current = currents.reduce((sum, c) => sum + c, 0);
  return { current, limit, utilization: current / limit, overloaded: current > limit };
}

export type PhaseLoads = Record<Phase, number>;

export interface PhaseCurrent {
  phase: PhaseAssignment;
  /** Current per phase in A. */
  current: number;
}

/** Sum currents per line conductor; 3-phase loads add to all three phases. */
export function phaseLoads(items: readonly PhaseCurrent[]): PhaseLoads {
  const loads: PhaseLoads = { L1: 0, L2: 0, L3: 0 };
  for (const item of items) {
    if (item.phase === 'L123') {
      loads.L1 += item.current;
      loads.L2 += item.current;
      loads.L3 += item.current;
    } else {
      loads[item.phase] += item.current;
    }
  }
  return loads;
}

/**
 * Phase imbalance as (max − min) / max, in [0, 1]. 0 means perfectly balanced
 * (also returned when there is no load at all).
 */
export function phaseImbalance(loads: PhaseLoads): number {
  const values = [loads.L1, loads.L2, loads.L3];
  const max = Math.max(...values);
  if (max === 0) {
    return 0;
  }
  return (max - Math.min(...values)) / max;
}

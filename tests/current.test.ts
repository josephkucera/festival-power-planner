import { describe, expect, it } from 'vitest';
import {
  branchCurrentLimit,
  checkBranchLoad,
  connectorMaxApparentPower,
  loadCurrent,
  phaseImbalance,
  phaseLoads,
} from '../src/domain/current';
import { findConnector } from '../src/domain/catalog';
import { defaultCatalog } from '../src/catalog';

describe('loadCurrent', () => {
  it('single-phase: I = P / (U · cosφ)', () => {
    expect(loadCurrent({ power: 2300, powerFactor: 1, phases: 1 }, 230)).toBeCloseTo(10);
    expect(loadCurrent({ power: 2000, powerFactor: 0.8, phases: 1 }, 230)).toBeCloseTo(10.87, 2);
  });

  it('three-phase: I = P / (√3 · U · cosφ)', () => {
    expect(loadCurrent({ power: 11000, powerFactor: 1, phases: 3 }, 400)).toBeCloseTo(15.88, 2);
    expect(loadCurrent({ power: 9000, powerFactor: 0.9, phases: 3 }, 400)).toBeCloseTo(14.43, 2);
  });

  it('rejects invalid input', () => {
    expect(() => loadCurrent({ power: -1, powerFactor: 1, phases: 1 }, 230)).toThrow(RangeError);
    expect(() => loadCurrent({ power: 100, powerFactor: 0, phases: 1 }, 230)).toThrow(RangeError);
    expect(() => loadCurrent({ power: 100, powerFactor: 1.1, phases: 1 }, 230)).toThrow(RangeError);
    expect(() => loadCurrent({ power: 100, powerFactor: 1, phases: 1 }, 0)).toThrow(RangeError);
  });
});

describe('connectorMaxApparentPower (from catalog)', () => {
  const kva = (id: string) => connectorMaxApparentPower(findConnector(defaultCatalog, id)) / 1000;

  it('matches the approximate maxima', () => {
    expect(kva('cee-400-63')).toBeCloseTo(43.6, 1);
    expect(kva('cee-400-32')).toBeCloseTo(22.2, 1);
    expect(kva('cee-400-16')).toBeCloseTo(11.1, 1);
    expect(kva('schuko-230-16')).toBeCloseTo(3.68, 2);
  });
});

describe('branch limit and load check', () => {
  it('limit is the weaker of breaker and cable', () => {
    expect(branchCurrentLimit(32, 40)).toBe(32);
    expect(branchCurrentLimit(32, 20)).toBe(20);
  });

  it('sums currents and flags overload', () => {
    expect(checkBranchLoad([10, 5], 16)).toEqual({
      current: 15,
      limit: 16,
      utilization: 15 / 16,
      overloaded: false,
    });
    expect(checkBranchLoad([10, 7], 16).overloaded).toBe(true);
    expect(checkBranchLoad([16], 16).overloaded).toBe(false);
  });

  it('rejects a non-positive limit', () => {
    expect(() => checkBranchLoad([1], 0)).toThrow(RangeError);
  });
});

describe('phase balance', () => {
  it('3-phase loads add to all phases', () => {
    expect(
      phaseLoads([
        { phase: 'L123', current: 10 },
        { phase: 'L1', current: 5 },
        { phase: 'L3', current: 2 },
      ]),
    ).toEqual({ L1: 15, L2: 10, L3: 12 });
  });

  it('imbalance is (max − min) / max', () => {
    expect(phaseImbalance({ L1: 10, L2: 10, L3: 10 })).toBe(0);
    expect(phaseImbalance({ L1: 20, L2: 10, L3: 15 })).toBe(0.5);
    expect(phaseImbalance({ L1: 0, L2: 0, L3: 0 })).toBe(0);
  });
});

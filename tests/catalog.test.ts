import { describe, expect, it } from 'vitest';
import { defaultCatalog } from '../src/catalog';
import { findConnector, standardLengthsFor } from '../src/domain/catalog';
import { connectorsCompatible } from '../src/domain/connectors';

describe('default catalog integrity', () => {
  it('has unique connector ids with positive parameters', () => {
    const ids = defaultCatalog.connectors.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of defaultCatalog.connectors) {
      expect(c.voltage).toBeGreaterThan(0);
      expect(c.ratedCurrent).toBeGreaterThan(0);
      expect([1, 3]).toContain(c.phases);
    }
  });

  it('has standard lengths for every connector voltage', () => {
    for (const c of defaultCatalog.connectors) {
      expect(standardLengthsFor(defaultCatalog, c.voltage).length).toBeGreaterThan(0);
    }
    expect(standardLengthsFor(defaultCatalog, 230)).toEqual([5, 10]);
    expect(standardLengthsFor(defaultCatalog, 400)).toEqual([10, 25]);
  });

  it('has default planning settings', () => {
    expect(defaultCatalog.settings).toMatchObject({
      lengthReserve: 0.1,
      surplusInfoRatio: 2,
      maxPiecesPerBranch: 3,
      conductivity: 56,
    });
  });

  it('has element defaults that reference existing connectors', () => {
    const d = defaultCatalog.defaults;
    for (const id of [
      d.sourceConnectorId,
      d.distributorInputConnectorId,
      d.consumerPlugConnectorId,
      ...d.distributorOutputConnectorIds,
    ]) {
      expect(() => findConnector(defaultCatalog, id)).not.toThrow();
    }
    expect(d.consumerPower).toBeGreaterThan(0);
    expect(d.consumerPowerFactor).toBeGreaterThan(0);
    expect(d.consumerPowerFactor).toBeLessThanOrEqual(1);
  });

  it('throws for unknown ids', () => {
    expect(() => findConnector(defaultCatalog, 'nope')).toThrow();
    expect(() => standardLengthsFor(defaultCatalog, 120)).toThrow();
  });
});

describe('connectorsCompatible', () => {
  const c = (id: string) => findConnector(defaultCatalog, id);

  it('matches identical connectors only', () => {
    expect(connectorsCompatible(c('cee-400-32'), c('cee-400-32'))).toBe(true);
    expect(connectorsCompatible(c('cee-400-32'), c('cee-400-16'))).toBe(false);
    expect(connectorsCompatible(c('cee-230-16'), c('schuko-230-16'))).toBe(false);
  });
});

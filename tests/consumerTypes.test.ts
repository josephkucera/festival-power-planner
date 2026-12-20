import { describe, expect, it } from 'vitest';
import { defaultCatalog as catalog, exampleConsumerTypes } from '../src/catalog';
import {
  applyConsumerType,
  countTypeUsage,
  createConsumerFromType,
  parseConsumerTypes,
  syncConsumersWithType,
  validateConsumerType,
} from '../src/domain/consumerTypes';
import type { ConsumerType, PlanNode } from '../src/domain/model';
import { consumerCurrent, createSource } from '../src/domain/nodes';

const kettle: ConsumerType = {
  id: 't1',
  name: 'Konvice',
  icon: '💧',
  plugConnectorId: 'schuko-230-16',
  power: 2300,
  powerFactor: 1,
};
const params = (id: string, name: string) => ({ id, name, position: { x: 0, y: 0 } });

describe('consumer instances', () => {
  it('take parameters and phase count from their type', () => {
    const c = createConsumerFromType(catalog, kettle, params('c1', 'Konvice 1'));
    expect(c).toMatchObject({
      kind: 'consumer',
      name: 'Konvice 1',
      typeId: 't1',
      icon: '💧',
      power: 2300,
      phases: 1,
    });
    expect(consumerCurrent(catalog, c)).toBeCloseTo(10);
  });

  it('follow a 3-phase plug', () => {
    const c = createConsumerFromType(
      catalog,
      { ...kettle, plugConnectorId: 'cee-400-16', power: 11000 },
      params('c1', 'X'),
    );
    expect(c.phases).toBe(3);
    expect(consumerCurrent(catalog, c)).toBeCloseTo(15.88, 2);
  });

  it('keep their own name and position when the type changes', () => {
    const c = {
      ...createConsumerFromType(catalog, kettle, params('c1', 'Moje')),
      position: { x: 5, y: 6 },
    };
    const updated = applyConsumerType(catalog, c, { ...kettle, power: 1000, icon: '☕' });
    expect(updated).toMatchObject({
      name: 'Moje',
      position: { x: 5, y: 6 },
      power: 1000,
      icon: '☕',
    });
  });

  it('are synced only for the edited type', () => {
    const other = { ...kettle, id: 't2' };
    const nodes: PlanNode[] = [
      createConsumerFromType(catalog, kettle, params('a', 'A')),
      createConsumerFromType(catalog, other, params('b', 'B')),
      createSource(catalog, params('s', 'S')),
    ];
    const synced = syncConsumersWithType(catalog, nodes, { ...kettle, power: 500 });
    expect(synced.map((n) => (n.kind === 'consumer' ? n.power : null))).toEqual([500, 2300, null]);
    expect(countTypeUsage(nodes, 't1')).toBe(1);
    expect(countTypeUsage(nodes, 'nope')).toBe(0);
  });
});

describe('validateConsumerType', () => {
  it('accepts a valid type', () => {
    expect(validateConsumerType(catalog, kettle)).toEqual([]);
  });

  it('reports all problems', () => {
    expect(
      validateConsumerType(catalog, {
        ...kettle,
        name: ' ',
        plugConnectorId: 'nope',
        power: 0,
        powerFactor: 1.2,
      }),
    ).toEqual(['name-empty', 'unknown-plug', 'power', 'power-factor']);
  });

  it('accepts all example types', () => {
    for (const t of exampleConsumerTypes) {
      expect(validateConsumerType(catalog, t)).toEqual([]);
    }
  });
});

describe('parseConsumerTypes', () => {
  it('returns null for non-lists', () => {
    expect(parseConsumerTypes(catalog, null)).toBeNull();
    expect(parseConsumerTypes(catalog, { a: 1 })).toBeNull();
  });

  it('drops invalid entries and extra fields', () => {
    const parsed = parseConsumerTypes(catalog, [
      { ...kettle, extra: true },
      { ...kettle, id: 'bad', power: -1 },
      { id: 'x' },
      'text',
    ]);
    expect(parsed).toEqual([kettle]);
  });
});

import { describe, expect, it } from 'vitest';
import { defaultCatalog as catalog, exampleConsumerTypes } from '../src/catalog';
import type { ConsumerType } from '../src/domain/model';
import {
  CONSUMER_LIBRARY_KEY,
  loadConsumerTypes,
  saveConsumerTypes,
  upsertType,
} from '../src/state/consumerLibrary';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

const type: ConsumerType = {
  id: 'x',
  name: 'Lis na džus',
  icon: '🍊',
  plugConnectorId: 'schuko-230-16',
  power: 700,
  powerFactor: 0.9,
};

describe('consumer library storage', () => {
  it('seeds examples when nothing is stored or data is corrupt', () => {
    expect(loadConsumerTypes(catalog, memoryStorage())).toEqual(exampleConsumerTypes);
    expect(
      loadConsumerTypes(catalog, memoryStorage({ [CONSUMER_LIBRARY_KEY]: '{not json' })),
    ).toEqual(exampleConsumerTypes);
  });

  it('round-trips saved types, including an empty library', () => {
    const storage = memoryStorage();
    saveConsumerTypes(storage, [type]);
    expect(loadConsumerTypes(catalog, storage)).toEqual([type]);
    saveConsumerTypes(storage, []);
    expect(loadConsumerTypes(catalog, storage)).toEqual([]);
  });

  it('upserts by id', () => {
    expect(upsertType([type], { ...type, power: 900 })).toEqual([{ ...type, power: 900 }]);
    expect(upsertType([type], { ...type, id: 'y' })).toHaveLength(2);
  });
});

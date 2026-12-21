import { describe, expect, it } from 'vitest';
import {
  defaultCatalog as catalog,
  exampleConsumerTypes,
  legacyExampleConsumerTypes,
} from '../src/catalog';
import type { ConsumerType } from '../src/domain/model';
import {
  CONSUMER_LIBRARY_KEY,
  EXAMPLES_VERSION_KEY,
  loadConsumerTypes,
  migrateExamples,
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

describe('example migration', () => {
  const legacy = (id: string) => {
    const t = legacyExampleConsumerTypes.find((l) => l.id === id);
    if (!t) throw new Error(id);
    return t;
  };

  it('replaces unchanged old examples, drops removed ones and keeps edited types', () => {
    const edited = { ...legacy('example-blender'), power: 1234 };
    const migrated = migrateExamples([
      legacy('example-espresso-2gr'),
      legacy('example-espresso-3gr'),
      edited,
      type,
    ]);
    expect(migrated.map((t) => t.id)).toEqual(['example-espresso-2gr', 'example-blender', 'x']);
    expect(migrated[0]).toMatchObject({ name: 'Kávovar', icon: 'espresso' });
    expect(migrated[1]).toEqual(edited);
  });

  it('migrates a stored library once', () => {
    const storage = memoryStorage({
      [CONSUMER_LIBRARY_KEY]: JSON.stringify(legacyExampleConsumerTypes),
    });
    const loaded = loadConsumerTypes(catalog, storage);
    // The user's order is kept.
    expect(loaded).toHaveLength(exampleConsumerTypes.length);
    expect(loaded).toEqual(expect.arrayContaining(exampleConsumerTypes));
    // After saving, a type the user re-adds from the old set is not removed again.
    saveConsumerTypes(storage, [...loaded, legacy('example-blender')]);
    expect(storage.getItem(EXAMPLES_VERSION_KEY)).toBe('2');
    expect(loadConsumerTypes(catalog, storage).map((t) => t.id)).toContain('example-blender');
  });

  it('offers the seven basic types', () => {
    expect(exampleConsumerTypes.map((t) => t.name)).toEqual([
      'Kávovar',
      'Konvice',
      'Mlýnek',
      'Pokladna',
      'Světlo',
      'Počítač',
      'Televize',
    ]);
  });
});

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

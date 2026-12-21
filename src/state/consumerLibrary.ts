import { useCallback, useEffect, useState } from 'react';
import { exampleConsumerTypes, legacyExampleConsumerTypes } from '../catalog';
import type { Catalog } from '../domain/catalog';
import { parseConsumerTypes } from '../domain/consumerTypes';
import type { ConsumerType, Id } from '../domain/model';

/** The library outlives projects, so it is stored separately from them. */
export const CONSUMER_LIBRARY_KEY = 'fpp.consumerTypes.v1';
/** Version of the example set the stored library was last migrated to. */
export const EXAMPLES_VERSION_KEY = 'fpp.consumerTypes.examples';
export const EXAMPLES_VERSION = 2;

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem'>;

const sameType = (a: ConsumerType, b: ConsumerType) =>
  a.name === b.name &&
  a.icon === b.icon &&
  a.plugConnectorId === b.plugConnectorId &&
  a.power === b.power &&
  a.powerFactor === b.powerFactor;

/**
 * Move a library from the old example set to the current one: unchanged old examples are
 * replaced by their current version or dropped; types the user edited or added stay.
 */
export function migrateExamples(types: readonly ConsumerType[]): ConsumerType[] {
  const result: ConsumerType[] = [];
  for (const t of types) {
    const legacy = legacyExampleConsumerTypes.find((l) => l.id === t.id);
    if (!legacy || !sameType(legacy, t)) {
      result.push(t);
      continue;
    }
    const current = exampleConsumerTypes.find((e) => e.id === t.id);
    if (current) result.push(current);
  }
  return result;
}

/** Load the library; falls back to the example types when nothing valid is stored. */
export function loadConsumerTypes(catalog: Catalog, storage: ReadStorage): ConsumerType[] {
  try {
    const raw = storage.getItem(CONSUMER_LIBRARY_KEY);
    if (raw === null) return exampleConsumerTypes;
    const types = parseConsumerTypes(catalog, JSON.parse(raw));
    if (!types) return exampleConsumerTypes;
    const version = Number(storage.getItem(EXAMPLES_VERSION_KEY) ?? 1);
    return version < EXAMPLES_VERSION ? migrateExamples(types) : types;
  } catch {
    return exampleConsumerTypes;
  }
}

export function saveConsumerTypes(storage: WriteStorage, types: readonly ConsumerType[]): void {
  try {
    storage.setItem(CONSUMER_LIBRARY_KEY, JSON.stringify(types));
    storage.setItem(EXAMPLES_VERSION_KEY, String(EXAMPLES_VERSION));
  } catch (err) {
    // Storage may be full or disabled; the library then lives only for this session.
    console.error('Failed to save consumer library', err);
  }
}

/** Insert a new type or replace an existing one with the same id. */
export function upsertType(types: readonly ConsumerType[], type: ConsumerType): ConsumerType[] {
  return types.some((t) => t.id === type.id)
    ? types.map((t) => (t.id === type.id ? type : t))
    : [...types, type];
}

export function useConsumerLibrary(catalog: Catalog) {
  const [types, setTypes] = useState(() => loadConsumerTypes(catalog, window.localStorage));

  useEffect(() => saveConsumerTypes(window.localStorage, types), [types]);

  const saveType = useCallback((type: ConsumerType) => setTypes((ts) => upsertType(ts, type)), []);
  const deleteType = useCallback((id: Id) => setTypes((ts) => ts.filter((t) => t.id !== id)), []);

  /** Add predefined types that are missing from the library; returns how many were added. */
  const addPredefined = useCallback(() => {
    const missing = exampleConsumerTypes.filter((e) => !types.some((t) => t.id === e.id));
    if (missing.length > 0)
      setTypes((ts) => [...ts, ...missing.filter((m) => !ts.some((t) => t.id === m.id))]);
    return missing.length;
  }, [types]);

  /** Add types from an opened project that the library does not have yet. */
  const mergeTypes = useCallback((incoming: readonly ConsumerType[]) => {
    setTypes((ts) => [...ts, ...incoming.filter((i) => !ts.some((t) => t.id === i.id))]);
  }, []);

  return { types, saveType, deleteType, addPredefined, mergeTypes };
}

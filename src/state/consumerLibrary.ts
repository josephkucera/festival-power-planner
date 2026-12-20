import { useCallback, useEffect, useState } from 'react';
import { exampleConsumerTypes } from '../catalog';
import type { Catalog } from '../domain/catalog';
import { parseConsumerTypes } from '../domain/consumerTypes';
import type { ConsumerType, Id } from '../domain/model';

/** The library outlives projects, so it is stored separately from them. */
export const CONSUMER_LIBRARY_KEY = 'fpp.consumerTypes.v1';

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem'>;

/** Load the library; falls back to the example types when nothing valid is stored. */
export function loadConsumerTypes(catalog: Catalog, storage: ReadStorage): ConsumerType[] {
  try {
    const raw = storage.getItem(CONSUMER_LIBRARY_KEY);
    if (raw === null) return exampleConsumerTypes;
    return parseConsumerTypes(catalog, JSON.parse(raw)) ?? exampleConsumerTypes;
  } catch {
    return exampleConsumerTypes;
  }
}

export function saveConsumerTypes(storage: WriteStorage, types: readonly ConsumerType[]): void {
  try {
    storage.setItem(CONSUMER_LIBRARY_KEY, JSON.stringify(types));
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

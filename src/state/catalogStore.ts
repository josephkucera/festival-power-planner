import { useCallback, useEffect, useState } from 'react';
import { defaultCatalog } from '../catalog';
import type { Catalog } from '../domain/catalog';
import { parseCatalog } from '../domain/catalogEdit';

/** The edited catalog is shared by all projects, like the consumer library. */
export const CATALOG_KEY = 'fpp.catalog.v1';

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem' | 'removeItem'>;

/** Stored catalog, or the default one when nothing (valid) is stored. */
export function loadCatalog(storage: ReadStorage): Catalog {
  try {
    const raw = storage.getItem(CATALOG_KEY);
    if (raw === null) return defaultCatalog;
    return parseCatalog(JSON.parse(raw), defaultCatalog) ?? defaultCatalog;
  } catch {
    return defaultCatalog;
  }
}

/** Store the catalog; the default catalog is not stored, so app updates reach the user. */
export function saveCatalog(storage: WriteStorage, catalog: Catalog): void {
  try {
    if (catalog === defaultCatalog) storage.removeItem(CATALOG_KEY);
    else storage.setItem(CATALOG_KEY, JSON.stringify(catalog));
  } catch (err) {
    console.error('Failed to save catalog', err);
  }
}

export function useCatalog() {
  const [catalog, setCatalog] = useState(() => loadCatalog(window.localStorage));
  useEffect(() => saveCatalog(window.localStorage, catalog), [catalog]);
  const replace = useCallback((next: Catalog) => setCatalog(next), []);
  return { catalog, setCatalog: replace };
}

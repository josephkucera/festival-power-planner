import { describe, expect, it } from 'vitest';
import { defaultCatalog } from '../src/catalog';
import { CATALOG_KEY, loadCatalog, saveCatalog } from '../src/state/catalogStore';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe('catalog storage', () => {
  it('uses the default catalog when nothing valid is stored', () => {
    expect(loadCatalog(memoryStorage())).toBe(defaultCatalog);
    expect(loadCatalog(memoryStorage({ [CATALOG_KEY]: '{broken' }))).toBe(defaultCatalog);
    expect(loadCatalog(memoryStorage({ [CATALOG_KEY]: '{"connectors":[]}' }))).toBe(defaultCatalog);
  });

  it('round-trips an edited catalog and forgets it after a reset', () => {
    const storage = memoryStorage();
    const edited = {
      ...defaultCatalog,
      settings: { ...defaultCatalog.settings, lengthReserve: 0.2 },
    };
    saveCatalog(storage, edited);
    expect(loadCatalog(storage)).toEqual(edited);
    saveCatalog(storage, defaultCatalog);
    expect(storage.data.has(CATALOG_KEY)).toBe(false);
  });
});

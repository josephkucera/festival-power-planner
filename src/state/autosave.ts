import type { ProjectFile } from './projectFile';

/**
 * Autosave of the current project in IndexedDB (localStorage is too small for embedded floor
 * plan images).
 */
const DB_NAME = 'festival-power-planner';
const STORE = 'projects';
const CURRENT_KEY = 'current';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });
}

async function run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = op(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    });
  } finally {
    db.close();
  }
}

export function saveCurrentProject(file: ProjectFile): Promise<IDBValidKey> {
  return run('readwrite', (store) => store.put(file, CURRENT_KEY));
}

export function loadCurrentProject(): Promise<unknown> {
  return run('readonly', (store) => store.get(CURRENT_KEY));
}

export function clearCurrentProject(): Promise<undefined> {
  return run('readwrite', (store) => store.delete(CURRENT_KEY));
}

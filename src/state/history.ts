/**
 * Generic undo/redo history around a reducer. Snapshots are whole states; they share
 * unchanged objects, so keeping many of them is cheap.
 */

export interface History<S> {
  past: S[];
  present: S;
  future: S[];
  /** Coalescing key and time of the last recorded change. */
  lastKey: string | null;
  lastAt: number;
}

export type HistoryAction<A> =
  | { type: 'undo' }
  | { type: 'redo' }
  /** Apply an action; `at` is the time in ms (used to merge quick successive edits). */
  | { type: 'apply'; action: A; at: number };

export interface HistoryOptions<A> {
  /** Max number of undo steps. */
  limit?: number;
  /** Changes with the same key within `coalesceMs` form a single undo step. */
  coalesceKey?: (action: A) => string | null;
  coalesceMs?: number;
  /** The action starts a new document: history is cleared. */
  resets?: (action: A) => boolean;
  /**
   * The action reflects a change outside the document (e.g. an edited library type) and is
   * applied to every snapshot instead of becoming an undo step.
   */
  appliesEverywhere?: (action: A) => boolean;
}

export function createHistory<S>(present: S): History<S> {
  return { past: [], present, future: [], lastKey: null, lastAt: 0 };
}

export const canUndo = <S>(h: History<S>) => h.past.length > 0;
export const canRedo = <S>(h: History<S>) => h.future.length > 0;

export function withHistory<S, A>(
  reducer: (state: S, action: A) => S,
  options: HistoryOptions<A> = {},
): (history: History<S>, action: HistoryAction<A>) => History<S> {
  const limit = options.limit ?? 100;
  const coalesceMs = options.coalesceMs ?? 1000;

  return (history, historyAction) => {
    switch (historyAction.type) {
      case 'undo': {
        const previous = history.past.at(-1);
        if (previous === undefined) return history;
        return {
          past: history.past.slice(0, -1),
          present: previous,
          future: [history.present, ...history.future],
          lastKey: null,
          lastAt: 0,
        };
      }
      case 'redo': {
        const [next, ...rest] = history.future;
        if (next === undefined) return history;
        return {
          past: [...history.past, history.present],
          present: next,
          future: rest,
          lastKey: null,
          lastAt: 0,
        };
      }
      case 'apply': {
        const { action, at } = historyAction;
        if (options.resets?.(action)) {
          return createHistory(reducer(history.present, action));
        }
        if (options.appliesEverywhere?.(action)) {
          const apply = (s: S) => reducer(s, action);
          return {
            ...history,
            past: history.past.map(apply),
            present: apply(history.present),
            future: history.future.map(apply),
          };
        }
        const present = reducer(history.present, action);
        if (present === history.present) return history;
        const key = options.coalesceKey?.(action) ?? null;
        const merge = key !== null && key === history.lastKey && at - history.lastAt <= coalesceMs;
        return {
          past: merge ? history.past : [...history.past, history.present].slice(-limit),
          present,
          future: [],
          lastKey: key,
          lastAt: at,
        };
      }
    }
  };
}

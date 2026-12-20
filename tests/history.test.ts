import { describe, expect, it } from 'vitest';
import { canRedo, canUndo, createHistory, withHistory, type History } from '../src/state/history';

type Action =
  | { type: 'add'; n: number }
  | { type: 'set'; key: string; n: number }
  | { type: 'load'; n: number }
  | { type: 'double' }
  | { type: 'noop' };

const reducer = (s: number, a: Action): number => {
  switch (a.type) {
    case 'add':
    case 'set':
      return s + a.n;
    case 'load':
      return a.n;
    case 'double':
      return s * 2;
    case 'noop':
      return s;
  }
};

const reduce = withHistory(reducer, {
  limit: 3,
  coalesceKey: (a) => (a.type === 'set' ? a.key : null),
  resets: (a) => a.type === 'load',
  appliesEverywhere: (a) => a.type === 'double',
});

function run(steps: (Action | 'undo' | 'redo')[], start = createHistory(0), t0 = 0) {
  let at = t0;
  return steps.reduce<History<number>>((h, step) => {
    at += 5000;
    return typeof step === 'string'
      ? reduce(h, { type: step })
      : reduce(h, { type: 'apply', action: step, at });
  }, start);
}

describe('undo history', () => {
  it('undoes and redoes changes', () => {
    const h = run([{ type: 'add', n: 1 }, { type: 'add', n: 2 }, 'undo']);
    expect(h.present).toBe(1);
    expect(canRedo(h)).toBe(true);
    const redone = run(['redo'], h);
    expect(redone.present).toBe(3);
    expect(canRedo(redone)).toBe(false);
  });

  it('drops the redo branch after a new change', () => {
    const h = run([{ type: 'add', n: 1 }, 'undo', { type: 'add', n: 5 }]);
    expect(h.present).toBe(5);
    expect(canRedo(h)).toBe(false);
  });

  it('ignores actions that change nothing and undo/redo at the ends', () => {
    const h = run([{ type: 'noop' }, 'undo', 'redo']);
    expect(h).toEqual(createHistory(0));
    expect(canUndo(h)).toBe(false);
  });

  it('keeps at most `limit` undo steps', () => {
    const h = run([1, 2, 3, 4, 5].map((n) => ({ type: 'add', n }) as const));
    expect(h.past).toEqual([3, 6, 10]);
  });

  it('merges quick changes with the same key into one step', () => {
    let h = createHistory(0);
    h = reduce(h, { type: 'apply', action: { type: 'set', key: 'a', n: 1 }, at: 0 });
    h = reduce(h, { type: 'apply', action: { type: 'set', key: 'a', n: 1 }, at: 500 });
    h = reduce(h, { type: 'apply', action: { type: 'set', key: 'a', n: 1 }, at: 1400 });
    expect(h.past).toEqual([0]);
    h = reduce(h, { type: 'apply', action: { type: 'set', key: 'b', n: 1 }, at: 1500 });
    h = reduce(h, { type: 'apply', action: { type: 'set', key: 'b', n: 1 }, at: 5000 });
    expect(h.past).toEqual([0, 3, 4]);
    // After an undo the next change is never merged into the restored state.
    h = reduce(h, { type: 'undo' });
    h = reduce(h, { type: 'apply', action: { type: 'set', key: 'b', n: 1 }, at: 5100 });
    expect(h.past).toEqual([0, 3, 4]);
  });

  it('clears the history when a new document is loaded', () => {
    const h = run([
      { type: 'add', n: 1 },
      { type: 'load', n: 7 },
    ]);
    expect(h).toEqual(createHistory(7));
  });

  it('applies external changes to every snapshot without an undo step', () => {
    const h = run([{ type: 'add', n: 1 }, { type: 'add', n: 2 }, 'undo', { type: 'double' }]);
    expect(h.past).toEqual([0]);
    expect(h.present).toBe(2);
    expect(h.future).toEqual([6]);
  });
});

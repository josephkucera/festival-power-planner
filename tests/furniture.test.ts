import { describe, expect, it } from 'vitest';
import { defaultCatalog } from '../src/catalog';
import {
  besidePosition,
  createFurniture,
  furnitureBounds,
  furnitureCorners,
  furnitureToCsv,
  isFurnitureItem,
  normalizeRotation,
  snapFurniture,
  summarizeFurniture,
  syncFurnitureWithTypes,
  validateFurnitureType,
  withFurnitureType,
  type FurnitureType,
} from '../src/domain/furniture';

/** 1 px = 0.1 m */
const MPP = 0.1;
const tent: FurnitureType = { id: 't', name: 'Stan 3×3', category: 'tent', width: 3, depth: 3 };
const table: FurnitureType = { id: 's', name: 'Stůl 2×1', category: 'table', width: 2, depth: 1 };
const roundTable: FurnitureType = {
  id: 'r',
  name: 'Kulatý Ø 0,8',
  category: 'table',
  width: 0.8,
  depth: 0.8,
  round: true,
};
const at = (x: number, y: number) => ({ x, y });
const close = (p: { x: number; y: number }, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x, 6);
  expect(p.y).toBeCloseTo(y, 6);
};

describe('furniture geometry', () => {
  it('has the default tents and tables in the catalog', () => {
    expect(defaultCatalog.furnitureTypes.map((t) => [t.width, t.depth])).toEqual([
      [3, 3],
      [2, 1],
      [1, 1],
      [2, 0.5],
    ]);
  });

  it('copies name, category and real size from the type', () => {
    const item = createFurniture(table, { id: 'a', position: at(50, 50), rotation: 450 });
    expect(item).toMatchObject({ typeId: 's', name: 'Stůl 2×1', width: 2, depth: 1 });
    expect(item.rotation).toBe(90);
    const changed = withFurnitureType({ ...item, label: 'Bar' }, tent);
    expect(changed).toMatchObject({ typeId: 't', width: 3, label: 'Bar', rotation: 90 });
  });

  it('normalizes rotation', () => {
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(359.99)).toBe(0);
    expect(normalizeRotation(720 + 45)).toBe(45);
  });

  it('computes corners and bounds in plan px, rotated around the centre', () => {
    const item = createFurniture(table, { id: 'a', position: at(100, 100) });
    close(furnitureCorners(item, MPP)[0] ?? at(0, 0), 90, 95);
    expect(furnitureBounds(item, MPP)).toEqual({ x: 90, y: 95, width: 20, height: 10 });
    const turned = furnitureBounds({ ...item, rotation: 90 }, MPP);
    expect(turned.x).toBeCloseTo(95);
    expect(turned.width).toBeCloseTo(10);
    expect(turned.height).toBeCloseTo(20);
  });

  it('places a copy right next to the item along its width', () => {
    const item = createFurniture(table, { id: 'a', position: at(100, 100) });
    close(besidePosition(item, MPP), 120, 100);
    close(besidePosition({ ...item, rotation: 90 }, MPP), 100, 120);
  });
});

describe('round furniture and custom types', () => {
  it('copies the round shape and drops it when switching to a rectangular type', () => {
    const item = createFurniture(roundTable, { id: 'a', position: at(0, 0) });
    expect(item.round).toBe(true);
    expect('round' in withFurnitureType(item, table)).toBe(false);
  });

  it('keeps the bounds of a circle whatever the rotation, and snaps it', () => {
    const item = createFurniture(roundTable, { id: 'a', position: at(100, 100), rotation: 30 });
    expect(furnitureBounds(item, MPP)).toEqual({ x: 96, y: 96, width: 8, height: 8 });
    const left = createFurniture(table, { id: 'b', position: at(85, 100) }); // x 75–95
    expect(snapFurniture(item, [left], MPP, 2)).toEqual({ x: 99, y: 99 }); // side by side, tops flush
  });

  it('validates a type among the others', () => {
    expect(validateFurnitureType(roundTable, [table, roundTable])).toEqual([]);
    expect(
      validateFurnitureType({ ...roundTable, id: 'x', name: ' stůl 2×1 ', width: 0, depth: NaN }, [
        table,
      ]),
    ).toEqual(['name-duplicate', 'width', 'depth']);
    expect(validateFurnitureType({ ...table, name: '  ' }, [])).toEqual(['name-empty']);
  });

  it('updates placed pieces to edited types; unchanged pieces stay the same objects', () => {
    const items = [
      createFurniture(table, { id: '1', position: at(0, 0), rotation: 90 }),
      createFurniture(tent, { id: '2', position: at(0, 0) }),
    ];
    expect(syncFurnitureWithTypes(items, [tent])).toBe(items);
    const synced = syncFurnitureWithTypes(items, [
      { ...table, name: 'Stůl', depth: 0.8, round: true },
    ]);
    expect(synced[0]).toMatchObject({ name: 'Stůl', depth: 0.8, round: true, rotation: 90 });
    expect(synced[1]).toBe(items[1]);
  });
});

describe('furniture snapping', () => {
  const left = createFurniture(table, { id: 'a', position: at(100, 100) }); // x 90–110
  it('snaps edge to edge with a neighbour', () => {
    const moving = createFurniture(table, { id: 'b', position: at(121.5, 101) }); // x 111.5–131.5
    expect(snapFurniture(moving, [left], MPP, 2)).toEqual({ x: 120, y: 100 });
  });

  it('ignores items too far away or on another row', () => {
    const far = createFurniture(table, { id: 'b', position: at(140, 100) });
    expect(snapFurniture(far, [left], MPP, 2)).toEqual(far.position);
    const otherRow = createFurniture(table, { id: 'b', position: at(131, 200) });
    expect(snapFurniture(otherRow, [left], MPP, 2)).toEqual(otherRow.position);
  });

  it('does not snap rotated items', () => {
    const moving = createFurniture(table, { id: 'b', position: at(131, 100), rotation: 30 });
    expect(snapFurniture(moving, [left], MPP, 2)).toEqual(moving.position);
  });
});

describe('furniture summary', () => {
  it('counts pieces by type and size, tents first, rotation ignored', () => {
    const items = [
      createFurniture(table, { id: '1', position: at(0, 0) }),
      createFurniture(table, { id: '2', position: at(0, 0), rotation: 90 }),
      createFurniture(tent, { id: '3', position: at(0, 0) }),
    ];
    const rows = summarizeFurniture(items);
    expect(rows).toEqual([
      { name: 'Stan 3×3', category: 'tent', width: 3, depth: 3, round: false, count: 1 },
      { name: 'Stůl 2×1', category: 'table', width: 2, depth: 1, round: false, count: 2 },
    ]);
    expect(furnitureToCsv(rows)).toContain('Stůl;Stůl 2×1;obdélník;2;1;2');
    const round = summarizeFurniture([
      createFurniture(roundTable, { id: 'r', position: at(0, 0) }),
    ]);
    expect(round[0]?.round).toBe(true);
    expect(furnitureToCsv(round)).toContain('Stůl;Kulatý Ø 0,8;kulatý;0,8;0,8;1');
  });

  it('validates stored items', () => {
    const item = createFurniture(table, { id: '1', position: at(0, 0) });
    expect(isFurnitureItem(JSON.parse(JSON.stringify(item)))).toBe(true);
    expect(isFurnitureItem({ ...item, width: 0 })).toBe(false);
    expect(isFurnitureItem({ ...item, category: 'chair' })).toBe(false);
  });
});

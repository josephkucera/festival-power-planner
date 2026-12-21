import { csvNumber, toCsv } from './csv';
import type { Rect } from './geometry';
import type { Id, Point } from './model';

/**
 * Furniture (mobiliář): tents, tables and the like, placed on the floor plan at their real
 * size. Furniture is independent of the electrical network; cable routing ignores it.
 */

export type FurnitureCategory = 'tent' | 'table' | 'other';

export const FURNITURE_CATEGORIES: readonly FurnitureCategory[] = ['tent', 'table', 'other'];

/** Furniture type in the catalog, e.g. "Nůžkový stan 3×3 m". Sizes in m. */
export interface FurnitureType {
  id: Id;
  name: string;
  category: FurnitureCategory;
  /** Size along x before rotation, in m. */
  width: number;
  /** Size along y before rotation, in m. */
  depth: number;
  /** Round or oval (e.g. a round table, width = depth = diameter) instead of rectangular. */
  round?: boolean;
}

/**
 * A placed piece of furniture. Name, category and size are copied from its type, so the
 * plan stays valid when the catalog changes.
 */
export interface FurnitureItem {
  id: Id;
  typeId: Id;
  name: string;
  category: FurnitureCategory;
  /** m */
  width: number;
  /** m */
  depth: number;
  /** Round or oval instead of rectangular. */
  round?: boolean;
  /** Centre in plan px. */
  position: Point;
  /** Clockwise rotation in degrees, in [0, 360). */
  rotation: number;
  /** Optional text shown on the plan, e.g. the name of a stand. */
  label?: string;
}

export function normalizeRotation(degrees: number): number {
  const r = ((degrees % 360) + 360) % 360;
  // Keep values like 89.99999 from accumulating; 0.1° is plenty.
  const rounded = Math.round(r * 10) / 10;
  return rounded === 360 ? 0 : rounded;
}

export function createFurniture(
  type: FurnitureType,
  params: { id: Id; position: Point; rotation?: number },
): FurnitureItem {
  return withFurnitureType(
    {
      id: params.id,
      typeId: type.id,
      name: type.name,
      category: type.category,
      width: type.width,
      depth: type.depth,
      position: params.position,
      rotation: normalizeRotation(params.rotation ?? 0),
    },
    type,
  );
}

/** Switch a placed item to another type, keeping its position, rotation and label. */
export function withFurnitureType(item: FurnitureItem, type: FurnitureType): FurnitureItem {
  const next: FurnitureItem = {
    ...item,
    typeId: type.id,
    name: type.name,
    category: type.category,
    width: type.width,
    depth: type.depth,
  };
  if (type.round) next.round = true;
  else delete next.round;
  return next;
}

/**
 * Placed items take over the edited types (name, kind, shape, size). Returns the same array
 * when nothing changes.
 */
export function syncFurnitureWithTypes(
  items: FurnitureItem[],
  types: readonly FurnitureType[],
): FurnitureItem[] {
  const byId = new Map(types.map((t) => [t.id, t]));
  let changed = false;
  const next = items.map((item) => {
    const type = byId.get(item.typeId);
    if (!type) return item;
    const synced = withFurnitureType(item, type);
    if (JSON.stringify(synced) === JSON.stringify(item)) return item;
    changed = true;
    return synced;
  });
  return changed ? next : items;
}

/** A circle looks the same at any rotation. */
const isCircle = (item: Pick<FurnitureItem, 'round' | 'width' | 'depth'>) =>
  item.round === true && item.width === item.depth;

export type FurnitureTypeProblem = 'name-empty' | 'name-duplicate' | 'width' | 'depth';

/** Problems of a furniture type among the other types of the catalog. */
export function validateFurnitureType(
  type: FurnitureType,
  others: readonly FurnitureType[],
): FurnitureTypeProblem[] {
  const problems: FurnitureTypeProblem[] = [];
  const name = type.name.trim().toLocaleLowerCase('cs');
  if (name === '') problems.push('name-empty');
  else if (others.some((o) => o.id !== type.id && o.name.trim().toLocaleLowerCase('cs') === name))
    problems.push('name-duplicate');
  if (!(Number.isFinite(type.width) && type.width > 0)) problems.push('width');
  if (!(Number.isFinite(type.depth) && type.depth > 0)) problems.push('depth');
  return problems;
}

/** Half sizes in plan px. */
function halfSize(item: FurnitureItem, metersPerPixel: number) {
  return { hx: item.width / metersPerPixel / 2, hy: item.depth / metersPerPixel / 2 };
}

/** Corners in plan px, clockwise from the top-left corner of the unrotated item. */
export function furnitureCorners(item: FurnitureItem, metersPerPixel: number): Point[] {
  const { hx, hy } = halfSize(item, metersPerPixel);
  const a = isCircle(item) ? 0 : (item.rotation * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return [
    [-hx, -hy],
    [hx, -hy],
    [hx, hy],
    [-hx, hy],
  ].map(([x = 0, y = 0]) => ({
    x: item.position.x + x * cos - y * sin,
    y: item.position.y + x * sin + y * cos,
  }));
}

/** Axis-aligned bounding box in plan px. */
export function furnitureBounds(item: FurnitureItem, metersPerPixel: number): Rect {
  const corners = furnitureCorners(item, metersPerPixel);
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Position of a copy placed right next to the item, along its own width (a row of tables). */
export function besidePosition(item: FurnitureItem, metersPerPixel: number): Point {
  const step = item.width / metersPerPixel;
  const a = (item.rotation * Math.PI) / 180;
  return { x: item.position.x + step * Math.cos(a), y: item.position.y + step * Math.sin(a) };
}

const isAxisAligned = (item: FurnitureItem) =>
  isCircle(item) || Math.abs(item.rotation % 90) < 1e-6;

/**
 * Snap an axis-aligned item to the edges of nearby axis-aligned items: edge to edge (side by
 * side) or flush (aligned). Each axis snaps independently to the closest edge within
 * `tolerance` px; only items overlapping on the other axis are considered.
 */
export function snapFurniture(
  item: FurnitureItem,
  others: readonly FurnitureItem[],
  metersPerPixel: number,
  tolerance: number,
): Point {
  if (!isAxisAligned(item)) return item.position;
  const box = furnitureBounds(item, metersPerPixel);
  let dx: number | null = null;
  let dy: number | null = null;
  const closer = (best: number | null, d: number) =>
    Math.abs(d) <= tolerance && (best === null || Math.abs(d) < Math.abs(best)) ? d : best;
  for (const other of others) {
    if (other.id === item.id || !isAxisAligned(other)) continue;
    const o = furnitureBounds(other, metersPerPixel);
    const overlapY = box.y < o.y + o.height + tolerance && o.y < box.y + box.height + tolerance;
    const overlapX = box.x < o.x + o.width + tolerance && o.x < box.x + box.width + tolerance;
    if (overlapY) {
      for (const edge of [o.x, o.x + o.width]) {
        dx = closer(dx, edge - box.x);
        dx = closer(dx, edge - (box.x + box.width));
      }
    }
    if (overlapX) {
      for (const edge of [o.y, o.y + o.height]) {
        dy = closer(dy, edge - box.y);
        dy = closer(dy, edge - (box.y + box.height));
      }
    }
  }
  return { x: item.position.x + (dx ?? 0), y: item.position.y + (dy ?? 0) };
}

// ---------------------------------------------------------------------------------------------
// Summary (soupis)

export interface FurnitureSummaryRow {
  name: string;
  category: FurnitureCategory;
  width: number;
  depth: number;
  round: boolean;
  count: number;
}

const CATEGORY_ORDER: Record<FurnitureCategory, number> = { tent: 0, table: 1, other: 2 };

/** Pieces grouped by name and size: tents first, then tables, then the rest. */
export function summarizeFurniture(items: readonly FurnitureItem[]): FurnitureSummaryRow[] {
  const rows = new Map<string, FurnitureSummaryRow>();
  for (const item of items) {
    // A rotated table is the same table: the size key ignores orientation.
    const [a, b] = [item.width, item.depth].sort((x, y) => y - x);
    const round = item.round === true;
    const key = `${item.category}|${item.name}|${a}|${b}|${round}`;
    const row = rows.get(key);
    if (row) row.count++;
    else
      rows.set(key, {
        name: item.name,
        category: item.category,
        width: a ?? item.width,
        depth: b ?? item.depth,
        round,
        count: 1,
      });
  }
  return [...rows.values()].sort(
    (p, q) =>
      CATEGORY_ORDER[p.category] - CATEGORY_ORDER[q.category] || p.name.localeCompare(q.name, 'cs'),
  );
}

export const FURNITURE_CATEGORY_LABELS: Record<FurnitureCategory, string> = {
  tent: 'Stan',
  table: 'Stůl',
  other: 'Jiné',
};

export function furnitureToCsv(rows: readonly FurnitureSummaryRow[]): string {
  return toCsv([
    ['Druh', 'Typ', 'Tvar', 'Šířka / průměr (m)', 'Hloubka (m)', 'Počet (ks)'],
    ...rows.map((r) => [
      FURNITURE_CATEGORY_LABELS[r.category],
      r.name,
      r.round ? 'kulatý' : 'obdélník',
      csvNumber(r.width),
      csvNumber(r.depth),
      String(r.count),
    ]),
  ]);
}

// ---------------------------------------------------------------------------------------------
// Parsing stored data

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isPositive = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0;
const isStr = (v: unknown): v is string => typeof v === 'string';
const isCategory = (v: unknown): v is FurnitureCategory =>
  FURNITURE_CATEGORIES.includes(v as FurnitureCategory);

export function isFurnitureType(v: unknown): v is FurnitureType {
  return (
    isObj(v) &&
    isStr(v.id) &&
    isStr(v.name) &&
    isCategory(v.category) &&
    isPositive(v.width) &&
    isPositive(v.depth) &&
    (v.round === undefined || typeof v.round === 'boolean')
  );
}

export function isFurnitureItem(v: unknown): v is FurnitureItem {
  return (
    isObj(v) &&
    isStr(v.id) &&
    isStr(v.typeId) &&
    isStr(v.name) &&
    isCategory(v.category) &&
    isPositive(v.width) &&
    isPositive(v.depth) &&
    isObj(v.position) &&
    typeof v.position.x === 'number' &&
    Number.isFinite(v.position.x) &&
    typeof v.position.y === 'number' &&
    Number.isFinite(v.position.y) &&
    typeof v.rotation === 'number' &&
    Number.isFinite(v.rotation) &&
    (v.round === undefined || typeof v.round === 'boolean') &&
    (v.label === undefined || isStr(v.label))
  );
}

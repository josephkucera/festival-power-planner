import type {
  BreakerSpec,
  CableTypeSpec,
  Catalog,
  ConnectorSpec,
  ElementDefaults,
  PlanningSettings,
  StandardLengths,
} from './catalog';
import { isFurnitureType } from './furniture';
import type { Branch, ConsumerType, Id, PlanNode } from './model';

/** Validation and maintenance of a user-edited catalog. */

export type CatalogSection =
  | 'connectors'
  | 'cableTypes'
  | 'standardLengths'
  | 'breakers'
  | 'settings'
  | 'defaults'
  | 'furnitureTypes';

export type CatalogProblemCode =
  /** Text must not be empty. */
  | 'required'
  /** Value must be unique within its section. */
  | 'duplicate'
  /** Number must be > 0. */
  | 'positive'
  /** Number must be a positive integer. */
  | 'integer'
  /** Number is outside the allowed range. */
  | 'range'
  /** Connector voltage has no standard cable lengths. */
  | 'no-lengths'
  /** A 3-phase connector exists but no cable has 5 cores. */
  | 'no-5-core-cable'
  /** Section must have at least one entry. */
  | 'empty'
  /** Reference to a connector that does not exist (or has the wrong voltage class). */
  | 'missing-reference';

export interface CatalogProblem {
  section: CatalogSection;
  /** Item id (connector/cable), voltage (lengths), index (breakers) or settings key. */
  item?: string;
  field?: string;
  code: CatalogProblemCode;
}

const isPositive = (v: number) => Number.isFinite(v) && v > 0;
const isPositiveInt = (v: number) => Number.isInteger(v) && v > 0;

function duplicates<T>(items: readonly T[], key: (item: T) => string): Set<string> {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const item of items) {
    const k = key(item);
    if (seen.has(k)) dup.add(k);
    seen.add(k);
  }
  return dup;
}

const normName = (name: string) => name.trim().toLocaleLowerCase('cs');

function connectorProblems(catalog: Catalog): CatalogProblem[] {
  const problems: CatalogProblem[] = [];
  const add = (item: string, field: string, code: CatalogProblemCode) =>
    problems.push({ section: 'connectors', item, field, code });
  if (catalog.connectors.length === 0) problems.push({ section: 'connectors', code: 'empty' });
  const dupNames = duplicates(catalog.connectors, (c) => normName(c.name));
  const voltages = new Set(catalog.standardLengths.map((s) => s.voltage));
  for (const c of catalog.connectors) {
    if (c.name.trim() === '') add(c.id, 'name', 'required');
    else if (dupNames.has(normName(c.name))) add(c.id, 'name', 'duplicate');
    if (!isPositive(c.voltage)) add(c.id, 'voltage', 'positive');
    else if (!voltages.has(c.voltage)) add(c.id, 'voltage', 'no-lengths');
    if (c.phases !== 1 && c.phases !== 3) add(c.id, 'phases', 'range');
    if (!isPositiveInt(c.poles)) add(c.id, 'poles', 'integer');
    if (!isPositive(c.ratedCurrent)) add(c.id, 'ratedCurrent', 'positive');
  }
  return problems;
}

function cableProblems(catalog: Catalog): CatalogProblem[] {
  const problems: CatalogProblem[] = [];
  const add = (item: string, field: string, code: CatalogProblemCode) =>
    problems.push({ section: 'cableTypes', item, field, code });
  if (catalog.cableTypes.length === 0) problems.push({ section: 'cableTypes', code: 'empty' });
  const dupNames = duplicates(catalog.cableTypes, (c) => normName(c.name));
  for (const c of catalog.cableTypes) {
    if (c.name.trim() === '') add(c.id, 'name', 'required');
    else if (dupNames.has(normName(c.name))) add(c.id, 'name', 'duplicate');
    if (!isPositiveInt(c.cores) || c.cores < 3) add(c.id, 'cores', 'range');
    if (!isPositive(c.crossSection)) add(c.id, 'crossSection', 'positive');
    if (!isPositive(c.ampacity)) add(c.id, 'ampacity', 'positive');
  }
  const needs5Core = catalog.connectors.some((c) => c.phases === 3);
  if (needs5Core && catalog.cableTypes.length > 0 && !catalog.cableTypes.some((c) => c.cores >= 5))
    problems.push({ section: 'cableTypes', code: 'no-5-core-cable' });
  return problems;
}

function lengthProblems(catalog: Catalog): CatalogProblem[] {
  const problems: CatalogProblem[] = [];
  if (catalog.standardLengths.length === 0)
    problems.push({ section: 'standardLengths', code: 'empty' });
  const dupVoltages = duplicates(catalog.standardLengths, (s) => String(s.voltage));
  for (const s of catalog.standardLengths) {
    const item = String(s.voltage);
    if (!isPositive(s.voltage))
      problems.push({ section: 'standardLengths', item, field: 'voltage', code: 'positive' });
    else if (dupVoltages.has(item))
      problems.push({ section: 'standardLengths', item, field: 'voltage', code: 'duplicate' });
    if (s.lengths.length === 0)
      problems.push({ section: 'standardLengths', item, field: 'lengths', code: 'empty' });
    else if (!s.lengths.every(isPositive))
      problems.push({ section: 'standardLengths', item, field: 'lengths', code: 'positive' });
    else if (duplicates(s.lengths, String).size > 0)
      problems.push({ section: 'standardLengths', item, field: 'lengths', code: 'duplicate' });
  }
  return problems;
}

function breakerProblems(catalog: Catalog): CatalogProblem[] {
  const problems: CatalogProblem[] = [];
  if (catalog.breakers.length === 0) problems.push({ section: 'breakers', code: 'empty' });
  const dup = duplicates(catalog.breakers, (b) => `${b.ratedCurrent}${b.characteristic}`);
  catalog.breakers.forEach((b, i) => {
    const item = String(i);
    if (!isPositive(b.ratedCurrent))
      problems.push({ section: 'breakers', item, field: 'ratedCurrent', code: 'positive' });
    else if (dup.has(`${b.ratedCurrent}${b.characteristic}`))
      problems.push({ section: 'breakers', item, field: 'ratedCurrent', code: 'duplicate' });
    if (!['B', 'C', 'D'].includes(b.characteristic))
      problems.push({ section: 'breakers', item, field: 'characteristic', code: 'range' });
  });
  return problems;
}

/** Allowed range [min, max] (inclusive) and whether the value must be an integer. */
export const SETTINGS_RANGES: Record<
  keyof PlanningSettings,
  { min: number; max: number; integer?: boolean; exclusiveMin?: boolean }
> = {
  lengthReserve: { min: 0, max: 1 },
  surplusInfoRatio: { min: 1, max: 10, exclusiveMin: true },
  maxPiecesPerBranch: { min: 1, max: 10, integer: true },
  utilizationWarnRatio: { min: 0, max: 1, exclusiveMin: true },
  phaseImbalanceWarnRatio: { min: 0, max: 1, exclusiveMin: true },
  phaseImbalanceMinCurrent: { min: 0, max: 1000 },
  voltageDropWarnPercent: { min: 0, max: 100, exclusiveMin: true },
  conductivity: { min: 0, max: 100, exclusiveMin: true },
  stripSocketCount: { min: 1, max: 12, integer: true },
  stripRadius: { min: 0, max: 100, exclusiveMin: true },
};

export function settingInRange(key: keyof PlanningSettings, value: number): boolean {
  const r = SETTINGS_RANGES[key];
  if (!Number.isFinite(value) || value > r.max) return false;
  if (r.exclusiveMin ? value <= r.min : value < r.min) return false;
  return !r.integer || Number.isInteger(value);
}

function settingsProblems(settings: PlanningSettings): CatalogProblem[] {
  return (Object.keys(SETTINGS_RANGES) as (keyof PlanningSettings)[])
    .filter((key) => !settingInRange(key, settings[key]))
    .map((key) => ({ section: 'settings', item: key, field: key, code: 'range' }));
}

function defaultsProblems(catalog: Catalog): CatalogProblem[] {
  const d: ElementDefaults = catalog.defaults;
  const problems: CatalogProblem[] = [];
  const exists = (id: Id) => catalog.connectors.some((c) => c.id === id);
  const refs: [keyof ElementDefaults, Id][] = [
    ['sourceConnectorId', d.sourceConnectorId],
    ['distributorInputConnectorId', d.distributorInputConnectorId],
    ['consumerPlugConnectorId', d.consumerPlugConnectorId],
    ['stripConnectorId', d.stripConnectorId],
    ...d.distributorOutputConnectorIds.map((id): [keyof ElementDefaults, Id] => [
      'distributorOutputConnectorIds',
      id,
    ]),
  ];
  for (const [field, id] of refs) {
    if (!exists(id))
      problems.push({ section: 'defaults', item: field, field, code: 'missing-reference' });
  }
  if (!Number.isFinite(d.consumerPower) || d.consumerPower < 0)
    problems.push({
      section: 'defaults',
      item: 'consumerPower',
      field: 'consumerPower',
      code: 'range',
    });
  if (!(d.consumerPowerFactor > 0 && d.consumerPowerFactor <= 1))
    problems.push({
      section: 'defaults',
      item: 'consumerPowerFactor',
      field: 'consumerPowerFactor',
      code: 'range',
    });
  return problems;
}

function furnitureProblems(catalog: Catalog): CatalogProblem[] {
  const problems: CatalogProblem[] = [];
  const add = (item: string, field: string, code: CatalogProblemCode) =>
    problems.push({ section: 'furnitureTypes', item, field, code });
  const dupNames = duplicates(catalog.furnitureTypes, (t) => normName(t.name));
  for (const t of catalog.furnitureTypes) {
    if (t.name.trim() === '') add(t.id, 'name', 'required');
    else if (dupNames.has(normName(t.name))) add(t.id, 'name', 'duplicate');
    if (!isPositive(t.width)) add(t.id, 'width', 'positive');
    if (!isPositive(t.depth)) add(t.id, 'depth', 'positive');
  }
  return problems;
}

/** All problems of a catalog; an empty list means it can be used for calculations. */
export function validateCatalog(catalog: Catalog): CatalogProblem[] {
  return [
    ...connectorProblems(catalog),
    ...cableProblems(catalog),
    ...lengthProblems(catalog),
    ...breakerProblems(catalog),
    ...settingsProblems(catalog.settings),
    ...defaultsProblems(catalog),
    ...furnitureProblems(catalog),
  ];
}

// ---------------------------------------------------------------------------------------------
// Usage

/** A set of plan elements that reference the catalog (the plan and its undo history). */
export interface CatalogUser {
  nodes: readonly PlanNode[];
  branches: readonly Branch[];
}

export interface CatalogUsage {
  /** Connector id → number of references from plan elements and library types. */
  connectors: Map<Id, number>;
  cableTypes: Map<Id, number>;
  /** Connectors referenced by the defaults for new elements. */
  defaultConnectors: Set<Id>;
}

function connectorRefs(node: PlanNode): Id[] {
  switch (node.kind) {
    case 'source':
      return [node.connectorId];
    case 'distributor':
      return [node.inputConnectorId, ...node.outputs.map((o) => o.socketConnectorId)];
    case 'consumer':
      return [node.plugConnectorId];
  }
}

/**
 * Count references to connectors and cable types. Every snapshot (e.g. undo history) is
 * counted, so an item that undo could bring back is never deleted from the catalog.
 */
export function catalogUsage(
  catalog: Catalog,
  users: readonly CatalogUser[],
  consumerTypes: readonly ConsumerType[],
): CatalogUsage {
  const connectors = new Map<Id, number>();
  const cableTypes = new Map<Id, number>();
  const inc = (map: Map<Id, number>, id: Id) => map.set(id, (map.get(id) ?? 0) + 1);
  const seenNodes = new Set<PlanNode>();
  const seenBranches = new Set<Branch>();
  for (const { nodes, branches } of users) {
    for (const node of nodes) {
      // Snapshots share unchanged objects; count each object once.
      if (seenNodes.has(node)) continue;
      seenNodes.add(node);
      connectorRefs(node).forEach((id) => inc(connectors, id));
    }
    for (const branch of branches) {
      if (seenBranches.has(branch)) continue;
      seenBranches.add(branch);
      inc(cableTypes, branch.cableTypeId);
      inc(connectors, branch.fromConnectorId);
      inc(connectors, branch.toConnectorId);
    }
  }
  consumerTypes.forEach((t) => inc(connectors, t.plugConnectorId));
  const d = catalog.defaults;
  const defaultConnectors = new Set([
    d.sourceConnectorId,
    d.distributorInputConnectorId,
    d.consumerPlugConnectorId,
    ...d.distributorOutputConnectorIds,
  ]);
  return { connectors, cableTypes, defaultConnectors };
}

/** Voltage classes needed by the connectors of a catalog. */
export function usedVoltages(connectors: readonly ConnectorSpec[]): Set<number> {
  return new Set(connectors.map((c) => c.voltage));
}

// ---------------------------------------------------------------------------------------------
// Ids, merging, reset

function slug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Readable unique id like "custom-cee-400-125" derived from a name. */
export function newCatalogId(name: string, existing: readonly Id[]): Id {
  const base = `custom-${slug(name) || 'item'}`;
  if (!existing.includes(base)) return base;
  let n = 2;
  while (existing.includes(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** Catalog parts that travel with a project file. */
export interface CatalogExtract {
  connectors: ConnectorSpec[];
  cableTypes: CableTypeSpec[];
  standardLengths: StandardLengths[];
}

/** Catalog entries referenced by a plan, for embedding into a project file. */
export function extractUsedCatalog(
  catalog: Catalog,
  user: CatalogUser,
  consumerTypes: readonly ConsumerType[],
): CatalogExtract {
  const usage = catalogUsage(catalog, [user], consumerTypes);
  const connectors = catalog.connectors.filter((c) => usage.connectors.has(c.id));
  const voltages = usedVoltages(connectors);
  return {
    connectors,
    cableTypes: catalog.cableTypes.filter((c) => usage.cableTypes.has(c.id)),
    standardLengths: catalog.standardLengths.filter((s) => voltages.has(s.voltage)),
  };
}

/**
 * Add entries the catalog does not have yet (matched by id, lengths by voltage). Existing
 * entries are kept as they are: the local catalog wins.
 */
export function mergeCatalog(
  catalog: Catalog,
  incoming: Partial<CatalogExtract>,
): { catalog: Catalog; added: number } {
  const connectors = (incoming.connectors ?? []).filter(
    (c) => !catalog.connectors.some((e) => e.id === c.id),
  );
  const cableTypes = (incoming.cableTypes ?? []).filter(
    (c) => !catalog.cableTypes.some((e) => e.id === c.id),
  );
  const standardLengths = (incoming.standardLengths ?? []).filter(
    (s) => !catalog.standardLengths.some((e) => e.voltage === s.voltage),
  );
  const added = connectors.length + cableTypes.length + standardLengths.length;
  if (added === 0) return { catalog, added };
  return {
    catalog: {
      ...catalog,
      connectors: [...catalog.connectors, ...connectors],
      cableTypes: [...catalog.cableTypes, ...cableTypes],
      standardLengths: [...catalog.standardLengths, ...standardLengths],
    },
    added,
  };
}

/**
 * Back to the default catalog. Custom connectors and cables that are still in use are kept
 * (with the standard lengths of their voltage), so the plan stays valid.
 */
export function resetCatalog(current: Catalog, defaults: Catalog, usage: CatalogUsage): Catalog {
  const keptConnectors = current.connectors.filter(
    (c) => usage.connectors.has(c.id) && !defaults.connectors.some((d) => d.id === c.id),
  );
  const keptCables = current.cableTypes.filter(
    (c) => usage.cableTypes.has(c.id) && !defaults.cableTypes.some((d) => d.id === c.id),
  );
  const voltages = usedVoltages(keptConnectors);
  const keptLengths = current.standardLengths.filter(
    (s) =>
      voltages.has(s.voltage) && !defaults.standardLengths.some((d) => d.voltage === s.voltage),
  );
  return {
    ...defaults,
    connectors: [...defaults.connectors, ...keptConnectors],
    cableTypes: [...defaults.cableTypes, ...keptCables],
    standardLengths: [...defaults.standardLengths, ...keptLengths],
  };
}

// ---------------------------------------------------------------------------------------------
// Parsing stored data

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

export function isConnectorSpec(v: unknown): v is ConnectorSpec {
  return (
    isObj(v) &&
    isStr(v.id) &&
    isStr(v.name) &&
    (v.family === 'CEE' || v.family === 'Schuko') &&
    isNum(v.voltage) &&
    (v.phases === 1 || v.phases === 3) &&
    isNum(v.poles) &&
    isNum(v.ratedCurrent)
  );
}

export function isCableTypeSpec(v: unknown): v is CableTypeSpec {
  return (
    isObj(v) &&
    isStr(v.id) &&
    isStr(v.name) &&
    isNum(v.cores) &&
    isNum(v.crossSection) &&
    isNum(v.ampacity)
  );
}

export function isStandardLengths(v: unknown): v is StandardLengths {
  return isObj(v) && isNum(v.voltage) && Array.isArray(v.lengths) && v.lengths.every(isNum);
}

function isBreakerSpec(v: unknown): v is BreakerSpec {
  return (
    isObj(v) &&
    isNum(v.ratedCurrent) &&
    (v.characteristic === 'B' || v.characteristic === 'C' || v.characteristic === 'D')
  );
}

function isArrayOf<T>(v: unknown, guard: (x: unknown) => x is T): v is T[] {
  return Array.isArray(v) && v.every(guard);
}

/**
 * Parse a stored catalog. Settings missing in older data are filled from `fallback`.
 * Returns null when the data is malformed or the catalog would not be usable.
 */
export function parseCatalog(data: unknown, fallback: Catalog): Catalog | null {
  if (!isObj(data)) return null;
  const { connectors, cableTypes, breakers, standardLengths, settings, defaults } = data;
  // Catalogs stored before furniture existed get the default furniture types.
  const furnitureTypes = data.furnitureTypes ?? fallback.furnitureTypes;
  if (
    !isArrayOf(connectors, isConnectorSpec) ||
    !isArrayOf(cableTypes, isCableTypeSpec) ||
    !isArrayOf(breakers, isBreakerSpec) ||
    !isArrayOf(standardLengths, isStandardLengths) ||
    !isObj(settings) ||
    !isObj(defaults) ||
    !isArrayOf(furnitureTypes, isFurnitureType)
  ) {
    return null;
  }
  const mergedSettings = { ...fallback.settings };
  for (const key of Object.keys(mergedSettings) as (keyof PlanningSettings)[]) {
    const value = settings[key];
    if (isNum(value)) mergedSettings[key] = value;
  }
  const d = defaults;
  const mergedDefaults: ElementDefaults = {
    sourceConnectorId: isStr(d.sourceConnectorId)
      ? d.sourceConnectorId
      : fallback.defaults.sourceConnectorId,
    distributorInputConnectorId: isStr(d.distributorInputConnectorId)
      ? d.distributorInputConnectorId
      : fallback.defaults.distributorInputConnectorId,
    distributorOutputConnectorIds: isArrayOf(d.distributorOutputConnectorIds, isStr)
      ? d.distributorOutputConnectorIds
      : fallback.defaults.distributorOutputConnectorIds,
    consumerPlugConnectorId: isStr(d.consumerPlugConnectorId)
      ? d.consumerPlugConnectorId
      : fallback.defaults.consumerPlugConnectorId,
    consumerPower: isNum(d.consumerPower) ? d.consumerPower : fallback.defaults.consumerPower,
    consumerPowerFactor: isNum(d.consumerPowerFactor)
      ? d.consumerPowerFactor
      : fallback.defaults.consumerPowerFactor,
    stripConnectorId: isStr(d.stripConnectorId)
      ? d.stripConnectorId
      : fallback.defaults.stripConnectorId,
  };
  const catalog: Catalog = {
    connectors,
    cableTypes,
    breakers,
    standardLengths,
    settings: mergedSettings,
    defaults: mergedDefaults,
    furnitureTypes,
  };
  return validateCatalog(catalog).length === 0 ? catalog : null;
}

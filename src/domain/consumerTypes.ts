import type { Catalog } from './catalog';
import { findConnector } from './catalog';
import type { Consumer, ConsumerType, Id, PlanNode } from './model';
import type { NewNodeParams } from './nodes';

/** Copy the electrical parameters and icon of a type into a consumer instance. */
export function applyConsumerType(
  catalog: Catalog,
  consumer: Consumer,
  type: ConsumerType,
): Consumer {
  const plug = findConnector(catalog, type.plugConnectorId);
  return {
    ...consumer,
    typeId: type.id,
    icon: type.icon,
    plugConnectorId: plug.id,
    phases: plug.phases,
    power: type.power,
    powerFactor: type.powerFactor,
  };
}

export function createConsumerFromType(
  catalog: Catalog,
  type: ConsumerType,
  params: NewNodeParams,
): Consumer {
  return applyConsumerType(
    catalog,
    {
      kind: 'consumer',
      ...params,
      typeId: type.id,
      icon: type.icon,
      plugConnectorId: type.plugConnectorId,
      phases: 1,
      power: type.power,
      powerFactor: type.powerFactor,
    },
    type,
  );
}

/** Update all instances of a type after the type was edited. */
export function syncConsumersWithType(
  catalog: Catalog,
  nodes: readonly PlanNode[],
  type: ConsumerType,
): PlanNode[] {
  return nodes.map((n) =>
    n.kind === 'consumer' && n.typeId === type.id ? applyConsumerType(catalog, n, type) : n,
  );
}

export function countTypeUsage(nodes: readonly PlanNode[], typeId: Id): number {
  return nodes.filter((n) => n.kind === 'consumer' && n.typeId === typeId).length;
}

export type ConsumerTypeProblem = 'name-empty' | 'unknown-plug' | 'power' | 'power-factor';

export function validateConsumerType(catalog: Catalog, type: ConsumerType): ConsumerTypeProblem[] {
  const problems: ConsumerTypeProblem[] = [];
  if (type.name.trim() === '') problems.push('name-empty');
  if (!catalog.connectors.some((c) => c.id === type.plugConnectorId)) problems.push('unknown-plug');
  if (!(Number.isFinite(type.power) && type.power > 0)) problems.push('power');
  if (!(type.powerFactor > 0 && type.powerFactor <= 1)) problems.push('power-factor');
  return problems;
}

function isConsumerTypeShape(value: unknown): value is ConsumerType {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    typeof v.icon === 'string' &&
    typeof v.plugConnectorId === 'string' &&
    typeof v.power === 'number' &&
    typeof v.powerFactor === 'number'
  );
}

/**
 * Parse a stored library. Invalid entries (wrong shape, unknown plug, bad values) are dropped;
 * returns null when the data is not a list at all.
 */
export function parseConsumerTypes(catalog: Catalog, data: unknown): ConsumerType[] | null {
  if (!Array.isArray(data)) return null;
  return data
    .filter(isConsumerTypeShape)
    .map(({ id, name, icon, plugConnectorId, power, powerFactor }) => ({
      id,
      name,
      icon,
      plugConnectorId,
      power,
      powerFactor,
    }))
    .filter((t) => validateConsumerType(catalog, t).length === 0);
}

/**
 * Name for a type derived from `baseName` by editing a single instance:
 * "Kávovar (upraveno)", then "Kávovar (upraveno 2)", … avoiding names already in use.
 */
export function derivedTypeName(baseName: string, existing: readonly ConsumerType[]): string {
  const root = baseName.replace(/ \(upraveno(?: \d+)?\)$/, '');
  const names = new Set(existing.map((t) => t.name));
  let candidate = `${root} (upraveno)`;
  for (let n = 2; names.has(candidate); n++) {
    candidate = `${root} (upraveno ${n})`;
  }
  return candidate;
}

/** Starting values for a new type derived from a placed consumer. */
export function typeDraftFromConsumer(
  consumer: Consumer,
  id: Id,
  existing: readonly ConsumerType[],
): ConsumerType {
  const base = existing.find((t) => t.id === consumer.typeId);
  return {
    id,
    name: derivedTypeName(base?.name ?? consumer.name, existing),
    icon: consumer.icon,
    plugConnectorId: consumer.plugConnectorId,
    power: consumer.power,
    powerFactor: consumer.powerFactor,
  };
}

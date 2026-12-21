import { reconcileBranches } from '../domain/branches';
import type { Catalog } from '../domain/catalog';
import {
  extractUsedCatalog,
  isCableTypeSpec,
  isConnectorSpec,
  isStandardLengths,
  mergeCatalog,
  type CatalogExtract,
} from '../domain/catalogEdit';
import { parseConsumerTypes } from '../domain/consumerTypes';
import { isFurnitureItem, type FurnitureItem } from '../domain/furniture';
import type { Rect } from '../domain/geometry';
import type { Branch, ConsumerType, PlanNode, Point } from '../domain/model';
import { initialPlanState, type Calibration, type FloorPlan, type PlanState } from './planState';
import { scaleFromCalibration } from '../domain/geometry';
import { DEFAULT_ROUTING, type RoutingSettings } from '../domain/routing';

export const PROJECT_FORMAT = 'festival-power-planner';
export const PROJECT_VERSION = 1;

/** Saved project. The floor plan image is embedded as a data URL. */
export interface ProjectFile {
  format: typeof PROJECT_FORMAT;
  version: number;
  savedAt: string;
  floorPlan: FloorPlan | null;
  calibration: Calibration | null;
  cropRegions: Rect[];
  nodes: PlanNode[];
  branches: Branch[];
  /** Consumer types used in the project, so it opens on another computer too. */
  consumerTypes: ConsumerType[];
  /** Wall detection and routing settings (missing in older files). */
  routing?: RoutingSettings;
  /** Catalog entries used in the project (custom connectors/cables travel with it). */
  catalog?: CatalogExtract;
  /** Tents, tables etc. (missing in older files). */
  furniture?: FurnitureItem[];
}

export function serializeProject(
  state: PlanState,
  library: readonly ConsumerType[],
  catalog: Catalog,
  now: Date = new Date(),
): ProjectFile {
  const usedTypeIds = new Set(
    state.nodes.flatMap((n) => (n.kind === 'consumer' ? [n.typeId] : [])),
  );
  const consumerTypes = library.filter((t) => usedTypeIds.has(t.id));
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    savedAt: now.toISOString(),
    floorPlan: state.floorPlan,
    calibration: state.calibration,
    cropRegions: state.cropRegions,
    nodes: state.nodes,
    branches: state.branches,
    consumerTypes,
    routing: state.routing,
    catalog: extractUsedCatalog(catalog, state, consumerTypes),
    furniture: state.furniture,
  };
}

export type ProjectProblem =
  'not-a-project' | 'newer-version' | 'invalid-data' | 'unknown-reference';

export type ParsedProject =
  | {
      ok: true;
      state: PlanState;
      consumerTypes: ConsumerType[];
      /** Local catalog extended with entries embedded in the project that it lacked. */
      catalog: Catalog;
      catalogAdded: number;
    }
  | { ok: false; problem: ProjectProblem };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isPoint = (v: unknown): v is Point => isObj(v) && isNum(v.x) && isNum(v.y);
const isRect = (v: unknown): v is Rect =>
  isObj(v) && isNum(v.x) && isNum(v.y) && isNum(v.width) && isNum(v.height);

function isFloorPlan(v: unknown): v is FloorPlan {
  return (
    isObj(v) &&
    isStr(v.src) &&
    v.src.startsWith('data:image/') &&
    isNum(v.width) &&
    isNum(v.height) &&
    isStr(v.fileName) &&
    (v.sourceKind === 'image' || v.sourceKind === 'pdf') &&
    (v.pdfData === undefined || (isStr(v.pdfData) && v.pdfData.startsWith('data:application/pdf')))
  );
}

function isCalibration(v: unknown): v is Calibration {
  return isObj(v) && isPoint(v.a) && isPoint(v.b) && isNum(v.realLength) && v.realLength > 0;
}

function connectorIdsOf(node: PlanNode): string[] {
  switch (node.kind) {
    case 'source':
      return [node.connectorId];
    case 'distributor':
      return [node.inputConnectorId, ...node.outputs.map((o) => o.socketConnectorId)];
    case 'consumer':
      return [node.plugConnectorId];
  }
}

function isNode(v: unknown): v is PlanNode {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.name) || !isPoint(v.position)) return false;
  switch (v.kind) {
    case 'source':
      return (
        isStr(v.connectorId) &&
        isNum(v.voltage) &&
        isNum(v.maxCurrent) &&
        (v.phases === 1 || v.phases === 3)
      );
    case 'distributor':
      return (
        (v.strip === undefined || typeof v.strip === 'boolean') &&
        isStr(v.inputConnectorId) &&
        Array.isArray(v.outputs) &&
        v.outputs.every(
          (o) =>
            isObj(o) &&
            isStr(o.id) &&
            isStr(o.socketConnectorId) &&
            isNum(o.breakerCurrent) &&
            ['L1', 'L2', 'L3', 'L123'].includes(String(o.phase)),
        )
      );
    case 'consumer':
      return (
        isStr(v.typeId) &&
        isStr(v.icon) &&
        isStr(v.plugConnectorId) &&
        isNum(v.power) &&
        v.power >= 0 &&
        isNum(v.powerFactor) &&
        v.powerFactor > 0 &&
        v.powerFactor <= 1 &&
        (v.phases === 1 || v.phases === 3)
      );
    default:
      return false;
  }
}

function isBranch(v: unknown): v is Branch {
  return (
    isObj(v) &&
    isStr(v.id) &&
    isObj(v.from) &&
    isStr(v.from.nodeId) &&
    (v.from.outputId === undefined || isStr(v.from.outputId)) &&
    isObj(v.to) &&
    isStr(v.to.nodeId) &&
    Array.isArray(v.route) &&
    v.route.every(isPoint) &&
    isStr(v.cableTypeId) &&
    isStr(v.fromConnectorId) &&
    isStr(v.toConnectorId) &&
    (v.override === undefined ||
      (isObj(v.override) &&
        (v.override.requiredLength === undefined || isNum(v.override.requiredLength)) &&
        (v.override.pieces === undefined ||
          (Array.isArray(v.override.pieces) && v.override.pieces.every(isNum)))))
  );
}

function parseRouting(v: unknown): RoutingSettings | null {
  if (v === undefined) return DEFAULT_ROUTING;
  if (!isObj(v)) return null;
  const bool = (x: unknown, d: boolean) => (typeof x === 'boolean' ? x : d);
  const num = (x: unknown, d: number) => (isNum(x) ? x : d);
  const walls = v.walls ?? [];
  const passages = v.passages ?? [];
  if (!Array.isArray(walls) || !walls.every((w) => Array.isArray(w) && w.every(isPoint)))
    return null;
  if (!Array.isArray(passages) || !passages.every(isRect)) return null;
  return {
    autoDetect: bool(v.autoDetect, DEFAULT_ROUTING.autoDetect),
    // Older files carry a `sensitivity` instead; it no longer applies.
    wallStroke: isNum(v.wallStroke) && v.wallStroke > 0 ? v.wallStroke : null,
    cellSize: num(v.cellSize, DEFAULT_ROUTING.cellSize) > 0 ? num(v.cellSize, 0.1) : 0.1,
    autoRoute: bool(v.autoRoute, DEFAULT_ROUTING.autoRoute),
    walls: walls as Point[][],
    passages,
  };
}

function parseCatalogExtract(v: unknown): Partial<CatalogExtract> | null {
  if (v === undefined) return {};
  if (!isObj(v)) return null;
  const { connectors, cableTypes, standardLengths } = v;
  const ok =
    Array.isArray(connectors) &&
    connectors.every(isConnectorSpec) &&
    Array.isArray(cableTypes) &&
    cableTypes.every(isCableTypeSpec) &&
    Array.isArray(standardLengths) &&
    standardLengths.every(isStandardLengths);
  return ok ? { connectors, cableTypes, standardLengths } : null;
}

/**
 * Validate and load a project file. References must exist in the local catalog or in the
 * catalog entries embedded in the file.
 */
export function parseProject(localCatalog: Catalog, data: unknown): ParsedProject {
  if (!isObj(data) || data.format !== PROJECT_FORMAT || !isNum(data.version)) {
    return { ok: false, problem: 'not-a-project' };
  }
  if (data.version > PROJECT_VERSION) return { ok: false, problem: 'newer-version' };

  const { floorPlan, calibration, cropRegions, nodes, branches, consumerTypes } = data;
  if (
    !(floorPlan === null || isFloorPlan(floorPlan)) ||
    !(calibration === null || isCalibration(calibration)) ||
    !Array.isArray(cropRegions) ||
    !cropRegions.every(isRect) ||
    !Array.isArray(nodes) ||
    !nodes.every(isNode) ||
    !Array.isArray(branches) ||
    !branches.every(isBranch)
  ) {
    return { ok: false, problem: 'invalid-data' };
  }
  const furniture = data.furniture ?? [];
  if (!Array.isArray(furniture) || !furniture.every(isFurnitureItem)) {
    return { ok: false, problem: 'invalid-data' };
  }
  const embedded = parseCatalogExtract(data.catalog);
  const routing = parseRouting(data.routing);
  if (!embedded || !routing) return { ok: false, problem: 'invalid-data' };
  const { catalog, added } = mergeCatalog(localCatalog, embedded);

  const connectorIds = new Set(catalog.connectors.map((c) => c.id));
  const cableIds = new Set(catalog.cableTypes.map((c) => c.id));
  const unknown =
    nodes.some((n) => connectorIdsOf(n).some((id) => !connectorIds.has(id))) ||
    branches.some((b) => !cableIds.has(b.cableTypeId));
  if (unknown) return { ok: false, problem: 'unknown-reference' };

  const state: PlanState = {
    ...initialPlanState,
    floorPlan,
    calibration,
    scale: calibration
      ? scaleFromCalibration(calibration.a, calibration.b, calibration.realLength)
      : null,
    cropRegions,
    nodes,
    branches: reconcileBranches(nodes, branches),
    routing,
    furniture,
  };
  return {
    ok: true,
    state,
    consumerTypes: parseConsumerTypes(catalog, consumerTypes) ?? [],
    catalog,
    catalogAdded: added,
  };
}

/** File name for downloading, e.g. "hala-a-2026-12-20.fpp.json". */
export function projectFileName(state: PlanState, now: Date = new Date()): string {
  const base = (state.floorPlan?.fileName ?? 'projekt')
    .replace(/\.[^.]+$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${base || 'projekt'}-${now.toISOString().slice(0, 10)}.fpp.json`;
}

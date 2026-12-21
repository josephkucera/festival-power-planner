import { clipRect, scaleFromCalibration, type Rect } from '../domain/geometry';
import type { Catalog } from '../domain/catalog';
import { reconcileBranches } from '../domain/branches';
import { syncConsumersWithType } from '../domain/consumerTypes';
import {
  syncFurnitureWithTypes,
  type FurnitureItem,
  type FurnitureType,
} from '../domain/furniture';
import type { Branch, ConsumerType, Id, PlanNode, Point, Scale } from '../domain/model';
import { withHistory } from './history';
import { DEFAULT_ROUTING, type RoutingSettings } from '../domain/routing';
import type { StripChange } from '../domain/strips';

export interface FloorPlan {
  /** Image data URL (PDF pages are rasterized to PNG). */
  src: string;
  /** Size in image pixels; all plan coordinates use this pixel space. */
  width: number;
  height: number;
  fileName: string;
  sourceKind: 'image' | 'pdf';
  /** 1-based page number and page count for PDF sources. */
  page?: { number: number; count: number };
  /**
   * The source PDF as a data URL, used to render sharp details when zoomed in beyond the
   * raster resolution. Absent for images and projects saved before it was added.
   */
  pdfData?: string;
}

export interface Calibration {
  a: Point;
  b: Point;
  /** Real length of the segment a–b in m. */
  realLength: number;
}

export interface PlanState {
  floorPlan: FloorPlan | null;
  calibration: Calibration | null;
  scale: Scale | null;
  /**
   * Visible parts of the floor plan in plan pixels. Empty = the whole plan is visible.
   * Cropping only masks the image, so plan coordinates and the scale stay valid.
   */
  cropRegions: Rect[];
  /** Placed sources, distribution boards and consumers (positions in plan pixels). */
  nodes: PlanNode[];
  /** Cables between nodes. */
  branches: Branch[];
  /** Wall detection and cable routing settings, hand-drawn walls and passages. */
  routing: RoutingSettings;
  /** Tents, tables and other furniture (independent of the electrical network). */
  furniture: FurnitureItem[];
}

export type PlanAction =
  | { type: 'floorPlanLoaded'; floorPlan: FloorPlan }
  | { type: 'calibrationSet'; calibration: Calibration }
  | { type: 'calibrationCleared' }
  | { type: 'cropRegionAdded'; region: Rect; replace: boolean }
  | { type: 'cropRegionRemoved'; index: number }
  | { type: 'cropCleared' }
  | { type: 'nodeAdded'; node: PlanNode }
  | { type: 'nodeUpdated'; node: PlanNode }
  | { type: 'nodeRemoved'; id: Id }
  /** A library type was edited: update all its instances. */
  | { type: 'consumerTypeUpdated'; consumerType: ConsumerType; catalog: Catalog }
  | { type: 'branchAdded'; branch: Branch }
  | { type: 'branchUpdated'; branch: Branch }
  | { type: 'branchRemoved'; id: Id }
  /** Several nodes moved together, e.g. a strip with its consumers (one undo step). */
  | { type: 'nodesMoved'; moves: { id: Id; position: Point }[] }
  /** A power strip replaces several cables (one undo step). */
  | { type: 'stripInserted'; change: StripChange }
  /** New routes for several branches at once (one undo step). */
  | { type: 'branchRoutesSet'; routes: { id: Id; route: Point[] }[] }
  | { type: 'routingChanged'; patch: Partial<Omit<RoutingSettings, 'walls' | 'passages'>> }
  | { type: 'wallAdded'; wall: Point[] }
  | { type: 'wallRemoved'; index: number }
  | { type: 'passageAdded'; rect: Rect }
  | { type: 'passageRemoved'; index: number }
  | { type: 'furnitureAdded'; item: FurnitureItem }
  | { type: 'furnitureUpdated'; item: FurnitureItem }
  | { type: 'furnitureRemoved'; id: Id }
  /** Furniture types were edited: placed pieces take over name, shape and size. */
  | { type: 'furnitureTypesUpdated'; types: FurnitureType[] }

  /** Replace everything with a loaded project. */
  | { type: 'projectLoaded'; state: PlanState };

export const initialPlanState: PlanState = {
  floorPlan: null,
  calibration: null,
  scale: null,
  cropRegions: [],
  nodes: [],
  branches: [],
  routing: DEFAULT_ROUTING,
  furniture: [],
};

function reduce(state: PlanState, action: PlanAction): PlanState {
  switch (action.type) {
    case 'floorPlanLoaded':
      // Every uploaded floor plan (or PDF page) starts a new project.
      return { ...initialPlanState, floorPlan: action.floorPlan };
    case 'calibrationSet': {
      const { a, b, realLength } = action.calibration;
      return {
        ...state,
        calibration: action.calibration,
        scale: scaleFromCalibration(a, b, realLength),
      };
    }
    case 'calibrationCleared':
      return { ...state, calibration: null, scale: null };
    case 'cropRegionAdded': {
      if (!state.floorPlan) return state;
      const bounds = { x: 0, y: 0, width: state.floorPlan.width, height: state.floorPlan.height };
      const region = clipRect(action.region, bounds);
      if (!region) return state;
      return {
        ...state,
        cropRegions: action.replace ? [region] : [...state.cropRegions, region],
      };
    }
    case 'cropRegionRemoved':
      return { ...state, cropRegions: state.cropRegions.filter((_, i) => i !== action.index) };
    case 'cropCleared':
      return { ...state, cropRegions: [] };
    case 'nodeAdded':
      return { ...state, nodes: [...state.nodes, action.node] };
    case 'nodeUpdated':
      return {
        ...state,
        nodes: state.nodes.map((n) => (n.id === action.node.id ? action.node : n)),
      };
    case 'projectLoaded':
      return action.state;
    case 'branchAdded':
      return { ...state, branches: [...state.branches, action.branch] };
    case 'branchUpdated':
      return {
        ...state,
        branches: state.branches.map((b) => (b.id === action.branch.id ? action.branch : b)),
      };
    case 'branchRemoved':
      return { ...state, branches: state.branches.filter((b) => b.id !== action.id) };
    case 'nodesMoved': {
      const moves = new Map(action.moves.map((m) => [m.id, m.position]));
      return {
        ...state,
        nodes: state.nodes.map((n) => {
          const position = moves.get(n.id);
          return position ? { ...n, position } : n;
        }),
      };
    }
    case 'stripInserted': {
      const removed = new Set(action.change.removedBranchIds);
      return {
        ...state,
        nodes: [...state.nodes, action.change.strip],
        branches: [...state.branches.filter((b) => !removed.has(b.id)), ...action.change.branches],
      };
    }
    case 'nodeRemoved':
      return { ...state, nodes: state.nodes.filter((n) => n.id !== action.id) };
    case 'branchRoutesSet': {
      const routes = new Map(action.routes.map((r) => [r.id, r.route]));
      return {
        ...state,
        branches: state.branches.map((b) => {
          const route = routes.get(b.id);
          return route ? { ...b, route } : b;
        }),
      };
    }
    case 'routingChanged':
      return { ...state, routing: { ...state.routing, ...action.patch } };
    case 'wallAdded':
      if (action.wall.length < 2) return state;
      return {
        ...state,
        routing: { ...state.routing, walls: [...state.routing.walls, action.wall] },
      };
    case 'wallRemoved':
      return {
        ...state,
        routing: {
          ...state.routing,
          walls: state.routing.walls.filter((_, i) => i !== action.index),
        },
      };
    case 'passageAdded':
      return {
        ...state,
        routing: { ...state.routing, passages: [...state.routing.passages, action.rect] },
      };
    case 'passageRemoved':
      return {
        ...state,
        routing: {
          ...state.routing,
          passages: state.routing.passages.filter((_, i) => i !== action.index),
        },
      };
    case 'furnitureAdded':
      return { ...state, furniture: [...state.furniture, action.item] };
    case 'furnitureUpdated':
      return {
        ...state,
        furniture: state.furniture.map((f) => (f.id === action.item.id ? action.item : f)),
      };
    case 'furnitureRemoved':
      return { ...state, furniture: state.furniture.filter((f) => f.id !== action.id) };
    case 'furnitureTypesUpdated': {
      const furniture = syncFurnitureWithTypes(state.furniture, action.types);
      return furniture === state.furniture ? state : { ...state, furniture };
    }
    case 'consumerTypeUpdated':
      return {
        ...state,
        nodes: syncConsumersWithType(action.catalog, state.nodes, action.consumerType),
      };
  }
}

export function planReducer(state: PlanState, action: PlanAction): PlanState {
  const next = reduce(state, action);
  // Branches must follow node changes: removed nodes/outputs and changed connectors.
  if (next.nodes !== state.nodes) {
    return { ...next, branches: reconcileBranches(next.nodes, next.branches) };
  }
  return next;
}

/** Plan reducer with undo/redo. Loading a plan clears the history. */
export const planHistoryReducer = withHistory(planReducer, {
  limit: 100,
  resets: (a) => a.type === 'floorPlanLoaded' || a.type === 'projectLoaded',
  // Library types live outside the plan: an edited type applies to every snapshot.
  appliesEverywhere: (a) => a.type === 'consumerTypeUpdated' || a.type === 'furnitureTypesUpdated',
  // Typing a name or dragging the same element in quick succession is one undo step.
  coalesceKey: (a) => {
    if (a.type === 'nodeUpdated') return `node:${a.node.id}`;
    if (a.type === 'branchUpdated') return `branch:${a.branch.id}`;
    if (a.type === 'furnitureUpdated') return `furniture:${a.item.id}`;
    // Dragging a slider is one step.
    if (a.type === 'routingChanged') return `routing:${Object.keys(a.patch).join(',')}`;
    return null;
  },
});

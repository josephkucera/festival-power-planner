import { clipRect, scaleFromCalibration, type Rect } from '../domain/geometry';
import type { Id, PlanNode, Point, Scale } from '../domain/model';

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
  | { type: 'nodeRemoved'; id: Id };

export const initialPlanState: PlanState = {
  floorPlan: null,
  calibration: null,
  scale: null,
  cropRegions: [],
  nodes: [],
};

export function planReducer(state: PlanState, action: PlanAction): PlanState {
  switch (action.type) {
    case 'floorPlanLoaded':
      // A new floor plan has its own pixel space, so the old scale and crop no longer apply.
      // Nodes are kept so that re-uploading an updated plan does not lose the work.
      return {
        ...state,
        floorPlan: action.floorPlan,
        calibration: null,
        scale: null,
        cropRegions: [],
      };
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
    case 'nodeRemoved':
      return { ...state, nodes: state.nodes.filter((n) => n.id !== action.id) };
  }
}

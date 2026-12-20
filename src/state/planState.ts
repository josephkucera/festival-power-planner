import { scaleFromCalibration } from '../domain/geometry';
import type { Point, Scale } from '../domain/model';

export interface FloorPlan {
  /** Image data URL (PDF pages are rasterized to PNG). */
  src: string;
  /** Size in image pixels; all plan coordinates use this pixel space. */
  width: number;
  height: number;
  fileName: string;
  sourceKind: 'image' | 'pdf';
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
}

export type PlanAction =
  | { type: 'floorPlanLoaded'; floorPlan: FloorPlan }
  | { type: 'calibrationSet'; calibration: Calibration }
  | { type: 'calibrationCleared' };

export const initialPlanState: PlanState = {
  floorPlan: null,
  calibration: null,
  scale: null,
};

export function planReducer(state: PlanState, action: PlanAction): PlanState {
  switch (action.type) {
    case 'floorPlanLoaded':
      // A new floor plan has its own pixel space, so the old scale no longer applies.
      return { ...state, floorPlan: action.floorPlan, calibration: null, scale: null };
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
  }
}

import type { Point } from '../domain/model';

/** Stage transform: screen = plan × scale + offset. */
export interface View {
  x: number;
  y: number;
  scale: number;
}

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 20;

export function clampZoom(scale: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
}

/** Zoom by `factor` while keeping the plan point under `pointer` (screen px) fixed. */
export function zoomAt(view: View, pointer: Point, factor: number): View {
  const scale = clampZoom(view.scale * factor);
  const planX = (pointer.x - view.x) / view.scale;
  const planY = (pointer.y - view.y) / view.scale;
  return { scale, x: pointer.x - planX * scale, y: pointer.y - planY * scale };
}

/** View that fits a content box (plan px) into a container, centred, with padding in screen px. */
export function fitView(
  content: { x?: number; y?: number; width: number; height: number },
  container: { width: number; height: number },
  padding = 24,
): View {
  if (content.width <= 0 || content.height <= 0) {
    return { x: 0, y: 0, scale: 1 };
  }
  const availableW = Math.max(1, container.width - 2 * padding);
  const availableH = Math.max(1, container.height - 2 * padding);
  const scale = clampZoom(Math.min(availableW / content.width, availableH / content.height));
  return {
    scale,
    x: (container.width - content.width * scale) / 2 - (content.x ?? 0) * scale,
    y: (container.height - content.height * scale) / 2 - (content.y ?? 0) * scale,
  };
}

/** The parts of a WheelEvent that decide what it does. */
export interface WheelInput {
  deltaX: number;
  deltaY: number;
  /** 0 = pixels, 1 = lines, 2 = pages. */
  deltaMode: number;
  ctrlKey: boolean;
  metaKey?: boolean;
  /** Legacy `wheelDeltaY`, when the browser provides it. */
  wheelDeltaY?: number | undefined;
}

export type WheelAction =
  { kind: 'zoom'; factor: number } | { kind: 'pan'; dx: number; dy: number };

/** Zoom per mouse-wheel notch (was 1.1, which felt too fast). */
export const WHEEL_ZOOM_STEP = 1.06;
/** Pinch sensitivity: zoom factor = exp(-deltaY × this). */
const PINCH_SENSITIVITY = 0.006;
/** Limit for one pinch event, so a burst of large deltas does not jump. */
const MAX_PINCH_FACTOR = 1.25;

/**
 * Tells a trackpad two-finger scroll from a mouse wheel. Trackpads send pixel deltas,
 * often horizontal ones, and browsers report their legacy `wheelDeltaY` as exactly −3 × deltaY;
 * a mouse wheel sends notches (±120 legacy units, or line/page deltas).
 */
export function isTrackpadScroll(e: WheelInput): boolean {
  if (e.deltaMode !== 0) return false;
  if (e.deltaX !== 0) return true;
  if (e.wheelDeltaY !== undefined && e.wheelDeltaY !== 0) {
    return e.wheelDeltaY === -3 * e.deltaY;
  }
  return Math.abs(e.deltaY) < 50;
}

/**
 * What a wheel event does to the view: a pinch (reported with ctrlKey) or Ctrl/⌘ + wheel
 * zooms smoothly, a two-finger trackpad scroll pans, a mouse wheel zooms by one step.
 */
export function wheelAction(e: WheelInput): WheelAction {
  if (e.ctrlKey || e.metaKey) {
    const factor = Math.exp(-e.deltaY * PINCH_SENSITIVITY);
    return {
      kind: 'zoom',
      factor: Math.min(MAX_PINCH_FACTOR, Math.max(1 / MAX_PINCH_FACTOR, factor)),
    };
  }
  if (isTrackpadScroll(e)) return { kind: 'pan', dx: -e.deltaX, dy: -e.deltaY };
  if (e.deltaY === 0) return { kind: 'zoom', factor: 1 };
  return { kind: 'zoom', factor: e.deltaY < 0 ? WHEEL_ZOOM_STEP : 1 / WHEEL_ZOOM_STEP };
}

/** Slider position (0–1) for a zoom, logarithmic between MIN_ZOOM and MAX_ZOOM. */
export function zoomToSlider(scale: number): number {
  return Math.log(clampZoom(scale) / MIN_ZOOM) / Math.log(MAX_ZOOM / MIN_ZOOM);
}

/** Zoom for a slider position (0–1). */
export function sliderToZoom(t: number): number {
  return clampZoom(MIN_ZOOM * Math.pow(MAX_ZOOM / MIN_ZOOM, Math.min(1, Math.max(0, t))));
}

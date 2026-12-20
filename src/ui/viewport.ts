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

import { useEffect, useMemo, useState } from 'react';
import {
  buildObstacleGrid,
  gridCellPx,
  type ObstacleGrid,
  type RoutingSettings,
} from '../../domain/routing';
import type { Rect } from '../../domain/geometry';
import type { FloorPlan } from '../../state/planState';
import type { Scale } from '../../domain/model';
import { sampleDarkness } from '../floorPlan/obstacles';

/** Thickness of hand-drawn walls in m (or plan px × 3 without a scale). */
const DRAWN_WALL_M = 0.15;

/**
 * Obstacle grid of the current plan: walls detected from the image (computed once per plan
 * and cell size), hand-drawn walls, passages and the crop area.
 */
export function useObstacleGrid(
  floorPlan: FloorPlan | null,
  scale: Scale | null,
  routing: RoutingSettings,
  cropRegions: Rect[],
): { grid: ObstacleGrid | null; analyzing: boolean } {
  const mpp = scale?.metersPerPixel ?? null;
  const cell = floorPlan ? gridCellPx(floorPlan, mpp, routing.cellSize) : 0;
  const cols = floorPlan ? Math.ceil(floorPlan.width / cell) : 0;
  const rows = floorPlan ? Math.ceil(floorPlan.height / cell) : 0;
  const key = floorPlan && routing.autoDetect ? `${floorPlan.src.length}:${cols}x${rows}` : null;

  const [sampled, setSampled] = useState<{
    src: string;
    key: string;
    darkness: Float32Array;
  } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!floorPlan || !key) return;
    let cancelled = false;
    // Let the UI paint first; sampling a large plan takes a moment.
    const timer = setTimeout(() => {
      sampleDarkness(floorPlan.src, cols, rows, cell).then(
        (darkness) => {
          if (!cancelled) setSampled({ src: floorPlan.src, key, darkness });
        },
        (err: unknown) => {
          console.error('Wall detection failed', err);
          if (!cancelled) setFailed(key);
        },
      );
    }, 50);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [floorPlan, key, cols, rows, cell]);

  const darkness =
    sampled && floorPlan && sampled.src === floorPlan.src && sampled.key === key
      ? sampled.darkness
      : null;
  const analyzing = key !== null && darkness === null && failed !== key;

  const grid = useMemo(() => {
    if (!floorPlan || (key && !darkness && failed !== key)) return null;
    return buildObstacleGrid({
      cols,
      rows,
      cell,
      darkness: key ? darkness : null,
      sensitivity: routing.sensitivity,
      passages: routing.passages,
      walls: routing.walls,
      wallThickness: mpp ? DRAWN_WALL_M / mpp : cell * 1.5,
      cropRegions,
    });
  }, [floorPlan, key, darkness, failed, cols, rows, cell, mpp, routing, cropRegions]);

  return { grid, analyzing };
}

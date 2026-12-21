import { useEffect, useMemo, useState } from 'react';
import {
  buildObstacleGrid,
  gridCellPx,
  type ObstacleGrid,
  type RoutingSettings,
} from '../../domain/routing';
import { detectWalls, maskCoverage } from '../../domain/wallDetection';
import type { Rect } from '../../domain/geometry';
import type { FloorPlan } from '../../state/planState';
import type { Scale } from '../../domain/model';
import { analyzePlanInk, type PlanInk } from '../floorPlan/obstacles';

/** Thickness of hand-drawn walls in m (or plan px × 3 without a scale). */
const DRAWN_WALL_M = 0.15;

export interface Obstacles {
  grid: ObstacleGrid | null;
  analyzing: boolean;
  /** Automatically estimated minimum wall stroke in plan px (null if unknown). */
  autoStroke: number | null;
}

/**
 * Obstacle grid of the current plan: walls detected from the image (the plan is analysed
 * once; the stroke threshold and cell size only re-run the cheap steps), hand-drawn walls,
 * passages and the crop area.
 */
export function useObstacleGrid(
  floorPlan: FloorPlan | null,
  scale: Scale | null,
  routing: RoutingSettings,
  cropRegions: Rect[],
): Obstacles {
  const mpp = scale?.metersPerPixel ?? null;
  const cell = floorPlan ? gridCellPx(floorPlan, mpp, routing.cellSize) : 0;
  const cols = floorPlan ? Math.ceil(floorPlan.width / cell) : 0;
  const rows = floorPlan ? Math.ceil(floorPlan.height / cell) : 0;
  const src = floorPlan && routing.autoDetect ? floorPlan.src : null;

  const [analyzed, setAnalyzed] = useState<{ src: string; ink: PlanInk } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    // Let the UI paint first; analysing a large plan takes a moment.
    const timer = setTimeout(() => {
      analyzePlanInk(src).then(
        (ink) => {
          if (!cancelled) setAnalyzed({ src, ink });
        },
        (err: unknown) => {
          console.error('Wall detection failed', err);
          if (!cancelled) setFailed(src);
        },
      );
    }, 50);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [src]);

  const ink = analyzed && analyzed.src === src ? analyzed.ink : null;
  const analyzing = src !== null && ink === null && failed !== src;
  const autoStroke = ink?.image.autoThickness != null ? ink.image.autoThickness / ink.scale : null;
  const stroke = routing.wallStroke ?? autoStroke;

  const coverage = useMemo(() => {
    if (!ink || stroke === null) return null;
    const { image, scale: s } = ink;
    const mask = detectWalls(image, stroke * s);
    return maskCoverage(mask, image.width, image.height, s, cols, rows, cell);
  }, [ink, stroke, cols, rows, cell]);

  const grid = useMemo(() => {
    if (!floorPlan || analyzing) return null;
    return buildObstacleGrid({
      cols,
      rows,
      cell,
      coverage: src ? coverage : null,
      passages: routing.passages,
      walls: routing.walls,
      wallThickness: mpp ? DRAWN_WALL_M / mpp : cell * 1.5,
      cropRegions,
    });
  }, [floorPlan, analyzing, src, coverage, cols, rows, cell, mpp, routing, cropRegions]);

  return { grid, analyzing, autoStroke };
}

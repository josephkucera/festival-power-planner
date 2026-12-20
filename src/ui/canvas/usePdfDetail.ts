import { useEffect, useState } from 'react';
import { clipRect, type Rect } from '../../domain/geometry';
import type { FloorPlan } from '../../state/planState';
import { renderPdfRegion } from '../floorPlan/pdfDetail';
import type { View } from '../viewport';

/** Above this magnification of the plan raster (device px per plan px) details are rendered. */
const DETAIL_FROM = 1.05;
/** Extra area rendered around the visible part, so small pans stay sharp. */
const MARGIN = 0.15;
/** Canvas limits that work in all major browsers. */
const MAX_SIDE = 4096;
const MAX_AREA = 12_000_000;
/** Wait for the view to settle (wheel zoom, panning) before rendering. */
const DEBOUNCE_MS = 150;

export interface PdfDetail {
  plan: FloorPlan;
  /** Rendered region in plan px. */
  region: Rect;
  canvas: HTMLCanvasElement;
}

/**
 * Sharp rendering of the visible part of a PDF floor plan when zoomed in beyond the raster
 * resolution. Returns null when the raster is sharp enough or the plan is not a PDF.
 */
export function usePdfDetail(
  floorPlan: FloorPlan | null,
  view: View,
  size: { width: number; height: number },
): PdfDetail | null {
  const [detail, setDetail] = useState<PdfDetail | null>(null);
  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  const magnified = view.scale * dpr > DETAIL_FROM;

  useEffect(() => {
    if (!floorPlan?.pdfData || !floorPlan.page || !magnified) return;
    if (size.width === 0 || size.height === 0) return;
    const w = size.width / view.scale;
    const h = size.height / view.scale;
    const region = clipRect(
      {
        x: -view.x / view.scale - w * MARGIN,
        y: -view.y / view.scale - h * MARGIN,
        width: w * (1 + 2 * MARGIN),
        height: h * (1 + 2 * MARGIN),
      },
      { x: 0, y: 0, width: floorPlan.width, height: floorPlan.height },
    );
    if (!region) return;
    const pixelScale = Math.min(
      view.scale * dpr,
      MAX_SIDE / region.width,
      MAX_SIDE / region.height,
      Math.sqrt(MAX_AREA / (region.width * region.height)),
    );
    const { pdfData, page } = floorPlan;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      renderPdfRegion({
        data: pdfData,
        pageNumber: page.number,
        planWidth: floorPlan.width,
        region,
        pixelScale,
        signal: controller.signal,
      })
        .then((canvas) => {
          if (canvas) setDetail({ plan: floorPlan, region, canvas });
        })
        .catch((err: unknown) => console.error('PDF detail rendering failed', err));
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [floorPlan, view, size.width, size.height, dpr, magnified]);

  return detail && detail.plan === floorPlan && magnified ? detail : null;
}

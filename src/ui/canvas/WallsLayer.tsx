import { useMemo } from 'react';
import { Circle, Image as KonvaImage, Layer, Line, Rect } from 'react-konva';
import type { Rect as PlanRect } from '../../domain/geometry';
import type { Point } from '../../domain/model';
import type { ObstacleGrid } from '../../domain/routing';
import { RemoveButton } from './RemoveButton';

export const WALL_COLOR = '#e03131';
export const PASSAGE_COLOR = '#2f9e44';

/** Grid as a small image: one pixel per cell, walls red, the rest transparent. */
function gridImage(grid: ObstacleGrid): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = grid.cols;
  canvas.height = grid.rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const image = ctx.createImageData(grid.cols, grid.rows);
  for (let i = 0; i < grid.walls.length; i++) {
    if (grid.walls[i]) {
      image.data[i * 4] = 224;
      image.data[i * 4 + 1] = 49;
      image.data[i * 4 + 2] = 49;
      image.data[i * 4 + 3] = 150;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

interface Props {
  grid: ObstacleGrid | null;
  walls: Point[][];
  passages: PlanRect[];
  /** Wall being drawn (points so far) and the pointer. */
  wallDraft: Point[];
  pointer: Point | null;
  /** Passage being dragged. */
  passageDraft: PlanRect | null;
  dragging: boolean;
  px: number;
  onWallRemove: (index: number) => void;
  onPassageRemove: (index: number) => void;
}

/** Walls tool overlay: detected walls, drawn walls, passages and drafts. */
export function WallsLayer({
  grid,
  walls,
  passages,
  wallDraft,
  pointer,
  passageDraft,
  dragging,
  px,
  onWallRemove,
  onPassageRemove,
}: Props) {
  const image = useMemo(() => (grid ? gridImage(grid) : null), [grid]);
  const draftPoints = [...wallDraft, ...(wallDraft.length > 0 && pointer ? [pointer] : [])];
  return (
    <Layer>
      {image && grid && (
        <KonvaImage
          image={image}
          width={grid.cols * grid.cell}
          height={grid.rows * grid.cell}
          imageSmoothingEnabled={false}
          listening={false}
        />
      )}
      {passages.map((r, i) => (
        <Rect
          key={`p${i}`}
          {...r}
          fill="rgba(47, 158, 68, 0.15)"
          stroke={PASSAGE_COLOR}
          strokeWidth={2 * px}
          dash={[8 * px, 5 * px]}
          listening={false}
        />
      ))}
      {walls.map((w, i) => (
        <Line
          key={`w${i}`}
          points={w.flatMap((p) => [p.x, p.y])}
          stroke={WALL_COLOR}
          strokeWidth={5 * px}
          lineCap="round"
          lineJoin="round"
          listening={false}
        />
      ))}
      {draftPoints.length > 1 && (
        <Line
          points={draftPoints.flatMap((p) => [p.x, p.y])}
          stroke={WALL_COLOR}
          strokeWidth={4 * px}
          dash={[8 * px, 5 * px]}
          lineCap="round"
          listening={false}
        />
      )}
      {wallDraft.map((p, i) => (
        <Circle key={`d${i}`} {...p} radius={4 * px} fill={WALL_COLOR} listening={false} />
      ))}
      {passageDraft && (
        <Rect
          {...passageDraft}
          stroke={PASSAGE_COLOR}
          strokeWidth={2 * px}
          dash={[8 * px, 5 * px]}
          listening={false}
        />
      )}
      {!dragging && wallDraft.length === 0 && (
        <>
          {walls.map((w, i) => {
            const p = w[Math.floor((w.length - 1) / 2)];
            const q = w[Math.floor((w.length - 1) / 2) + 1] ?? p;
            if (!p || !q) return null;
            return (
              <RemoveButton
                key={`wr${i}`}
                x={(p.x + q.x) / 2}
                y={(p.y + q.y) / 2}
                px={px}
                color={WALL_COLOR}
                onRemove={() => onWallRemove(i)}
              />
            );
          })}
          {passages.map((r, i) => (
            <RemoveButton
              key={`pr${i}`}
              x={r.x + r.width}
              y={r.y}
              px={px}
              color={PASSAGE_COLOR}
              onRemove={() => onPassageRemove(i)}
            />
          ))}
        </>
      )}
    </Layer>
  );
}

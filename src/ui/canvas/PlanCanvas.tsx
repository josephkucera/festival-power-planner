import type Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Circle, Group, Image as KonvaImage, Layer, Line, Rect, Stage, Text } from 'react-konva';
import {
  boundingRect,
  rectContains,
  rectFromPoints,
  snapAngle,
  type Rect as PlanRect,
} from '../../domain/geometry';
import type { ObstacleGrid } from '../../domain/routing';
import type { Id, PlanNode, Point } from '../../domain/model';
import type { Calibration, FloorPlan } from '../../state/planState';
import { formatNumber } from '../format';
import { ZoomSlider } from './ZoomSlider';
import { fitView, wheelAction, zoomAt, type View } from '../viewport';
import { useElementSize } from './useElementSize';
import { isPlaceTool, type Tool, type WallMode } from '../tools';
import { BranchShape, type BranchView } from './BranchShape';
import { RemoveButton } from './RemoveButton';
import { WallsLayer } from './WallsLayer';
import { NodeShape } from './NodeShape';
import { useImage } from './useImage';
import { usePdfDetail, type PdfDetail } from './usePdfDetail';

interface Props {
  floorPlan: FloorPlan | null;
  calibration: Calibration | null;
  tool: Tool;
  /** Called when the user has picked both calibration points. */
  onCalibrationSegment: (a: Point, b: Point) => void;
  /** Visible regions of the plan; empty = whole plan. */
  cropRegions: PlanRect[];
  /** A region was dragged; `add` is true when Shift was held. */
  onCropRegion: (region: PlanRect, add: boolean) => void;
  onCropRegionRemove: (index: number) => void;
  nodes: PlanNode[];
  /** Text under each node symbol. */
  nodeLabel: (node: PlanNode) => string;
  /** Size of symbols, labels and cable lines relative to the default (1). */
  markerScale: number;
  /** Show labels of all elements (the selected one always shows its label). */
  showLabels: boolean;
  selectedNodeId: Id | null;
  onSelectNode: (id: Id | null) => void;
  /** Click on empty plan with a placement or branch tool. */
  onPlanClick: (position: Point) => void;
  /** Click on a node with the branch tool. */
  onBranchNode: (id: Id) => void;
  branches: BranchView[];
  selectedBranchId: Id | null;
  onSelectBranch: (id: Id) => void;
  onBranchRouteChange: (id: Id, route: Point[]) => void;
  onBranchContextMenu: (id: Id, client: Point) => void;
  /** Branch being drawn: start node position and waypoints so far. */
  branchDraft: { start: Point; route: Point[] } | null;
  onMoveNode: (id: Id, position: Point) => void;
  onNodeContextMenu: (id: Id, client: Point) => void;
  /** Worst issue severity per node id. */
  nodeStatus: Map<Id, 'error' | 'warning' | 'info'>;
  /** Consumers plugged into each power strip (shown as a count on the strip). */
  nodeCounts?: Map<Id, Id[]>;
  /** Shown when there is no floor plan yet. */
  empty?: ReactNode;
  /** Walls tool: obstacle grid overlay, drawn walls, passages and what a click does. */
  obstacleGrid: ObstacleGrid | null;
  walls: Point[][];
  passages: PlanRect[];
  wallMode: WallMode;
  onWallAdd: (wall: Point[]) => void;
  onWallRemove: (index: number) => void;
  onPassageAdd: (rect: PlanRect) => void;
  onPassageRemove: (index: number) => void;
  /** Receives a function that renders the plan (crop or whole plan plus nodes) as PNG. */
  exportRef?: { current: (() => string | null) | null };
  /** Incremented by the parent to request "fit to screen". */
  fitRequest: number;
  onZoomChange: (zoom: number) => void;
}

const CALIBRATION_COLOR = '#d9480f';
const CROP_COLOR = '#1864ab';
/** A click this close (screen px) to the last wall point finishes the wall. */
const FINISH_RADIUS = 6;
/** Drags shorter than this (screen px) are treated as clicks, not regions. */
const MIN_CROP_DRAG = 4;
/** Opacity of the plan outside the crop while the crop tool is active. */
const OUTSIDE_CROP_OPACITY = 0.3;

export function PlanCanvas({
  floorPlan,
  calibration,
  tool,
  onCalibrationSegment,
  cropRegions,
  onCropRegion,
  onCropRegionRemove,
  nodes,
  nodeLabel,
  markerScale,
  showLabels,

  selectedNodeId,
  onSelectNode,
  onPlanClick,
  onBranchNode,
  branches,
  selectedBranchId,
  onSelectBranch,
  onBranchRouteChange,
  onBranchContextMenu,
  branchDraft,
  onMoveNode,
  onNodeContextMenu,
  nodeStatus,
  nodeCounts,
  exportRef,
  empty,
  obstacleGrid,
  walls,
  passages,
  wallMode,
  onWallAdd,
  onWallRemove,
  onPassageAdd,
  onPassageRemove,
  fitRequest,
  onZoomChange,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const size = useElementSize(containerRef);
  const image = useImage(floorPlan?.src);
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const detail = usePdfDetail(floorPlan, view, size);
  const [draftStart, setDraftStart] = useState<Point | null>(null);
  const [pointer, setPointer] = useState<Point | null>(null);
  const [cropStart, setCropStart] = useState<Point | null>(null);
  /** Wall being drawn with the walls tool. */
  const [wallDraft, setWallDraftState] = useState<Point[]>([]);
  // Konva fires click and dblclick from the same mouseup, before React re-renders, so the
  // handlers read the draft from a ref that is updated immediately.
  const wallDraftRef = useRef<Point[]>([]);
  const setWallDraft = (next: Point[]) => {
    wallDraftRef.current = next;
    setWallDraftState(next);
  };
  useEffect(() => {
    wallDraftRef.current = wallDraft;
  }, [wallDraft]);
  const drawingWall = tool === 'walls' && wallMode === 'wall';
  const lastWallPoint = wallDraft.at(-1);
  /** Plan pointer, snapped to 45° steps while Shift is held when drawing a wall. */
  const wallPoint = (p: Point, shift: boolean) =>
    drawingWall && shift && lastWallPoint ? snapAngle(lastWallPoint, p) : p;

  // Report zoom to the parent (toolbar display).
  useEffect(() => onZoomChange(view.scale), [view.scale, onZoomChange]);

  // Fit the plan when a new plan loads, the container first gets a size, or on request.
  // Done during render (React "adjust state on prop change" pattern), not in an effect.
  const hasSize = size.width > 0 && size.height > 0;
  const [fitted, setFitted] = useState<{ plan: FloorPlan | null; request: number }>({
    plan: null,
    request: fitRequest,
  });
  if (floorPlan && hasSize && (fitted.plan !== floorPlan || fitted.request !== fitRequest)) {
    setFitted({ plan: floorPlan, request: fitRequest });
    setView(fitView(boundingRect(cropRegions) ?? floorPlan, size));
  }

  // Leaving calibration mode discards an unfinished segment.
  const [prevTool, setPrevTool] = useState(tool);
  const [prevWallMode, setPrevWallMode] = useState(wallMode);
  if (tool !== prevTool || wallMode !== prevWallMode) {
    setPrevTool(tool);
    setPrevWallMode(wallMode);
    setDraftStart(null);
    setCropStart(null);
    setWallDraftState([]);
  }

  /** Finish the wall being drawn (needs two distinct points). */
  const finishWall = () => {
    const draft = wallDraftRef.current;
    const points = draft.filter(
      (p, i) =>
        i === 0 ||
        Math.hypot(p.x - (draft[i - 1]?.x ?? 0), p.y - (draft[i - 1]?.y ?? 0)) * view.scale > 3,
    );
    if (points.length >= 2) onWallAdd(points);
    setWallDraft([]);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDraftStart(null);
        setCropStart(null);
        setWallDraft([]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Enter finishes a wall, Backspace removes its last point.
  useEffect(() => {
    if (!drawingWall || wallDraft.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest('input, select, textarea')) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        finishWall();
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        setWallDraft(wallDraftRef.current.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Plan snapshot for printing: crop (or whole plan) extended to all nodes, at good resolution.
  useEffect(() => {
    if (!exportRef) return;
    exportRef.current = () => {
      const stage = stageRef.current;
      if (!stage || !floorPlan) return null;
      const margin = 60;
      const parts: PlanRect[] = [
        boundingRect(cropRegions) ?? {
          x: 0,
          y: 0,
          width: floorPlan.width,
          height: floorPlan.height,
        },
        ...nodes.map((n) => ({
          x: n.position.x - margin,
          y: n.position.y - margin,
          width: 2 * margin,
          height: 2 * margin,
        })),
      ];
      const r = boundingRect(parts);
      if (!r) return null;
      const s = view.scale;
      return stage.toDataURL({
        x: view.x + r.x * s,
        y: view.y + r.y * s,
        width: r.width * s,
        height: r.height * s,
        pixelRatio: Math.min(4, 2400 / (r.width * s)),
      });
    };
  });

  const planPointer = (): Point | null => stageRef.current?.getRelativePointerPosition() ?? null;

  const handleWheel = (e: KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const evt = e.evt as WheelEvent & { wheelDeltaY?: number };
    const action = wheelAction({
      deltaX: evt.deltaX,
      deltaY: evt.deltaY,
      deltaMode: evt.deltaMode,
      ctrlKey: evt.ctrlKey,
      metaKey: evt.metaKey,
      wheelDeltaY: evt.wheelDeltaY,
    });
    if (action.kind === 'pan') {
      setView((v) => ({ ...v, x: v.x + action.dx, y: v.y + action.dy }));
      return;
    }
    const screen = stageRef.current?.getPointerPosition();
    if (!screen) return;
    setView((v) => zoomAt(v, screen, action.factor));
  };

  /** Zoom around the centre of the canvas (slider and its buttons). */
  const zoomToScale = (scale: number) =>
    setView((v) => zoomAt(v, { x: size.width / 2, y: size.height / 2 }, scale / v.scale));

  // Safari reports a trackpad pinch as gesture events instead of ctrl + wheel.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let last = 1;
    const onStart = (e: Event) => {
      e.preventDefault();
      last = 1;
    };
    const onChange = (e: Event) => {
      e.preventDefault();
      const scale = (e as Event & { scale?: number }).scale ?? 1;
      const factor = scale / last;
      last = scale;
      const rect = el.getBoundingClientRect();
      const ge = e as Event & { clientX?: number; clientY?: number };
      const at = {
        x: (ge.clientX ?? rect.left + rect.width / 2) - rect.left,
        y: (ge.clientY ?? rect.top + rect.height / 2) - rect.top,
      };
      setView((v) => zoomAt(v, at, factor));
    };
    el.addEventListener('gesturestart', onStart);
    el.addEventListener('gesturechange', onChange);
    return () => {
      el.removeEventListener('gesturestart', onStart);
      el.removeEventListener('gesturechange', onChange);
    };
  }, []);

  const handleClick = (e: KonvaEventObject<MouseEvent>) => {
    if (e.evt.button !== 0 || !floorPlan) return;
    const p = planPointer();
    if (!p) return;
    if (isPlaceTool(tool) || tool === 'branch') {
      onPlanClick(p);
      return;
    }
    if (tool === 'pan') {
      onSelectNode(null);
      return;
    }
    if (drawingWall) {
      const draft = wallDraftRef.current;
      const last = draft.at(-1);
      // Clicking the last point again (e.g. a double-click) finishes the wall.
      if (last && Math.hypot(p.x - last.x, p.y - last.y) * view.scale <= FINISH_RADIUS) {
        finishWall();
        return;
      }
      setWallDraft([...draft, wallPoint(p, e.evt.shiftKey)]);
      return;
    }
    if (tool !== 'calibrate') return;
    if (!draftStart) {
      setDraftStart(p);
    } else if (p.x !== draftStart.x || p.y !== draftStart.y) {
      onCalibrationSegment(draftStart, p);
      setDraftStart(null);
    }
  };

  const handleMouseDown = (e: KonvaEventObject<MouseEvent>) => {
    const dragsRect = tool === 'crop' || (tool === 'walls' && wallMode === 'passage');
    if (!dragsRect || e.evt.button !== 0 || !floorPlan) return;
    const p = planPointer();
    if (!p) return;
    if (e.evt.altKey && tool === 'crop') {
      // Alt+click removes the topmost region under the cursor.
      const index = cropRegions.findLastIndex((r) => rectContains(r, p));
      if (index >= 0) onCropRegionRemove(index);
      return;
    }
    setCropStart(p);
  };

  // Finish a crop drag on mouseup anywhere, even outside the canvas.
  useEffect(() => {
    if (!cropStart) return;
    const onUp = (e: MouseEvent) => {
      const stage = stageRef.current;
      setCropStart(null);
      if (!stage) return;
      stage.setPointersPositions(e);
      const end = stage.getRelativePointerPosition();
      if (!end) return;
      const region = rectFromPoints(cropStart, end);
      const scale = stage.scaleX();
      if (region.width * scale >= MIN_CROP_DRAG && region.height * scale >= MIN_CROP_DRAG) {
        if (tool === 'crop') onCropRegion(region, e.shiftKey);
        else onPassageAdd(region);
      }
    };
    window.addEventListener('mouseup', onUp);
    return () => window.removeEventListener('mouseup', onUp);
  }, [cropStart, onCropRegion, onPassageAdd, tool]);

  const handleDragEnd = (e: KonvaEventObject<DragEvent>) => {
    if (e.target !== stageRef.current) return;
    setView({ ...view, x: e.target.x(), y: e.target.y() });
  };

  // Keep markers a constant size on screen regardless of zoom.
  const px = 1 / view.scale;
  // Symbols, labels and cables use the user's marker size.
  const markerPx = markerScale / view.scale;

  return (
    <div
      ref={containerRef}
      className={`plan-canvas tool-${tool}`}
      onMouseLeave={() => setPointer(null)}
    >
      {!floorPlan && (
        <div className="plan-canvas-empty">{empty ?? 'Nahrajte půdorys (obrázek nebo PDF).'}</div>
      )}
      {hasSize && (
        <Stage
          ref={stageRef}
          width={size.width}
          height={size.height}
          x={view.x}
          y={view.y}
          scaleX={view.scale}
          scaleY={view.scale}
          draggable={tool === 'pan'}
          onDragEnd={handleDragEnd}
          onWheel={handleWheel}
          onClick={handleClick}
          onMouseDown={handleMouseDown}

          onContextMenu={(e) => e.evt.preventDefault()}
          onMouseMove={(e) => {
            const p = planPointer();
            setPointer(p && wallPoint(p, e.evt.shiftKey));
          }}
        >
          <Layer listening={false}>
            {image && floorPlan && (
              <PlanImage
                image={image}
                floorPlan={floorPlan}
                cropRegions={cropRegions}
                showOutside={tool === 'crop'}
                detail={detail}
              />
            )}
          </Layer>
          {tool === 'walls' && (
            <WallsLayer
              grid={obstacleGrid}
              walls={walls}
              passages={passages}
              wallDraft={wallDraft}
              pointer={pointer}
              passageDraft={cropStart && pointer ? rectFromPoints(cropStart, pointer) : null}
              dragging={cropStart !== null}
              px={px}
              onWallRemove={onWallRemove}
              onPassageRemove={onPassageRemove}
            />
          )}
          {tool === 'crop' && (
            <Layer>
              {cropRegions.map((r, i) => (
                <Rect
                  key={i}
                  {...r}
                  stroke={CROP_COLOR}
                  strokeWidth={2 * px}
                  dash={[8 * px, 5 * px]}
                  listening={false}
                />
              ))}
              {!cropStart &&
                cropRegions.map((r, i) => (
                  <RemoveButton
                    key={i}
                    x={r.x + r.width}
                    y={r.y}
                    px={px}
                    onRemove={() => onCropRegionRemove(i)}
                  />
                ))}
              {cropStart && pointer && (
                <Rect
                  {...rectFromPoints(cropStart, pointer)}
                  stroke={CROP_COLOR}
                  strokeWidth={2 * px}
                  fill="rgba(24, 100, 171, 0.12)"
                />
              )}
            </Layer>
          )}
          <Layer listening={tool === 'pan'}>
            {branches.map((b) => (
              <BranchShape
                key={b.id}
                view={showLabels || b.id === selectedBranchId ? b : { ...b, label: '' }}
                px={markerPx}
                selected={b.id === selectedBranchId}
                editable={tool === 'pan'}
                onSelect={() => onSelectBranch(b.id)}
                onRouteChange={(route) => onBranchRouteChange(b.id, route)}
                onContextMenu={(client) => onBranchContextMenu(b.id, client)}
              />
            ))}
            {branchDraft && (
              <Line
                points={[
                  branchDraft.start,
                  ...branchDraft.route,
                  ...(pointer ? [pointer] : []),
                ].flatMap((q) => [q.x, q.y])}
                stroke="#495057"
                strokeWidth={2 * markerPx}
                dash={[6 * markerPx, 4 * markerPx]}
                listening={false}
              />
            )}
          </Layer>
          <Layer listening={tool !== 'crop' && tool !== 'calibrate' && tool !== 'walls'}>
            {nodes.map((node) => (
              <NodeShape
                key={node.id}
                node={node}
                px={markerPx}
                label={showLabels || node.id === selectedNodeId ? nodeLabel(node) : ''}
                selected={node.id === selectedNodeId}
                draggable={tool === 'pan'}
                onSelect={() => (tool === 'branch' ? onBranchNode(node.id) : onSelectNode(node.id))}
                onMove={(position) => onMoveNode(node.id, position)}
                onContextMenu={(client) => onNodeContextMenu(node.id, client)}
                status={nodeStatus.get(node.id)}
                count={nodeCounts?.get(node.id)?.length ?? 0}
              />
            ))}
          </Layer>
          <Layer listening={false}>
            {calibration && (
              <CalibrationMarker
                a={calibration.a}
                b={calibration.b}
                px={px}
                label={`${formatNumber(calibration.realLength)} m`}
              />
            )}
            {draftStart && pointer && (
              <CalibrationMarker a={draftStart} b={pointer} px={px} dashed />
            )}
            {draftStart && !pointer && (
              <Circle x={draftStart.x} y={draftStart.y} radius={5 * px} fill={CALIBRATION_COLOR} />
            )}
          </Layer>
        </Stage>
      )}
      {floorPlan && hasSize && <ZoomSlider zoom={view.scale} onZoom={zoomToScale} />}
    </div>
  );
}

/** Small × button for removing a crop region; constant size on screen. */
function PlanImage({
  image,
  floorPlan,
  cropRegions,
  showOutside,
  detail,
}: {
  image: HTMLImageElement;
  floorPlan: FloorPlan;
  cropRegions: PlanRect[];
  showOutside: boolean;
  detail: PdfDetail | null;
}) {
  const img = (
    <>
      <KonvaImage image={image} width={floorPlan.width} height={floorPlan.height} />
      {detail && (
        <KonvaImage
          image={detail.canvas}
          x={detail.region.x}
          y={detail.region.y}
          width={detail.region.width}
          height={detail.region.height}
          listening={false}
        />
      )}
    </>
  );
  if (cropRegions.length === 0) {
    return img;
  }
  return (
    <>
      {showOutside && (
        <KonvaImage
          image={image}
          width={floorPlan.width}
          height={floorPlan.height}
          opacity={OUTSIDE_CROP_OPACITY}
        />
      )}
      <Group
        clipFunc={(ctx) => {
          // Rectangles with the same winding form a union clip path.
          for (const r of cropRegions) {
            ctx.rect(r.x, r.y, r.width, r.height);
          }
        }}
      >
        {img}
      </Group>
    </>
  );
}

function CalibrationMarker({
  a,
  b,
  px,
  label,
  dashed = false,
}: {
  a: Point;
  b: Point;
  px: number;
  label?: string;
  dashed?: boolean;
}) {
  return (
    <>
      <Line
        points={[a.x, a.y, b.x, b.y]}
        stroke={CALIBRATION_COLOR}
        strokeWidth={3 * px}
        dash={dashed ? [10 * px, 6 * px] : []}
        lineCap="round"
      />
      <Circle x={a.x} y={a.y} radius={5 * px} fill={CALIBRATION_COLOR} />
      <Circle x={b.x} y={b.y} radius={5 * px} fill={CALIBRATION_COLOR} />
      {label && (
        <Text
          x={(a.x + b.x) / 2}
          y={(a.y + b.y) / 2 - 22 * px}
          text={label}
          fontSize={14 * px}
          fontStyle="bold"
          fill={CALIBRATION_COLOR}
          stroke="white"
          strokeWidth={3 * px}
          fillAfterStrokeEnabled
        />
      )}
    </>
  );
}

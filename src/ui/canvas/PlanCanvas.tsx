import type Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { useEffect, useRef, useState } from 'react';
import { Circle, Image as KonvaImage, Layer, Line, Stage, Text } from 'react-konva';
import type { Point } from '../../domain/model';
import type { Calibration, FloorPlan } from '../../state/planState';
import { formatNumber } from '../format';
import { fitView, zoomAt, type View } from '../viewport';
import { useElementSize } from './useElementSize';
import { useImage } from './useImage';

export type Tool = 'pan' | 'calibrate';

interface Props {
  floorPlan: FloorPlan | null;
  calibration: Calibration | null;
  tool: Tool;
  /** Called when the user has picked both calibration points. */
  onCalibrationSegment: (a: Point, b: Point) => void;
  /** Incremented by the parent to request "fit to screen". */
  fitRequest: number;
  onZoomChange: (zoom: number) => void;
}

const WHEEL_ZOOM_STEP = 1.1;
const CALIBRATION_COLOR = '#d9480f';

export function PlanCanvas({
  floorPlan,
  calibration,
  tool,
  onCalibrationSegment,
  fitRequest,
  onZoomChange,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const size = useElementSize(containerRef);
  const image = useImage(floorPlan?.src);
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const [draftStart, setDraftStart] = useState<Point | null>(null);
  const [pointer, setPointer] = useState<Point | null>(null);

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
    setView(fitView(floorPlan, size));
  }

  // Leaving calibration mode discards an unfinished segment.
  const [prevTool, setPrevTool] = useState(tool);
  if (tool !== prevTool) {
    setPrevTool(tool);
    setDraftStart(null);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDraftStart(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const planPointer = (): Point | null => stageRef.current?.getRelativePointerPosition() ?? null;

  const handleWheel = (e: KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const screen = stageRef.current?.getPointerPosition();
    if (!screen) return;
    const factor = e.evt.deltaY < 0 ? WHEEL_ZOOM_STEP : 1 / WHEEL_ZOOM_STEP;
    setView(zoomAt(view, screen, factor));
  };

  const handleClick = (e: KonvaEventObject<MouseEvent>) => {
    if (tool !== 'calibrate' || e.evt.button !== 0 || !floorPlan) return;
    const p = planPointer();
    if (!p) return;
    if (!draftStart) {
      setDraftStart(p);
    } else if (p.x !== draftStart.x || p.y !== draftStart.y) {
      onCalibrationSegment(draftStart, p);
      setDraftStart(null);
    }
  };

  const handleDragEnd = (e: KonvaEventObject<DragEvent>) => {
    if (e.target !== stageRef.current) return;
    setView({ ...view, x: e.target.x(), y: e.target.y() });
  };

  // Keep markers a constant size on screen regardless of zoom.
  const px = 1 / view.scale;

  return (
    <div
      ref={containerRef}
      className={`plan-canvas tool-${tool}`}
      onMouseLeave={() => setPointer(null)}
    >
      {!floorPlan && <div className="plan-canvas-empty">Nahrajte půdorys (obrázek nebo PDF).</div>}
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
          onMouseMove={() => setPointer(planPointer())}
        >
          <Layer listening={false}>
            {image && floorPlan && (
              <KonvaImage image={image} width={floorPlan.width} height={floorPlan.height} />
            )}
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
    </div>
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

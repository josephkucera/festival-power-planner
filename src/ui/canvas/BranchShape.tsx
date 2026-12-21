import type { KonvaEventObject } from 'konva/lib/Node';
import { Circle, Group, Line, Text } from 'react-konva';
import { offsetPolyline } from '../../domain/cableLanes';
import { longestSegmentLabel, nearestSegmentIndex } from '../../domain/geometry';
import type { Point } from '../../domain/model';

/** Everything the canvas needs to draw one branch (prepared by the app). */
export interface BranchView {
  id: string;
  /** Full polyline: start node, waypoints, end node (plan px). */
  points: Point[];
  label: string;
  color: string;
  /** Line width in screen px. */
  width: number;
  /** Made of several joined pieces: drawn dashed. */
  joined: boolean;
  /** Consumer plugged straight into a power strip (no cable): drawn dotted. */
  plugged: boolean;
  /** Parallel lane (0, ±1, ±2 …) when cables run on top of each other. */
  lane: number;
}

/** Gap between parallel cables in screen px, added to the line width. */
const LANE_GAP = 2;

const SELECTION_COLOR = '#f59f00';
/** Label box width in screen px; text is centred on the segment midpoint. */
const LABEL_WIDTH = 220;

interface Props {
  view: BranchView;
  px: number;
  selected: boolean;
  /** Waypoints can be dragged, added (double-click line) and removed (double-click point). */
  editable: boolean;
  onSelect: () => void;
  onRouteChange: (route: Point[]) => void;
  onContextMenu: (client: Point) => void;
}

const flat = (points: Point[]) => points.flatMap((p) => [p.x, p.y]);

export function BranchShape({
  view,
  px,
  selected,
  editable,
  onSelect,
  onRouteChange,
  onContextMenu,
}: Props) {
  const route = view.points.slice(1, -1);
  // Drawn shifted into its lane; editing still works on the real route.
  const drawn =
    view.lane === 0
      ? view.points
      : offsetPolyline(view.points, view.lane * (view.width + LANE_GAP) * px);
  const label = longestSegmentLabel(drawn);

  const insertWaypoint = (e: KonvaEventObject<MouseEvent>) => {
    const p = e.target.getStage()?.getRelativePointerPosition();
    if (!p) return;
    const segment = nearestSegmentIndex(view.points, p);
    if (segment < 0) return;
    const next = [...route];
    next.splice(segment, 0, p);
    onRouteChange(next);
  };

  return (
    <Group>
      {selected && (
        <Line
          points={flat(drawn)}
          stroke={SELECTION_COLOR}
          strokeWidth={(view.width + 6) * px}
          opacity={0.5}
          lineCap="round"
          lineJoin="round"
          listening={false}
        />
      )}
      <Line
        points={flat(drawn)}
        stroke={view.color}
        strokeWidth={view.width * px}
        hitStrokeWidth={14 * px}
        dash={view.plugged ? [2 * px, 4 * px] : view.joined ? [12 * px, 6 * px] : []}
        lineCap="round"
        lineJoin="round"
        onClick={(e) => {
          e.cancelBubble = true;
          onSelect();
        }}
        onDblClick={(e) => {
          e.cancelBubble = true;
          if (editable) insertWaypoint(e);
        }}
        onContextMenu={(e) => {
          e.evt.preventDefault();
          e.cancelBubble = true;
          onSelect();
          onContextMenu({ x: e.evt.clientX, y: e.evt.clientY });
        }}
        onMouseEnter={(e) => {
          const c = e.target.getStage()?.container();
          if (c) c.style.cursor = 'pointer';
        }}
        onMouseLeave={(e) => {
          const c = e.target.getStage()?.container();
          if (c) c.style.cursor = '';
        }}
      />
      {label && view.label && (
        <Text
          x={label.position.x}
          y={label.position.y}
          rotation={label.angle}
          width={LABEL_WIDTH * px}
          offsetX={(LABEL_WIDTH / 2) * px}
          offsetY={16 * px}
          align="center"
          text={view.label}
          fontSize={11 * px}
          fill={view.color}
          fontStyle="bold"
          stroke="white"
          strokeWidth={3 * px}
          fillAfterStrokeEnabled
          listening={false}
        />
      )}
      {selected &&
        editable &&
        route.map((p, i) => (
          <Circle
            key={i}
            x={p.x}
            y={p.y}
            radius={5 * px}
            fill="white"
            stroke={SELECTION_COLOR}
            strokeWidth={2 * px}
            draggable
            onMouseDown={(e) => {
              e.cancelBubble = true;
            }}
            onDragMove={(e) => {
              e.cancelBubble = true;
              const next = [...route];
              next[i] = { x: e.target.x(), y: e.target.y() };
              onRouteChange(next);
            }}
            onDragEnd={(e) => {
              e.cancelBubble = true;
            }}
            onDblClick={(e) => {
              e.cancelBubble = true;
              onRouteChange(route.filter((_, j) => j !== i));
            }}
          />
        ))}
    </Group>
  );
}

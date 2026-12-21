import type { KonvaEventObject } from 'konva/lib/Node';
import { Circle, Group, Image, Rect, Text } from 'react-konva';
import type { PlanNode, Point } from '../../domain/model';
import { NODE_COLORS, NODE_LETTERS, styleKindOf } from '../nodeStyle';
import { iconImageUrl } from '../consumerIcons';
import { useImage } from './useImage';

/** Symbol size in screen px (constant regardless of zoom). */
const SIZE = 28;
const SELECTION_COLOR = '#f59f00';

interface Props {
  node: PlanNode;
  /** Plan px per screen px, keeps the symbol a constant size on screen. */
  px: number;
  label: string;
  selected: boolean;
  draggable: boolean;
  onSelect: () => void;
  onMove: (position: Point) => void;
  /** Right click; receives the viewport (client) position for a context menu. */
  onContextMenu: (client: Point) => void;
  /** Worst issue severity, shown as a badge. */
  status?: 'error' | 'warning' | 'info' | undefined;
  /** Consumers plugged into a power strip, shown as a count. */
  count?: number;
}

export function NodeShape({
  node,
  px,
  label,
  selected,
  draggable,
  onSelect,
  onMove,
  onContextMenu,
  status,
  count = 0,
}: Props) {
  const s = SIZE * px;
  const iconUrl = node.kind === 'consumer' ? iconImageUrl(node.icon) : null;
  const iconImage = useImage(iconUrl ?? undefined);
  const kind = styleKindOf(node);
  const color = NODE_COLORS[kind];
  const setCursor = (e: KonvaEventObject<MouseEvent>, cursor: string) => {
    const container = e.target.getStage()?.container();
    if (container) container.style.cursor = cursor;
  };
  const selection = { stroke: SELECTION_COLOR, strokeWidth: 4 * px };
  const outline = selected ? selection : { stroke: 'white', strokeWidth: 2 * px };

  return (
    <Group
      x={node.position.x}
      y={node.position.y}
      draggable={draggable}
      onMouseDown={(e) => {
        // Keep the stage from treating this as an empty-canvas action.
        e.cancelBubble = true;
      }}
      onClick={(e) => {
        e.cancelBubble = true;
        onSelect();
      }}
      onDragStart={(e) => {
        e.cancelBubble = true;
        onSelect();
      }}
      onDragEnd={(e) => {
        e.cancelBubble = true;
        onMove({ x: e.target.x(), y: e.target.y() });
      }}
      onContextMenu={(e) => {
        e.evt.preventDefault();
        e.cancelBubble = true;
        onSelect();
        onContextMenu({ x: e.evt.clientX, y: e.evt.clientY });
      }}
      onMouseEnter={(e) => setCursor(e, draggable ? 'move' : 'pointer')}
      onMouseLeave={(e) => setCursor(e, '')}
    >
      {node.kind === 'consumer' ? (
        <Circle
          radius={s / 2}
          fill="white"
          {...(selected ? selection : { stroke: color, strokeWidth: 3 * px })}
        />
      ) : kind === 'strip' ? (
        // A power strip: a long, low bar with socket dots.
        <>
          <Rect
            x={-s * 0.75}
            y={-s * 0.3}
            width={s * 1.5}
            height={s * 0.6}
            cornerRadius={3 * px}
            fill={color}
            {...outline}
          />
          {[-0.45, -0.15, 0.15, 0.45].map((f) => (
            <Circle key={f} x={s * f} y={0} radius={s * 0.09} fill="white" listening={false} />
          ))}
        </>
      ) : (
        <Rect
          x={(-s * (node.kind === 'distributor' ? 1.3 : 1)) / 2}
          y={-s / 2}
          width={s * (node.kind === 'distributor' ? 1.3 : 1)}
          height={s}
          cornerRadius={node.kind === 'distributor' ? 4 * px : 0}
          fill={color}
          {...outline}
        />
      )}
      {iconImage && (
        <Image
          image={iconImage}
          x={-s * 0.32}
          y={-s * 0.32}
          width={s * 0.64}
          height={s * 0.64}
          listening={false}
        />
      )}
      <Text
        text={
          iconUrl || kind === 'strip'
            ? ''
            : node.kind === 'consumer'
              ? node.icon
              : NODE_LETTERS[kind]
        }
        x={-s / 2}
        y={-s / 2}
        width={s}
        height={s}
        align="center"
        verticalAlign="middle"
        fontSize={(node.kind === 'consumer' ? 16 : 14) * px}
        fontStyle="bold"
        fill="white"
        listening={false}
      />
      {count > 0 && (
        <Group x={s * 0.75} y={s * 0.3} listening={false}>
          <Circle radius={8 * px} fill="#212529" stroke="white" strokeWidth={1.5 * px} />
          <Text
            text={String(count)}
            x={-8 * px}
            y={-8 * px}
            width={16 * px}
            height={16 * px}
            align="center"
            verticalAlign="middle"
            fontSize={11 * px}
            fontStyle="bold"
            fill="white"
          />
        </Group>
      )}
      {(status === 'error' || status === 'warning') && (
        <Group x={s / 2} y={-s / 2} listening={false}>
          <Circle
            radius={8 * px}
            fill={status === 'error' ? '#e03131' : '#f08c00'}
            stroke="white"
            strokeWidth={1.5 * px}
          />
          <Text
            text="!"
            x={-8 * px}
            y={-8 * px}
            width={16 * px}
            height={16 * px}
            align="center"
            verticalAlign="middle"
            fontSize={12 * px}
            fontStyle="bold"
            fill="white"
          />
        </Group>
      )}
      <Text
        text={label}
        x={-80 * px}
        y={s / 2 + 4 * px}
        width={160 * px}
        align="center"
        fontSize={12 * px}
        fill="#1c1c1e"
        stroke="white"
        strokeWidth={3 * px}
        fillAfterStrokeEnabled
        listening={false}
      />
    </Group>
  );
}

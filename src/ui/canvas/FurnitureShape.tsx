import type { KonvaEventObject } from 'konva/lib/Node';
import { Ellipse, Group, Line, Rect, Text } from 'react-konva';
import type { FurnitureItem } from '../../domain/furniture';
import { FURNITURE_STYLE } from '../furnitureStyle';
import type { Point } from '../../domain/model';

const SELECTION_COLOR = '#f59f00';

interface Props {
  item: FurnitureItem;
  metersPerPixel: number;
  /** Plan px per symbol px (line widths and text). */
  px: number;
  selected: boolean;
  showLabel: boolean;
  draggable: boolean;
  onSelect: () => void;
  onMove: (position: Point) => void;
  onContextMenu: (client: Point) => void;
}

/** A tent, table etc. drawn at its real size; a tent shows its roof diagonals. */
export function FurnitureShape({
  item,
  metersPerPixel,
  px,
  selected,
  showLabel,
  draggable,
  onSelect,
  onMove,
  onContextMenu,
}: Props) {
  const w = item.width / metersPerPixel;
  const h = item.depth / metersPerPixel;
  const style = FURNITURE_STYLE[item.category];
  const setCursor = (e: KonvaEventObject<MouseEvent>, cursor: string) => {
    const container = e.target.getStage()?.container();
    if (container) container.style.cursor = cursor;
  };
  const label = item.label ?? '';
  // Text stays horizontal: fit it into the item as it appears on the plan.
  const upright = Math.abs(Math.sin((item.rotation * Math.PI) / 180)) < Math.SQRT1_2;
  const [vw, vh] = upright ? [w, h] : [h, w];
  // Text fits inside the item and is never larger than a node label.
  const fontSize = Math.min(12 * px, vh * 0.35, (vw / Math.max(4, label.length)) * 1.6);

  return (
    <Group
      x={item.position.x}
      y={item.position.y}
      draggable={draggable}
      onMouseDown={(e) => {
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
      <Group rotation={item.rotation}>
        {item.round ? (
          <Ellipse
            radiusX={w / 2}
            radiusY={h / 2}
            fill={style.fill}
            stroke={selected ? SELECTION_COLOR : style.stroke}
            strokeWidth={(selected ? 3 : 1.5) * px}
          />
        ) : (
          <Rect
            x={-w / 2}
            y={-h / 2}
            width={w}
            height={h}
            fill={style.fill}
            stroke={selected ? SELECTION_COLOR : style.stroke}
            strokeWidth={(selected ? 3 : 1.5) * px}
          />
        )}
        {item.category === 'tent' && !item.round && (
          <Line
            points={[-w / 2, -h / 2, w / 2, h / 2, w / 2, -h / 2, -w / 2, h / 2]}
            stroke={style.stroke}
            strokeWidth={0.75 * px}
            dash={[4 * px, 3 * px]}
            opacity={0.7}
            listening={false}
          />
        )}
      </Group>
      {showLabel && label && (
        <Text
          text={label}
          x={-vw / 2}
          y={-fontSize / 2}
          width={vw}
          align="center"
          fontSize={fontSize}
          fontStyle="bold"
          fill={style.text}
          stroke="white"
          strokeWidth={2 * px}
          fillAfterStrokeEnabled
          listening={false}
        />
      )}
    </Group>
  );
}

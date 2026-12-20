import type { KonvaEventObject } from 'konva/lib/Node';
import { Circle, Group, Line } from 'react-konva';

/** Small round × button on the plan (constant screen size). */
export function RemoveButton({
  x,
  y,
  px,
  onRemove,
  color = '#1864ab',
}: {
  x: number;
  y: number;
  px: number;
  onRemove: () => void;
  color?: string;
}) {
  const r = 10 * px;
  const arm = 4 * px;
  const setCursor = (e: KonvaEventObject<MouseEvent>, cursor: string) => {
    const container = e.target.getStage()?.container();
    if (container) container.style.cursor = cursor;
  };
  return (
    <Group
      x={x}
      y={y}
      onMouseDown={(e) => {
        // Do not start a new crop drag from the button.
        e.cancelBubble = true;
        if (e.evt.button === 0) onRemove();
      }}
      onClick={(e) => {
        e.cancelBubble = true;
      }}
      onMouseEnter={(e) => setCursor(e, 'pointer')}
      onMouseLeave={(e) => setCursor(e, '')}
    >
      <Circle radius={r} fill="white" stroke={color} strokeWidth={1.5 * px} />
      <Line points={[-arm, -arm, arm, arm]} stroke={color} strokeWidth={2 * px} lineCap="round" />
      <Line points={[-arm, arm, arm, -arm]} stroke={color} strokeWidth={2 * px} lineCap="round" />
    </Group>
  );
}

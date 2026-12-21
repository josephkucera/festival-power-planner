export type PlaceTool =
  'place-source' | 'place-distributor' | 'place-strip' | 'place-consumer' | 'place-furniture';

/** What the plan is being edited for; the other layer is only shown. */
export type EditMode = 'power' | 'furniture';
export type Tool = 'pan' | 'calibrate' | 'crop' | 'walls' | 'branch' | PlaceTool;

/** What the walls tool does on the plan: draw a wall line or drag a passage. */
export type WallMode = 'wall' | 'passage';

export function isPlaceTool(tool: Tool): tool is PlaceTool {
  return tool.startsWith('place-');
}

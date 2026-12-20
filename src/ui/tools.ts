export type PlaceTool = 'place-source' | 'place-distributor' | 'place-consumer';
export type Tool = 'pan' | 'calibrate' | 'crop' | 'branch' | PlaceTool;

export function isPlaceTool(tool: Tool): tool is PlaceTool {
  return tool.startsWith('place-');
}

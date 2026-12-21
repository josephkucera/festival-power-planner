import { useEffect, useState } from 'react';

/** How plan symbols are drawn; a user preference shared by all projects. */
export interface ViewSettings {
  markerSize: MarkerSize;
  /** Show node names and cable labels (the selected element always shows its label). */
  labels: boolean;
  /** Each cable in its own colour instead of phase / problem colours (always on in exports). */
  cableColors: boolean;
}

export type MarkerSize = 'S' | 'M' | 'L';

/** Symbol, label and line size relative to the original design (L). */
export const MARKER_SCALE: Record<MarkerSize, number> = { S: 0.55, M: 0.75, L: 1 };

const KEY = 'fpp.view.v1';
const DEFAULTS: ViewSettings = { markerSize: 'M', labels: true, cableColors: false };

function load(): ViewSettings {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return DEFAULTS;
    const { markerSize, labels, cableColors } = raw as Partial<ViewSettings>;
    return {
      markerSize:
        markerSize === 'S' || markerSize === 'M' || markerSize === 'L'
          ? markerSize
          : DEFAULTS.markerSize,
      labels: typeof labels === 'boolean' ? labels : DEFAULTS.labels,
      cableColors: typeof cableColors === 'boolean' ? cableColors : DEFAULTS.cableColors,
    };
  } catch {
    return DEFAULTS;
  }
}

export function useViewSettings() {
  const [settings, setSettings] = useState(load);
  useEffect(() => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      // Not persisted when storage is unavailable.
    }
  }, [settings]);
  return [settings, setSettings] as const;
}

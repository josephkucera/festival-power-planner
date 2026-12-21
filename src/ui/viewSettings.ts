import { useEffect, useState } from 'react';
import { PAPER_FORMATS, type PaperFormat } from '../domain/printLayout';

/** Plan layers that can be shown or hidden (on screen and in exports). */
export interface Layers {
  power: boolean;
  furniture: boolean;
}

/** What and how to print. */
export interface PrintOptions {
  paper: PaperFormat;
  /** Split the plan into A4 sheets at the size of `paper` (to tape together). */
  tiles: boolean;
  layers: Layers;
  /** Add the report and lists after the plan. */
  report: boolean;
}

/** How plan symbols are drawn; a user preference shared by all projects. */
export interface ViewSettings {
  markerSize: MarkerSize;
  /** Show node names and cable labels (the selected element always shows its label). */
  labels: boolean;
  /** Each cable in its own colour instead of phase / problem colours (always on in exports). */
  cableColors: boolean;
  layers: Layers;
  print: PrintOptions;
}

export type MarkerSize = 'S' | 'M' | 'L';

/** Symbol, label and line size relative to the original design (L). */
export const MARKER_SCALE: Record<MarkerSize, number> = { S: 0.55, M: 0.75, L: 1 };

const KEY = 'fpp.view.v1';
const DEFAULTS: ViewSettings = {
  markerSize: 'M',
  labels: true,
  cableColors: false,
  layers: { power: true, furniture: true },
  print: { paper: 'A3', tiles: false, layers: { power: true, furniture: true }, report: true },
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null;
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

function parseLayers(v: unknown, d: Layers): Layers {
  if (!isObj(v)) return d;
  return { power: bool(v.power, d.power), furniture: bool(v.furniture, d.furniture) };
}

function parsePrint(v: unknown, d: PrintOptions): PrintOptions {
  if (!isObj(v)) return d;
  return {
    paper: PAPER_FORMATS.includes(v.paper as PaperFormat) ? (v.paper as PaperFormat) : d.paper,
    tiles: bool(v.tiles, d.tiles),
    layers: parseLayers(v.layers, d.layers),
    report: bool(v.report, d.report),
  };
}

function load(): ViewSettings {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? 'null');
    if (!isObj(raw)) return DEFAULTS;
    const { markerSize } = raw;
    return {
      markerSize:
        markerSize === 'S' || markerSize === 'M' || markerSize === 'L'
          ? markerSize
          : DEFAULTS.markerSize,
      labels: bool(raw.labels, DEFAULTS.labels),
      cableColors: bool(raw.cableColors, DEFAULTS.cableColors),
      layers: parseLayers(raw.layers, DEFAULTS.layers),
      print: parsePrint(raw.print, DEFAULTS.print),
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

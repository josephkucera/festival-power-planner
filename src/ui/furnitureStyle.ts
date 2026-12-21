import type { FurnitureCategory } from '../domain/furniture';

/** Colours of furniture on the plan and in the panel. */
export const FURNITURE_STYLE: Record<
  FurnitureCategory,
  { fill: string; stroke: string; text: string }
> = {
  tent: { fill: 'rgba(64, 192, 87, 0.14)', stroke: '#2b8a3e', text: '#2b8a3e' },
  table: { fill: 'rgba(222, 196, 160, 0.85)', stroke: '#8d6e63', text: '#5d4037' },
  other: { fill: 'rgba(173, 181, 189, 0.45)', stroke: '#495057', text: '#343a40' },
};

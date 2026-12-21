import type { PlanNode } from '../domain/model';

/** Kinds as drawn and labelled: a power strip is a board, but looks different. */
export type NodeStyleKind = PlanNode['kind'] | 'strip';

export function styleKindOf(node: PlanNode): NodeStyleKind {
  return node.kind === 'distributor' && node.strip ? 'strip' : node.kind;
}

export const NODE_KIND_LABELS: Record<NodeStyleKind, string> = {
  source: 'Přípojka',
  distributor: 'Rozvaděč',
  strip: 'Lišta',
  consumer: 'Spotřebič',
};

export const NODE_COLORS: Record<NodeStyleKind, string> = {
  source: '#c92a2a',
  distributor: '#1864ab',
  strip: '#495057',
  consumer: '#2b8a3e',
};

export const NODE_LETTERS: Record<NodeStyleKind, string> = {
  source: 'P',
  distributor: 'R',
  strip: 'L',
  consumer: 'S',
};

import type { PlanNode } from '../domain/model';

export const NODE_KIND_LABELS: Record<PlanNode['kind'], string> = {
  source: 'Přípojka',
  distributor: 'Rozvaděč',
  consumer: 'Spotřebič',
};

export const NODE_COLORS: Record<PlanNode['kind'], string> = {
  source: '#c92a2a',
  distributor: '#1864ab',
  consumer: '#2b8a3e',
};

export const NODE_LETTERS: Record<PlanNode['kind'], string> = {
  source: 'P',
  distributor: 'R',
  consumer: 'S',
};

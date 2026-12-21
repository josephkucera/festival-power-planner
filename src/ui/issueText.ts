import type { Issue } from '../domain/analysis';
import { formatNumber } from './format';

const a = (v: number | undefined) => `${formatNumber(v ?? 0, 1)} A`;
const pct = (v: number | undefined) => `${formatNumber(v ?? 0, 1)} %`;

/** Czech message for an analysis issue; `subject` is the element name. */
export function issueMessage(issue: Issue, subject: string): string {
  const v = issue.values ?? {};
  switch (issue.code) {
    case 'branch-overload':
      return `${subject}: přetížení ${a(v.current)} při limitu ${a(v.limit)}.`;
    case 'branch-near-limit':
      return `${subject}: zatížení ${pct(v.utilization)} limitu (${a(v.current)} z ${a(v.limit)}).`;
    case 'breaker-above-cable':
      return `${subject}: jistič ${a(v.breaker)} je silnější než nosnost kabelu ${a(v.ampacity)} – kabel není chráněn.`;
    case 'phase-mismatch':
      return `${subject}: třífázový odběr nelze napájet z jednofázové zásuvky – použijte třífázový výstup.`;
    case 'current-mismatch':
      return `${subject}: zásuvka ${a(v.socket)} je slabší než zástrčka ${a(v.plug)} – takto zapojit nelze, použijte výstup s dostatečnou zásuvkou.`;
    case 'crosses-wall':
      return `${subject}: vede přes zeď. Upravte trasu nebo použijte „Vést kolem zdí“.`;
    case 'connector-mismatch':
      return `${subject}: konektory na koncích se liší – takto zapojit nelze, kabel musí mít na obou koncích stejný konektor.`;
    case 'cable-too-long':
      return `${subject}: potřebných ${formatNumber(v.required ?? 0, 1)} m nepokryje povolený počet kusů.`;
    case 'pieces-too-short':
      return `${subject}: ručně zadané kusy (${formatNumber(v.total ?? 0)} m) jsou kratší než potřeba ${formatNumber(v.required ?? 0, 1)} m.`;
    case 'voltage-drop':
      return `${subject}: úbytek napětí od přípojky ${pct(v.drop)} (doporučeno do ${pct(v.limit)}).`;
    case 'phase-imbalance':
      return `${subject}: nevyvážené fáze (L1 ${a(v.L1)}, L2 ${a(v.L2)}, L3 ${a(v.L3)}).`;
    case 'consumer-unconnected':
      return `${subject}: spotřebič není připojený.`;
    case 'distributor-unconnected':
      return `${subject}: rozvaděč nemá přívod.`;
    case 'not-supplied':
      return `${subject}: zapojení nevede k žádné přípojce.`;
    case 'source-unused':
      return `${subject}: přípojka se nepoužívá.`;
    case 'consumer-over-plug':
      return `${subject}: proud ${a(v.current)} překračuje zástrčku ${a(v.limit)}.`;
  }
}

/** Issue severities shown as priorities. */
export const PRIORITY_LABELS: Record<Issue['severity'], string> = {
  error: 'Vysoká priorita',
  warning: 'Střední priorita',
  info: 'Nízká priorita',
};

export const PRIORITY_ORDER: readonly Issue['severity'][] = ['error', 'warning', 'info'];

export const PRIORITY_ICONS: Record<Issue['severity'], string> = {
  error: '⛔',
  warning: '⚠️',
  info: 'ℹ️',
};

import type { PhaseLoads } from '../../domain/current';
import { formatNumber } from '../format';

const METER_COLORS = { ok: '#2b8a3e', warn: '#f08c00', over: '#e03131' };

/** Per-phase currents as three tiles. */
export function PhaseTiles({ loads }: { loads: PhaseLoads }) {
  return (
    <div className="loads">
      {(['L1', 'L2', 'L3'] as const).map((p) => (
        <div key={p}>
          <span>{p}</span>
          {formatNumber(loads[p], 1)} A
        </div>
      ))}
    </div>
  );
}

/** Utilization bar: green, orange from `warnRatio`, red above 100 %. */
export function UtilizationMeter({ ratio, warnRatio }: { ratio: number; warnRatio: number }) {
  const color =
    ratio > 1 ? METER_COLORS.over : ratio >= warnRatio ? METER_COLORS.warn : METER_COLORS.ok;
  return (
    <div
      className="meter"
      role="meter"
      aria-valuenow={Math.round(ratio * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div style={{ width: `${Math.min(100, ratio * 100)}%`, background: color }} />
    </div>
  );
}

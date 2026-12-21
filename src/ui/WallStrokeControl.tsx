import { useState } from 'react';
import { formatNumber } from './format';

interface Props {
  /** Chosen minimum wall stroke in plan px; null = automatic. */
  value: number | null;
  /** Automatic estimate in plan px. */
  auto: number | null;
  /** m per plan px, null without a scale. */
  metersPerPixel: number | null;
  disabled: boolean;
  /** Walls are heavy lines of a vector PDF (the value is a line width). */
  vector: boolean;
  onChange: (value: number | null) => void;
}

/** Plan px as a length label: cm with a scale, px without. */
function lengthLabel(px: number, mpp: number | null): string {
  if (mpp) {
    const cm = px * mpp * 100;
    return `${formatNumber(cm, cm < 1 ? 2 : 1)} cm`;
  }
  return `${formatNumber(px, px < 1 ? 2 : 1)} px`;
}

/**
 * Slider for the minimum stroke thickness of detected walls. The value is applied when the
 * slider is released: re-running the detection on every step would make dragging sluggish.
 */
export function WallStrokeControl({
  value,
  auto,
  metersPerPixel,
  disabled,
  vector,
  onChange,
}: Props) {
  const current = value ?? auto ?? 4;
  // The range follows the plan: vector line widths can be fractions of a plan pixel.
  const base = auto ?? current;
  const min = Math.min(base / 4, current);
  const max = Math.max(base * 4, current * 1.5);
  const step = min / 2;
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? current;
  const commit = () => {
    if (draft !== null && draft !== current) onChange(draft);
    setDraft(null);
  };
  return (
    <span className="wall-stroke">
      <label
        title={
          vector
            ? 'Zdi jsou v PDF kreslené silnější čarou; tenčí čáry (zařízení, okna, klenby) se za zeď nepovažují'
            : 'Čáry tenčí než tato tloušťka (text, kóty, nábytek) se za zeď nepovažují'
        }
      >
        {vector ? 'Min. tloušťka čáry zdi' : 'Min. tloušťka zdi'}
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={shown}
          disabled={disabled}
          onChange={(e) => setDraft(Number(e.target.value))}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
        />
        <span className="wall-stroke-value">
          {lengthLabel(shown, metersPerPixel)}
          {value === null && draft === null ? ' (auto)' : ''}
        </span>
      </label>
      {value !== null && (
        <button disabled={disabled} onClick={() => onChange(null)} title="Odhadnout z půdorysu">
          Auto
        </button>
      )}
    </span>
  );
}

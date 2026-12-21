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
  onChange: (value: number | null) => void;
}

/** Plan px as a length label: cm with a scale, px without. */
function lengthLabel(px: number, mpp: number | null): string {
  return mpp ? `${formatNumber(px * mpp * 100, 1)} cm` : `${formatNumber(px, 1)} px`;
}

/**
 * Slider for the minimum stroke thickness of detected walls. The value is applied when the
 * slider is released: re-running the detection on every step would make dragging sluggish.
 */
export function WallStrokeControl({ value, auto, metersPerPixel, disabled, onChange }: Props) {
  const current = value ?? auto ?? 4;
  const max = Math.max(20, Math.ceil((auto ?? current) * 4), Math.ceil(current * 1.5));
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? current;
  const commit = () => {
    if (draft !== null && draft !== current) onChange(draft);
    setDraft(null);
  };
  return (
    <span className="wall-stroke">
      <label title="Čáry tenčí než tato tloušťka (text, kóty, nábytek) se za zeď nepovažují">
        Min. tloušťka zdi
        <input
          type="range"
          min={1}
          max={max}
          step={0.5}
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

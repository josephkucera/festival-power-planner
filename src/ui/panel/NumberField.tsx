import { useId, useState } from 'react';
import { formatNumber, parsePositiveNumber } from '../format';

interface Props {
  label: string;
  value: number;
  unit?: string;
  /** Inclusive upper bound. */
  max?: number;
  onCommit: (value: number) => void;
}

/** Positive number input that accepts a decimal comma and commits on blur or Enter. */
export function NumberField({ label, value, unit, max, onCommit }: Props) {
  const id = useId();
  const [text, setText] = useState(formatNumber(value, 3));
  const [shownValue, setShownValue] = useState(value);
  const [error, setError] = useState<string | null>(null);

  // External changes (another node selected, undo later) replace the text.
  if (value !== shownValue) {
    setShownValue(value);
    setText(formatNumber(value, 3));
    setError(null);
  }

  const commit = () => {
    const parsed = parsePositiveNumber(text);
    if (parsed === null) {
      setError('Zadejte kladné číslo.');
      return;
    }
    if (max !== undefined && parsed > max) {
      setError(`Nejvýše ${formatNumber(max)}.`);
      return;
    }
    setError(null);
    if (parsed !== value) onCommit(parsed);
  };

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="field-input">
        <input
          id={id}
          inputMode="decimal"
          value={text}
          aria-invalid={error !== null}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
        />
        {unit && <span className="field-unit">{unit}</span>}
      </div>
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}

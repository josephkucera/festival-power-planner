import { useEffect, useRef, useState, type FormEvent } from 'react';
import { formatNumber, parsePositiveNumber } from './format';

interface Props {
  /** Length of the drawn segment in image pixels. */
  segmentPixels: number;
  onConfirm: (realLength: number) => void;
  onCancel: () => void;
}

export function CalibrationDialog({ segmentPixels, onConfirm, onCancel }: Props) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const length = parsePositiveNumber(value);
    if (length === null) {
      setError('Zadejte kladné číslo, např. 12,5.');
      return;
    }
    onConfirm(length);
  };

  return (
    <div className="dialog-backdrop" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <form className="dialog" onSubmit={submit} aria-labelledby="calibration-title">
        <h2 id="calibration-title">Kalibrace měřítka</h2>
        <p>Nakreslená úsečka má {formatNumber(segmentPixels, 0)} px. Jakou má skutečnou délku?</p>
        <label>
          Skutečná délka (m)
          <input
            ref={inputRef}
            inputMode="decimal"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            aria-invalid={error !== null}
          />
        </label>
        {error && <p className="dialog-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Zrušit
          </button>
          <button type="submit" className="primary">
            Uložit měřítko
          </button>
        </div>
      </form>
    </div>
  );
}

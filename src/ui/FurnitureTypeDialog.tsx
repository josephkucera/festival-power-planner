import { useId, useState, type FormEvent } from 'react';
import {
  FURNITURE_CATEGORIES,
  FURNITURE_CATEGORY_LABELS,
  validateFurnitureType,
  type FurnitureCategory,
  type FurnitureType,
  type FurnitureTypeProblem,
} from '../domain/furniture';
import { czPlural, formatNumber, parsePositiveNumber } from './format';

const PROBLEM_TEXT: Record<FurnitureTypeProblem, string> = {
  'name-empty': 'Zadejte název.',
  'name-duplicate': 'Typ s tímto názvem už v katalogu je.',
  width: 'Zadejte rozměr v metrech (kladné číslo).',
  depth: 'Zadejte hloubku v metrech (kladné číslo).',
};

interface Props {
  /** Type being edited, or a prefilled new type. */
  initial: FurnitureType;
  mode: 'new' | 'edit';
  /** All types in the catalog (for unique names). */
  types: readonly FurnitureType[];
  /** Placed pieces of this type in the current project. */
  usage: number;
  onSave: (type: FurnitureType) => void;
  onCancel: () => void;
}

/** Name, kind, shape and size of a furniture type. */
export function FurnitureTypeDialog({ initial, mode, types, usage, onSave, onCancel }: Props) {
  const ids = { name: useId(), category: useId(), width: useId(), depth: useId() };
  const [name, setName] = useState(initial.name);
  const [category, setCategory] = useState<FurnitureCategory>(initial.category);
  const [round, setRound] = useState(initial.round === true);
  const [width, setWidth] = useState(formatNumber(initial.width, 3));
  const [depth, setDepth] = useState(formatNumber(initial.depth, 3));
  const [problems, setProblems] = useState<FurnitureTypeProblem[]>([]);

  const w = parsePositiveNumber(width) ?? NaN;
  // A round table is a circle: one diameter.
  const d = round ? w : (parsePositiveNumber(depth) ?? NaN);
  const draft: FurnitureType = { id: initial.id, name: name.trim(), category, width: w, depth: d };
  if (round) draft.round = true;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = validateFurnitureType(draft, types);
    setProblems(found);
    if (found.length === 0) onSave(draft);
  };
  const error = (p: FurnitureTypeProblem) =>
    problems.includes(p) ? <p className="field-error">{PROBLEM_TEXT[p]}</p> : null;

  return (
    <div className="dialog-backdrop" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <form className="dialog" role="dialog" aria-labelledby="ft-title" onSubmit={submit}>
        <h2 id="ft-title">{mode === 'new' ? 'Nový typ mobiliáře' : 'Upravit typ mobiliáře'}</h2>
        <div className="field">
          <label htmlFor={ids.name}>Název</label>
          <input
            id={ids.name}
            value={name}
            placeholder="např. Kulatý stůl Ø 80 cm"
            autoFocus
            aria-invalid={problems.includes('name-empty') || problems.includes('name-duplicate')}
            onChange={(e) => setName(e.target.value)}
          />
          {error('name-empty')}
          {error('name-duplicate')}
        </div>
        <div className="field">
          <label htmlFor={ids.category}>Druh</label>
          <select
            id={ids.category}
            value={category}
            onChange={(e) => setCategory(e.target.value as FurnitureCategory)}
          >
            {FURNITURE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {FURNITURE_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <span className="field-label">Tvar</span>
          <div className="toolbar-group" role="radiogroup" aria-label="Tvar">
            {(
              [
                [false, 'Obdélník'],
                [true, 'Kulatý'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={label}
                type="button"
                role="radio"
                aria-checked={round === value}
                className={round === value ? 'active' : ''}
                onClick={() => setRound(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor={ids.width}>{round ? 'Průměr' : 'Šířka'}</label>
            <div className="field-input">
              <input
                id={ids.width}
                inputMode="decimal"
                value={width}
                aria-invalid={problems.includes('width')}
                onChange={(e) => setWidth(e.target.value)}
              />
              <span className="field-unit">m</span>
            </div>
          </div>
          {!round && (
            <div className="field">
              <label htmlFor={ids.depth}>Hloubka</label>
              <div className="field-input">
                <input
                  id={ids.depth}
                  inputMode="decimal"
                  value={depth}
                  aria-invalid={problems.includes('depth')}
                  onChange={(e) => setDepth(e.target.value)}
                />
                <span className="field-unit">m</span>
              </div>
            </div>
          )}
        </div>
        {error('width')}
        {!round && error('depth')}
        {mode === 'edit' && usage > 0 && (
          <p className="small muted">
            Změna se projeví i u {usage}{' '}
            {czPlural(usage, 'rozmístěného kusu', 'rozmístěných kusů', 'rozmístěných kusů')} v
            plánu.
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Zrušit
          </button>
          <button type="submit" className="primary">
            {mode === 'new' ? 'Přidat' : 'Uložit'}
          </button>
        </div>
      </form>
    </div>
  );
}

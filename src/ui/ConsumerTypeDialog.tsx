import { useState, type FormEvent } from 'react';
import type { Catalog } from '../domain/catalog';
import { findConnector } from '../domain/catalog';
import { validateConsumerType, type ConsumerTypeProblem } from '../domain/consumerTypes';
import { loadCurrent } from '../domain/current';
import type { ConsumerType } from '../domain/model';
import { CONSUMER_ICONS } from './consumerIcons';
import { formatNumber, parsePositiveNumber } from './format';
import { ConsumerIcon } from './ConsumerIcon';

const PROBLEM_TEXT: Record<ConsumerTypeProblem, string> = {
  'name-empty': 'Zadejte název.',
  'unknown-plug': 'Vyberte zástrčku.',
  power: 'Příkon musí být kladné číslo (W).',
  'power-factor': 'Účiník musí být v rozsahu 0–1.',
};

interface Props {
  catalog: Catalog;
  /** Type being edited, or a prefilled new type. */
  initial: ConsumerType;
  /**
   * new = create a library type; edit = change a type and all its instances;
   * derive = edit one placed consumer, which creates a new type for it.
   */
  mode: 'new' | 'edit' | 'derive';
  /** Name of the type the edited consumer currently uses (derive mode). */
  baseTypeName?: string;
  /** How many placed consumers use this type in the current project. */
  usage: number;
  onSave: (type: ConsumerType) => void;
  onCancel: () => void;
}

const TITLES: Record<Props['mode'], string> = {
  new: 'Nový typ spotřebiče',
  edit: 'Upravit typ spotřebiče',
  derive: 'Upravit tento kus',
};

export function ConsumerTypeDialog({
  catalog,
  initial,
  mode,
  baseTypeName,
  usage,
  onSave,
  onCancel,
}: Props) {
  const [name, setName] = useState(initial.name);
  const [icon, setIcon] = useState(initial.icon);
  const [plugId, setPlugId] = useState(initial.plugConnectorId);
  const [power, setPower] = useState(formatNumber(initial.power, 3));
  const [powerFactor, setPowerFactor] = useState(formatNumber(initial.powerFactor, 3));
  const [problems, setProblems] = useState<ConsumerTypeProblem[]>([]);

  const draft: ConsumerType = {
    id: initial.id,
    name: name.trim(),
    icon,
    plugConnectorId: plugId,
    power: parsePositiveNumber(power) ?? NaN,
    powerFactor: parsePositiveNumber(powerFactor) ?? NaN,
  };
  const draftValid = validateConsumerType(catalog, draft).length === 0;
  const plug = catalog.connectors.find((c) => c.id === plugId);
  const current =
    draftValid && plug ? loadCurrent({ ...draft, phases: plug.phases }, plug.voltage) : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = validateConsumerType(catalog, draft);
    setProblems(found);
    if (found.length === 0) onSave(draft);
  };

  return (
    <div className="dialog-backdrop" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <form className="dialog" onSubmit={submit} aria-labelledby="consumer-type-title">
        <h2 id="consumer-type-title">{TITLES[mode]}</h2>
        {mode === 'derive' && (
          <p className="muted small">
            Uložením vznikne v knihovně nový typ a tento kus se na něj přepne. Ostatní kusy typu „
            {baseTypeName}“ zůstanou beze změny.
          </p>
        )}
        <div className="field">
          <label htmlFor="ct-name">Název</label>
          <input
            id="ct-name"
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            placeholder="např. Kávovar 2 páky"
          />
        </div>
        <div className="field">
          <span className="field-label">Ikona</span>
          <div className="icon-grid" role="radiogroup" aria-label="Ikona">
            {CONSUMER_ICONS.map((i) => (
              <button
                key={i.icon}
                type="button"
                role="radio"
                aria-checked={icon === i.icon}
                aria-label={i.label}
                title={i.label}
                className={`icon-option${icon === i.icon ? ' selected' : ''}`}
                onClick={() => setIcon(i.icon)}
              >
                <ConsumerIcon icon={i.icon} />
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label htmlFor="ct-plug">Zástrčka (připojení)</label>
          <select id="ct-plug" value={plugId} onChange={(e) => setPlugId(e.target.value)}>
            {catalog.connectors.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="ct-power">Příkon (W)</label>
            <input
              id="ct-power"
              inputMode="decimal"
              value={power}
              onChange={(e) => setPower(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="ct-pf">Účiník cos φ</label>
            <input
              id="ct-pf"
              inputMode="decimal"
              value={powerFactor}
              onChange={(e) => setPowerFactor(e.target.value)}
            />
          </div>
        </div>
        {current !== null && plug && (
          <p className="muted">
            Proud: {formatNumber(current, 1)} A{plug.phases === 3 ? ' na fázi' : ''} ({plug.voltage}{' '}
            V)
            {current > findConnector(catalog, plug.id).ratedCurrent && (
              <span className="warning"> – překračuje {plug.ratedCurrent} A zástrčky</span>
            )}
          </p>
        )}
        {mode === 'edit' && usage > 0 && (
          <p className="muted">Změna se projeví u všech {usage} umístěných kusů v projektu.</p>
        )}
        {problems.map((p) => (
          <p key={p} className="dialog-error">
            {PROBLEM_TEXT[p]}
          </p>
        ))}
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Zrušit
          </button>
          <button type="submit" className="primary">
            Uložit
          </button>
        </div>
      </form>
    </div>
  );
}

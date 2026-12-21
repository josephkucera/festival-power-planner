import type { Catalog } from '../../domain/catalog';
import { findConnector } from '../../domain/catalog';
import type { ConsumerType, Id } from '../../domain/model';
import { formatNumber } from '../format';
import { ConsumerIcon } from '../ConsumerIcon';

interface Props {
  catalog: Catalog;
  types: ConsumerType[];
  /** Type currently being placed, highlighted. */
  placingTypeId: Id | null;
  usage: (typeId: Id) => number;
  onPlace: (type: ConsumerType) => void;
  onEdit: (type: ConsumerType) => void;
  onDelete: (type: ConsumerType) => void;
  onCreate: () => void;
  onAddPredefined: () => void;
}

export function ConsumerLibrary({
  catalog,
  types,
  placingTypeId,
  usage,
  onPlace,
  onEdit,
  onDelete,
  onCreate,
  onAddPredefined,
}: Props) {
  return (
    <section>
      <h3>Typy spotřebičů</h3>
      <p className="muted small">Kliknutím na typ ho začnete umísťovat do půdorysu.</p>
      {types.length === 0 && <p className="muted">Knihovna je prázdná.</p>}
      <ul className="type-list">
        {types.map((t) => {
          const used = usage(t.id);
          const plug = catalog.connectors.some((c) => c.id === t.plugConnectorId)
            ? findConnector(catalog, t.plugConnectorId).name
            : '?';
          return (
            <li key={t.id} className={t.id === placingTypeId ? 'placing' : ''}>
              <button className="type-main" onClick={() => onPlace(t)} title="Umístit do půdorysu">
                <span className="type-icon">
                  <ConsumerIcon icon={t.icon} />
                </span>
                <span className="type-text">
                  <span className="type-name">{t.name}</span>
                  <span className="type-meta">
                    {formatNumber(t.power / 1000, 2)} kW · {plug}
                    {used > 0 && ` · ${used}× v projektu`}
                  </span>
                </span>
              </button>
              <button
                className="icon"
                onClick={() => onEdit(t)}
                aria-label={`Upravit ${t.name}`}
                title="Upravit"
              >
                ✎
              </button>
              <button
                className="icon"
                onClick={() => onDelete(t)}
                disabled={used > 0}
                aria-label={`Smazat ${t.name}`}
                title={used > 0 ? 'Typ se v projektu používá' : 'Smazat typ'}
              >
                ×
              </button>
            </li>
          );
        })}
      </ul>
      <div className="button-row">
        <button onClick={onCreate}>+ Nový typ spotřebiče</button>
        <button onClick={onAddPredefined} title="Přidá chybějící předdefinované typy">
          Doplnit předdefinované
        </button>
      </div>
    </section>
  );
}

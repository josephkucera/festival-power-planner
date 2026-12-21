import { useId } from 'react';
import {
  FURNITURE_CATEGORY_LABELS,
  normalizeRotation,
  withFurnitureType,
  type FurnitureItem,
  type FurnitureSummaryRow,
  type FurnitureType,
} from '../../domain/furniture';
import type { Id } from '../../domain/model';
import { formatNumber, formatSize } from '../format';
import { MOD_KEY } from '../shortcuts';
import { FURNITURE_STYLE } from '../furnitureStyle';

export function FurnitureSwatch({
  type,
}: {
  type: Pick<FurnitureType, 'category' | 'width' | 'depth' | 'round'>;
}) {
  const style = FURNITURE_STYLE[type.category];
  const ratio = type.depth / type.width;
  return (
    <span className="furniture-swatch" aria-hidden>
      <span
        style={{
          width: ratio > 1 ? `${18 / ratio}px` : '18px',
          height: ratio > 1 ? '18px' : `${18 * ratio}px`,
          background: style.fill,
          borderColor: style.stroke,
          borderRadius: type.round ? '50%' : 0,
        }}
      />
    </span>
  );
}

/** Counts of placed furniture by type (soupis). */
export function FurnitureSummaryTable({ rows }: { rows: readonly FurnitureSummaryRow[] }) {
  if (rows.length === 0) return <p className="muted">Žádný mobiliář.</p>;
  return (
    <table className="bom">
      <thead>
        <tr>
          <th>Druh</th>
          <th>Typ</th>
          <th>Rozměr</th>
          <th className="num">Počet</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={`${r.category}|${r.name}|${r.width}|${r.depth}`}>
            <td>{FURNITURE_CATEGORY_LABELS[r.category]}</td>
            <td>{r.name}</td>
            <td>{formatSize(r.width, r.depth, r.round)}</td>
            <td className="num">{r.count} ks</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Side panel in furniture mode when nothing is selected: types to place and the counts. */
export function FurnitureLibrary({
  types,
  placingTypeId,
  hasScale,
  summary,
  usage,
  onPlace,
  onCreate,
  onEdit,
  onDelete,
}: {
  types: readonly FurnitureType[];
  placingTypeId: Id | null;
  hasScale: boolean;
  summary: readonly FurnitureSummaryRow[];
  /** Placed pieces of a type in the project. */
  usage: (typeId: Id) => number;
  onPlace: (type: FurnitureType) => void;
  onCreate: () => void;
  onEdit: (type: FurnitureType) => void;
  onDelete: (type: FurnitureType) => void;
}) {
  return (
    <aside className="panel">
      <h2>Mobiliář</h2>
      {!hasScale && (
        <p className="warning small">
          Mobiliář se kreslí ve skutečné velikosti – nejdřív nastavte měřítko (nástroj Měřítko).
        </p>
      )}
      <section>
        <h3>Typy</h3>
        <p className="muted small">
          Kliknutím na typ ho začnete umísťovat. Vybraný kus otočíte klávesou R, kopii vedle
          vytvoříte {MOD_KEY} + D. Kusy se při přesunu přichytávají k sousedům.
        </p>
        {types.length === 0 && <p className="muted">V katalogu není žádný mobiliář.</p>}
        <ul className="type-list">
          {types.map((t, i) => {
            const used = usage(t.id);
            return (
              <li key={t.id} className={t.id === placingTypeId ? 'placing' : ''}>
                <button
                  className="type-main"
                  onClick={() => onPlace(t)}
                  disabled={!hasScale}
                  title={i < 9 ? `Umístit do půdorysu (${i + 1})` : 'Umístit do půdorysu'}
                >
                  <span className="type-icon">
                    <FurnitureSwatch type={t} />
                  </span>
                  <span className="type-text">
                    <span className="type-name">{t.name}</span>
                    <span className="type-meta">
                      {FURNITURE_CATEGORY_LABELS[t.category]} ·{' '}
                      {formatSize(t.width, t.depth, t.round)}
                      {used > 0 && ` · ${used}× v plánu`}
                    </span>
                  </span>
                </button>
                <button
                  className="icon"
                  onClick={() => onEdit(t)}
                  aria-label={`Upravit ${t.name}`}
                  title="Upravit název, tvar a rozměr"
                >
                  ✎
                </button>
                <button
                  className="icon"
                  onClick={() => onDelete(t)}
                  aria-label={`Smazat ${t.name}`}
                  title={used > 0 ? 'Smazat typ (rozmístěné kusy v plánu zůstanou)' : 'Smazat typ'}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
        <div className="button-row">
          <button onClick={onCreate}>+ Nový typ mobiliáře</button>
        </div>
      </section>
      <section>
        <h3>Soupis</h3>
        <FurnitureSummaryTable rows={summary} />
      </section>
    </aside>
  );
}

/** Properties of the selected piece of furniture. */
export function FurniturePanel({
  item,
  types,
  onChange,
  onDuplicate,
  onDelete,
}: {
  item: FurnitureItem;
  types: readonly FurnitureType[];
  onChange: (item: FurnitureItem) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const typeId = useId();
  const labelId = useId();
  const rotationId = useId();
  const known = types.some((t) => t.id === item.typeId);
  const rotate = (by: number) =>
    onChange({ ...item, rotation: normalizeRotation(item.rotation + by) });
  return (
    <aside className="panel" key={item.id}>
      <h2>{FURNITURE_CATEGORY_LABELS[item.category]}</h2>
      <div className="field">
        <label htmlFor={typeId}>Typ</label>
        <select
          id={typeId}
          value={item.typeId}
          onChange={(e) => {
            const type = types.find((t) => t.id === e.target.value);
            if (type) onChange(withFurnitureType(item, type));
          }}
        >
          {!known && <option value={item.typeId}>{item.name}</option>}
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      <p className="small muted">
        {item.round ? 'Kulatý' : 'Obdélník'}, rozměr:{' '}
        {formatSize(item.width, item.depth, item.round)}
      </p>
      <div className="field">
        <label htmlFor={labelId}>Popisek na plánu</label>
        <input
          id={labelId}
          defaultValue={item.label ?? ''}
          placeholder="např. název stánku"
          onBlur={(e) => {
            const label = e.target.value.trim();
            if (label === (item.label ?? '')) return;
            const next: FurnitureItem = { ...item };
            if (label) next.label = label;
            else delete next.label;
            onChange(next);
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </div>
      {/* A circle looks the same at any rotation. */}
      {!(item.round && item.width === item.depth) && (
        <div className="field">
          <label htmlFor={rotationId}>Otočení</label>
          <div className="field-input">
            <button onClick={() => rotate(-90)} title="Otočit o 90° doleva" aria-label="Doleva">
              ↺
            </button>
            <input
              id={rotationId}
              key={item.rotation}
              inputMode="decimal"
              defaultValue={formatNumber(item.rotation, 1)}
              onBlur={(e) => {
                const value = Number(e.target.value.replace(',', '.'));
                if (Number.isFinite(value) && normalizeRotation(value) !== item.rotation)
                  onChange({ ...item, rotation: normalizeRotation(value) });
                else e.target.value = formatNumber(item.rotation, 1);
              }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
            <span className="field-unit">°</span>
            <button
              onClick={() => rotate(90)}
              title="Otočit o 90° doprava (R)"
              aria-label="Doprava"
            >
              ↻
            </button>
          </div>
        </div>
      )}
      <div className="panel-actions">
        <button onClick={onDuplicate} title={`${MOD_KEY} + D`}>
          Kopie vedle
        </button>
        <button className="danger" onClick={onDelete}>
          Smazat
        </button>
      </div>
    </aside>
  );
}

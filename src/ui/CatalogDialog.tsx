import { useState } from 'react';
import type {
  BreakerSpec,
  CableTypeSpec,
  Catalog,
  ConnectorSpec,
  ElementDefaults,
  PlanningSettings,
} from '../domain/catalog';
import {
  newCatalogId,
  validateCatalog,
  type CatalogProblem,
  type CatalogSection,
  type CatalogUsage,
} from '../domain/catalogEdit';
import {
  FURNITURE_CATEGORIES,
  FURNITURE_CATEGORY_LABELS,
  type FurnitureCategory,
  type FurnitureType,
} from '../domain/furniture';
import type { Id } from '../domain/model';
import { czPlural, formatNumber, parseNonNegativeNumber, parsePieces } from './format';

type Tab = 'connectors' | 'cables' | 'lengths' | 'settings' | 'furniture';

const TABS: { id: Tab; label: string; sections: CatalogSection[] }[] = [
  { id: 'connectors', label: 'Konektory', sections: ['connectors'] },
  { id: 'cables', label: 'Kabely', sections: ['cableTypes'] },
  { id: 'lengths', label: 'Délky a jističe', sections: ['standardLengths', 'breakers'] },
  { id: 'settings', label: 'Výpočty a výchozí hodnoty', sections: ['settings', 'defaults'] },
  { id: 'furniture', label: 'Mobiliář', sections: ['furnitureTypes'] },
];

const SETTING_FIELDS: {
  key: keyof PlanningSettings;
  label: string;
  unit: string;
  /** Shown value = stored value × factor (ratios as %). */
  factor?: number;
  hint?: string;
}[] = [
  { key: 'lengthReserve', label: 'Rezerva délky kabelu', unit: '%', factor: 100 },
  {
    key: 'maxPiecesPerBranch',
    label: 'Max. počet kusů v jedné větvi',
    unit: 'ks',
    hint: 'Kolik kabelů lze spojit za sebou.',
  },
  {
    key: 'surplusInfoRatio',
    label: 'Upozornit na velký přebytek délky od',
    unit: '×',
    hint: 'Poměr délka kabelu / potřebná délka, od kterého se nabídne spojená varianta.',
  },
  {
    key: 'utilizationWarnRatio',
    label: 'Varovat při vytížení větve od',
    unit: '%',
    factor: 100,
  },
  {
    key: 'phaseImbalanceWarnRatio',
    label: 'Varovat při nesymetrii fází od',
    unit: '%',
    factor: 100,
  },
  {
    key: 'phaseImbalanceMinCurrent',
    label: 'Nesymetrii ignorovat pod',
    unit: 'A',
    hint: 'Malé zátěže jsou vždy nerovnoměrné.',
  },
  { key: 'voltageDropWarnPercent', label: 'Varovat při úbytku napětí od', unit: '%' },
  { key: 'conductivity', label: 'Vodivost vodiče (měď 56)', unit: 'm/(Ω·mm²)' },
  { key: 'stripSocketCount', label: 'Zásuvek na nové liště', unit: 'ks' },
  {
    key: 'stripRadius',
    label: 'Navrhnout lištu pro spotřebiče do vzdálenosti',
    unit: 'm',
    hint: 'Kabely ze stejného rozvaděče ke spotřebičům blízko sebe lze nahradit jedním kabelem s lištou.',
  },
];

function problemText(p: CatalogProblem): string {
  switch (p.code) {
    case 'required':
      return 'Zadejte název.';
    case 'duplicate':
      if (p.section === 'standardLengths')
        return p.field === 'voltage' ? 'Napětí je uvedeno dvakrát.' : 'Délka se opakuje.';
      if (p.section === 'breakers') return 'Stejný jistič je uveden dvakrát.';
      return 'Název se opakuje.';
    case 'positive':
      return p.section === 'standardLengths' && p.field === 'lengths'
        ? 'Délky musí být kladná čísla oddělená středníkem.'
        : 'Hodnota musí být kladné číslo.';
    case 'integer':
      return 'Hodnota musí být celé kladné číslo.';
    case 'range':
      if (p.section === 'cableTypes') return 'Kabel musí mít alespoň 3 žíly.';
      return 'Hodnota je mimo povolený rozsah.';
    case 'no-lengths':
      return 'Pro toto napětí nejsou zadané standardní délky kabelů.';
    case 'no-5-core-cable':
      return 'Pro třífázové konektory je potřeba alespoň jeden pětižilový kabel.';
    case 'empty':
      if (p.section === 'standardLengths' && p.field === 'lengths')
        return 'Zadejte alespoň jednu délku.';
      return 'Seznam nesmí být prázdný.';
    case 'missing-reference':
      return 'Vybraný konektor v katalogu není.';
  }
}

/** Number input that keeps the typed text; invalid text reports NaN. */
function NumInput({
  value,
  onChange,
  factor = 1,
  invalid,
  disabled,
  label,
  title,
}: {
  value: number;
  onChange: (value: number) => void;
  factor?: number;
  invalid?: boolean;
  disabled?: boolean;
  label: string;
  title?: string | undefined;
}) {
  const [text, setText] = useState(Number.isFinite(value) ? formatNumber(value * factor, 4) : '');
  return (
    <input
      className="num-input"
      inputMode="decimal"
      aria-label={label}
      title={title}
      value={text}
      disabled={disabled}
      aria-invalid={invalid}
      onChange={(e) => {
        setText(e.target.value);
        const parsed = parseNonNegativeNumber(e.target.value);
        onChange(parsed === null ? NaN : parsed / factor);
      }}
    />
  );
}

/** Text input for "5; 10; 25" lists of lengths. */
function LengthsInput({
  value,
  onChange,
  invalid,
  label,
}: {
  value: number[];
  onChange: (value: number[]) => void;
  invalid: boolean;
  label: string;
}) {
  const [text, setText] = useState(value.map((v) => formatNumber(v)).join('; '));
  return (
    <input
      aria-label={label}
      value={text}
      aria-invalid={invalid}
      onChange={(e) => {
        setText(e.target.value);
        if (e.target.value.trim() === '') return onChange([]);
        const parsed = parsePieces(e.target.value);
        onChange(parsed ? [...parsed].sort((a, b) => a - b) : [NaN]);
      }}
    />
  );
}

interface Props {
  catalog: Catalog;
  usage: CatalogUsage;
  /** Reset to defaults keeping custom entries in use (computed by the caller). */
  onReset: () => Catalog;
  onSave: (catalog: Catalog) => void;
  onCancel: () => void;
}

export function CatalogDialog({ catalog, usage, onReset, onSave, onCancel }: Props) {
  const [draft, setDraft] = useState(catalog);
  const [tab, setTab] = useState<Tab>('connectors');
  /** Bumped on reset so inputs re-read their values. */
  const [generation, setGeneration] = useState(0);

  const problems = validateCatalog(draft);
  const invalid = (section: CatalogSection, item: string, field: string) =>
    problems.some((p) => p.section === section && p.item === item && p.field === field);
  const tabProblems = (t: (typeof TABS)[number]) =>
    problems.filter((p) => t.sections.includes(p.section));
  const changed = JSON.stringify(draft) !== JSON.stringify(catalog);

  const allIds = [
    ...draft.connectors.map((c) => c.id),
    ...draft.cableTypes.map((c) => c.id),
    ...draft.furnitureTypes.map((t) => t.id),
  ];
  const update = (patch: Partial<Catalog>) => setDraft((d) => ({ ...d, ...patch }));

  const setConnector = (id: Id, patch: Partial<ConnectorSpec>) =>
    update({ connectors: draft.connectors.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  const setCable = (id: Id, patch: Partial<CableTypeSpec>) =>
    update({ cableTypes: draft.cableTypes.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  const setFurniture = (id: Id, patch: Partial<FurnitureType>) =>
    update({
      furnitureTypes: draft.furnitureTypes.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    });
  const addFurniture = () => {
    const name = 'Nový stůl';
    update({
      furnitureTypes: [
        ...draft.furnitureTypes,
        { id: newCatalogId(name, allIds), name, category: 'table', width: 1.8, depth: 0.8 },
      ],
    });
  };
  const setBreaker = (index: number, patch: Partial<BreakerSpec>) =>
    update({ breakers: draft.breakers.map((b, i) => (i === index ? { ...b, ...patch } : b)) });
  const setDefaults = (patch: Partial<ElementDefaults>) =>
    update({ defaults: { ...draft.defaults, ...patch } });

  const addConnector = () => {
    const name = 'Nový konektor';
    update({
      connectors: [
        ...draft.connectors,
        {
          id: newCatalogId(name, allIds),
          name,
          family: 'CEE',
          voltage: 400,
          phases: 3,
          poles: 5,
          ratedCurrent: 16,
        },
      ],
    });
  };
  const addCable = () => {
    const name = 'Nový kabel';
    update({
      cableTypes: [
        ...draft.cableTypes,
        { id: newCatalogId(name, allIds), name, cores: 5, crossSection: 2.5, ampacity: 20 },
      ],
    });
  };

  const connectorUse = (id: Id) => usage.connectors.get(id) ?? 0;
  const cableUse = (id: Id) => usage.cableTypes.get(id) ?? 0;
  const usedVoltages = new Set(draft.connectors.map((c) => c.voltage));

  const current = TABS.find((t) => t.id === tab) ?? TABS[0];
  const shownProblems = current ? tabProblems(current) : [];
  const itemName = (p: CatalogProblem) => {
    if (p.section === 'connectors') return draft.connectors.find((c) => c.id === p.item)?.name;
    if (p.section === 'cableTypes') return draft.cableTypes.find((c) => c.id === p.item)?.name;
    if (p.section === 'furnitureTypes')
      return draft.furnitureTypes.find((t) => t.id === p.item)?.name;
    if (p.section === 'standardLengths' && p.item) return `${p.item} V`;
    if (p.section === 'breakers' && p.item) {
      const b = draft.breakers[Number(p.item)];
      return b ? `${b.characteristic}${formatNumber(b.ratedCurrent)}` : undefined;
    }
    if (p.section === 'settings') return SETTING_FIELDS.find((f) => f.key === p.item)?.label;
    return undefined;
  };

  return (
    <div className="dialog-backdrop" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <div className="dialog dialog-wide catalog-dialog" role="dialog" aria-labelledby="cat-title">
        <h2 id="cat-title">Katalog</h2>
        <p className="small muted">
          Hodnoty jsou orientační – před akcí je ověřte podle skutečného vybavení. Katalog je
          společný pro všechny projekty v tomto prohlížeči.
        </p>
        <div className="tabs" role="tablist">
          {TABS.map((t) => {
            const count = tabProblems(t).length;
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                className={tab === t.id ? 'active' : ''}
                onClick={() => setTab(t.id)}
              >
                {t.label}
                {count > 0 && <span className="tab-badge">{count}</span>}
              </button>
            );
          })}
        </div>

        <div className="dialog-scroll" key={generation}>
          {tab === 'connectors' && (
            <>
              <table className="catalog-table">
                <thead>
                  <tr>
                    <th>Název</th>
                    <th>Typ</th>
                    <th className="num">Napětí (V)</th>
                    <th>Fáze</th>
                    <th className="num">Pólů</th>
                    <th className="num">Proud (A)</th>
                    <th>Použití</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {draft.connectors.map((c) => {
                    const uses = connectorUse(c.id);
                    const isDefault = usage.defaultConnectors.has(c.id);
                    const locked = uses > 0;
                    const lockTitle = locked
                      ? 'Konektor se používá – parametry určující zapojení nelze měnit.'
                      : undefined;
                    return (
                      <tr key={c.id}>
                        <td>
                          <input
                            aria-label="Název"
                            value={c.name}
                            aria-invalid={invalid('connectors', c.id, 'name')}
                            onChange={(e) => setConnector(c.id, { name: e.target.value })}
                          />
                        </td>
                        <td>
                          <select
                            aria-label="Typ"
                            value={c.family}
                            disabled={locked}
                            title={lockTitle}
                            onChange={(e) =>
                              setConnector(c.id, {
                                family: e.target.value as ConnectorSpec['family'],
                              })
                            }
                          >
                            <option value="CEE">CEE</option>
                            <option value="Schuko">Schuko</option>
                          </select>
                        </td>
                        <td className="num">
                          <NumInput
                            label="Napětí"
                            value={c.voltage}
                            disabled={locked}
                            title={lockTitle}
                            invalid={invalid('connectors', c.id, 'voltage')}
                            onChange={(voltage) => setConnector(c.id, { voltage })}
                          />
                        </td>
                        <td>
                          <select
                            aria-label="Fáze"
                            value={c.phases}
                            disabled={locked}
                            title={lockTitle}
                            onChange={(e) =>
                              setConnector(c.id, { phases: e.target.value === '3' ? 3 : 1 })
                            }
                          >
                            <option value={1}>1f</option>
                            <option value={3}>3f</option>
                          </select>
                        </td>
                        <td className="num">
                          <NumInput
                            label="Pólů"
                            value={c.poles}
                            disabled={locked}
                            title={lockTitle}
                            invalid={invalid('connectors', c.id, 'poles')}
                            onChange={(poles) => setConnector(c.id, { poles })}
                          />
                        </td>
                        <td className="num">
                          <NumInput
                            label="Proud"
                            value={c.ratedCurrent}
                            invalid={invalid('connectors', c.id, 'ratedCurrent')}
                            onChange={(ratedCurrent) => setConnector(c.id, { ratedCurrent })}
                          />
                        </td>
                        <td className="small muted">
                          {uses > 0 ? `${uses}×` : '–'}
                          {isDefault && ' · výchozí'}
                        </td>
                        <td>
                          <button
                            className="icon-button"
                            aria-label={`Smazat ${c.name}`}
                            disabled={uses > 0 || isDefault}
                            title={
                              uses > 0
                                ? 'Konektor se používá v projektu nebo v knihovně spotřebičů.'
                                : isDefault
                                  ? 'Konektor je výchozí pro nové prvky (záložka Výpočty a výchozí hodnoty).'
                                  : 'Smazat'
                            }
                            onClick={() =>
                              update({ connectors: draft.connectors.filter((x) => x.id !== c.id) })
                            }
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <button onClick={addConnector}>+ Přidat konektor</button>
            </>
          )}

          {tab === 'cables' && (
            <>
              <table className="catalog-table">
                <thead>
                  <tr>
                    <th>Název</th>
                    <th className="num">Žil</th>
                    <th className="num">Průřez (mm²)</th>
                    <th className="num">Zatížitelnost (A)</th>
                    <th>Použití</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {draft.cableTypes.map((c) => {
                    const uses = cableUse(c.id);
                    return (
                      <tr key={c.id}>
                        <td>
                          <input
                            aria-label="Název"
                            value={c.name}
                            aria-invalid={invalid('cableTypes', c.id, 'name')}
                            onChange={(e) => setCable(c.id, { name: e.target.value })}
                          />
                        </td>
                        <td className="num">
                          <NumInput
                            label="Žil"
                            value={c.cores}
                            disabled={uses > 0}
                            title={
                              uses > 0 ? 'Kabel se používá – počet žil nelze měnit.' : undefined
                            }
                            invalid={invalid('cableTypes', c.id, 'cores')}
                            onChange={(cores) => setCable(c.id, { cores })}
                          />
                        </td>
                        <td className="num">
                          <NumInput
                            label="Průřez"
                            value={c.crossSection}
                            invalid={invalid('cableTypes', c.id, 'crossSection')}
                            onChange={(crossSection) => setCable(c.id, { crossSection })}
                          />
                        </td>
                        <td className="num">
                          <NumInput
                            label="Zatížitelnost"
                            value={c.ampacity}
                            invalid={invalid('cableTypes', c.id, 'ampacity')}
                            onChange={(ampacity) => setCable(c.id, { ampacity })}
                          />
                        </td>
                        <td className="small muted">{uses > 0 ? `${uses}×` : '–'}</td>
                        <td>
                          <button
                            className="icon-button"
                            aria-label={`Smazat ${c.name}`}
                            disabled={uses > 0}
                            title={uses > 0 ? 'Kabel se používá v projektu.' : 'Smazat'}
                            onClick={() =>
                              update({ cableTypes: draft.cableTypes.filter((x) => x.id !== c.id) })
                            }
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <button onClick={addCable}>+ Přidat kabel</button>
              <p className="small muted">
                Zatížitelnost je orientační a závisí na způsobu uložení, teplotě a navinutí kabelu
                na bubnu.
              </p>
            </>
          )}

          {tab === 'furniture' && (
            <>
              <table className="catalog-table">
                <thead>
                  <tr>
                    <th>Název</th>
                    <th>Druh</th>
                    <th>Tvar</th>
                    <th className="num">Šířka / průměr (m)</th>
                    <th className="num">Hloubka (m)</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {draft.furnitureTypes.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <input
                          aria-label="Název"
                          value={t.name}
                          aria-invalid={invalid('furnitureTypes', t.id, 'name')}
                          onChange={(e) => setFurniture(t.id, { name: e.target.value })}
                        />
                      </td>
                      <td>
                        <select
                          aria-label="Druh"
                          value={t.category}
                          onChange={(e) =>
                            setFurniture(t.id, { category: e.target.value as FurnitureCategory })
                          }
                        >
                          {FURNITURE_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {FURNITURE_CATEGORY_LABELS[c]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <select
                          aria-label="Tvar"
                          value={t.round ? 'round' : 'rect'}
                          onChange={(e) => {
                            const next: FurnitureType = { ...t };
                            if (e.target.value === 'round') next.round = true;
                            else delete next.round;
                            update({
                              furnitureTypes: draft.furnitureTypes.map((x) =>
                                x.id === t.id ? next : x,
                              ),
                            });
                          }}
                        >
                          <option value="rect">Obdélník</option>
                          <option value="round">Kulatý / oválný</option>
                        </select>
                      </td>
                      <td className="num">
                        <NumInput
                          label="Šířka"
                          value={t.width}
                          invalid={invalid('furnitureTypes', t.id, 'width')}
                          onChange={(width) => setFurniture(t.id, { width })}
                        />
                      </td>
                      <td className="num">
                        <NumInput
                          label="Hloubka"
                          value={t.depth}
                          invalid={invalid('furnitureTypes', t.id, 'depth')}
                          onChange={(depth) => setFurniture(t.id, { depth })}
                        />
                      </td>
                      <td>
                        <button
                          className="icon-button"
                          aria-label={`Smazat ${t.name}`}
                          title="Smazat (už rozmístěné kusy v plánu zůstanou)"
                          onClick={() =>
                            update({
                              furnitureTypes: draft.furnitureTypes.filter((x) => x.id !== t.id),
                            })
                          }
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button onClick={addFurniture}>+ Přidat typ mobiliáře</button>
              <p className="small muted">
                Rozměry jsou půdorysné (šířka × hloubka); kulatý stůl má šířku i hloubku rovnou
                průměru. Po uložení se změna projeví i u rozmístěných kusů daného typu.
              </p>
            </>
          )}

          {tab === 'lengths' && (
            <div className="catalog-columns">
              <section>
                <h3>Standardní délky kabelů</h3>
                <table className="catalog-table">
                  <thead>
                    <tr>
                      <th className="num">Napětí (V)</th>
                      <th>Délky (m), oddělené středníkem</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {draft.standardLengths.map((s, i) => (
                      <tr key={i}>
                        <td className="num">
                          <NumInput
                            label="Napětí"
                            value={s.voltage}
                            disabled={usedVoltages.has(s.voltage)}
                            title={
                              usedVoltages.has(s.voltage)
                                ? 'Toto napětí mají některé konektory.'
                                : undefined
                            }
                            invalid={invalid('standardLengths', String(s.voltage), 'voltage')}
                            onChange={(voltage) =>
                              update({
                                standardLengths: draft.standardLengths.map((x, j) =>
                                  j === i ? { ...x, voltage } : x,
                                ),
                              })
                            }
                          />
                        </td>
                        <td>
                          <LengthsInput
                            label={`Délky pro ${s.voltage} V`}
                            value={s.lengths}
                            invalid={invalid('standardLengths', String(s.voltage), 'lengths')}
                            onChange={(lengths) =>
                              update({
                                standardLengths: draft.standardLengths.map((x, j) =>
                                  j === i ? { ...x, lengths } : x,
                                ),
                              })
                            }
                          />
                        </td>
                        <td>
                          <button
                            className="icon-button"
                            aria-label={`Smazat délky pro ${s.voltage} V`}
                            disabled={usedVoltages.has(s.voltage)}
                            onClick={() =>
                              update({
                                standardLengths: draft.standardLengths.filter((_, j) => j !== i),
                              })
                            }
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <button
                  onClick={() =>
                    update({
                      standardLengths: [...draft.standardLengths, { voltage: NaN, lengths: [] }],
                    })
                  }
                >
                  + Přidat napěťovou třídu
                </button>
              </section>
              <section>
                <h3>Jističe</h3>
                <table className="catalog-table">
                  <thead>
                    <tr>
                      <th>Charakteristika</th>
                      <th className="num">Proud (A)</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {draft.breakers.map((b, i) => (
                      <tr key={i}>
                        <td>
                          <select
                            aria-label="Charakteristika"
                            value={b.characteristic}
                            onChange={(e) =>
                              setBreaker(i, {
                                characteristic: e.target.value as BreakerSpec['characteristic'],
                              })
                            }
                          >
                            <option>B</option>
                            <option>C</option>
                            <option>D</option>
                          </select>
                        </td>
                        <td className="num">
                          <NumInput
                            label="Proud jističe"
                            value={b.ratedCurrent}
                            invalid={invalid('breakers', String(i), 'ratedCurrent')}
                            onChange={(ratedCurrent) => setBreaker(i, { ratedCurrent })}
                          />
                        </td>
                        <td>
                          <button
                            className="icon-button"
                            aria-label={`Smazat jistič ${b.characteristic}${b.ratedCurrent}`}
                            onClick={() =>
                              update({ breakers: draft.breakers.filter((_, j) => j !== i) })
                            }
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <button
                  onClick={() =>
                    update({
                      breakers: [...draft.breakers, { ratedCurrent: NaN, characteristic: 'B' }],
                    })
                  }
                >
                  + Přidat jistič
                </button>
              </section>
            </div>
          )}

          {tab === 'settings' && (
            <div className="catalog-columns">
              <section>
                <h3>Výpočty a upozornění</h3>
                {SETTING_FIELDS.map((f) => (
                  <label key={f.key} className="catalog-setting">
                    <span>
                      {f.label}
                      {f.hint && <span className="small muted"> – {f.hint}</span>}
                    </span>
                    <span className="field-input">
                      <NumInput
                        label={f.label}
                        value={draft.settings[f.key]}
                        {...(f.factor !== undefined && { factor: f.factor })}
                        invalid={invalid('settings', f.key, f.key)}
                        onChange={(value) =>
                          update({ settings: { ...draft.settings, [f.key]: value } })
                        }
                      />
                      <span className="field-unit">{f.unit}</span>
                    </span>
                  </label>
                ))}
              </section>
              <section>
                <h3>Výchozí hodnoty nových prvků</h3>
                {(
                  [
                    ['sourceConnectorId', 'Konektor přípojky'],
                    ['distributorInputConnectorId', 'Vstup rozvaděče'],
                    ['consumerPlugConnectorId', 'Zástrčka nového typu spotřebiče'],
                    ['stripConnectorId', 'Zásuvková lišta (zástrčka i zásuvky)'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="catalog-setting">
                    <span>{label}</span>
                    <select
                      value={draft.defaults[key]}
                      aria-invalid={invalid('defaults', key, key)}
                      onChange={(e) => setDefaults({ [key]: e.target.value })}
                    >
                      {draft.connectors.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <div className="catalog-setting">
                  <span>Výstupy nového rozvaděče</span>
                  <div className="catalog-outputs">
                    {draft.defaults.distributorOutputConnectorIds.map((id, i) => (
                      <span key={i} className="catalog-output">
                        <select
                          aria-label={`Výstup ${i + 1}`}
                          value={id}
                          onChange={(e) =>
                            setDefaults({
                              distributorOutputConnectorIds:
                                draft.defaults.distributorOutputConnectorIds.map((x, j) =>
                                  j === i ? e.target.value : x,
                                ),
                            })
                          }
                        >
                          {draft.connectors.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <button
                          className="icon-button"
                          aria-label={`Odebrat výstup ${i + 1}`}
                          onClick={() =>
                            setDefaults({
                              distributorOutputConnectorIds:
                                draft.defaults.distributorOutputConnectorIds.filter(
                                  (_, j) => j !== i,
                                ),
                            })
                          }
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    <button
                      onClick={() =>
                        setDefaults({
                          distributorOutputConnectorIds: [
                            ...draft.defaults.distributorOutputConnectorIds,
                            draft.defaults.consumerPlugConnectorId,
                          ],
                        })
                      }
                    >
                      + Výstup
                    </button>
                  </div>
                </div>
                <label className="catalog-setting">
                  <span>Příkon nového typu spotřebiče</span>
                  <span className="field-input">
                    <NumInput
                      label="Příkon nového typu spotřebiče"
                      value={draft.defaults.consumerPower}
                      invalid={invalid('defaults', 'consumerPower', 'consumerPower')}
                      onChange={(consumerPower) => setDefaults({ consumerPower })}
                    />
                    <span className="field-unit">W</span>
                  </span>
                </label>
                <label className="catalog-setting">
                  <span>Účiník (cos φ) nového typu spotřebiče</span>
                  <span className="field-input">
                    <NumInput
                      label="Účiník nového typu spotřebiče"
                      value={draft.defaults.consumerPowerFactor}
                      invalid={invalid('defaults', 'consumerPowerFactor', 'consumerPowerFactor')}
                      onChange={(consumerPowerFactor) => setDefaults({ consumerPowerFactor })}
                    />
                  </span>
                </label>
              </section>
            </div>
          )}

          {shownProblems.length > 0 && (
            <ul className="catalog-problems" role="alert">
              {shownProblems.map((p, i) => {
                const name = itemName(p);
                return (
                  <li key={i}>
                    {name ? `${name}: ` : ''}
                    {problemText(p)}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="dialog-actions">
          <button
            className="danger-text"
            style={{ marginRight: 'auto' }}
            onClick={() => {
              if (
                window.confirm(
                  'Obnovit výchozí katalog? Vlastní konektory a kabely, které se nepoužívají, budou odstraněny.',
                )
              ) {
                setDraft(onReset());
                setGeneration((g) => g + 1);
              }
            }}
          >
            Obnovit výchozí
          </button>
          {problems.length > 0 && (
            <span className="dialog-error">
              {problems.length} {czPlural(problems.length, 'chyba', 'chyby', 'chyb')}
            </span>
          )}
          <button onClick={onCancel}>Zrušit</button>
          <button
            className="primary"
            disabled={problems.length > 0 || !changed}
            onClick={() => onSave(draft)}
          >
            Uložit katalog
          </button>
        </div>
      </div>
    </div>
  );
}

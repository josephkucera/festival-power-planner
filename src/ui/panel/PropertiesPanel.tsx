import { useId, type ReactNode } from 'react';
import type { Catalog, ConnectorSpec } from '../../domain/catalog';
import { findConnector } from '../../domain/catalog';
import type { NodeAnalysis } from '../../domain/analysis';
import { applyConsumerType } from '../../domain/consumerTypes';
import type {
  Consumer,
  ConsumerType,
  Distributor,
  DistributorOutput,
  PlanNode,
  Source,
} from '../../domain/model';
import {
  consumerCurrent,
  createOutput,
  PHASES,
  withOutputSocket,
  withSourceConnector,
} from '../../domain/nodes';
import { formatNumber } from '../format';
import { NODE_KIND_LABELS, styleKindOf } from '../nodeStyle';
import { PhaseTiles } from './LoadSummary';
import { NumberField } from './NumberField';
import { iconText } from '../consumerIcons';

interface Props {
  catalog: Catalog;
  node: PlanNode | null;
  nodes: PlanNode[];
  onChange: (node: PlanNode) => void;
  onDelete: (node: PlanNode) => void;
  newId: () => string;
  consumerTypes: ConsumerType[];
  onEditType: (type: ConsumerType) => void;
  /** Edit only this consumer (creates a new type). */
  onDeriveType: (consumer: Consumer) => void;
  /** Library section shown when nothing is selected. */
  library: ReactNode;
  /** Issues list shown when nothing is selected. */
  issuesList: ReactNode;
  /** Power strip suggestions shown when nothing is selected. */
  suggestions: ReactNode;
  /** Board outputs that have a cable. */
  usedOutputIds: ReadonlySet<string>;
  /** Consumers plugged into the selected power strip. */
  stripGroup?: ReactNode;
  analysis: NodeAnalysis | undefined;
  /** Messages of issues concerning the selected node. */
  issues: string[];
}

export function PropertiesPanel({
  catalog,
  node,
  nodes,
  onChange,
  onDelete,
  newId,
  consumerTypes,
  onEditType,
  onDeriveType,
  library,
  issuesList,
  suggestions,
  usedOutputIds,
  stripGroup,
  analysis,
  issues,
}: Props) {
  if (!node) {
    const count = (kind: ReturnType<typeof styleKindOf>) =>
      nodes.filter((n) => styleKindOf(n) === kind).length;
    return (
      <aside className="panel">
        <h2>Prvky</h2>
        <p className="muted">
          Přípojky: {count('source')} · Rozvaděče: {count('distributor')} · Lišty: {count('strip')}{' '}
          · Spotřebiče: {count('consumer')}
        </p>
        <p className="muted small">Prvek vyberete kliknutím a přesunete tažením v režimu Posun.</p>
        {suggestions}
        {issuesList}
        {library}
      </aside>
    );
  }

  return (
    <aside className="panel" key={node.id}>
      <h2>{NODE_KIND_LABELS[styleKindOf(node)]}</h2>
      <TextField label="Název" value={node.name} onCommit={(name) => onChange({ ...node, name })} />
      {node.kind === 'source' && <SourceForm catalog={catalog} node={node} onChange={onChange} />}
      {node.kind === 'distributor' && node.strip && (
        <StripForm
          catalog={catalog}
          node={node}
          onChange={onChange}
          newId={newId}
          usedOutputIds={usedOutputIds}
        />
      )}
      {node.kind === 'distributor' && node.strip && stripGroup}
      {node.kind === 'distributor' && !node.strip && (
        <DistributorForm catalog={catalog} node={node} onChange={onChange} newId={newId} />
      )}
      {node.kind === 'consumer' && (
        <ConsumerForm
          catalog={catalog}
          node={node}
          onChange={onChange}
          types={consumerTypes}
          usage={nodes.filter((n) => n.kind === 'consumer' && n.typeId === node.typeId).length}
          onEditType={onEditType}
          onDeriveType={onDeriveType}
        />
      )}
      {analysis && node.kind !== 'consumer' && (
        <>
          <h3>{node.kind === 'source' ? 'Odběr z přípojky' : 'Zatížení vstupu'}</h3>
          <PhaseTiles loads={analysis.phaseLoads} />
          {analysis.imbalance !== null && (
            <p className="small muted">
              Nevyváženost fází: {formatNumber(analysis.imbalance * 100, 0)} %
            </p>
          )}
        </>
      )}
      {analysis && !analysis.supplied && node.kind !== 'source' && (
        <p className="small muted">Prvek není napájený z přípojky.</p>
      )}
      {issues.map((m) => (
        <p key={m} className="warning small">
          {m}
        </p>
      ))}
      <div className="panel-actions">
        <button className="danger" onClick={() => onDelete(node)}>
          Smazat prvek
        </button>
      </div>
    </aside>
  );
}

function SourceForm({
  catalog,
  node,
  onChange,
}: {
  catalog: Catalog;
  node: Source;
  onChange: (n: Source) => void;
}) {
  return (
    <>
      <ConnectorSelect
        label="Konektor (zásuvka přípojky)"
        connectors={catalog.connectors}
        value={node.connectorId}
        onChange={(c) => onChange(withSourceConnector(node, c))}
      />
      <NumberField
        label="Max. proud (jistič přípojky)"
        unit="A"
        value={node.maxCurrent}
        onCommit={(maxCurrent) => onChange({ ...node, maxCurrent })}
      />
      <p className="muted">
        {node.voltage} V, {node.phases === 3 ? 'třífázová' : 'jednofázová'}
      </p>
    </>
  );
}

/** Power strip: one connector type for the plug and all sockets, and a socket count. */
function StripForm({
  catalog,
  node,
  onChange,
  newId,
  usedOutputIds,
}: {
  catalog: Catalog;
  node: Distributor;
  onChange: (n: Distributor) => void;
  newId: () => string;
  usedOutputIds: ReadonlySet<string>;
}) {
  const used = node.outputs.filter((o) => usedOutputIds.has(o.id)).length;
  const setConnector = (c: ConnectorSpec) =>
    onChange({
      ...node,
      inputConnectorId: c.id,
      outputs: node.outputs.map((o) => ({
        ...o,
        socketConnectorId: c.id,
        breakerCurrent: c.ratedCurrent,
        phase: c.phases === 3 ? 'L123' : 'L1',
      })),
    });
  const setCount = (count: number) => {
    const connector = findConnector(catalog, node.inputConnectorId);
    let outputs = [...node.outputs];
    while (outputs.length < count) {
      outputs.push({
        id: newId(),
        socketConnectorId: connector.id,
        breakerCurrent: connector.ratedCurrent,
        phase: connector.phases === 3 ? 'L123' : 'L1',
      });
    }
    // Remove free sockets only, from the end.
    for (let i = outputs.length - 1; i >= 0 && outputs.length > count; i--) {
      const o = outputs[i];
      if (o && !usedOutputIds.has(o.id)) outputs = outputs.filter((x) => x !== o);
    }
    onChange({ ...node, outputs });
  };
  return (
    <>
      <ConnectorSelect
        label="Zástrčka a zásuvky"
        connectors={catalog.connectors}
        value={node.inputConnectorId}
        onChange={setConnector}
      />
      <NumberField
        label="Počet zásuvek"
        value={node.outputs.length}
        unit="ks"
        max={12}
        onCommit={(v) => setCount(Math.max(1, used, Math.round(v)))}
      />
      <p className="small muted">
        Obsazeno {used} z {node.outputs.length}. Spotřebiče se zapojují přímo do lišty, kabel se k
        nim nepočítá. Lišta nemá jistič – chrání ji jistič výstupu, ze kterého je napájená.
      </p>
    </>
  );
}

function DistributorForm({
  catalog,
  node,
  onChange,
  newId,
}: {
  catalog: Catalog;
  node: Distributor;
  onChange: (n: Distributor) => void;
  newId: () => string;
}) {
  const updateOutput = (output: DistributorOutput) =>
    onChange({ ...node, outputs: node.outputs.map((o) => (o.id === output.id ? output : o)) });
  const firstSocket =
    catalog.defaults.distributorOutputConnectorIds[0] ?? catalog.connectors[0]?.id;

  return (
    <>
      <ConnectorSelect
        label="Vstupní konektor"
        connectors={catalog.connectors}
        value={node.inputConnectorId}
        onChange={(c) => onChange({ ...node, inputConnectorId: c.id })}
      />
      <h3>Výstupy</h3>
      {node.outputs.length === 0 && <p className="muted">Rozvaděč nemá žádné výstupy.</p>}
      <table className="outputs">
        <thead>
          <tr>
            <th>Zásuvka</th>
            <th>Jistič</th>
            <th>Fáze</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {node.outputs.map((output) => {
            const socket = findConnector(catalog, output.socketConnectorId);
            const siblings = node.outputs.filter((o) => o.id !== output.id);
            return (
              <tr key={output.id}>
                <td>
                  <select
                    aria-label="Zásuvka"
                    value={output.socketConnectorId}
                    onChange={(e) =>
                      updateOutput(withOutputSocket(catalog, output, e.target.value, siblings))
                    }
                  >
                    {catalog.connectors.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select
                    aria-label="Jistič"
                    value={output.breakerCurrent}
                    onChange={(e) =>
                      updateOutput({ ...output, breakerCurrent: Number(e.target.value) })
                    }
                  >
                    {[...new Set(catalog.breakers.map((b) => b.ratedCurrent))].map((a) => (
                      <option key={a} value={a}>
                        {a} A
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  {socket.phases === 3 ? (
                    <span className="muted">3f</span>
                  ) : (
                    <select
                      aria-label="Fáze"
                      value={output.phase}
                      onChange={(e) =>
                        updateOutput({
                          ...output,
                          phase: e.target.value as DistributorOutput['phase'],
                        })
                      }
                    >
                      {PHASES.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  )}
                </td>
                <td>
                  <button
                    className="icon"
                    aria-label="Odebrat výstup"
                    title="Odebrat výstup"
                    onClick={() =>
                      onChange({ ...node, outputs: node.outputs.filter((o) => o.id !== output.id) })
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
      {firstSocket && (
        <button
          onClick={() =>
            onChange({
              ...node,
              outputs: [...node.outputs, createOutput(catalog, newId(), firstSocket, node.outputs)],
            })
          }
        >
          + Přidat výstup
        </button>
      )}
    </>
  );
}

function ConsumerForm({
  catalog,
  node,
  onChange,
  types,
  usage,
  onEditType,
  onDeriveType,
}: {
  catalog: Catalog;
  node: Consumer;
  onChange: (n: Consumer) => void;
  types: ConsumerType[];
  usage: number;
  onEditType: (type: ConsumerType) => void;
  onDeriveType: (consumer: Consumer) => void;
}) {
  const plug = findConnector(catalog, node.plugConnectorId);
  const current = consumerCurrent(catalog, node);
  const type = types.find((t) => t.id === node.typeId);
  return (
    <>
      <Field label="Typ spotřebiče">
        {(id) => (
          <select
            id={id}
            value={type ? node.typeId : ''}
            onChange={(e) => {
              const next = types.find((t) => t.id === e.target.value);
              if (next) onChange(applyConsumerType(catalog, node, next));
            }}
          >
            {!type && <option value="">(typ už v knihovně není)</option>}
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {iconText(t.icon)} {t.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <dl className="props">
        <dt>Zástrčka</dt>
        <dd>{plug.name}</dd>
        <dt>Příkon</dt>
        <dd>{formatNumber(node.power)} W</dd>
        <dt>cos φ</dt>
        <dd>{formatNumber(node.powerFactor)}</dd>
        <dt>Proud</dt>
        <dd>
          {formatNumber(current, 1)} A{node.phases === 3 ? ' na fázi' : ''}
        </dd>
      </dl>
      {current > plug.ratedCurrent && (
        <p className="warning">
          Proud překračuje jmenovitý proud zástrčky ({plug.ratedCurrent} A).
        </p>
      )}
      {type && (
        <>
          <div className="button-row">
            <button onClick={() => onEditType(type)}>Upravit typ</button>
            <button onClick={() => onDeriveType(node)}>Upravit jen tento kus</button>
          </div>
          <p className="muted small">
            Úprava typu změní všech {usage} kusů. Úprava jen tohoto kusu (i pravým tlačítkem na
            půdorysu) vytvoří nový typ.
          </p>
        </>
      )}
    </>
  );
}

function ConnectorSelect({
  label,
  connectors,
  value,
  onChange,
}: {
  label: string;
  connectors: ConnectorSpec[];
  value: string;
  onChange: (connector: ConnectorSpec) => void;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <select
          id={id}
          value={value}
          onChange={(e) => {
            const connector = connectors.find((c) => c.id === e.target.value);
            if (connector) onChange(connector);
          }}
        >
          {connectors.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

function TextField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <input
          id={id}
          defaultValue={value}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && v !== value) onCommit(v);
            else e.target.value = value;
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      )}
    </Field>
  );
}

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
    </div>
  );
}

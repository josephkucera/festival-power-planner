import { useState } from 'react';
import {
  branchCables,
  freeOutputs,
  isDirectPlug,
  supplyProblem,
  withBranchOutput,
} from '../../domain/branches';
import type { Catalog } from '../../domain/catalog';
import { findConnector } from '../../domain/catalog';
import type { BranchAnalysis } from '../../domain/analysis';
import type { Branch, CableOverride, PlanNode, Scale } from '../../domain/model';
import { formatNumber, formatPieces, parsePieces, parsePositiveNumber } from '../format';
import { PhaseTiles, UtilizationMeter } from './LoadSummary';

interface Props {
  catalog: Catalog;
  branch: Branch;
  nodes: PlanNode[];
  branches: Branch[];
  scale: Scale | null;
  analysis: BranchAnalysis | undefined;
  /** Messages of issues concerning this branch. */
  issues: string[];
  onChange: (branch: Branch) => void;
  onDelete: (branch: Branch) => void;
  /** Route the cable around walls; absent when walls are not analysed yet. */
  onRouteAround?: (() => void) | undefined;
}

const LIMITED_BY = { breaker: 'jistič', cable: 'kabel', connector: 'konektor' } as const;

export function BranchPanel({
  catalog,
  branch,
  nodes,
  branches,
  scale,
  analysis,
  issues,
  onChange,
  onDelete,
  onRouteAround,
}: Props) {
  const start = nodes.find((n) => n.id === branch.from.nodeId);
  const end = nodes.find((n) => n.id === branch.to.nodeId);
  const fromConnector = findConnector(catalog, branch.fromConnectorId);
  const toConnector = findConnector(catalog, branch.toConnectorId);
  const cables = branchCables(catalog, branch, nodes, scale);
  // Plugged straight into a power strip: no cable to choose or measure.
  const direct = isDirectPlug(branch, nodes);
  const pct = formatNumber(catalog.settings.lengthReserve * 100, 0);

  const setOverride = (override: CableOverride | undefined) => {
    const next: Branch = { ...branch };
    if (override && (override.pieces || override.requiredLength !== undefined)) {
      next.override = override;
    } else {
      delete next.override;
    }
    onChange(next);
  };

  return (
    <aside className="panel" key={branch.id}>
      <h2>{direct ? 'Zapojení do lišty' : 'Kabel'}</h2>
      <dl className="props">
        <dt>Od</dt>
        <dd>{start?.name ?? '?'}</dd>
        <dt>Do</dt>
        <dd>{end?.name ?? '?'}</dd>
      </dl>

      {start?.kind === 'distributor' && (
        <div className="field">
          <label htmlFor="branch-output">{direct ? 'Zásuvka lišty' : 'Výstup rozvaděče'}</label>
          <select
            id="branch-output"
            value={branch.from.outputId}
            onChange={(e) => onChange(withBranchOutput(catalog, branch, start, e.target.value))}
          >
            {start.outputs.map((o, i) => {
              const own = o.id === branch.from.outputId;
              const free = freeOutputs(start, branches).some((f) => f.id === o.id);
              const socket = findConnector(catalog, o.socketConnectorId);
              const input = catalog.connectors.find((c) => c.id === branch.toConnectorId);
              const problem = input ? supplyProblem(socket, input) : null;
              const fits = problem === null;
              return (
                <option key={o.id} value={o.id} disabled={!own && (!free || !fits)}>
                  {i + 1}: {socket.name}, {o.breakerCurrent} A,{' '}
                  {o.phase === 'L123' ? '3f' : o.phase}
                  {!own && !free
                    ? ' (obsazeno)'
                    : problem === 'phase'
                      ? ' (jen 1f)'
                      : problem === 'current'
                        ? ' (slabší zásuvka)'
                        : problem === 'connector'
                          ? ' (jiný konektor)'
                          : ''}
                </option>
              );
            })}
          </select>
        </div>
      )}

      {direct && (
        <p className="small muted">
          Spotřebič je zapojený přímo do zásuvkové lišty, kabel se nepočítá.
        </p>
      )}
      <div className="field" hidden={direct}>
        <label htmlFor="branch-cable">Typ kabelu</label>
        <select
          id="branch-cable"
          value={branch.cableTypeId}
          onChange={(e) => onChange({ ...branch, cableTypeId: e.target.value })}
        >
          {catalog.cableTypes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} (do {c.ampacity} A)
            </option>
          ))}
        </select>
      </div>

      <dl className="props">
        <dt>Konektory</dt>
        <dd>
          {fromConnector.name} → {toConnector.name}
        </dd>
      </dl>

      {analysis && (
        <>
          <h3>Zatížení</h3>
          <PhaseTiles loads={analysis.phaseLoads} />
          <p className="small">
            {formatNumber(analysis.current, 1)} A z {formatNumber(analysis.limit, 1)} A (limit:{' '}
            {direct && analysis.limitedBy === 'breaker'
              ? 'zásuvka'
              : LIMITED_BY[analysis.limitedBy]}
            ) – {formatNumber(analysis.utilization * 100, 0)} %
          </p>
          <UtilizationMeter
            ratio={analysis.utilization}
            warnRatio={catalog.settings.utilizationWarnRatio}
          />
          {analysis.cumulativeVoltageDrop !== null && (
            <p className="small muted">
              Úbytek napětí: {formatNumber(analysis.voltageDrop ?? 0, 2)} % na kabelu,{' '}
              {formatNumber(analysis.cumulativeVoltageDrop, 2)} % od přípojky
            </p>
          )}
        </>
      )}
      {issues.map((m) => (
        <p key={m} className="warning small">
          {m}
        </p>
      ))}

      {!direct && (
        <>
          <h3>Délka</h3>
          {!cables ? (
            <p className="muted">Pro výpočet délek nastavte měřítko (Kalibrovat měřítko).</p>
          ) : (
            <>
              <dl className="props">
                <dt>Trasa</dt>
                <dd>{formatNumber(cables.routeLength, 1)} m</dd>
                <dt>Potřeba</dt>
                <dd>
                  {formatNumber(cables.required, 1)} m{' '}
                  <span className="muted small">
                    {branch.override?.requiredLength !== undefined
                      ? '(ručně)'
                      : `(+${pct} % rezerva)`}
                  </span>
                </dd>
                <dt>Kabely</dt>
                <dd>
                  {cables.selection.ok ? (
                    <>
                      {formatPieces(cables.selection.pieces)}
                      {cables.selection.joined && (
                        <span className="muted small">
                          {' '}
                          ({cables.selection.pieces.length} kusy spojené)
                        </span>
                      )}
                      {cables.selection.manual && <span className="muted small"> (ručně)</span>}
                    </>
                  ) : (
                    <span className="warning">nestačí</span>
                  )}
                </dd>
              </dl>
              {!cables.selection.ok && (
                <p className="warning small">
                  Trasa je delší, než pokryje {catalog.settings.maxPiecesPerBranch} spojených kusů.
                  Zkraťte trasu nebo zadejte kusy ručně.
                </p>
              )}
              {cables.selection.ok && cables.selection.surplus < 0 && (
                <p className="warning small">Ručně zadané kusy jsou kratší než potřebná délka.</p>
              )}
              {cables.selection.ok && cables.selection.joinedAlternative && (
                <p className="info small">
                  Velký přebytek kabelu. Alternativa se spojením:{' '}
                  {formatPieces(cables.selection.joinedAlternative.pieces)}.
                </p>
              )}
            </>
          )}

          <h3>Ruční úprava</h3>
          <OverrideField
            label="Potřebná délka (m)"
            placeholder="automaticky"
            value={
              branch.override?.requiredLength !== undefined
                ? formatNumber(branch.override.requiredLength)
                : ''
            }
            parse={(text) => parsePositiveNumber(text)}
            onCommit={(requiredLength) => {
              const { pieces } = branch.override ?? {};
              setOverride({
                ...(pieces ? { pieces } : {}),
                ...(requiredLength !== null ? { requiredLength } : {}),
              });
            }}
          />
          <OverrideField
            label="Kusy kabelu (např. 10+5)"
            placeholder="automaticky"
            value={
              branch.override?.pieces
                ? branch.override.pieces.map((p) => formatNumber(p)).join(' + ')
                : ''
            }
            parse={(text) => parsePieces(text)}
            onCommit={(pieces) => {
              const { requiredLength } = branch.override ?? {};
              setOverride({
                ...(requiredLength !== undefined ? { requiredLength } : {}),
                ...(pieces ? { pieces } : {}),
              });
            }}
          />
          {branch.override && (
            <button onClick={() => setOverride(undefined)}>Zpět na automatický výpočet</button>
          )}
        </>
      )}

      <div className="panel-actions">
        {onRouteAround && !direct && (
          <button onClick={onRouteAround} title="Najde nejkratší trasu, která nevede přes zdi">
            Vést kolem zdí
          </button>
        )}
        <button className="danger" onClick={() => onDelete(branch)}>
          {direct ? 'Odpojit od lišty' : 'Smazat kabel'}
        </button>
      </div>
    </aside>
  );
}

/** Text field where empty means "automatic"; commits on blur or Enter. */
function OverrideField<T>({
  label,
  placeholder,
  value,
  parse,
  onCommit,
}: {
  label: string;
  placeholder: string;
  value: string;
  parse: (text: string) => T | null;
  onCommit: (value: T | null) => void;
}) {
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(value);
  const [error, setError] = useState(false);
  if (value !== shown) {
    setShown(value);
    setText(value);
    setError(false);
  }
  const commit = () => {
    if (text.trim() === '') {
      setError(false);
      if (value !== '') onCommit(null);
      return;
    }
    const parsed = parse(text);
    setError(parsed === null);
    if (parsed !== null) onCommit(parsed);
  };
  return (
    <div className="field">
      <label>
        {label}
        <input
          value={text}
          placeholder={placeholder}
          inputMode="decimal"
          aria-invalid={error}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
        />
      </label>
      {error && <p className="field-error">Neplatná hodnota.</p>}
    </div>
  );
}

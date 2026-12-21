import type { NetworkAnalysis } from '../domain/analysis';
import type { Bom } from '../domain/bom';
import type { Catalog } from '../domain/catalog';
import { findConnector } from '../domain/catalog';
import type { Branch, PlanNode } from '../domain/model';
import { consumerCurrent } from '../domain/nodes';
import type { PlanState } from '../state/planState';
import { BomTable } from './BomTable';
import { formatNumber } from './format';
import { issueMessage } from './issueText';
import { ConsumerIcon } from './ConsumerIcon';

interface Props {
  catalog: Catalog;
  state: PlanState;
  analysis: NetworkAnalysis;
  bom: Bom;
  /** Plan snapshot as a data URL. */
  image: string | null;
  issueSubject: (issue: NetworkAnalysis['issues'][number]) => string;
}

/** Report shown only when printing (browser "Save as PDF"). */
export function PrintReport({ catalog, state, analysis, bom, image, issueSubject }: Props) {
  const consumers = state.nodes.filter((n) => n.kind === 'consumer');
  const totalPower = consumers.reduce((sum, c) => sum + c.power, 0);
  const feedOf = (node: PlanNode): Branch | undefined =>
    state.branches.find((b) => b.to.nodeId === node.id);
  const nameOf = (id: string) => state.nodes.find((n) => n.id === id)?.name ?? '?';

  return (
    <div className="print-report">
      <h1>Plán elektrického zapojení</h1>
      <p>
        {state.floorPlan?.fileName ?? 'Bez půdorysu'}
        {state.floorPlan?.page ? `, strana ${state.floorPlan.page.number}` : ''} ·{' '}
        {new Date().toLocaleString('cs-CZ')}
        {state.scale
          ? ` · měřítko 1 m = ${formatNumber(1 / state.scale.metersPerPixel, 1)} px`
          : ''}
      </p>
      {image && <img className="print-plan" src={image} alt="Půdorys se zapojením" />}

      <h2>Souhrn</h2>
      <p>
        Přípojky: {state.nodes.filter((n) => n.kind === 'source').length}, rozvaděče:{' '}
        {state.nodes.filter((n) => n.kind === 'distributor').length}, spotřebiče: {consumers.length}{' '}
        (celkem {formatNumber(totalPower / 1000, 2)} kW), kabely: {state.branches.length}.
      </p>
      {state.nodes
        .filter((n) => n.kind === 'source')
        .map((s) => {
          const loads = analysis.nodes.get(s.id)?.phaseLoads;
          return (
            loads && (
              <p key={s.id}>
                {s.name} ({s.maxCurrent} A): L1 {formatNumber(loads.L1, 1)} A, L2{' '}
                {formatNumber(loads.L2, 1)} A, L3 {formatNumber(loads.L3, 1)} A
              </p>
            )
          );
        })}

      <h2>Kontrola zapojení</h2>
      {analysis.issues.length === 0 ? (
        <p>Bez nalezených problémů.</p>
      ) : (
        <ul>
          {analysis.issues.map((i, k) => (
            <li key={k}>
              {i.severity === 'error' ? 'Chyba: ' : i.severity === 'warning' ? 'Varování: ' : ''}
              {issueMessage(i, issueSubject(i))}
            </li>
          ))}
        </ul>
      )}

      <h2>Seznam kabelů</h2>
      <BomTable catalog={catalog} bom={bom} />

      <h2>Spotřebiče</h2>
      <table className="bom">
        <thead>
          <tr>
            <th>Název</th>
            <th>Zástrčka</th>
            <th className="num">Příkon</th>
            <th className="num">Proud</th>
            <th>Napájeno z</th>
          </tr>
        </thead>
        <tbody>
          {consumers.map((c) => {
            const feed = feedOf(c);
            return (
              <tr key={c.id}>
                <td>
                  <ConsumerIcon icon={c.icon} /> {c.name}
                </td>
                <td>{findConnector(catalog, c.plugConnectorId).name}</td>
                <td className="num">{formatNumber(c.power)} W</td>
                <td className="num">{formatNumber(consumerCurrent(catalog, c), 1)} A</td>
                <td>{feed ? nameOf(feed.from.nodeId) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <p className="print-disclaimer">
        Festival Power Planner je pouze pomůcka pro plánování. Výpočty jsou orientační a nenahrazují
        revizi elektrického zařízení ani posouzení kvalifikovaným odborníkem.
      </p>
    </div>
  );
}

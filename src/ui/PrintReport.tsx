import type { NetworkAnalysis } from '../domain/analysis';
import type { Bom } from '../domain/bom';
import type { Catalog } from '../domain/catalog';
import type { PlanState } from '../state/planState';
import { BomTable } from './BomTable';
import { formatNumber } from './format';
import { issueMessage, PRIORITY_LABELS, PRIORITY_ORDER } from './issueText';
import type { Inventory } from '../domain/inventory';
import { ConsumersTable, DistributorsTable, SourcesTable, StripsSummary } from './InventoryTables';

interface Props {
  catalog: Catalog;
  state: PlanState;
  analysis: NetworkAnalysis;
  bom: Bom;
  inventory: Inventory;
  /** Plan snapshot as a data URL. */
  image: string | null;
  issueSubject: (issue: NetworkAnalysis['issues'][number]) => string;
}

/** Report shown only when printing (browser "Save as PDF"). */
export function PrintReport({
  catalog,
  state,
  analysis,
  bom,
  inventory,
  image,
  issueSubject,
}: Props) {
  const consumers = state.nodes.filter((n) => n.kind === 'consumer');
  const totalPower = consumers.reduce((sum, c) => sum + c.power, 0);

  return (
    <div className="print-report">
      {image && (
        // The plan gets a landscape page of its own, to find one's way when wiring.
        <section className="print-plan-page">
          <p className="print-plan-caption">
            Plán elektrického zapojení – {state.floorPlan?.fileName ?? 'půdorys'}
            {state.floorPlan?.page ? `, strana ${state.floorPlan.page.number}` : ''}
          </p>
          <img className="print-plan" src={image} alt="Půdorys se zapojením" />
        </section>
      )}
      <h1>Plán elektrického zapojení</h1>
      <p>
        {state.floorPlan?.fileName ?? 'Bez půdorysu'}
        {state.floorPlan?.page ? `, strana ${state.floorPlan.page.number}` : ''} ·{' '}
        {new Date().toLocaleString('cs-CZ')}
      </p>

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
        PRIORITY_ORDER.map((priority) => {
          const group = analysis.issues.filter((i) => i.severity === priority);
          return group.length === 0 ? null : (
            <div key={priority}>
              <h3>
                {PRIORITY_LABELS[priority]} ({group.length})
              </h3>
              <ul>
                {group.map((i, k) => (
                  <li key={k}>{issueMessage(i, issueSubject(i))}</li>
                ))}
              </ul>
            </div>
          );
        })
      )}

      <h2>Seznam kabelů</h2>
      <BomTable catalog={catalog} bom={bom} />
      <StripsSummary catalog={catalog} inventory={inventory} />

      <h2>Přípojky</h2>
      <SourcesTable catalog={catalog} inventory={inventory} />

      <h2>Rozvaděče a lišty</h2>
      <DistributorsTable catalog={catalog} inventory={inventory} />

      <h2>Spotřebiče</h2>
      <ConsumersTable catalog={catalog} inventory={inventory} />

      <p className="print-disclaimer">
        Festival Power Planner je pouze pomůcka pro plánování. Výpočty jsou orientační a nenahrazují
        revizi elektrického zařízení ani posouzení kvalifikovaným odborníkem.
      </p>
    </div>
  );
}

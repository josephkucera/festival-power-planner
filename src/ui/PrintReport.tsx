import type { NetworkAnalysis } from '../domain/analysis';
import type { Bom } from '../domain/bom';
import type { Catalog } from '../domain/catalog';
import type { FurnitureSummaryRow } from '../domain/furniture';
import {
  printableArea,
  PRINT_MARGIN_MM,
  PAPER_SIZES,
  TILE_OVERLAP_MM,
} from '../domain/printLayout';
import type { PrintPlan } from './printExport';
import { FurnitureSummaryTable } from './panel/FurniturePanels';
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
  /** The plan page (or A4 sheets); null when only the report is printed. */
  plan: PrintPlan | null;
  /** Add the report and lists after the plan. */
  report: boolean;
  furniture: readonly FurnitureSummaryRow[];
  issueSubject: (issue: NetworkAnalysis['issues'][number]) => string;
}

const mm = (v: number) => `${v.toFixed(2)}mm`;

function PlanPages({ plan }: { plan: PrintPlan }) {
  const caption = plan.title;
  if (plan.sheets.length === 0) {
    return (
      // The plan gets a landscape page of its own, to find one's way when wiring.
      <section
        className="print-plan-page"
        style={{ height: mm(plan.paper.height - 2 * PRINT_MARGIN_MM - 1) }}
      >
        <style>{`@page plan { size: ${plan.paper.width}mm ${plan.paper.height}mm; margin: ${PRINT_MARGIN_MM}mm; }`}</style>
        <p className="print-plan-caption">{caption}</p>
        <img
          className="print-plan"
          src={plan.image}
          alt="Půdorys"
          style={{ width: mm(plan.widthMm), height: mm(plan.heightMm) }}
        />
      </section>
    );
  }
  // Overview of the sheets on one A4 page, then the sheets at the size of the chosen format.
  const area = printableArea(PAPER_SIZES.A4);
  const k = Math.min(area.width / plan.widthMm, area.height / plan.heightMm);
  const pct = (v: number, total: number) => `${(v / total) * 100}%`;
  return (
    <>
      <section className="print-sheet-page">
        <p className="print-plan-caption">
          {caption} – přehled rozdělení na {plan.sheets.length} listů A4 (velikost {plan.format},
          překryv {TILE_OVERLAP_MM / 10} cm)
        </p>
        <div
          className="print-overview"
          style={{ width: mm(plan.widthMm * k), height: mm(plan.heightMm * k) }}
        >
          <img src={plan.image} alt="Přehled půdorysu" />
          {plan.sheets.map((t) => (
            <div
              key={t.name}
              className="print-overview-sheet"
              style={{
                left: pct(t.x, plan.widthMm),
                top: pct(t.y, plan.heightMm),
                width: pct(t.width, plan.widthMm),
                height: pct(t.height, plan.heightMm),
              }}
            >
              <span>{t.name}</span>
            </div>
          ))}
        </div>
      </section>
      {plan.sheets.map((t, i) => (
        <section key={t.name} className="print-sheet-page">
          <p className="print-plan-caption">
            <strong>List {t.name}</strong> ({i + 1}/{plan.sheets.length}) – {caption}. Řádky A, B, …
            shora dolů, sloupce 1, 2, … zleva doprava; sousední listy se překrývají o{' '}
            {TILE_OVERLAP_MM / 10} cm.
          </p>
          <img
            className="print-sheet"
            src={t.src}
            alt={`List ${t.name}`}
            style={{ width: mm(t.width), height: mm(t.height) }}
          />
        </section>
      ))}
    </>
  );
}

/** Report shown only when printing (browser "Save as PDF"). */
export function PrintReport({
  catalog,
  state,
  analysis,
  bom,
  inventory,
  plan,
  report,
  furniture,
  issueSubject,
}: Props) {
  return (
    <div className="print-report">
      {plan && <PlanPages plan={plan} />}
      {report && (
        <ReportPages
          catalog={catalog}
          state={state}
          analysis={analysis}
          bom={bom}
          inventory={inventory}
          furniture={furniture}
          issueSubject={issueSubject}
        />
      )}
    </div>
  );
}

function ReportPages({
  catalog,
  state,
  analysis,
  bom,
  inventory,
  furniture,
  issueSubject,
}: Omit<Props, 'plan' | 'report'>) {
  const consumers = state.nodes.filter((n) => n.kind === 'consumer');
  const totalPower = consumers.reduce((sum, c) => sum + c.power, 0);
  const power = state.nodes.length > 0;
  return (
    <>
      <h1>{power ? 'Plán elektrického zapojení' : 'Plán mobiliáře'}</h1>
      <p>
        {state.floorPlan?.fileName ?? 'Bez půdorysu'}
        {state.floorPlan?.page ? `, strana ${state.floorPlan.page.number}` : ''} ·{' '}
        {new Date().toLocaleString('cs-CZ')}
      </p>

      {power && (
        <>
          <h2>Souhrn</h2>
          <p>
            Přípojky: {state.nodes.filter((n) => n.kind === 'source').length}, rozvaděče:{' '}
            {state.nodes.filter((n) => n.kind === 'distributor').length}, spotřebiče:{' '}
            {consumers.length} (celkem {formatNumber(totalPower / 1000, 2)} kW), kabely:{' '}
            {state.branches.length}.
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
        </>
      )}

      {furniture.length > 0 && (
        <>
          <h2>Mobiliář</h2>
          <FurnitureSummaryTable rows={furniture} />
        </>
      )}

      <p className="print-disclaimer">
        Festival Power Planner je pouze pomůcka pro plánování. Výpočty jsou orientační a nenahrazují
        revizi elektrického zařízení ani posouzení kvalifikovaným odborníkem.
      </p>
    </>
  );
}

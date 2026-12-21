import { useState } from 'react';
import type { Bom } from '../domain/bom';
import type { Catalog } from '../domain/catalog';
import type { FurnitureSummaryRow } from '../domain/furniture';
import { FurnitureSummaryTable } from './panel/FurniturePanels';
import type { Inventory } from '../domain/inventory';
import { BomTable } from './BomTable';
import { ConsumersTable, DistributorsTable, SourcesTable, StripsSummary } from './InventoryTables';

export type ListKind = 'cables' | 'sources' | 'distributors' | 'consumers' | 'furniture';

const TABS: { id: ListKind; label: string }[] = [
  { id: 'cables', label: 'Kabely' },
  { id: 'sources', label: 'Přípojky' },
  { id: 'distributors', label: 'Rozvaděče a lišty' },
  { id: 'consumers', label: 'Spotřebiče' },
  { id: 'furniture', label: 'Mobiliář' },
];

interface Props {
  catalog: Catalog;
  bom: Bom;
  inventory: Inventory;
  furniture: readonly FurnitureSummaryRow[];
  /** Names of branches whose cables are unknown. */
  unresolved: string[];
  onCsv: (kind: ListKind) => void;
  onPrint: () => void;
  onClose: () => void;
}

/** Lists of cables, sources, boards and consumers, each exportable to CSV. */
export function BomDialog({
  catalog,
  bom,
  inventory,
  furniture,
  unresolved,
  onCsv,
  onPrint,
  onClose,
}: Props) {
  const [tab, setTab] = useState<ListKind>(
    inventory.consumers.length === 0 && inventory.sources.length === 0 && furniture.length > 0
      ? 'furniture'
      : 'cables',
  );
  const count: Record<ListKind, number> = {
    cables: bom.pieceCount,
    sources: inventory.sources.length,
    distributors: inventory.distributors.length,
    consumers: inventory.consumers.length,
    furniture: furniture.reduce((sum, r) => sum + r.count, 0),
  };
  return (
    <div className="dialog-backdrop" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="dialog dialog-wide" role="dialog" aria-labelledby="bom-title">
        <h2 id="bom-title">Seznamy</h2>
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              className={tab === t.id ? 'active' : ''}
              onClick={() => setTab(t.id)}
            >
              {t.label} ({count[t.id]})
            </button>
          ))}
        </div>
        <div className="dialog-scroll">
          {tab === 'cables' && (
            <>
              <BomTable catalog={catalog} bom={bom} />
              <StripsSummary catalog={catalog} inventory={inventory} />
              {unresolved.length > 0 && (
                <p className="warning small">
                  Bez určených kabelů (chybí měřítko nebo je trasa příliš dlouhá):{' '}
                  {unresolved.join(', ')}.
                </p>
              )}
            </>
          )}
          {tab === 'sources' && <SourcesTable catalog={catalog} inventory={inventory} />}
          {tab === 'distributors' && <DistributorsTable catalog={catalog} inventory={inventory} />}
          {tab === 'consumers' && <ConsumersTable catalog={catalog} inventory={inventory} />}
          {tab === 'furniture' && <FurnitureSummaryTable rows={furniture} />}
        </div>
        <div className="dialog-actions">
          <button onClick={() => onCsv(tab)} disabled={count[tab] === 0}>
            Stáhnout CSV
          </button>
          <button onClick={onPrint}>Tisk / PDF</button>
          <button className="primary" onClick={onClose} autoFocus>
            Zavřít
          </button>
        </div>
      </div>
    </div>
  );
}

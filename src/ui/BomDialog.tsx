import type { Bom } from '../domain/bom';
import type { Catalog } from '../domain/catalog';
import { BomTable } from './BomTable';

interface Props {
  catalog: Catalog;
  bom: Bom;
  /** Names of branches whose cables are unknown. */
  unresolved: string[];
  onCsv: () => void;
  onPrint: () => void;
  onClose: () => void;
}

export function BomDialog({ catalog, bom, unresolved, onCsv, onPrint, onClose }: Props) {
  return (
    <div className="dialog-backdrop" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="dialog dialog-wide" role="dialog" aria-labelledby="bom-title">
        <h2 id="bom-title">Seznam kabelů</h2>
        <div className="dialog-scroll">
          <BomTable catalog={catalog} bom={bom} />
          {unresolved.length > 0 && (
            <p className="warning small">
              Bez určených kabelů (chybí měřítko nebo je trasa příliš dlouhá):{' '}
              {unresolved.join(', ')}.
            </p>
          )}
        </div>
        <div className="dialog-actions">
          <button onClick={onCsv} disabled={bom.lines.length === 0}>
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

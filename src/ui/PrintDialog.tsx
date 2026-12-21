import type { Rect } from '../domain/geometry';
import {
  PAPER_FORMATS,
  PAPER_SIZES,
  planPrintLayout,
  printableArea,
  tileGrid,
  TILE_OVERLAP_MM,
} from '../domain/printLayout';
import { czPlural } from './format';
import type { PrintOptions } from './viewSettings';

interface Props {
  options: PrintOptions;
  /** Printed part of the plan in plan px (crop or whole plan). */
  region: Rect;
  cropped: boolean;
  onChange: (options: PrintOptions) => void;
  onPrint: () => void;
  onCancel: () => void;
}

/** Paper size, A4 sheets, layers and report for printing / saving as PDF. */
export function PrintDialog({ options, region, cropped, onChange, onPrint, onCancel }: Props) {
  const paper = PAPER_SIZES[options.paper];
  const tiles = options.tiles && options.paper !== 'A4';
  const layout = planPrintLayout(region, paper);
  const grid = tiles
    ? tileGrid(layout.widthMm, layout.heightMm, printableArea(PAPER_SIZES.A4))
    : [];
  const rows = grid.length > 0 ? Math.max(...grid.map((t) => t.row)) + 1 : 0;
  const columns = grid.length > 0 ? Math.max(...grid.map((t) => t.column)) + 1 : 0;
  const nothing = !options.layers.power && !options.layers.furniture;
  const set = (patch: Partial<PrintOptions>) => onChange({ ...options, ...patch });

  return (
    <div className="dialog-backdrop" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <div className="dialog print-dialog" role="dialog" aria-labelledby="print-title">
        <h2 id="print-title">Tisk / PDF</h2>
        <p className="small muted">
          Tiskne se {cropped ? 'vybraný výřez' : 'celý půdorys'} na samostatnou stranu na šířku.
          Značky a popisky mají na papíře stálou velikost, takže větší formát dá plánu víc místa.
        </p>

        <fieldset>
          <legend>Formát plánu</legend>
          <div className="toolbar-group" role="radiogroup" aria-label="Formát plánu">
            {PAPER_FORMATS.map((f) => (
              <button
                key={f}
                role="radio"
                aria-checked={options.paper === f}
                className={options.paper === f ? 'active' : ''}
                onClick={() => set({ paper: f })}
              >
                {f}
              </button>
            ))}
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={tiles}
              disabled={options.paper === 'A4'}
              onChange={(e) => set({ tiles: e.target.checked })}
            />
            Rozdělit na listy A4 (pro běžnou tiskárnu, slepí se k sobě)
          </label>
          <p className="small muted">
            {tiles
              ? `Plán ve velikosti ${options.paper} se rozdělí na ${grid.length} ${czPlural(grid.length, 'list', 'listy', 'listů')} A4 (${rows} × ${columns}) s překryvem ${TILE_OVERLAP_MM / 10} cm. Před nimi bude přehledová strana s rozdělením.`
              : `Plán se vytiskne na ${options.paper} na šířku (${paper.width} × ${paper.height} mm). V tiskovém dialogu nastavte stejný formát papíru, případně „Přizpůsobit“.`}
          </p>
        </fieldset>

        <fieldset>
          <legend>Na plánu</legend>
          <label className="check">
            <input
              type="checkbox"
              checked={options.layers.power}
              onChange={(e) => set({ layers: { ...options.layers, power: e.target.checked } })}
            />
            Elektřina (přípojky, rozvaděče, spotřebiče, kabely)
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={options.layers.furniture}
              onChange={(e) => set({ layers: { ...options.layers, furniture: e.target.checked } })}
            />
            Mobiliář (stany, stoly)
          </label>
        </fieldset>

        <fieldset>
          <legend>Další strany</legend>
          <label className="check">
            <input
              type="checkbox"
              checked={options.report}
              onChange={(e) => set({ report: e.target.checked })}
            />
            Kontrola zapojení a seznamy (kabely, prvky, mobiliář)
          </label>
        </fieldset>

        <div className="dialog-actions">
          <button onClick={onCancel}>Zrušit</button>
          <button
            className="primary"
            onClick={onPrint}
            disabled={nothing && !options.report}
            autoFocus
          >
            Tisk / uložit PDF
          </button>
        </div>
      </div>
    </div>
  );
}

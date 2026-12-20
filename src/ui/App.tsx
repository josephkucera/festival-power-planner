import { useCallback, useEffect, useReducer, useRef, useState, type ChangeEvent } from 'react';
import type { Rect } from '../domain/geometry';
import type { Point } from '../domain/model';
import { initialPlanState, planReducer } from '../state/planState';
import { CalibrationDialog } from './CalibrationDialog';
import { PlanCanvas, type Tool } from './canvas/PlanCanvas';
import {
  assertSupported,
  isPdf,
  loadImageFloorPlan,
  loadPdfPageFloorPlan,
  openPdf,
  type PdfSource,
} from './floorPlan/loadFloorPlan';
import { PagePickerDialog } from './PagePickerDialog';
import { formatNumber } from './format';
import './app.css';

export function App() {
  const [state, dispatch] = useReducer(planReducer, initialPlanState);
  const [tool, setToolState] = useState<Tool>('pan');
  const [pendingSegment, setPendingSegment] = useState<{ a: Point; b: Point } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [fitRequest, setFitRequest] = useState(0);
  /** PDF of the current floor plan, kept open for switching pages. */
  const [pdf, setPdf] = useState<PdfSource | null>(null);
  /** PDF whose page the user is choosing (new upload or the current PDF). */
  const [pagePicker, setPagePicker] = useState<PdfSource | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Release the PDF document when it is replaced or the app unmounts.
  useEffect(() => {
    return () => void pdf?.destroy();
  }, [pdf]);

  const setTool = (next: Tool) => {
    // Leaving the crop tool zooms to the selected regions.
    if (tool === 'crop' && next !== 'crop' && state.cropRegions.length > 0) {
      setFitRequest((n) => n + 1);
    }
    setToolState(next);
  };

  const hasWork = state.scale !== null || state.cropRegions.length > 0;
  const confirmReplace = () =>
    !hasWork || window.confirm('Nový půdorys zruší nastavené měřítko a výřez. Pokračovat?');

  const run = async (task: () => Promise<void>) => {
    setLoading(true);
    setError(null);
    try {
      await task();
    } catch (err) {
      console.error(err);
      setError(
        err instanceof Error && err.message.startsWith('Nepodporovaný')
          ? err.message
          : 'Soubor se nepodařilo načíst.',
      );
    } finally {
      setLoading(false);
    }
  };

  const showPdfPage = (source: PdfSource, pageNumber: number) =>
    run(async () => {
      const floorPlan = await loadPdfPageFloorPlan(source, pageNumber);
      dispatch({ type: 'floorPlanLoaded', floorPlan });
      setPdf(source);
      setToolState('calibrate');
    });

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !confirmReplace()) return;
    await run(async () => {
      assertSupported(file);
      if (!isPdf(file)) {
        dispatch({ type: 'floorPlanLoaded', floorPlan: await loadImageFloorPlan(file) });
        setPdf(null);
        setToolState('calibrate');
        return;
      }
      const source = await openPdf(file);
      if (source.pageCount === 1) {
        await showPdfPage(source, 1);
      } else {
        setPagePicker(source);
      }
    });
  };

  const handlePageSelect = (pageNumber: number) => {
    const source = pagePicker;
    setPagePicker(null);
    if (!source) return;
    const samePage = source === pdf && state.floorPlan?.page?.number === pageNumber;
    if (samePage || (source === pdf && !confirmReplace())) return;
    void showPdfPage(source, pageNumber);
  };

  const handlePageCancel = () => {
    // A freshly opened PDF that was not used is released right away.
    if (pagePicker && pagePicker !== pdf) void pagePicker.destroy();
    setPagePicker(null);
  };

  const handleCropRegion = useCallback(
    (region: Rect, add: boolean) => dispatch({ type: 'cropRegionAdded', region, replace: !add }),
    [],
  );
  const handleCropRegionRemove = useCallback(
    (index: number) => dispatch({ type: 'cropRegionRemoved', index }),
    [],
  );

  const { floorPlan, scale, calibration, cropRegions } = state;

  return (
    <div className="app">
      <header className="toolbar">
        <h1>Festival Power Planner</h1>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,application/pdf,.pdf"
          hidden
          onChange={(e) => void handleFile(e)}
        />
        <button onClick={() => fileInputRef.current?.click()} disabled={loading}>
          {loading ? 'Načítám…' : 'Nahrát půdorys'}
        </button>
        <div className="toolbar-group" role="group" aria-label="Nástroj">
          <button
            className={tool === 'pan' ? 'active' : ''}
            onClick={() => setTool('pan')}
            disabled={!floorPlan}
          >
            Posun
          </button>
          <button
            className={tool === 'calibrate' ? 'active' : ''}
            onClick={() => setTool('calibrate')}
            disabled={!floorPlan}
          >
            Kalibrovat měřítko
          </button>
          <button
            className={tool === 'crop' ? 'active' : ''}
            onClick={() => setTool('crop')}
            disabled={!floorPlan}
          >
            Výřez
          </button>
        </div>
        {cropRegions.length > 0 && (
          <button onClick={() => dispatch({ type: 'cropCleared' })}>Zobrazit celý půdorys</button>
        )}
        {pdf && floorPlan?.page && floorPlan.page.count > 1 && (
          <button onClick={() => setPagePicker(pdf)} disabled={loading}>
            Stránka {floorPlan.page.number}/{floorPlan.page.count}
          </button>
        )}
        <button onClick={() => setFitRequest((n) => n + 1)} disabled={!floorPlan}>
          Přizpůsobit
        </button>
        <span className="toolbar-zoom">{formatNumber(zoom * 100, 0)} %</span>
      </header>

      <main className="workspace">
        <div className="banners">
          {error && (
            <div className="banner banner-error" role="alert">
              {error}
            </div>
          )}
          {floorPlan && tool === 'calibrate' && (
            <div className="banner banner-info">
              Klikněte na začátek a konec úsečky o známé délce (např. kóty v půdorysu). Esc zruší
              rozkreslenou úsečku.
            </div>
          )}
          {floorPlan && tool === 'crop' && (
            <div className="banner banner-info">
              Tažením myši vyberte oblast půdorysu. Se Shiftem přidáte další oblast, křížkem (nebo
              Alt + klik) oblast odeberete. Zbytek půdorysu se skryje.
            </div>
          )}
        </div>
        <PlanCanvas
          floorPlan={floorPlan}
          calibration={calibration}
          tool={tool}
          onCalibrationSegment={(a, b) => setPendingSegment({ a, b })}
          cropRegions={cropRegions}
          onCropRegion={handleCropRegion}
          onCropRegionRemove={handleCropRegionRemove}
          fitRequest={fitRequest}
          onZoomChange={setZoom}
        />
      </main>

      <footer className="statusbar">
        <span>
          {floorPlan
            ? floorPlan.fileName + (floorPlan.page ? `, strana ${floorPlan.page.number}` : '')
            : 'Žádný půdorys'}
        </span>
        {cropRegions.length > 0 && <span>Výřez: {cropRegions.length} obl.</span>}
        <span>
          {scale
            ? `Měřítko: 1 m = ${formatNumber(1 / scale.metersPerPixel, 1)} px`
            : 'Měřítko nenastaveno'}
        </span>
        {calibration && (
          <button className="link" onClick={() => dispatch({ type: 'calibrationCleared' })}>
            Zrušit kalibraci
          </button>
        )}
        <span className="disclaimer">
          Pouze pomůcka pro plánování. Nenahrazuje revizi ani posouzení odborníkem.
        </span>
      </footer>

      {pagePicker && (
        <PagePickerDialog
          pdf={pagePicker}
          {...(pagePicker === pdf && floorPlan?.page ? { currentPage: floorPlan.page.number } : {})}
          onSelect={handlePageSelect}
          onCancel={handlePageCancel}
        />
      )}

      {pendingSegment && (
        <CalibrationDialog
          segmentPixels={Math.hypot(
            pendingSegment.b.x - pendingSegment.a.x,
            pendingSegment.b.y - pendingSegment.a.y,
          )}
          onCancel={() => setPendingSegment(null)}
          onConfirm={(realLength) => {
            dispatch({ type: 'calibrationSet', calibration: { ...pendingSegment, realLength } });
            setPendingSegment(null);
            setTool('pan');
          }}
        />
      )}
    </div>
  );
}

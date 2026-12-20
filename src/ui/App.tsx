import { useReducer, useRef, useState, type ChangeEvent } from 'react';
import type { Point } from '../domain/model';
import { initialPlanState, planReducer } from '../state/planState';
import { CalibrationDialog } from './CalibrationDialog';
import { PlanCanvas, type Tool } from './canvas/PlanCanvas';
import { loadFloorPlan } from './floorPlan/loadFloorPlan';
import { formatNumber } from './format';
import './app.css';

export function App() {
  const [state, dispatch] = useReducer(planReducer, initialPlanState);
  const [tool, setTool] = useState<Tool>('pan');
  const [pendingSegment, setPendingSegment] = useState<{ a: Point; b: Point } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [fitRequest, setFitRequest] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (state.scale && !window.confirm('Nový půdorys zruší nastavené měřítko. Pokračovat?')) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      dispatch({ type: 'floorPlanLoaded', floorPlan: await loadFloorPlan(file) });
      setTool('calibrate');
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

  const { floorPlan, scale, calibration } = state;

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
        </div>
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
        </div>
        <PlanCanvas
          floorPlan={floorPlan}
          calibration={calibration}
          tool={tool}
          onCalibrationSegment={(a, b) => setPendingSegment({ a, b })}
          fitRequest={fitRequest}
          onZoomChange={setZoom}
        />
      </main>

      <footer className="statusbar">
        <span>{floorPlan ? floorPlan.fileName : 'Žádný půdorys'}</span>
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

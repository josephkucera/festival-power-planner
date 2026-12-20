import { useCallback, useEffect, useReducer, useRef, useState, type ChangeEvent } from 'react';
import type { Rect } from '../domain/geometry';
import { defaultCatalog } from '../catalog';
import type { Id, PlanNode, Point } from '../domain/model';
import { createConsumer, createDistributor, createSource, nextNodeName } from '../domain/nodes';
import { initialPlanState, planReducer } from '../state/planState';
import { CalibrationDialog } from './CalibrationDialog';
import { PlanCanvas } from './canvas/PlanCanvas';
import { NODE_COLORS, NODE_KIND_LABELS } from './nodeStyle';
import { PropertiesPanel } from './panel/PropertiesPanel';
import { isPlaceTool, type PlaceTool, type Tool } from './tools';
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

const catalog = defaultCatalog;
const newId = () => crypto.randomUUID();

const PLACE_TOOLS: { tool: PlaceTool; kind: PlanNode['kind'] }[] = [
  { tool: 'place-source', kind: 'source' },
  { tool: 'place-distributor', kind: 'distributor' },
  { tool: 'place-consumer', kind: 'consumer' },
];

function createNode(kind: PlanNode['kind'], position: Point, nodes: PlanNode[]): PlanNode {
  const params = { id: newId(), position, name: nextNodeName(NODE_KIND_LABELS[kind], nodes) };
  switch (kind) {
    case 'source':
      return createSource(catalog, params);
    case 'distributor':
      return createDistributor(catalog, params, newId);
    case 'consumer':
      return createConsumer(catalog, params);
  }
}

function nodeLabel(node: PlanNode): string {
  if (node.kind === 'consumer') {
    return `${node.name}\n${formatNumber(node.power / 1000, 2)} kW`;
  }
  return node.name;
}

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
  const [selectedNodeId, setSelectedNodeId] = useState<Id | null>(null);
  const selectedNode = state.nodes.find((n) => n.id === selectedNodeId) ?? null;

  const deleteNode = useCallback((id: Id) => {
    dispatch({ type: 'nodeRemoved', id });
    setSelectedNodeId(null);
  }, []);

  // Delete / Backspace removes the selected node; Escape ends a placement tool.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, select, textarea, .dialog')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedNodeId) {
        e.preventDefault();
        deleteNode(selectedNodeId);
      } else if (e.key === 'Escape' && isPlaceTool(tool)) {
        setToolState('pan');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedNodeId, tool, deleteNode]);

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
        <span className="toolbar-separator" />
        <div className="toolbar-group" role="group" aria-label="Umístit prvek">
          {PLACE_TOOLS.map(({ tool: t, kind }) => (
            <button
              key={t}
              className={tool === t ? 'active' : ''}
              onClick={() => setTool(t)}
              disabled={!floorPlan}
              title={`Umístit: ${NODE_KIND_LABELS[kind]}`}
            >
              <span
                className="tool-symbol"
                style={{
                  background: NODE_COLORS[kind],
                  borderRadius: kind === 'consumer' ? '50%' : 2,
                }}
              />
              {NODE_KIND_LABELS[kind]}
            </button>
          ))}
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
        <div className="canvas-area">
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
            {floorPlan && isPlaceTool(tool) && (
              <div className="banner banner-info">
                Klikněte do půdorysu pro umístění prvku. Esc ukončí umísťování.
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
            nodes={state.nodes}
            nodeLabel={nodeLabel}
            selectedNodeId={selectedNodeId}
            onSelectNode={setSelectedNodeId}
            onPlace={(position) => {
              const kind = PLACE_TOOLS.find((p) => p.tool === tool)?.kind;
              if (!kind) return;
              const node = createNode(kind, position, state.nodes);
              dispatch({ type: 'nodeAdded', node });
              setSelectedNodeId(node.id);
            }}
            onMoveNode={(id, position) => {
              const node = state.nodes.find((n) => n.id === id);
              if (node) dispatch({ type: 'nodeUpdated', node: { ...node, position } });
            }}
            fitRequest={fitRequest}
            onZoomChange={setZoom}
          />
        </div>
        {/* Always rendered so the canvas width does not change when a plan loads. */}
        <PropertiesPanel
          catalog={catalog}
          node={selectedNode}
          nodes={state.nodes}
          onChange={(node) => dispatch({ type: 'nodeUpdated', node })}
          onDelete={(node) => deleteNode(node.id)}
          newId={newId}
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

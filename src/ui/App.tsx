import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import { boundingRect, type Rect } from '../domain/geometry';
import { defaultCatalog } from '../catalog';
import { duplicateName, duplicateNode } from '../domain/nodes';
import {
  analyzeNetwork,
  severityById,
  type BranchAnalysis,
  type Issue,
  type NetworkAnalysis,
} from '../domain/analysis';
import {
  branchCables,
  branchPolyline,
  type ConnectProblem,
  createBranch,
  isDirectPlug,
  endConnectorId,
  resolveConnection,
  startConnectorId,
} from '../domain/branches';
import { bomToCsv, buildBom } from '../domain/bom';
import {
  buildInventory,
  consumersToCsv,
  distributorsToCsv,
  sourcesToCsv,
} from '../domain/inventory';
import { findConnector, type Catalog } from '../domain/catalog';
import { catalogUsage, newCatalogId, resetCatalog } from '../domain/catalogEdit';
import {
  applyConsumerType,
  countTypeUsage,
  createConsumerFromType,
  typeDraftFromConsumer,
} from '../domain/consumerTypes';
import type { Branch, Consumer, ConsumerType, Id, PlanNode, Point, Scale } from '../domain/model';
import { createDistributor, createSource, createStrip, nextNodeName } from '../domain/nodes';
import { loadCurrentProject, saveCurrentProject } from '../state/autosave';
import { useCatalog } from '../state/catalogStore';
import { canRedo, canUndo, createHistory } from '../state/history';
import { useConsumerLibrary } from '../state/consumerLibrary';
import {
  parseProject,
  projectFileName,
  serializeProject,
  type ProjectProblem,
} from '../state/projectFile';
import { BomDialog } from './BomDialog';
import { CatalogDialog } from './CatalogDialog';
import { ShortcutsDialog } from './ShortcutsDialog';
import { MOD_KEY } from './shortcuts';
import { useObstacleGrid } from './canvas/useObstacleGrid';
import { WallStrokeControl } from './WallStrokeControl';
import { routeAroundWalls } from '../domain/routing';
import { wallCrossingIssues } from '../domain/analysis';
import type { WallMode } from './tools';
import { MARKER_SCALE, useViewSettings, type MarkerSize } from './viewSettings';
import { assignCableLanes } from '../domain/cableLanes';
import { PrintReport } from './PrintReport';
import { PrintDialog } from './PrintDialog';
import { buildPrintPlan, releasePrintPlan, type PrintPlan } from './printExport';
import { PAPER_SIZES, planPrintLayout, type PlanPrintLayout } from '../domain/printLayout';
import {
  besidePosition,
  createFurniture,
  FURNITURE_CATEGORY_LABELS,
  furnitureToCsv,
  normalizeRotation,
  snapFurniture,
  summarizeFurniture,
  type FurnitureItem,
  type FurnitureType,
} from '../domain/furniture';
import { FurnitureLibrary, FurniturePanel } from './panel/FurniturePanels';
import { FurnitureTypeDialog } from './FurnitureTypeDialog';
import { FURNITURE_STYLE } from './furnitureStyle';
import type { PrintOptions } from './viewSettings';
import { initialPlanState, planHistoryReducer, type PlanAction } from '../state/planState';
import { CalibrationDialog } from './CalibrationDialog';
import { DEFAULT_CONSUMER_ICON } from './consumerIcons';
import { ConsumerTypeDialog } from './ConsumerTypeDialog';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { ConsumerLibrary } from './panel/ConsumerLibrary';
import type { BranchView } from './canvas/BranchShape';
import { PlanCanvas, type PlanExporter } from './canvas/PlanCanvas';
import { BranchPanel } from './panel/BranchPanel';
import { IssuesList } from './panel/IssuesList';
import { issueMessage } from './issueText';
import { NODE_COLORS, NODE_KIND_LABELS, type NodeStyleKind } from './nodeStyle';
import { PropertiesPanel } from './panel/PropertiesPanel';
import { isPlaceTool, type EditMode, type PlaceTool, type Tool } from './tools';
import {
  assertSupported,
  isPdf,
  loadImageFloorPlan,
  loadPdfPageFloorPlan,
  openPdf,
  type PdfSource,
} from './floorPlan/loadFloorPlan';
import { PagePickerDialog } from './PagePickerDialog';
import { czPlural, formatNumber, formatPieces } from './format';
import './app.css';
import { iconText } from './consumerIcons';
import {
  applyStripSuggestion,
  stripGroups,
  suggestStrips,
  type StripSuggestion,
} from '../domain/strips';
import { StripSuggestions } from './panel/StripSuggestions';
import { StripGroup } from './panel/StripGroup';

const newId = () => crypto.randomUUID();

const PLACE_TOOLS: { tool: PlaceTool; kind: NodeStyleKind }[] = [
  { tool: 'place-source', kind: 'source' },
  { tool: 'place-distributor', kind: 'distributor' },
  { tool: 'place-strip', kind: 'strip' },
  { tool: 'place-consumer', kind: 'consumer' },
];

function createNode(
  catalog: Catalog,
  kind: NodeStyleKind,
  position: Point,
  nodes: PlanNode[],
  consumerType: ConsumerType | undefined,
): PlanNode | null {
  const params = (prefix: string) => ({
    id: newId(),
    position,
    name: nextNodeName(prefix, nodes),
  });
  switch (kind) {
    case 'source':
      return createSource(catalog, params(NODE_KIND_LABELS.source));
    case 'distributor':
      return createDistributor(catalog, params(NODE_KIND_LABELS.distributor), newId);
    case 'strip':
      return createStrip(catalog, params(NODE_KIND_LABELS.strip), newId);
    case 'consumer':
      return consumerType
        ? createConsumerFromType(catalog, consumerType, params(consumerType.name))
        : null;
  }
}

const CONNECT_PROBLEMS: Record<ConnectProblem, string> = {
  'invalid-start': 'Kabel musí začínat u přípojky nebo rozvaděče.',
  'invalid-end': 'Kabel musí končit u rozvaděče nebo spotřebiče.',
  'same-node': 'Kabel nemůže začínat i končit u stejného prvku.',
  'input-taken': 'Tento prvek už je připojený jiným kabelem.',
  'no-free-output': 'Rozvaděč nemá volný výstup. Přidejte výstup v panelu rozvaděče.',
  'output-taken': 'Z tohoto zdroje už vede kabel.',
  'phase-mismatch': 'Třífázový spotřebič nebo rozvaděč nelze napájet z jednofázové zásuvky.',
  'current-mismatch':
    'Zásuvka má menší jmenovitý proud než zástrčka připojovaného prvku (např. 16 A do 32 A) – takto zapojit nelze.',
  'connector-mismatch':
    'Zásuvka a zástrčka jsou jiného typu – kabel musí mít na obou koncích stejný konektor. Změňte konektor přípojky, zásuvku výstupu nebo zástrčku prvku.',
  'no-suitable-output':
    'Rozvaděč nemá volný výstup se stejnou zásuvkou, jakou má zástrčka tohoto prvku. Přidejte výstup v panelu rozvaděče nebo změňte zásuvku některého výstupu.',
  cycle: 'Takové zapojení by vytvořilo smyčku.',
};

const BRANCH_COLOR_1F = '#0c8599';
const BRANCH_COLOR_3F = '#5f3dc4';
/** Colours for telling cables apart (no red or orange: those mark problems). */
const CABLE_PALETTE = [
  '#1c7ed6',
  '#2f9e44',
  '#9c36b5',
  '#8d6e63',
  '#d6336c',
  '#0c8599',
  '#94a30f',
  '#364fc7',
  '#495057',
];
/** Cables closer than this (m) along a stretch are drawn side by side. */
const LANE_TOLERANCE_M = 0.3;
/** Furniture snaps to the edges of neighbours closer than this (m). */
const FURNITURE_SNAP_M = 0.15;

/** Furniture types with their own toolbar button; the rest are in a drop-down. */
const TOOLBAR_FURNITURE = 3;

/** Short toolbar label of a furniture type, e.g. "Stůl 2×0,5" or "Stůl Ø0,8". */
function furnitureShortLabel(t: FurnitureType): string {
  const size =
    t.round && t.width === t.depth
      ? `Ø${formatNumber(t.width, 2)}`
      : `${formatNumber(t.width, 2)}×${formatNumber(t.depth, 2)}`;
  return `${FURNITURE_CATEGORY_LABELS[t.category]} ${size}`;
}

function printTitle(
  options: PrintOptions,
  state: { floorPlan: { fileName: string; page?: { number: number } } | null },
) {
  const { power, furniture } = options.layers;
  const what =
    power && furniture
      ? 'Plán elektřiny a mobiliáře'
      : furniture
        ? 'Plán mobiliáře'
        : 'Plán elektrického zapojení';
  const plan = state.floorPlan;
  return `${what} – ${plan?.fileName ?? 'půdorys'}${plan?.page ? `, strana ${plan.page.number}` : ''}`;
}

const SEVERITY_COLORS = { error: '#e03131', warning: '#f08c00' } as const;
const BRANCH_COLOR_CODES = new Set<Issue['code']>([
  'branch-overload',
  'branch-near-limit',
  'phase-mismatch',
  'current-mismatch',
  'crosses-wall',
  'breaker-above-cable',
  'cable-too-long',
  'pieces-too-short',
  'voltage-drop',
]);

function branchView(
  catalog: Catalog,
  branch: Branch,
  nodes: PlanNode[],
  scale: Scale | null,
  analysis: BranchAnalysis | undefined,
  severity: Issue['severity'] | undefined,
): BranchView | null {
  const points = branchPolyline(branch, nodes);
  if (!points) return null;
  if (isDirectPlug(branch, nodes)) {
    // Plugged straight into a power strip: no cable, only a hint of the connection.
    return {
      id: branch.id,
      points,
      label: '',
      color: severity === 'error' || severity === 'warning' ? SEVERITY_COLORS[severity] : '#868e96',
      width: 1.5,
      joined: false,
      plugged: true,
      lane: 0,
    };
  }
  const threePhase = findConnector(catalog, branch.fromConnectorId).phases === 3;
  const cables = branchCables(catalog, branch, nodes, scale);
  const parts: string[] = [];
  if (analysis && analysis.current > 0) parts.push(`${formatNumber(analysis.current, 1)} A`);
  if (cables) {
    const pieces = cables.selection.ok ? formatPieces(cables.selection.pieces) : 'nestačí';
    parts.push(`${formatNumber(cables.routeLength, 1)} m → ${pieces}`);
  }
  const label = parts.join(' · ');
  const phaseColor = threePhase ? BRANCH_COLOR_3F : BRANCH_COLOR_1F;
  return {
    id: branch.id,
    points,
    label,
    color: severity === 'error' || severity === 'warning' ? SEVERITY_COLORS[severity] : phaseColor,
    width: threePhase ? 4 : 3,
    joined: cables?.selection.ok === true && cables.selection.pieces.length > 1,
    plugged: false,
    lane: 0,
  };
}

/** Element name used in issue messages. */
function issueSubject(issue: Issue, nodes: PlanNode[], branches: Branch[]): string {
  const nameOf = (id: Id) => nodes.find((n) => n.id === id)?.name ?? '?';
  if (issue.nodeId) return nameOf(issue.nodeId);
  const branch = branches.find((b) => b.id === issue.branchId);
  return branch ? `Kabel ${nameOf(branch.from.nodeId)} → ${nameOf(branch.to.nodeId)}` : 'Kabel';
}

const PROJECT_PROBLEMS: Record<ProjectProblem, string> = {
  'not-a-project': 'Soubor není projekt Festival Power Planner.',
  'newer-version': 'Projekt je z novější verze aplikace.',
  'invalid-data': 'Soubor projektu je poškozený.',
  'unknown-reference': 'Projekt používá konektory nebo kabely, které nejsou v katalogu.',
};

function downloadFile(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function newConsumerType(catalog: Catalog): ConsumerType {
  return {
    id: newId(),
    name: '',
    icon: DEFAULT_CONSUMER_ICON,
    plugConnectorId: catalog.defaults.consumerPlugConnectorId,
    power: catalog.defaults.consumerPower,
    powerFactor: catalog.defaults.consumerPowerFactor,
  };
}

function nodeLabel(node: PlanNode): string {
  if (node.kind === 'consumer') {
    return `${node.name}\n${formatNumber(node.power / 1000, 2)} kW`;
  }
  return node.name;
}

export function App() {
  const { catalog, setCatalog } = useCatalog();
  const [history, dispatchHistory] = useReducer(
    planHistoryReducer,
    initialPlanState,
    createHistory,
  );
  const state = history.present;
  const dispatch = useCallback(
    (action: PlanAction) => dispatchHistory({ type: 'apply', action, at: Date.now() }),
    [],
  );
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [viewSettings, setViewSettings] = useViewSettings();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [issuesOpen, setIssuesOpen] = useState(false);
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
  const projectInputRef = useRef<HTMLInputElement>(null);
  const exportRef = useRef<PlanExporter | null>(null);
  const [projectMenu, setProjectMenu] = useState<Point | null>(null);
  const [bomOpen, setBomOpen] = useState(false);
  const [printDialogOpen, setPrintDialogOpen] = useState(false);
  /** While the plan is rendered for printing: fixed symbol size, distinct cable colours. */
  const [exportJob, setExportJob] = useState<{
    options: PrintOptions;
    region: Rect;
    layout: PlanPrintLayout;
  } | null>(null);
  const [printJob, setPrintJob] = useState<{ plan: PrintPlan | null; report: boolean } | null>(
    null,
  );
  /** Editing electricity or furniture; the other layer is only shown. */
  const [mode, setMode] = useState<EditMode>('power');
  const [selectedFurnitureId, setSelectedFurnitureId] = useState<Id | null>(null);
  const [placingFurnitureId, setPlacingFurnitureId] = useState<Id | null>(null);
  /** Neutral information banner (e.g. restored project). */
  const [info, setInfo] = useState<string | null>(null);
  const [restoreDone, setRestoreDone] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<Id | null>(null);
  /** Strips whose consumers are shown on the plan instead of being grouped. */
  const [expandedStrips, setExpandedStrips] = useState<ReadonlySet<Id>>(new Set());
  const selectedNode = state.nodes.find((n) => n.id === selectedNodeId) ?? null;
  const library = useConsumerLibrary(catalog);
  const obstacles = useObstacleGrid(state.floorPlan, state.scale, state.routing, state.cropRegions);
  const [wallMode, setWallMode] = useState<WallMode>('wall');

  /** Waypoints of a cable between two nodes around walls; null when there is no way. */
  const routeBetween = (fromId: Id, toId: Id): Point[] | null => {
    const a = state.nodes.find((n) => n.id === fromId);
    const b = state.nodes.find((n) => n.id === toId);
    if (!obstacles.grid || !a || !b) return null;
    return routeAroundWalls(obstacles.grid, a.position, b.position);
  };
  const { mergeTypes } = library;

  // Restore the autosaved project once on start.
  const restoreStarted = useRef(false);
  useEffect(() => {
    if (restoreStarted.current) return;
    restoreStarted.current = true;
    loadCurrentProject()
      .then((data) => {
        if (!data) return;
        const parsed = parseProject(catalog, data);
        if (!parsed.ok || !parsed.state.floorPlan) return;
        dispatch({ type: 'projectLoaded', state: parsed.state });
        if (parsed.catalogAdded > 0) setCatalog(parsed.catalog);
        mergeTypes(parsed.consumerTypes);
        setToolState('pan');
        setInfo('Obnoven rozpracovaný projekt z minula.');
      })
      .catch((err: unknown) => console.error('Autosave restore failed', err))
      .finally(() => setRestoreDone(true));
  }, [catalog, dispatch, mergeTypes, setCatalog]);
  const [placingTypeId, setPlacingTypeId] = useState<Id | null>(null);
  const placingType =
    library.types.find((t) => t.id === placingTypeId) ?? library.types[0] ?? undefined;
  /** Open type dialog; in derive mode `consumer` is the instance being edited. */
  const [editingType, setEditingType] = useState<{
    type: ConsumerType;
    mode: 'new' | 'edit' | 'derive';
    consumer?: Consumer;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    kind: 'node' | 'branch' | 'furniture';
    id: Id;
    at: Point;
  } | null>(null);
  const [selectedBranchId, setSelectedBranchId] = useState<Id | null>(null);
  const selectedBranch = state.branches.find((b) => b.id === selectedBranchId) ?? null;
  /** Branch being drawn with the cable tool. */
  const [branchDraft, setBranchDraft] = useState<{ startId: Id; route: Point[] } | null>(null);
  /** Short message about the last canvas action (e.g. why a cable cannot be connected). */
  const [notice, setNotice] = useState<string | null>(null);

  const selectNode = useCallback((id: Id | null) => {
    setSelectedNodeId(id);
    setSelectedBranchId(null);
    setSelectedFurnitureId(null);
  }, []);
  const selectBranch = useCallback((id: Id | null) => {
    setSelectedBranchId(id);
    setSelectedNodeId(null);
    setSelectedFurnitureId(null);
  }, []);
  const selectFurniture = useCallback((id: Id | null) => {
    setSelectedFurnitureId(id);
    setSelectedNodeId(null);
    setSelectedBranchId(null);
  }, []);
  const deleteBranch = useCallback(
    (id: Id) => {
      dispatch({ type: 'branchRemoved', id });
      setSelectedBranchId(null);
    },
    [dispatch],
  );
  const closeContextMenu = useCallback(() => setContextMenu(null), []);

  const deriveTypeFor = (consumer: Consumer) =>
    setEditingType({
      type: typeDraftFromConsumer(consumer, newId(), library.types),
      mode: 'derive',
      consumer,
    });

  const saveConsumerType = (type: ConsumerType) => {
    if (!editingType) return;
    const { mode, consumer } = editingType;
    library.saveType(type);
    setEditingType(null);
    if (mode === 'derive' && consumer) {
      // Only the edited instance switches to the new type.
      dispatch({ type: 'nodeUpdated', node: applyConsumerType(catalog, consumer, type) });
      return;
    }
    dispatch({ type: 'consumerTypeUpdated', consumerType: type, catalog });
    if (mode === 'new') {
      // A freshly created type is ready to be placed.
      setPlacingTypeId(type.id);
      if (state.floorPlan) setToolState('place-consumer');
    }
  };

  const deleteConsumerType = (type: ConsumerType) => {
    if (!window.confirm(`Smazat typ „${type.name}“ z knihovny?`)) return;
    library.deleteType(type.id);
    if (placingTypeId === type.id) setPlacingTypeId(null);
  };

  const deleteNode = useCallback(
    (id: Id) => {
      dispatch({ type: 'nodeRemoved', id });
      setSelectedNodeId(null);
    },
    [dispatch],
  );

  const undo = useCallback(() => {
    dispatchHistory({ type: 'undo' });
    setBranchDraft(null);
    setNotice(null);
  }, []);
  const redo = useCallback(() => {
    dispatchHistory({ type: 'redo' });
    setBranchDraft(null);
    setNotice(null);
  }, []);

  /** Copy of a node next to the original (cables are not copied). */
  const duplicate = useCallback(
    (id: Id) => {
      const node = state.nodes.find((n) => n.id === id);
      if (!node) return;
      const offset = 40 / zoom;
      const copy = duplicateNode(
        node,
        {
          id: newId(),
          name: duplicateName(node.name, state.nodes),
          position: { x: node.position.x + offset, y: node.position.y + offset },
        },
        newId,
      );
      dispatch({ type: 'nodeAdded', node: copy });
      selectNode(copy.id);
    },
    [state.nodes, zoom, dispatch, selectNode],
  );

  // Release the PDF document when it is replaced or the app unmounts.
  useEffect(() => {
    return () => void pdf?.destroy();
  }, [pdf]);

  const setTool = (next: Tool) => {
    // Leaving the crop tool zooms to the selected regions.
    if (tool === 'crop' && next !== 'crop' && state.cropRegions.length > 0) {
      setFitRequest((n) => n + 1);
    }
    if (next !== 'branch') setBranchDraft(null);
    // Switching to another tool or element drops the selection, so the panel follows the tool.
    if (next !== tool) selectNode(null);
    setNotice(null);
    setToolState(next);
  };

  // Furniture: placed at its real size, so it needs a scale.
  const metersPerPixel = state.scale?.metersPerPixel ?? null;
  const selectedFurniture = state.furniture.find((f) => f.id === selectedFurnitureId) ?? null;
  const placingFurniture: FurnitureType | undefined =
    catalog.furnitureTypes.find((t) => t.id === placingFurnitureId) ?? catalog.furnitureTypes[0];
  const furnitureSummary = useMemo(() => summarizeFurniture(state.furniture), [state.furniture]);
  const updateFurniture = (item: FurnitureItem) => dispatch({ type: 'furnitureUpdated', item });
  const moveFurniture = (id: Id, position: Point) => {
    const item = state.furniture.find((f) => f.id === id);
    if (!item || !metersPerPixel) return;
    const moved = { ...item, position };
    updateFurniture({
      ...moved,
      position: snapFurniture(
        moved,
        state.furniture,
        metersPerPixel,
        FURNITURE_SNAP_M / metersPerPixel,
      ),
    });
  };
  const rotateFurniture = (id: Id, by: number) => {
    const item = state.furniture.find((f) => f.id === id);
    if (item) updateFurniture({ ...item, rotation: normalizeRotation(item.rotation + by) });
  };
  /** Copy right next to the original along its width: quick rows of tables. */
  const duplicateFurniture = (id: Id) => {
    const item = state.furniture.find((f) => f.id === id);
    if (!item || !metersPerPixel) return;
    const copy = { ...item, id: newId(), position: besidePosition(item, metersPerPixel) };
    dispatch({ type: 'furnitureAdded', item: copy });
    selectFurniture(copy.id);
  };
  const deleteFurniture = (id: Id) => {
    dispatch({ type: 'furnitureRemoved', id });
    setSelectedFurnitureId(null);
  };
  const placeFurniture = (type: FurnitureType) => {
    setPlacingFurnitureId(type.id);
    if (!state.scale) {
      setNotice('Mobiliář se kreslí ve skutečné velikosti – nejdřív nastavte měřítko.');
      return;
    }
    if (state.floorPlan) setTool('place-furniture');
  };
  const [editingFurnitureType, setEditingFurnitureType] = useState<{
    type: FurnitureType;
    mode: 'new' | 'edit';
  } | null>(null);
  const saveFurnitureType = (type: FurnitureType) => {
    const isNew = !catalog.furnitureTypes.some((t) => t.id === type.id);
    const types = isNew
      ? [...catalog.furnitureTypes, type]
      : catalog.furnitureTypes.map((t) => (t.id === type.id ? type : t));
    setCatalog({ ...catalog, furnitureTypes: types });
    // Placed pieces of an edited type change with it.
    dispatch({ type: 'furnitureTypesUpdated', types });
    setEditingFurnitureType(null);
    if (isNew) {
      // A new type is ready to be placed.
      setPlacingFurnitureId(type.id);
      if (state.floorPlan && state.scale) setTool('place-furniture');
    }
  };
  const deleteFurnitureType = (type: FurnitureType) => {
    const used = state.furniture.filter((f) => f.typeId === type.id).length;
    const note = used > 0 ? ` Rozmístěné kusy (${used}) v plánu zůstanou.` : '';
    if (!window.confirm(`Smazat typ „${type.name}“ z katalogu?${note}`)) return;
    setCatalog({
      ...catalog,
      furnitureTypes: catalog.furnitureTypes.filter((t) => t.id !== type.id),
    });
    if (placingFurnitureId === type.id) {
      setPlacingFurnitureId(null);
      if (tool === 'place-furniture') setTool('pan');
    }
  };
  const switchMode = (next: EditMode) => {
    if (next === mode) return;
    setMode(next);
    setTool('pan');
    selectNode(null);
    // The layer being edited must be visible.
    setViewSettings((v) => ({ ...v, layers: { ...v.layers, [next]: true } }));
  };

  /** Names the connectors involved when a connection is refused for its connector types. */
  const connectorDetail = (problem: ConnectProblem, endId: Id): string => {
    const name = (id: Id | null) => catalog.connectors.find((c) => c.id === id)?.name ?? '?';
    const start = state.nodes.find((n) => n.id === branchDraft?.startId);
    const end = state.nodes.find((n) => n.id === endId);
    if (!start || !end) return '';
    const plug = name(endConnectorId(end));
    if (problem === 'no-suitable-output') return ` Zástrčka prvku: ${plug}.`;
    if (problem !== 'connector-mismatch' && problem !== 'current-mismatch') return '';
    if (start.kind !== 'source') return ` Zástrčka prvku: ${plug}.`;
    return ` Přípojka: ${name(startConnectorId(start, undefined))}, zástrčka prvku: ${plug}.`;
  };

  const handleBranchNode = (nodeId: Id) => {
    setNotice(null);
    const node = state.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    if (!branchDraft) {
      if (node.kind === 'consumer') {
        setNotice(CONNECT_PROBLEMS['invalid-start']);
        return;
      }
      setBranchDraft({ startId: nodeId, route: [] });
      return;
    }
    if (nodeId === branchDraft.startId) return;
    const result = resolveConnection(
      catalog,
      state.nodes,
      state.branches,
      branchDraft.startId,
      nodeId,
    );
    if (!result.ok) {
      setNotice(CONNECT_PROBLEMS[result.problem] + connectorDetail(result.problem, nodeId));
      return;
    }
    let route = branchDraft.route;
    if (route.length === 0 && state.routing.autoRoute && obstacles.grid) {
      const auto = routeBetween(branchDraft.startId, nodeId);
      if (auto) route = auto;
      else setNotice('Trasu kolem zdí se nepodařilo najít, kabel vede rovně.');
    }
    const branch = createBranch(catalog, state.nodes, {
      id: newId(),
      from: result.from,
      toNodeId: nodeId,
      route,
    });
    dispatch({ type: 'branchAdded', branch });
    setBranchDraft(null);
    selectBranch(branch.id);
  };

  const handlePlanClick = (position: Point) => {
    if (tool === 'branch') {
      if (branchDraft) setBranchDraft({ ...branchDraft, route: [...branchDraft.route, position] });
      else selectNode(null);
      return;
    }
    if (tool === 'place-furniture') {
      if (!placingFurniture || !state.scale) return;
      const item = createFurniture(placingFurniture, { id: newId(), position });
      dispatch({ type: 'furnitureAdded', item });
      selectFurniture(item.id);
      return;
    }
    const kind = PLACE_TOOLS.find((p) => p.tool === tool)?.kind;
    if (!kind) return;
    const node = createNode(catalog, kind, position, state.nodes, placingType);
    if (!node) return;
    dispatch({ type: 'nodeAdded', node });
    selectNode(node.id);
  };

  const contextMenuItems = (kind: 'node' | 'branch' | 'furniture', nodeId: Id): MenuItem[] => {
    if (kind === 'furniture') {
      return [
        { label: 'Otočit o 90° (R)', onSelect: () => rotateFurniture(nodeId, 90) },
        { label: `Kopie vedle (${MOD_KEY} + D)`, onSelect: () => duplicateFurniture(nodeId) },
        { label: 'Smazat', danger: true, onSelect: () => deleteFurniture(nodeId) },
      ];
    }
    if (kind === 'branch') {
      return [{ label: 'Smazat kabel', danger: true, onSelect: () => deleteBranch(nodeId) }];
    }
    const node = state.nodes.find((n) => n.id === nodeId);
    if (!node) return [];
    const items: MenuItem[] = [];
    if (node.kind === 'consumer') {
      items.push({ label: 'Upravit tento kus (příkon…)', onSelect: () => deriveTypeFor(node) });
      const type = library.types.find((t) => t.id === node.typeId);
      if (type) {
        items.push({
          label: `Upravit typ „${type.name}“`,
          onSelect: () => setEditingType({ type, mode: 'edit' }),
        });
      }
    }
    items.push({ label: `Duplikovat (${MOD_KEY} + D)`, onSelect: () => duplicate(node.id) });
    items.push({ label: 'Smazat', danger: true, onSelect: () => deleteNode(node.id) });
    return items;
  };

  const hasWork =
    state.nodes.length > 0 ||
    state.furniture.length > 0 ||
    state.scale !== null ||
    state.cropRegions.length > 0;
  const confirmReplace = () =>
    !hasWork ||
    window.confirm(
      'Nový půdorys založí nový projekt. Rozmístěné prvky, mobiliář, měřítko a výřez se zahodí. Pokračovat?',
    );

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
      selectNode(null);
      setBranchDraft(null);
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
        selectNode(null);
        setBranchDraft(null);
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
    [dispatch],
  );
  const handleCropRegionRemove = useCallback(
    (index: number) => dispatch({ type: 'cropRegionRemoved', index }),
    [dispatch],
  );

  // Autosave (debounced) after the restore attempt, once there is a floor plan.
  useEffect(() => {
    if (!restoreDone || !state.floorPlan) return;
    const timer = setTimeout(() => {
      saveCurrentProject(serializeProject(state, library.types, catalog)).catch((err: unknown) => {
        console.error('Autosave failed', err);
        setNotice('Automatické uložení selhalo. Uložte projekt do souboru (Projekt → Uložit).');
      });
    }, 800);
    return () => clearTimeout(timer);
  }, [state, library.types, catalog, restoreDone]);

  // Printing: the plan is re-rendered with print-sized symbols on the next frame, the floor
  // plan underneath at full resolution, then split into sheets if asked.
  useEffect(() => {
    if (!exportJob) return;
    let cancelled = false;
    const frame = requestAnimationFrame(() => {
      const { options, region, layout } = exportJob;
      void (async () => {
        try {
          const canvas = await exportRef.current?.(region, {
            width: layout.imageWidth,
            height: layout.imageHeight,
          });
          if (cancelled) return;
          if (!canvas) throw new Error('Plan export returned nothing');
          const split = options.tiles && options.paper !== 'A4';
          const plan = await buildPrintPlan(
            canvas,
            layout,
            options.paper,
            split,
            printTitle(options, state),
          );
          setPrintJob({ plan, report: options.report });
        } catch (err) {
          console.error(err);
          setError('Plán se nepodařilo připravit k tisku. Zkuste menší formát.');
        } finally {
          setExportJob(null);
        }
      })();
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
    // Runs once per job; the state at the time the job was created is the one printed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportJob]);
  // Print once the images are decoded; release them when a new job replaces this one.
  useEffect(() => {
    if (!printJob) return;
    let cancelled = false;
    const images = [...document.querySelectorAll<HTMLImageElement>('.print-report img')];
    void Promise.all(images.map((img) => img.decode().catch(() => undefined))).then(() => {
      if (!cancelled) window.print();
    });
    return () => {
      cancelled = true;
      releasePrintPlan(printJob.plan);
    };
  }, [printJob]);

  const printRegion: Rect | null = state.floorPlan
    ? (boundingRect(state.cropRegions) ?? {
        x: 0,
        y: 0,
        width: state.floorPlan.width,
        height: state.floorPlan.height,
      })
    : null;
  const requestPrint = () => {
    selectNode(null);
    setBranchDraft(null);
    setPrintDialogOpen(true);
  };
  const startPrint = () => {
    const options = viewSettings.print;
    setPrintDialogOpen(false);
    if (!printRegion || (!options.layers.power && !options.layers.furniture)) {
      setPrintJob({ plan: null, report: options.report });
      return;
    }
    const layout = planPrintLayout(printRegion, PAPER_SIZES[options.paper]);
    setExportJob({ options, region: printRegion, layout });
  };

  const saveProjectFile = () => {
    downloadFile(
      projectFileName(state),
      JSON.stringify(serializeProject(state, library.types, catalog)),
      'application/json',
    );
  };

  const openProjectFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      setError(PROJECT_PROBLEMS['not-a-project']);
      return;
    }
    const parsed = parseProject(catalog, data);
    if (!parsed.ok) {
      setError(PROJECT_PROBLEMS[parsed.problem]);
      return;
    }
    if (!confirmReplace()) return;
    dispatch({ type: 'projectLoaded', state: parsed.state });
    if (parsed.catalogAdded > 0) setCatalog(parsed.catalog);
    mergeTypes(parsed.consumerTypes);
    setPdf(null);
    selectNode(null);
    setBranchDraft(null);
    setToolState('pan');
    setInfo(
      parsed.catalogAdded > 0
        ? `Otevřen projekt ${file.name}. Do katalogu přibylo ${parsed.catalogAdded} ${czPlural(parsed.catalogAdded, 'položka', 'položky', 'položek')} z projektu.`
        : `Otevřen projekt ${file.name}.`,
    );
  };

  // Global keyboard shortcuts (see shortcuts.ts).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, select, textarea, .dialog')) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && key === 's') {
        e.preventDefault();
        if (state.floorPlan) saveProjectFile();
        return;
      }
      if (mod && key === 'd') {
        e.preventDefault();
        if (selectedNodeId) duplicate(selectedNodeId);
        else if (selectedFurnitureId) duplicateFurniture(selectedFurnitureId);
        return;
      }
      if (mod && key === 'p') {
        // Through the print dialog, so the plan page is prepared.
        e.preventDefault();
        if (state.floorPlan) requestPrint();
        return;
      }
      if (e.key === '?') {
        setShortcutsOpen(true);
        return;
      }
      if (!mod && !e.altKey && state.floorPlan && !branchDraft) {
        if (key === 'm') {
          switchMode(mode === 'power' ? 'furniture' : 'power');
          return;
        }
        if (mode === 'furniture') {
          if (key === 'r' && selectedFurnitureId) {
            rotateFurniture(selectedFurnitureId, e.shiftKey ? -90 : 90);
            return;
          }
          const type = /^[1-9]$/.test(key) ? catalog.furnitureTypes[Number(key) - 1] : undefined;
          if (type) {
            placeFurniture(type);
            return;
          }
        }
        const tools: Record<string, Tool> =
          mode === 'power'
            ? {
                h: 'pan',
                k: 'branch',
                z: 'walls',
                '1': 'place-source',
                '2': 'place-distributor',
                '3': 'place-consumer',
                '4': 'place-strip',
              }
            : { h: 'pan', z: 'walls' };
        const next = tools[key];
        if (next) {
          setTool(next);
          return;
        }
        if (key === 'f') {
          setFitRequest((n) => n + 1);
          return;
        }
      }
      if (branchDraft) {
        if (e.key === 'Escape') setBranchDraft(null);
        if (e.key === 'Backspace' || e.key === 'Delete') {
          e.preventDefault();
          setBranchDraft({ ...branchDraft, route: branchDraft.route.slice(0, -1) });
        }
        return;
      }
      if (tool === 'walls' && (e.key === 'Delete' || e.key === 'Backspace')) {
        // Handled by the canvas (removes the last point of a wall being drawn).
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedNodeId) {
        e.preventDefault();
        deleteNode(selectedNodeId);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedBranchId) {
        e.preventDefault();
        deleteBranch(selectedBranchId);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedFurnitureId) {
        e.preventDefault();
        deleteFurniture(selectedFurnitureId);
      } else if (e.key === 'Escape' && (isPlaceTool(tool) || tool === 'branch')) {
        setToolState('pan');
      } else if (e.key === 'Enter' && tool === 'crop' && state.cropRegions.length > 0) {
        // Confirm the crop: leaving the tool zooms to the selected regions.
        e.preventDefault();
        setTool('pan');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const { floorPlan, scale, calibration, cropRegions } = state;
  const bom = useMemo(
    () => buildBom(catalog, state.nodes, state.branches, scale),
    [catalog, state.nodes, state.branches, scale],
  );
  const analysis: NetworkAnalysis = useMemo(() => {
    const base = analyzeNetwork(catalog, state.nodes, state.branches, scale);
    if (!obstacles.grid) return base;
    const crossings = wallCrossingIssues(obstacles.grid, state.nodes, state.branches);
    return crossings.length > 0 ? { ...base, issues: [...base.issues, ...crossings] } : base;
  }, [catalog, state.nodes, state.branches, scale, obstacles.grid]);
  const stripSuggestions = useMemo(
    () => suggestStrips(catalog, state.nodes, state.branches, scale),
    [catalog, state.nodes, state.branches, scale],
  );
  const usedOutputIds = useMemo(
    () => new Set(state.branches.flatMap((b) => (b.from.outputId ? [b.from.outputId] : []))),
    [state.branches],
  );
  const applyStrip = (suggestion: StripSuggestion) => {
    const change = applyStripSuggestion(catalog, state.nodes, suggestion, {
      name: nextNodeName(NODE_KIND_LABELS.strip, state.nodes),
      newId,
    });
    // The cable to the strip goes around walls like a newly drawn one.
    const [feed, ...plugged] = change.branches;
    const board = state.nodes.find((n) => n.id === suggestion.distributorId);
    const route =
      feed && board && obstacles.grid && state.routing.autoRoute
        ? routeAroundWalls(obstacles.grid, board.position, change.strip.position)
        : null;
    const branches = feed && route ? [{ ...feed, route }, ...plugged] : change.branches;
    dispatch({ type: 'stripInserted', change: { ...change, branches } });
    selectNode(change.strip.id);
    setInfo(
      `${change.strip.name}: ${suggestion.branchIds.length} kabely nahrazeny jedním kabelem s lištou. Vrátit lze přes Zpět.`,
    );
  };
  const inventory = useMemo(
    () => buildInventory(catalog, state.nodes, state.branches, analysis, library.types),
    [catalog, state.nodes, state.branches, analysis, library.types],
  );
  const crossingIds = analysis.issues
    .filter((i) => i.code === 'crosses-wall' && i.branchId)
    .map((i) => i.branchId as Id);
  const fixCrossings = () => {
    const routes = crossingIds.flatMap((id) => {
      const b = state.branches.find((x) => x.id === id);
      const route = b ? routeBetween(b.from.nodeId, b.to.nodeId) : null;
      return route ? [{ id, route }] : [];
    });
    if (routes.length > 0) dispatch({ type: 'branchRoutesSet', routes });
    const failed = crossingIds.length - routes.length;
    setInfo(
      failed > 0
        ? `Přetrasováno ${routes.length} kabelů, ${failed} se kolem zdí vést nepodařilo.`
        : `Přetrasováno ${routes.length} ${czPlural(routes.length, 'kabel', 'kabely', 'kabelů')}.`,
    );
  };
  const severities = useMemo(() => severityById(analysis.issues), [analysis]);
  // Undo history counts as use, so undo can never bring back a deleted catalog entry.
  const usage = useMemo(
    () =>
      catalogUsage(catalog, [...history.past, history.present, ...history.future], library.types),
    [catalog, history, library.types],
  );
  // Branch colour reflects load and length problems only (not e.g. connector mismatch).
  const branchSeverities = useMemo(
    () => severityById(analysis.issues.filter((i) => BRANCH_COLOR_CODES.has(i.code))),
    [analysis],
  );
  // Consumers plugged into a strip are shown as one group (the strip) unless expanded.
  const groups = useMemo(
    () => stripGroups(state.nodes, state.branches),
    [state.nodes, state.branches],
  );
  const hiddenIds = new Set<Id>();
  for (const [stripId, ids] of groups) {
    const open =
      expandedStrips.has(stripId) || (selectedNodeId !== null && ids.includes(selectedNodeId));
    if (ids.length >= 2 && !open) for (const id of ids) hiddenIds.add(id);
  }
  const visibleNodes =
    hiddenIds.size > 0 ? state.nodes.filter((n) => !hiddenIds.has(n.id)) : state.nodes;
  const worse = (a: Issue['severity'] | undefined, b: Issue['severity'] | undefined) => {
    const rank = { error: 3, warning: 2, info: 1 } as const;
    return (b ? rank[b] : 0) > (a ? rank[a] : 0) ? b : a;
  };
  // A collapsed strip shows the worst problem of its consumers too.
  const nodeStatus = new Map(severities);
  for (const [stripId, ids] of groups) {
    for (const id of ids) {
      if (!hiddenIds.has(id)) continue;
      const plug = state.branches.find((b) => b.to.nodeId === id);
      const status = worse(
        worse(nodeStatus.get(stripId), severities.get(id)),
        plug && severities.get(plug.id),
      );
      if (status) nodeStatus.set(stripId, status);
    }
  }
  const labelOf = (node: PlanNode): string => {
    const ids = groups.get(node.id);
    if (!ids || ids.length === 0) return nodeLabel(node);
    const power = ids.reduce((sum, id) => {
      const c = state.nodes.find((n) => n.id === id);
      return sum + (c?.kind === 'consumer' ? c.power : 0);
    }, 0);
    return `${node.name}\n${ids.length} ${czPlural(ids.length, 'spotřebič', 'spotřebiče', 'spotřebičů')} · ${formatNumber(power / 1000, 2)} kW`;
  };
  const moveNode = (id: Id, position: Point) => {
    const node = state.nodes.find((n) => n.id === id);
    if (!node) return;
    const carried = (groups.get(id) ?? []).filter((c) => hiddenIds.has(c));
    if (carried.length === 0) {
      dispatch({ type: 'nodeUpdated', node: { ...node, position } });
      return;
    }
    // A collapsed strip takes its consumers along.
    const dx = position.x - node.position.x;
    const dy = position.y - node.position.y;
    const moves = [{ id, position }];
    for (const c of state.nodes) {
      if (carried.includes(c.id)) {
        moves.push({ id: c.id, position: { x: c.position.x + dx, y: c.position.y + dy } });
      }
    }
    dispatch({ type: 'nodesMoved', moves });
  };
  const baseBranchViews = state.branches
    .filter((b) => !hiddenIds.has(b.to.nodeId))
    .map((b) =>
      branchView(
        catalog,
        b,
        state.nodes,
        scale,
        analysis.branches.get(b.id),
        branchSeverities.get(b.id),
      ),
    )
    .filter((v): v is BranchView => v !== null);
  // Cables sharing a stretch are drawn side by side; in colour mode (and exports) each cable
  // gets its own colour so it can be followed when wiring.
  const lanes = assignCableLanes(
    baseBranchViews.filter((v) => !v.plugged),
    scale ? LANE_TOLERANCE_M / scale.metersPerPixel : 4,
    CABLE_PALETTE.length,
  );
  const distinctColors = viewSettings.cableColors || exportJob !== null;
  const branchViews = baseBranchViews.map((v): BranchView => {
    const lane = lanes.get(v.id);
    if (!lane) return v;
    return {
      ...v,
      lane: lane.offset,
      color: distinctColors ? (CABLE_PALETTE[lane.color] ?? v.color) : v.color,
    };
  });
  const nameOfIssue = (issue: Issue) => issueSubject(issue, state.nodes, state.branches);
  const messagesFor = (id: Id) =>
    analysis.issues
      .filter((i) => i.nodeId === id || i.branchId === id)
      .map((i) => issueMessage(i, nameOfIssue(i)));
  const selectIssue = (issue: Issue) => {
    if (issue.nodeId) selectNode(issue.nodeId);
    else if (issue.branchId) selectBranch(issue.branchId);
  };
  const errorCount = analysis.issues.filter((i) => i.severity === 'error').length;
  const warningCount = analysis.issues.filter((i) => i.severity === 'warning').length;
  const infoCount = analysis.issues.filter((i) => i.severity === 'info').length;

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
        <input
          ref={projectInputRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => void openProjectFile(e)}
        />
        <button
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setProjectMenu({ x: r.left, y: r.bottom + 4 });
          }}
          disabled={loading}
          aria-haspopup="menu"
        >
          {loading ? 'Načítám…' : 'Projekt ▾'}
        </button>
        <div className="toolbar-group" role="group" aria-label="Historie">
          <button
            onClick={undo}
            disabled={!canUndo(history)}
            title={`Zpět (${MOD_KEY} + Z)`}
            aria-label="Zpět"
          >
            ↶
          </button>
          <button
            onClick={redo}
            disabled={!canRedo(history)}
            title={`Znovu (${MOD_KEY} + Shift + Z)`}
            aria-label="Znovu"
          >
            ↷
          </button>
        </div>
        <div className="toolbar-group mode-switch" role="radiogroup" aria-label="Režim (M)">
          {(
            [
              ['power', 'Elektřina'],
              ['furniture', 'Mobiliář'],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              role="radio"
              aria-checked={mode === m}
              className={mode === m ? 'active' : ''}
              onClick={() => switchMode(m)}
              disabled={!floorPlan}
              title={`Režim ${label} (M)`}
            >
              {label}
            </button>
          ))}
        </div>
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
            title="Kalibrovat měřítko podle úsečky známé délky"
          >
            Měřítko
          </button>
          <button
            className={tool === 'crop' ? 'active' : ''}
            onClick={() => setTool('crop')}
            disabled={!floorPlan}
          >
            Výřez
          </button>
          <button
            className={tool === 'walls' ? 'active' : ''}
            onClick={() => setTool('walls')}
            disabled={!floorPlan}
            title="Zdi a průchody pro vedení kabelů (Z)"
          >
            Zdi
          </button>
        </div>
        <span className="toolbar-separator" />
        {mode === 'furniture' && (
          <div className="toolbar-group" role="group" aria-label="Umístit mobiliář">
            {catalog.furnitureTypes.slice(0, TOOLBAR_FURNITURE).map((t, i) => (
              <button
                key={t.id}
                className={
                  tool === 'place-furniture' && placingFurniture?.id === t.id ? 'active' : ''
                }
                onClick={() => placeFurniture(t)}
                disabled={!floorPlan}
                title={`Umístit: ${t.name}${i < 9 ? ` (${i + 1})` : ''}`}
              >
                <span
                  className="tool-symbol"
                  style={{
                    background: FURNITURE_STYLE[t.category].fill,
                    border: `1.5px solid ${FURNITURE_STYLE[t.category].stroke}`,
                    borderRadius: t.round ? '50%' : 0,
                  }}
                />
                {furnitureShortLabel(t)}
              </button>
            ))}
            {catalog.furnitureTypes.length > TOOLBAR_FURNITURE && (
              <select
                className="toolbar-select"
                aria-label="Další typy mobiliáře"
                disabled={!floorPlan}
                value={
                  tool === 'place-furniture' &&
                  placingFurniture &&
                  catalog.furnitureTypes.indexOf(placingFurniture) >= TOOLBAR_FURNITURE
                    ? placingFurniture.id
                    : ''
                }
                onChange={(e) => {
                  const type = catalog.furnitureTypes.find((t) => t.id === e.target.value);
                  if (type) placeFurniture(type);
                }}
              >
                <option value="" disabled>
                  Další ({catalog.furnitureTypes.length - TOOLBAR_FURNITURE})…
                </option>
                {catalog.furnitureTypes.slice(TOOLBAR_FURNITURE).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
        {mode === 'power' && (
          <div className="toolbar-group" role="group" aria-label="Umístit prvek">
            {PLACE_TOOLS.map(({ tool: t, kind }) => (
              <button
                key={t}
                className={tool === t ? 'active' : ''}
                onClick={() => setTool(t)}
                disabled={!floorPlan || (kind === 'consumer' && !placingType)}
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
        )}
        {mode === 'power' && (
          <button
            className={tool === 'branch' ? 'active' : ''}
            onClick={() => setTool('branch')}
            disabled={!floorPlan}
            title="Nakreslit kabel mezi prvky"
          >
            Kabel
          </button>
        )}
        {cropRegions.length > 0 && (
          <button
            onClick={() => dispatch({ type: 'cropCleared' })}
            title="Zrušit výřez a zobrazit celý půdorys"
          >
            Celý půdorys
          </button>
        )}
        {pdf && floorPlan?.page && floorPlan.page.count > 1 && (
          <button onClick={() => setPagePicker(pdf)} disabled={loading}>
            Stránka {floorPlan.page.number}/{floorPlan.page.count}
          </button>
        )}
        <button
          onClick={() => setBomOpen(true)}
          disabled={state.nodes.length === 0 && state.furniture.length === 0}
        >
          Seznamy
        </button>
        <button onClick={requestPrint} disabled={!floorPlan} title={`Tisk / PDF (${MOD_KEY} + P)`}>
          Tisk
        </button>
        <button
          onClick={() => setFitRequest((n) => n + 1)}
          disabled={!floorPlan}
          title="Přizpůsobit zobrazení (F)"
          aria-label="Přizpůsobit zobrazení"
        >
          ⤢
        </button>
        <span className="toolbar-zoom">{formatNumber(zoom * 100, 0)} %</span>
        <button
          onClick={() => setCatalogOpen(true)}
          title="Konektory, kabely, délky a nastavení výpočtů"
        >
          Katalog
        </button>
        <button
          onClick={() => setShortcutsOpen(true)}
          title="Klávesové zkratky (?)"
          aria-label="Nápověda"
        >
          ?
        </button>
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
            {floorPlan && tool === 'walls' && (
              <div className="banner banner-info walls-banner">
                <span>
                  {wallMode === 'wall'
                    ? 'Klikáním kreslete zeď, dvojklik na posledním bodě nebo Enter ji dokončí (Shift drží úhly po 45°). '
                    : 'Tažením vyznačte průchod, např. dveře, které rozpoznání zdí uzavřelo. '}
                  Červeně jsou místa, kudy kabel nepovede.
                  {obstacles.analyzing && <strong> Analyzuji půdorys…</strong>}
                </span>
                <span className="walls-controls">
                  <span className="toolbar-group" role="group" aria-label="Režim">
                    <button
                      className={wallMode === 'wall' ? 'active' : ''}
                      onClick={() => setWallMode('wall')}
                    >
                      Kreslit zeď
                    </button>
                    <button
                      className={wallMode === 'passage' ? 'active' : ''}
                      onClick={() => setWallMode('passage')}
                    >
                      Průchod
                    </button>
                  </span>
                  <label>
                    <input
                      type="checkbox"
                      checked={state.routing.autoDetect}
                      onChange={(e) =>
                        dispatch({
                          type: 'routingChanged',
                          patch: { autoDetect: e.target.checked },
                        })
                      }
                    />
                    Rozpoznat zdi
                  </label>
                  <WallStrokeControl
                    value={state.routing.wallStroke}
                    auto={obstacles.autoStroke}
                    metersPerPixel={scale?.metersPerPixel ?? null}
                    disabled={!state.routing.autoDetect || obstacles.analyzing}
                    vector={obstacles.vector}
                    onChange={(wallStroke) =>
                      dispatch({ type: 'routingChanged', patch: { wallStroke } })
                    }
                  />
                  <label
                    title={
                      scale
                        ? 'Velikost buňky analýzy ≈ nejtenčí rozpoznaná zeď'
                        : 'Bez kalibrace měřítka se buňka určuje podle velikosti půdorysu'
                    }
                  >
                    Buňka
                    <select
                      value={state.routing.cellSize}
                      disabled={!scale}
                      onChange={(e) =>
                        dispatch({
                          type: 'routingChanged',
                          patch: { cellSize: Number(e.target.value) },
                        })
                      }
                    >
                      {[0.05, 0.1, 0.2, 0.4].map((v) => (
                        <option key={v} value={v}>
                          {formatNumber(v * 100)} cm
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={state.routing.autoRoute}
                      onChange={(e) =>
                        dispatch({ type: 'routingChanged', patch: { autoRoute: e.target.checked } })
                      }
                    />
                    Nové kabely vést kolem zdí
                  </label>
                  {crossingIds.length > 0 && (
                    <button onClick={fixCrossings}>
                      Přetrasovat kabely přes zeď ({crossingIds.length})
                    </button>
                  )}
                  <button className="primary" onClick={() => setTool('pan')}>
                    Hotovo
                  </button>
                </span>
              </div>
            )}
            {floorPlan && tool === 'crop' && (
              <div className="banner banner-info banner-actions">
                <span>
                  Tažením myši vyberte oblast půdorysu. Se Shiftem přidáte další oblast, křížkem
                  (nebo Alt + klik) oblast odeberete. Zbytek půdorysu se skryje.
                </span>
                {cropRegions.length > 0 && (
                  <span className="button-row">
                    <button className="primary" onClick={() => setTool('pan')}>
                      Potvrdit výřez (Enter)
                    </button>
                    <button
                      onClick={() => {
                        dispatch({ type: 'cropCleared' });
                        setToolState('pan');
                      }}
                    >
                      Zrušit výřez
                    </button>
                  </span>
                )}
              </div>
            )}
            {info && (
              <div className="banner banner-info banner-dismiss">
                {info}
                <button className="link" onClick={() => setInfo(null)} aria-label="Zavřít">
                  ×
                </button>
              </div>
            )}
            {notice && (
              <div className="banner banner-error" role="alert">
                {notice}
              </div>
            )}
            {exportJob && (
              <div className="banner banner-info" role="status">
                Připravuji plán k tisku ({exportJob.options.paper})…
              </div>
            )}
            {floorPlan && tool === 'branch' && (
              <div className="banner banner-info">
                {branchDraft
                  ? 'Klikáním do půdorysu přidáváte lomové body, kliknutím na cílový prvek kabel dokončíte. Backspace odebere bod, Esc zruší.'
                  : 'Klikněte na přípojku nebo rozvaděč, odkud kabel vede.'}
              </div>
            )}
            {floorPlan && isPlaceTool(tool) && (
              <div className="banner banner-info">
                {tool === 'place-consumer' && placingType
                  ? `Umísťujete: ${iconText(placingType.icon)} ${placingType.name}. Typ změníte v knihovně vpravo. `
                  : ''}
                {tool === 'place-furniture' && placingFurniture
                  ? `Umísťujete: ${placingFurniture.name}. Vybraný kus otočíte klávesou R. `
                  : ''}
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
            nodes={visibleNodes}
            nodeLabel={labelOf}
            nodeCounts={groups}
            selectedNodeId={selectedNodeId}
            onSelectNode={selectNode}
            onPlanClick={handlePlanClick}
            onBranchNode={handleBranchNode}
            branches={branchViews}
            selectedBranchId={selectedBranchId}
            onSelectBranch={selectBranch}
            onBranchRouteChange={(id, route) => {
              const branch = state.branches.find((b) => b.id === id);
              if (branch) dispatch({ type: 'branchUpdated', branch: { ...branch, route } });
            }}
            onBranchContextMenu={(id, at) => {
              selectBranch(id);
              setContextMenu({ kind: 'branch', id, at });
            }}
            branchDraft={
              branchDraft
                ? {
                    start: state.nodes.find((n) => n.id === branchDraft.startId)?.position ?? {
                      x: 0,
                      y: 0,
                    },
                    route: branchDraft.route,
                  }
                : null
            }
            onMoveNode={moveNode}
            nodeStatus={nodeStatus}
            markerScale={MARKER_SCALE[viewSettings.markerSize]}
            showLabels={viewSettings.labels}
            exportRef={exportRef}
            printSymbolPx={exportJob?.layout.symbolPx ?? null}
            furniture={state.furniture}
            metersPerPixel={metersPerPixel}
            selectedFurnitureId={selectedFurnitureId}
            onSelectFurniture={selectFurniture}
            onMoveFurniture={moveFurniture}
            onFurnitureContextMenu={(id, at) => {
              selectFurniture(id);
              setContextMenu({ kind: 'furniture', id, at });
            }}
            layers={exportJob ? exportJob.options.layers : viewSettings.layers}
            activeLayer={mode}
            obstacleGrid={obstacles.grid}
            walls={state.routing.walls}
            passages={state.routing.passages}
            wallMode={wallMode}
            onWallAdd={(wall) => dispatch({ type: 'wallAdded', wall })}
            onWallRemove={(index) => dispatch({ type: 'wallRemoved', index })}
            onPassageAdd={(rect) => dispatch({ type: 'passageAdded', rect })}
            onPassageRemove={(index) => dispatch({ type: 'passageRemoved', index })}
            empty={
              <div className="welcome">
                <p>Začněte nahráním půdorysu (obrázek nebo PDF), nebo otevřete uložený projekt.</p>
                <div className="button-row">
                  <button className="primary" onClick={() => fileInputRef.current?.click()}>
                    Nahrát půdorys
                  </button>
                  <button onClick={() => projectInputRef.current?.click()}>Otevřít projekt</button>
                </div>
              </div>
            }
            onNodeContextMenu={(nodeId, at) => {
              selectNode(nodeId);
              setContextMenu({ kind: 'node', id: nodeId, at });
            }}
            fitRequest={fitRequest}
            onZoomChange={setZoom}
          />
        </div>
        {/* Always rendered so the canvas width does not change when a plan loads. */}
        {mode === 'furniture' ? (
          selectedFurniture ? (
            <FurniturePanel
              item={selectedFurniture}
              types={catalog.furnitureTypes}
              onChange={updateFurniture}
              onDuplicate={() => duplicateFurniture(selectedFurniture.id)}
              onDelete={() => deleteFurniture(selectedFurniture.id)}
            />
          ) : (
            <FurnitureLibrary
              types={catalog.furnitureTypes}
              placingTypeId={tool === 'place-furniture' ? (placingFurniture?.id ?? null) : null}
              hasScale={state.scale !== null}
              summary={furnitureSummary}
              usage={(id) => state.furniture.filter((f) => f.typeId === id).length}
              onPlace={placeFurniture}
              onCreate={() =>
                setEditingFurnitureType({
                  mode: 'new',
                  type: {
                    id: newCatalogId(
                      'mobiliar',
                      catalog.furnitureTypes.map((t) => t.id),
                    ),
                    name: '',
                    category: 'table',
                    width: 1.8,
                    depth: 0.8,
                  },
                })
              }
              onEdit={(type) => setEditingFurnitureType({ mode: 'edit', type })}
              onDelete={deleteFurnitureType}
            />
          )
        ) : selectedBranch ? (
          <BranchPanel
            catalog={catalog}
            branch={selectedBranch}
            nodes={state.nodes}
            branches={state.branches}
            scale={scale}
            analysis={analysis.branches.get(selectedBranch.id)}
            issues={messagesFor(selectedBranch.id)}
            onChange={(branch) => dispatch({ type: 'branchUpdated', branch })}
            onDelete={(branch) => deleteBranch(branch.id)}
            onRouteAround={
              obstacles.grid
                ? () => {
                    const route = routeBetween(
                      selectedBranch.from.nodeId,
                      selectedBranch.to.nodeId,
                    );
                    if (route)
                      dispatch({ type: 'branchUpdated', branch: { ...selectedBranch, route } });
                    else setNotice('Trasu kolem zdí se nepodařilo najít.');
                  }
                : undefined
            }
          />
        ) : (
          <PropertiesPanel
            catalog={catalog}
            node={selectedNode}
            nodes={state.nodes}
            onChange={(node) => dispatch({ type: 'nodeUpdated', node })}
            onDelete={(node) => deleteNode(node.id)}
            newId={newId}
            consumerTypes={library.types}
            onEditType={(type) => setEditingType({ type, mode: 'edit' })}
            onDeriveType={deriveTypeFor}
            analysis={selectedNode ? analysis.nodes.get(selectedNode.id) : undefined}
            issues={selectedNode ? messagesFor(selectedNode.id) : []}
            usedOutputIds={usedOutputIds}
            stripGroup={
              selectedNode && groups.has(selectedNode.id) ? (
                <StripGroup
                  consumers={(groups.get(selectedNode.id) ?? []).flatMap((id) => {
                    const c = state.nodes.find((n) => n.id === id);
                    return c?.kind === 'consumer' ? [c] : [];
                  })}
                  expanded={expandedStrips.has(selectedNode.id)}
                  onToggle={() =>
                    setExpandedStrips((prev) => {
                      const next = new Set(prev);
                      if (!next.delete(selectedNode.id)) next.add(selectedNode.id);
                      return next;
                    })
                  }
                  onSelect={selectNode}
                />
              ) : null
            }
            suggestions={
              <StripSuggestions
                suggestions={stripSuggestions}
                nameOf={(id) => state.nodes.find((n) => n.id === id)?.name ?? '?'}
                onApply={applyStrip}
                onShow={(s) => {
                  const first = s.consumerIds[0];
                  if (first) selectNode(first);
                }}
              />
            }
            issuesList={
              state.nodes.length > 0 ? (
                <IssuesList issues={analysis.issues} nameOf={nameOfIssue} onSelect={selectIssue} />
              ) : null
            }
            library={
              <ConsumerLibrary
                catalog={catalog}
                types={library.types}
                placingTypeId={tool === 'place-consumer' ? (placingType?.id ?? null) : null}
                usage={(id) => countTypeUsage(state.nodes, id)}
                onPlace={(type) => {
                  setPlacingTypeId(type.id);
                  selectNode(null);
                  if (floorPlan) setTool('place-consumer');
                }}
                onEdit={(type) => setEditingType({ type, mode: 'edit' })}
                onDelete={deleteConsumerType}
                onCreate={() => setEditingType({ type: newConsumerType(catalog), mode: 'new' })}
                onAddPredefined={() => {
                  const added = library.addPredefined();
                  setInfo(
                    added > 0
                      ? `Přidáno ${added} předdefinovaných typů.`
                      : 'Všechny předdefinované typy už v knihovně jsou.',
                  );
                }}
              />
            }
          />
        )}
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
        {state.nodes.length > 0 && (
          <span className="status-issues">
            <button
              className="link status-issues-toggle"
              aria-expanded={issuesOpen}
              title="Zobrazit upozornění"
              onClick={() => setIssuesOpen((open) => !open)}
            >
              {errorCount > 0 && (
                <span className="status-error" title="Vysoká priorita">
                  ⛔ {errorCount} vysoká{' '}
                </span>
              )}
              {warningCount > 0 && (
                <span className="status-warning" title="Střední priorita">
                  ⚠️ {warningCount} střední{' '}
                </span>
              )}
              {infoCount > 0 && (
                <span className="status-info" title="Nízká priorita">
                  ℹ️ {infoCount} nízká
                </span>
              )}
              {analysis.issues.length === 0 && <span className="ok">✓ Bez problémů</span>}
            </button>
            {issuesOpen && (
              <div className="issues-popover" role="dialog" aria-label="Upozornění">
                <button
                  className="link issues-popover-close"
                  aria-label="Zavřít"
                  onClick={() => setIssuesOpen(false)}
                >
                  ✕
                </button>
                <IssuesList
                  issues={analysis.issues}
                  nameOf={nameOfIssue}
                  onSelect={(issue) => {
                    selectIssue(issue);
                    setIssuesOpen(false);
                  }}
                />
              </div>
            )}
          </span>
        )}
        {calibration && (
          <button className="link" onClick={() => dispatch({ type: 'calibrationCleared' })}>
            Zrušit kalibraci
          </button>
        )}
        {floorPlan && (
          <span className="view-settings">
            <span className="toolbar-group" role="group" aria-label="Velikost značek">
              {(['S', 'M', 'L'] as MarkerSize[]).map((size) => (
                <button
                  key={size}
                  className={viewSettings.markerSize === size ? 'active' : ''}
                  onClick={() => setViewSettings((v) => ({ ...v, markerSize: size }))}
                  title={`Velikost značek: ${{ S: 'malé', M: 'střední', L: 'velké' }[size]}`}
                >
                  {size}
                </button>
              ))}
            </span>
            <label>
              <input
                type="checkbox"
                checked={viewSettings.labels}
                onChange={(e) => setViewSettings((v) => ({ ...v, labels: e.target.checked }))}
              />{' '}
              Popisky
            </label>
            <span className="layer-toggles" role="group" aria-label="Vrstvy">
              Vrstvy:
              {(
                [
                  ['power', 'Elektřina'],
                  ['furniture', 'Mobiliář'],
                ] as const
              ).map(([layer, label]) => (
                <label key={layer}>
                  <input
                    type="checkbox"
                    checked={viewSettings.layers[layer]}
                    // The layer being edited stays visible.
                    disabled={mode === layer}
                    onChange={(e) =>
                      setViewSettings((v) => ({
                        ...v,
                        layers: { ...v.layers, [layer]: e.target.checked },
                      }))
                    }
                  />{' '}
                  {label}
                </label>
              ))}
            </span>
            <label title="Každý kabel vlastní barvou (v exportu vždy)">
              <input
                type="checkbox"
                checked={viewSettings.cableColors}
                onChange={(e) => setViewSettings((v) => ({ ...v, cableColors: e.target.checked }))}
              />{' '}
              Barvy kabelů
            </label>
          </span>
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

      {projectMenu && (
        <ContextMenu
          at={projectMenu}
          onClose={() => setProjectMenu(null)}
          items={[
            {
              label: 'Nahrát půdorys (nový projekt)…',
              onSelect: () => fileInputRef.current?.click(),
            },
            { label: 'Otevřít projekt…', onSelect: () => projectInputRef.current?.click() },
            ...(floorPlan
              ? [
                  { label: 'Uložit projekt do souboru', onSelect: saveProjectFile },
                  { label: 'Seznam kabelů…', onSelect: () => setBomOpen(true) },
                  { label: 'Tisk / PDF…', onSelect: requestPrint },
                ]
              : []),
          ]}
        />
      )}

      {bomOpen && (
        <BomDialog
          catalog={catalog}
          bom={bom}
          inventory={inventory}
          furniture={furnitureSummary}
          unresolved={bom.unresolvedBranchIds.map((id) =>
            issueSubject(
              { severity: 'info', code: 'cable-too-long', branchId: id },
              state.nodes,
              state.branches,
            ),
          )}
          onCsv={(kind) => {
            const [suffix, csv] =
              kind === 'sources'
                ? ['pripojky', sourcesToCsv(catalog, inventory.sources)]
                : kind === 'distributors'
                  ? ['rozvadece', distributorsToCsv(catalog, inventory.distributors)]
                  : kind === 'consumers'
                    ? [
                        'spotrebice',
                        consumersToCsv(catalog, inventory.consumers, inventory.consumerTypes),
                      ]
                    : kind === 'furniture'
                      ? ['mobiliar', furnitureToCsv(furnitureSummary)]
                      : ['kabely', bomToCsv(catalog, bom)];
            downloadFile(
              projectFileName(state).replace('.fpp.json', `-${suffix}.csv`),
              csv,
              'text/csv;charset=utf-8',
            );
          }}
          onPrint={() => {
            setBomOpen(false);
            requestPrint();
          }}
          onClose={() => setBomOpen(false)}
        />
      )}

      <PrintReport
        catalog={catalog}
        state={state}
        analysis={analysis}
        bom={bom}
        inventory={inventory}
        plan={printJob?.plan ?? null}
        report={printJob?.report ?? true}
        furniture={furnitureSummary}
        issueSubject={nameOfIssue}
      />

      {printDialogOpen && printRegion && (
        <PrintDialog
          options={viewSettings.print}
          region={printRegion}
          cropped={cropRegions.length > 0}
          onChange={(print) => setViewSettings((v) => ({ ...v, print }))}
          onPrint={startPrint}
          onCancel={() => setPrintDialogOpen(false)}
        />
      )}

      {editingFurnitureType && (
        <FurnitureTypeDialog
          initial={editingFurnitureType.type}
          mode={editingFurnitureType.mode}
          types={catalog.furnitureTypes}
          usage={state.furniture.filter((f) => f.typeId === editingFurnitureType.type.id).length}
          onSave={saveFurnitureType}
          onCancel={() => setEditingFurnitureType(null)}
        />
      )}

      {catalogOpen && (
        <CatalogDialog
          catalog={catalog}
          usage={usage}
          onReset={() => resetCatalog(catalog, defaultCatalog, usage)}
          onSave={(next) => {
            setCatalog(next);
            dispatch({ type: 'furnitureTypesUpdated', types: next.furnitureTypes });
            setCatalogOpen(false);
            setInfo('Katalog uložen. Výpočty se přepočítaly.');
          }}
          onCancel={() => setCatalogOpen(false)}
        />
      )}

      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}

      {contextMenu && (
        <ContextMenu
          at={contextMenu.at}
          items={contextMenuItems(contextMenu.kind, contextMenu.id)}
          onClose={closeContextMenu}
        />
      )}

      {editingType && (
        <ConsumerTypeDialog
          catalog={catalog}
          initial={editingType.type}
          mode={editingType.mode}
          {...(editingType.consumer
            ? {
                baseTypeName:
                  library.types.find((t) => t.id === editingType.consumer?.typeId)?.name ??
                  editingType.consumer.name,
              }
            : {})}
          usage={countTypeUsage(state.nodes, editingType.type.id)}
          onSave={saveConsumerType}
          onCancel={() => setEditingType(null)}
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

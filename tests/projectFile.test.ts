import { describe, expect, it } from 'vitest';
import { defaultCatalog as catalog, exampleConsumerTypes } from '../src/catalog';
import { createBranch, resolveConnection } from '../src/domain/branches';
import { createConsumerFromType } from '../src/domain/consumerTypes';
import { findConnector } from '../src/domain/catalog';
import { createFurniture } from '../src/domain/furniture';
import { createSource, withSourceConnector } from '../src/domain/nodes';
import { initialPlanState, planReducer, type PlanState } from '../src/state/planState';
import { parseProject, projectFileName, serializeProject } from '../src/state/projectFile';

const found = exampleConsumerTypes.find((t) => t.plugConnectorId === 'cee-400-16');
if (!found) throw new Error('missing example');
const type = found;
const firstFurniture = catalog.furnitureTypes[0];
if (!firstFurniture) throw new Error('missing furniture');
const tentType = firstFurniture;

function sampleState(): PlanState {
  // The source's connector must match the coffee machine's plug (no adapters).
  const source = withSourceConnector(
    createSource(catalog, { id: 'P', name: 'P', position: { x: 0, y: 0 } }),
    findConnector(catalog, 'cee-400-16'),
  );
  const consumer = createConsumerFromType(catalog, type, {
    id: 'C',
    name: 'Kávovar',
    position: { x: 100, y: 0 },
  });
  let state = planReducer(initialPlanState, {
    type: 'floorPlanLoaded',
    floorPlan: {
      src: 'data:image/png;base64,AAAA',
      width: 800,
      height: 600,
      fileName: 'Hala Á.pdf',
      sourceKind: 'pdf',
      page: { number: 2, count: 3 },
    },
  });
  state = planReducer(state, {
    type: 'calibrationSet',
    calibration: { a: { x: 0, y: 0 }, b: { x: 200, y: 0 }, realLength: 10 },
  });
  state = planReducer(state, {
    type: 'cropRegionAdded',
    region: { x: 0, y: 0, width: 400, height: 300 },
    replace: true,
  });
  state = planReducer(state, { type: 'nodeAdded', node: source });
  state = planReducer(state, { type: 'nodeAdded', node: consumer });
  const r = resolveConnection(catalog, state.nodes, [], 'P', 'C');
  if (!r.ok) throw new Error();
  const branch = createBranch(catalog, state.nodes, {
    id: 'B',
    from: r.from,
    toNodeId: 'C',
    route: [{ x: 50, y: 50 }],
  });
  state = planReducer(state, {
    type: 'furnitureAdded',
    item: {
      ...createFurniture(tentType, { id: 'F', position: { x: 300, y: 200 } }),
      label: 'Stánek',
    },
  });
  return planReducer(state, {
    type: 'branchAdded',
    branch: { ...branch, override: { pieces: [10] } },
  });
}

describe('project file', () => {
  const state = sampleState();
  const file = serializeProject(
    state,
    exampleConsumerTypes,
    catalog,
    new Date('2026-12-20T10:00:00Z'),
  );

  it('embeds only the consumer types used in the project', () => {
    expect(file.consumerTypes).toEqual([type]);
    expect(file).toMatchObject({ format: 'festival-power-planner', version: 1 });
  });

  it('round-trips through JSON', () => {
    const parsed = parseProject(catalog, JSON.parse(JSON.stringify(file)));
    expect(parsed).toEqual({ ok: true, state, consumerTypes: [type], catalog, catalogAdded: 0 });
  });

  it('opens older files without furniture and rejects broken furniture', () => {
    const old: Record<string, unknown> = JSON.parse(JSON.stringify(file));
    delete old.furniture;
    const parsed = parseProject(catalog, old);
    expect(parsed.ok && parsed.state.furniture).toEqual([]);
    expect(parseProject(catalog, { ...old, furniture: [{ id: 'x' }] })).toEqual({
      ok: false,
      problem: 'invalid-data',
    });
  });

  it('embeds the catalog entries the project uses', () => {
    expect(file.catalog?.connectors.map((c) => c.id).sort()).toEqual(['cee-400-16']);
    expect(file.catalog?.cableTypes.map((c) => c.id)).toEqual([state.branches[0]?.cableTypeId]);
    expect(file.catalog?.standardLengths.map((s) => s.voltage)).toEqual([400]);
  });

  it('brings custom catalog entries along to another computer', () => {
    const custom = { ...catalog.cableTypes[0], id: 'custom-kabel', name: 'Můj kabel' };
    if (!custom.id || !file.catalog) throw new Error();
    const branch = { ...file.branches[0], cableTypeId: 'custom-kabel' };
    const withCustom = {
      ...file,
      branches: [branch],
      catalog: { ...file.catalog, cableTypes: [custom] },
    };
    const parsed = parseProject(catalog, JSON.parse(JSON.stringify(withCustom)));
    expect(parsed.ok && parsed.catalogAdded).toBe(1);
    expect(parsed.ok && parsed.catalog.cableTypes.at(-1)).toEqual(custom);
    expect(parseProject(catalog, { ...withCustom, catalog: undefined })).toMatchObject({
      ok: false,
      problem: 'unknown-reference',
    });
    expect(parseProject(catalog, { ...withCustom, catalog: { connectors: 1 } })).toMatchObject({
      ok: false,
      problem: 'invalid-data',
    });
  });

  it('rejects other files, newer versions and broken data', () => {
    const problem = (data: unknown) => {
      const r = parseProject(catalog, data);
      return r.ok ? null : r.problem;
    };
    expect(problem({ hello: 1 })).toBe('not-a-project');
    expect(problem({ ...file, version: 99 })).toBe('newer-version');
    expect(problem({ ...file, nodes: [{ kind: 'consumer', id: 'x' }] })).toBe('invalid-data');
    expect(
      problem({ ...file, branches: [{ ...file.branches[0], cableTypeId: 'unknown-cable' }] }),
    ).toBe('unknown-reference');
  });

  it('drops branches pointing to missing nodes', () => {
    const parsed = parseProject(catalog, { ...file, nodes: file.nodes.slice(0, 1) });
    expect(parsed.ok && parsed.state.branches).toEqual([]);
  });

  it('keeps routing settings and fills them in for older files', () => {
    const withWalls = {
      ...file,
      routing: {
        ...file.routing,
        walls: [
          [
            { x: 1, y: 2 },
            { x: 3, y: 4 },
          ],
        ],
        wallStroke: 6,
      },
    };
    const parsed = parseProject(catalog, JSON.parse(JSON.stringify(withWalls)));
    expect(parsed.ok && parsed.state.routing.walls).toHaveLength(1);
    expect(parsed.ok && parsed.state.routing.wallStroke).toBe(6);
    // The former sensitivity setting is dropped; the wall stroke is estimated again.
    const legacy = parseProject(catalog, {
      ...file,
      routing: { ...file.routing, wallStroke: undefined, sensitivity: 0.7 },
    });
    expect(legacy.ok && legacy.state.routing.wallStroke).toBeNull();
    expect(legacy.ok && 'sensitivity' in legacy.state.routing).toBe(false);
    const old = parseProject(catalog, { ...file, routing: undefined });
    expect(old.ok && old.state.routing.autoRoute).toBe(true);
    expect(parseProject(catalog, { ...file, routing: { walls: 'x' } })).toMatchObject({
      ok: false,
    });
  });

  it('builds a safe file name', () => {
    expect(projectFileName(state, new Date('2026-12-20T10:00:00Z'))).toBe(
      'hala-a-2026-12-20.fpp.json',
    );
    expect(projectFileName(initialPlanState, new Date('2026-12-20T10:00:00Z'))).toBe(
      'projekt-2026-12-20.fpp.json',
    );
  });
});

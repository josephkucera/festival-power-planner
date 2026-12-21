import { describe, expect, it } from 'vitest';
import { defaultCatalog as catalog, exampleConsumerTypes } from '../src/catalog';
import type { Catalog, ConnectorSpec } from '../src/domain/catalog';
import {
  catalogUsage,
  mergeCatalog,
  newCatalogId,
  parseCatalog,
  resetCatalog,
  settingInRange,
  validateCatalog,
} from '../src/domain/catalogEdit';
import { createSource } from '../src/domain/nodes';

const custom: ConnectorSpec = {
  id: 'custom-cee-400-125',
  name: 'CEE 400 V 125 A',
  family: 'CEE',
  voltage: 400,
  phases: 3,
  poles: 5,
  ratedCurrent: 125,
};

const codes = (c: Catalog) =>
  validateCatalog(c).map((p) => `${p.section}:${p.field ?? ''}:${p.code}`);

describe('catalog validation', () => {
  it('accepts the default catalog', () => {
    expect(validateCatalog(catalog)).toEqual([]);
  });

  it('reports bad connectors', () => {
    const first = catalog.connectors[0];
    if (!first) throw new Error();
    const broken: Catalog = {
      ...catalog,
      connectors: [
        ...catalog.connectors,
        { ...custom, name: ` ${first.name.toUpperCase()} ` },
        { ...custom, id: 'x', name: '', voltage: 110, ratedCurrent: 0, poles: 2.5 },
      ],
    };
    expect(codes(broken)).toEqual([
      `connectors:name:duplicate`,
      `connectors:name:duplicate`,
      'connectors:name:required',
      'connectors:voltage:no-lengths',
      'connectors:poles:integer',
      'connectors:ratedCurrent:positive',
    ]);
  });

  it('requires a 5-core cable when there are 3-phase connectors', () => {
    const only3core = { ...catalog, cableTypes: catalog.cableTypes.filter((c) => c.cores === 3) };
    expect(codes(only3core)).toEqual(['cableTypes::no-5-core-cable']);
  });

  it('checks standard lengths, breakers, settings and defaults', () => {
    const broken: Catalog = {
      ...catalog,
      standardLengths: [
        { voltage: 230, lengths: [] },
        { voltage: 400, lengths: [10, 10] },
      ],
      breakers: [
        { ratedCurrent: 16, characteristic: 'B' },
        { ratedCurrent: 16, characteristic: 'B' },
      ],
      settings: { ...catalog.settings, maxPiecesPerBranch: 2.5, surplusInfoRatio: 1 },
      defaults: { ...catalog.defaults, consumerPlugConnectorId: 'gone', consumerPowerFactor: 0 },
    };
    expect(codes(broken)).toEqual([
      'standardLengths:lengths:empty',
      'standardLengths:lengths:duplicate',
      'breakers:ratedCurrent:duplicate',
      'breakers:ratedCurrent:duplicate',
      'settings:surplusInfoRatio:range',
      'settings:maxPiecesPerBranch:range',
      'defaults:consumerPlugConnectorId:missing-reference',
      'defaults:consumerPowerFactor:range',
    ]);
  });

  it('checks furniture types; an empty list is fine', () => {
    expect(validateCatalog({ ...catalog, furnitureTypes: [] })).toEqual([]);
    const [first] = catalog.furnitureTypes;
    if (!first) throw new Error('missing furniture');
    const problems = validateCatalog({
      ...catalog,
      furnitureTypes: [first, { ...first, id: 'copy', width: 0 }, { ...first, id: 'e', name: ' ' }],
    });
    expect(problems.map((p) => [p.item, p.field, p.code])).toEqual([
      [first.id, 'name', 'duplicate'],
      ['copy', 'name', 'duplicate'],
      ['copy', 'width', 'positive'],
      ['e', 'name', 'required'],
    ]);
  });

  it('checks setting ranges', () => {
    expect(settingInRange('lengthReserve', 0)).toBe(true);
    expect(settingInRange('lengthReserve', 1.5)).toBe(false);
    expect(settingInRange('utilizationWarnRatio', 0)).toBe(false);
    expect(settingInRange('maxPiecesPerBranch', 4)).toBe(true);
  });
});

describe('catalog usage', () => {
  it('counts references from plan snapshots, library types and defaults', () => {
    const source = createSource(catalog, { id: 'S', name: 'P', position: { x: 0, y: 0 } });
    const moved = { ...source, position: { x: 5, y: 5 } };
    const usage = catalogUsage(
      catalog,
      [
        { nodes: [source], branches: [] },
        // The same object in another snapshot counts once; a changed copy counts again.
        { nodes: [source, moved], branches: [] },
      ],
      exampleConsumerTypes.slice(0, 1),
    );
    expect(usage.connectors.get('cee-400-32')).toBe(2);
    expect(usage.connectors.get(exampleConsumerTypes[0]?.plugConnectorId ?? '')).toBeGreaterThan(0);
    expect(usage.defaultConnectors.has(catalog.defaults.consumerPlugConnectorId)).toBe(true);
  });
});

describe('catalog maintenance', () => {
  it('creates readable unique ids', () => {
    expect(newCatalogId('CEE 400 V 125 A', [])).toBe('custom-cee-400-v-125-a');
    expect(newCatalogId('Kabel č. 1', ['custom-kabel-c.-1'])).toBe('custom-kabel-c.-1-2');
    expect(newCatalogId('', [])).toBe('custom-item');
  });

  it('merges only missing entries; the local catalog wins', () => {
    const existing = catalog.connectors[0];
    if (!existing) throw new Error();
    const { catalog: merged, added } = mergeCatalog(catalog, {
      connectors: [{ ...existing, ratedCurrent: 999 }, custom],
      standardLengths: [{ voltage: 400, lengths: [1] }],
    });
    expect(added).toBe(1);
    expect(merged.connectors.find((c) => c.id === existing.id)).toEqual(existing);
    expect(merged.connectors.at(-1)).toEqual(custom);
    expect(mergeCatalog(catalog, {}).catalog).toBe(catalog);
  });

  it('resets to defaults but keeps custom entries in use', () => {
    const edited: Catalog = {
      ...catalog,
      connectors: [...catalog.connectors, custom, { ...custom, id: 'unused', name: 'Nepoužitý' }],
      settings: { ...catalog.settings, lengthReserve: 0.3 },
    };
    const usage = catalogUsage(edited, [], []);
    usage.connectors.set(custom.id, 1);
    const reset = resetCatalog(edited, catalog, usage);
    expect(reset.settings.lengthReserve).toBe(0.1);
    expect(reset.connectors.map((c) => c.id)).toEqual([
      ...catalog.connectors.map((c) => c.id),
      custom.id,
    ]);
  });

  it('parses stored catalogs and rejects unusable ones', () => {
    const stored = JSON.parse(
      JSON.stringify({ ...catalog, connectors: [...catalog.connectors, custom] }),
    );
    expect(parseCatalog(stored, catalog)?.connectors.at(-1)).toEqual(custom);
    // Settings added in a later version are filled from the fallback.
    const oldSettings: Partial<Catalog['settings']> = { ...catalog.settings };
    delete oldSettings.conductivity;
    expect(parseCatalog({ ...stored, settings: oldSettings }, catalog)?.settings.conductivity).toBe(
      56,
    );
    expect(parseCatalog({ ...stored, cableTypes: [] }, catalog)).toBeNull();
    // Catalogs stored before furniture existed get the default furniture types.
    const noFurniture: Record<string, unknown> = { ...stored };
    delete noFurniture.furnitureTypes;
    expect(parseCatalog(noFurniture, catalog)?.furnitureTypes).toEqual(catalog.furnitureTypes);
    expect(parseCatalog({ ...stored, furnitureTypes: [{ id: 'x' }] }, catalog)).toBeNull();
    expect(parseCatalog('nonsense', catalog)).toBeNull();
  });
});

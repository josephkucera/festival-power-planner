import { describe, expect, it } from 'vitest';
import { defaultCatalog as catalog } from '../src/catalog';
import { findConnector } from '../src/domain/catalog';
import type { DistributorOutput } from '../src/domain/model';
import {
  createDistributor,
  createOutput,
  createSource,
  defaultBreakerFor,
  duplicateName,
  duplicateNode,
  nextNodeName,
  nextOutputPhase,
  withOutputSocket,
  withSourceConnector,
} from '../src/domain/nodes';

const params = { id: 'n1', position: { x: 10, y: 20 }, name: 'Test' };
const connector = (id: string) => findConnector(catalog, id);
let counter = 0;
const newId = () => `id${++counter}`;

describe('sources', () => {
  it('take voltage, phases and current from the default connector', () => {
    expect(createSource(catalog, params)).toEqual({
      kind: 'source',
      ...params,
      connectorId: 'cee-400-32',
      voltage: 400,
      phases: 3,
      maxCurrent: 32,
    });
  });

  it('follow a changed connector', () => {
    const source = withSourceConnector(createSource(catalog, params), connector('schuko-230-16'));
    expect(source).toMatchObject({ voltage: 230, phases: 1, maxCurrent: 16 });
  });
});

describe('distributor outputs', () => {
  it('picks a breaker matching the socket with preferred characteristic', () => {
    expect(defaultBreakerFor(catalog, connector('schuko-230-16'))).toEqual({
      ratedCurrent: 16,
      characteristic: 'B',
    });
    expect(defaultBreakerFor(catalog, connector('cee-400-16'))).toEqual({
      ratedCurrent: 16,
      characteristic: 'C',
    });
  });

  it('falls back to the largest smaller breaker', () => {
    const custom = { ...catalog, breakers: [{ ratedCurrent: 10, characteristic: 'B' as const }] };
    expect(defaultBreakerFor(custom, connector('cee-400-32')).ratedCurrent).toBe(10);
  });

  it('spreads 1-phase outputs over phases, 3-phase outputs use all', () => {
    const outputs: DistributorOutput[] = [];
    for (const socket of ['schuko-230-16', 'cee-400-16', 'schuko-230-16', 'schuko-230-16']) {
      outputs.push(createOutput(catalog, newId(), socket, outputs));
    }
    expect(outputs.map((o) => o.phase)).toEqual(['L1', 'L123', 'L2', 'L3']);
    expect(nextOutputPhase(connector('schuko-230-16'), outputs)).toBe('L1');
  });

  it('re-derives phase and breaker when the socket changes phase count', () => {
    const output = createOutput(catalog, 'o1', 'schuko-230-16', []);
    const changed = withOutputSocket(catalog, output, 'cee-400-32', [output]);
    expect(changed).toMatchObject({ phase: 'L123', breakerCurrent: 32 });
    const back = withOutputSocket(catalog, changed, 'schuko-230-16', []);
    expect(back).toMatchObject({ phase: 'L1', breakerCurrent: 16 });
  });

  it('creates a distributor with default outputs', () => {
    const d = createDistributor(catalog, params, newId);
    expect(d.inputConnectorId).toBe('cee-400-32');
    expect(d.outputs.map((o) => [o.socketConnectorId, o.phase])).toEqual([
      ['cee-400-16', 'L123'],
      ['schuko-230-16', 'L1'],
      ['schuko-230-16', 'L2'],
      ['schuko-230-16', 'L3'],
    ]);
  });
});

describe('nextNodeName', () => {
  it('numbers names after the highest existing one', () => {
    const c = createSource(catalog, params);
    expect(nextNodeName('Spotřebič', [])).toBe('Spotřebič 1');
    expect(
      nextNodeName('Spotřebič', [
        { ...c, name: 'Spotřebič 1' },
        { ...c, name: 'Spotřebič 4' },
        { ...c, name: 'Kávovar' },
      ]),
    ).toBe('Spotřebič 5');
  });
});

describe('duplicating', () => {
  const named = (name: string) => ({ ...createSource(catalog, params), id: name, name });

  it('names the copy with the next free number', () => {
    const nodes = [named('Kávovar 1'), named('Kávovar 2'), named('Bar')];
    expect(duplicateName('Kávovar 1', nodes)).toBe('Kávovar 3');
    expect(duplicateName('Bar', nodes)).toBe('Bar 2');
    expect(duplicateName('Nový', nodes)).toBe('Nový 1');
  });

  it('copies a distributor with fresh output ids', () => {
    const board = createDistributor(catalog, params, newId);
    const copy = duplicateNode(board, { id: 'n2', name: 'Kopie', position: { x: 0, y: 0 } }, newId);
    expect(copy).toMatchObject({ id: 'n2', name: 'Kopie', position: { x: 0, y: 0 } });
    if (copy.kind !== 'distributor') throw new Error();
    expect(copy.outputs.map((o) => o.socketConnectorId)).toEqual(
      board.outputs.map((o) => o.socketConnectorId),
    );
    expect(copy.outputs.some((o) => board.outputs.some((b) => b.id === o.id))).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { defaultCatalog as catalog } from '../src/catalog';
import { findConnector } from '../src/domain/catalog';
import type { DistributorOutput } from '../src/domain/model';
import {
  consumerCurrent,
  createConsumer,
  createDistributor,
  createOutput,
  createSource,
  defaultBreakerFor,
  nextNodeName,
  nextOutputPhase,
  withConsumerPlug,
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
      connectorId: 'cee-400-63',
      voltage: 400,
      phases: 3,
      maxCurrent: 63,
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

describe('consumers', () => {
  it('use defaults and follow the plug phase count', () => {
    const c = createConsumer(catalog, params);
    expect(c).toMatchObject({ power: 2000, powerFactor: 1, phases: 1 });
    expect(withConsumerPlug(c, connector('cee-400-16')).phases).toBe(3);
  });

  it('compute current at the plug voltage', () => {
    const c = { ...createConsumer(catalog, params), power: 2300 };
    expect(consumerCurrent(catalog, c)).toBeCloseTo(10);
    const c3 = withConsumerPlug({ ...c, power: 11000 }, connector('cee-400-16'));
    expect(consumerCurrent(catalog, c3)).toBeCloseTo(15.88, 2);
  });
});

describe('nextNodeName', () => {
  it('numbers names after the highest existing one', () => {
    const c = createConsumer(catalog, params);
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

import type { Catalog } from '../domain/catalog';
import { findConnector } from '../domain/catalog';
import type { PhaseLoads } from '../domain/current';
import { feedLabel, socketsLabel, type Inventory } from '../domain/inventory';
import { ConsumerIcon } from './ConsumerIcon';
import { formatNumber } from './format';

const a = (v: number) => `${formatNumber(v, 1)} A`;
const phases = (l: PhaseLoads) => `${a(l.L1)} / ${a(l.L2)} / ${a(l.L3)}`;

export function SourcesTable({ catalog, inventory }: { catalog: Catalog; inventory: Inventory }) {
  if (inventory.sources.length === 0) return <p className="muted">Zatím žádné přípojky.</p>;
  return (
    <table className="bom">
      <thead>
        <tr>
          <th>Přípojka</th>
          <th>Konektor</th>
          <th className="num">Max. proud</th>
          <th className="num">L1 / L2 / L3</th>
          <th className="num">Využití</th>
          <th>Napájí</th>
        </tr>
      </thead>
      <tbody>
        {inventory.sources.map((r) => (
          <tr key={r.node.id}>
            <td>{r.node.name}</td>
            <td>{findConnector(catalog, r.node.connectorId).name}</td>
            <td className="num">{a(r.node.maxCurrent)}</td>
            <td className="num">{phases(r.loads)}</td>
            <td className={`num${r.utilization > 1 ? ' error' : ''}`}>
              {formatNumber(r.utilization * 100, 0)} %
            </td>
            <td>{r.feeds ?? '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function DistributorsTable({
  catalog,
  inventory,
}: {
  catalog: Catalog;
  inventory: Inventory;
}) {
  if (inventory.distributors.length === 0)
    return <p className="muted">Zatím žádné rozvaděče ani lišty.</p>;
  return (
    <table className="bom">
      <thead>
        <tr>
          <th>Rozvaděč</th>
          <th>Vstup</th>
          <th>Výstupy</th>
          <th className="num">Obsazeno</th>
          <th className="num">L1 / L2 / L3</th>
          <th>Napájeno z</th>
        </tr>
      </thead>
      <tbody>
        {inventory.distributors.map((r) => (
          <tr key={r.node.id}>
            <td>
              {r.node.name}
              {r.node.strip && <span className="muted"> (lišta)</span>}
            </td>
            <td>{findConnector(catalog, r.node.inputConnectorId).name}</td>
            <td>{socketsLabel(catalog, r)}</td>
            <td className="num">
              {r.usedOutputs}/{r.node.outputs.length}
            </td>
            <td className="num">{phases(r.loads)}</td>
            <td>{feedLabel(r.feed) || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ConsumersTable({ catalog, inventory }: { catalog: Catalog; inventory: Inventory }) {
  if (inventory.consumers.length === 0) return <p className="muted">Zatím žádné spotřebiče.</p>;
  const totalPower = inventory.consumerTypes.reduce((sum, s) => sum + s.power, 0);
  return (
    <>
      <table className="bom">
        <thead>
          <tr>
            <th>Typ</th>
            <th className="num">Počet</th>
            <th className="num">Příkon celkem</th>
          </tr>
        </thead>
        <tbody>
          {inventory.consumerTypes.map((s) => (
            <tr key={s.typeId}>
              <td>
                <ConsumerIcon icon={s.icon} /> {s.name}
              </td>
              <td className="num">{s.count} ks</td>
              <td className="num">{formatNumber(s.power / 1000, 2)} kW</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th>Celkem</th>
            <th className="num">{inventory.consumers.length} ks</th>
            <th className="num">{formatNumber(totalPower / 1000, 2)} kW</th>
          </tr>
        </tfoot>
      </table>
      <table className="bom">
        <thead>
          <tr>
            <th>Spotřebič</th>
            <th>Zástrčka</th>
            <th className="num">Příkon</th>
            <th className="num">Proud</th>
            <th>Napájeno z</th>
          </tr>
        </thead>
        <tbody>
          {inventory.consumers.map((r) => (
            <tr key={r.node.id}>
              <td>
                <ConsumerIcon icon={r.node.icon} /> {r.node.name}
              </td>
              <td>{findConnector(catalog, r.node.plugConnectorId).name}</td>
              <td className="num">{formatNumber(r.node.power)} W</td>
              <td className="num">
                {a(r.current)}
                {r.phases === 3 ? ' na fázi' : ''}
              </td>
              <td>{feedLabel(r.feed) || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** Power strips without a feed cable (fed ones are PES lines of the cable list). */
export function StripsSummary({ catalog, inventory }: { catalog: Catalog; inventory: Inventory }) {
  if (inventory.strips.length === 0) return null;
  return (
    <p>
      Lišty bez přívodního kabelu:{' '}
      {inventory.strips
        .map(
          (g) => `${g.count}× ${findConnector(catalog, g.connectorId).name}, ${g.sockets} zásuvek`,
        )
        .join('; ')}
    </p>
  );
}

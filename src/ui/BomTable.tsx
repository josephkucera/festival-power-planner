import type { Bom } from '../domain/bom';
import type { Catalog } from '../domain/catalog';
import { findCableType, findConnector } from '../domain/catalog';
import { formatNumber } from './format';

/** Cable list table with totals per cable type (used in the dialog and the print report). */
export function BomTable({ catalog, bom }: { catalog: Catalog; bom: Bom }) {
  if (bom.lines.length === 0) {
    return <p className="muted">Zatím žádné kabely.</p>;
  }
  return (
    <>
      <table className="bom">
        <thead>
          <tr>
            <th>Kabel</th>
            <th>Zástrčka → zásuvka</th>
            <th className="num">Délka</th>
            <th className="num">Počet</th>
            <th className="num">Celkem</th>
          </tr>
        </thead>
        <tbody>
          {bom.lines.map((l) => {
            const plug = findConnector(catalog, l.plugConnectorId);
            const socket = findConnector(catalog, l.socketConnectorId);
            return (
              <tr
                key={`${l.cableTypeId}|${l.plugConnectorId}|${l.socketConnectorId}|${l.length}|${l.stripSockets ?? ''}`}
              >
                <td>
                  {l.stripSockets !== null && (
                    <strong title="Prodlužovací kabel se zásuvkovou lištou na konci">PES </strong>
                  )}
                  {findCableType(catalog, l.cableTypeId).name}
                </td>
                <td>
                  {plug.name}
                  {l.stripSockets !== null ? (
                    <strong>
                      {' '}
                      → lišta {l.stripSockets}× {socket.name}
                    </strong>
                  ) : (
                    plug.id !== socket.id && <strong> → {socket.name}</strong>
                  )}
                </td>
                <td className="num">{formatNumber(l.length)} m</td>
                <td className="num">{l.count} ks</td>
                <td className="num">{formatNumber(l.length * l.count)} m</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="small">
        Celkem {bom.pieceCount} ks:{' '}
        {[...bom.metersByCableType.entries()]
          .map(([id, m]) => `${findCableType(catalog, id).name} ${formatNumber(m)} m`)
          .join(', ')}
      </p>
    </>
  );
}

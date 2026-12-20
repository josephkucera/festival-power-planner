import { branchCables } from './branches';
import type { Catalog } from './catalog';
import { findCableType, findConnector } from './catalog';
import type { Branch, Id, PlanNode, Scale } from './model';

/** One line of the cable list: identical pieces grouped together. */
export interface BomLine {
  cableTypeId: Id;
  /** Plug end of the piece. */
  plugConnectorId: Id;
  /** Socket end of the piece. */
  socketConnectorId: Id;
  /** Piece length in m. */
  length: number;
  count: number;
}

export interface Bom {
  lines: BomLine[];
  /** Total metres per cable type. */
  metersByCableType: Map<Id, number>;
  pieceCount: number;
  /** Branches whose cables could not be determined (no scale or too long). */
  unresolvedBranchIds: Id[];
}

/**
 * Pieces of a branch with their connectors: every piece is an extension with the supply socket's
 * connector; the last piece ends with the connector the load needs, so a connector change shows
 * up as a special (adapter) cable in the list.
 */
function branchPieces(branch: Branch, pieces: number[]) {
  return pieces.map((length, i) => ({
    length,
    plugConnectorId: branch.fromConnectorId,
    socketConnectorId: i === pieces.length - 1 ? branch.toConnectorId : branch.fromConnectorId,
  }));
}

export function buildBom(
  catalog: Catalog,
  nodes: readonly PlanNode[],
  branches: readonly Branch[],
  scale: Scale | null,
): Bom {
  const grouped = new Map<string, BomLine>();
  const metersByCableType = new Map<Id, number>();
  const unresolvedBranchIds: Id[] = [];
  let pieceCount = 0;

  for (const branch of branches) {
    const cables = branchCables(catalog, branch, nodes, scale);
    // Manual pieces work even without a scale.
    const pieces =
      cables?.selection.ok === true ? cables.selection.pieces : (branch.override?.pieces ?? null);
    if (!pieces) {
      unresolvedBranchIds.push(branch.id);
      continue;
    }
    for (const piece of branchPieces(branch, pieces)) {
      const key = [
        branch.cableTypeId,
        piece.plugConnectorId,
        piece.socketConnectorId,
        piece.length,
      ].join('|');
      const line = grouped.get(key);
      if (line) line.count += 1;
      else grouped.set(key, { cableTypeId: branch.cableTypeId, ...piece, count: 1 });
      metersByCableType.set(
        branch.cableTypeId,
        (metersByCableType.get(branch.cableTypeId) ?? 0) + piece.length,
      );
      pieceCount += 1;
    }
  }

  const name = (id: Id) => findCableType(catalog, id).name;
  const lines = [...grouped.values()].sort(
    (a, b) =>
      name(a.cableTypeId).localeCompare(name(b.cableTypeId), 'cs') ||
      a.plugConnectorId.localeCompare(b.plugConnectorId) ||
      a.socketConnectorId.localeCompare(b.socketConnectorId) ||
      a.length - b.length,
  );
  return { lines, metersByCableType, pieceCount, unresolvedBranchIds };
}

const csvNumber = (n: number) => String(n).replace('.', ',');

function csvCell(value: string): string {
  return /[;"\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * CSV for Czech spreadsheet apps: semicolon separator, decimal comma, UTF-8 BOM, CRLF lines.
 */
export function bomToCsv(catalog: Catalog, bom: Bom): string {
  const rows: string[][] = [
    ['Kabel', 'Průřez (mm²)', 'Zástrčka', 'Zásuvka', 'Délka (m)', 'Počet (ks)', 'Celkem (m)'],
  ];
  for (const line of bom.lines) {
    const cable = findCableType(catalog, line.cableTypeId);
    rows.push([
      cable.name,
      csvNumber(cable.crossSection),
      findConnector(catalog, line.plugConnectorId).name,
      findConnector(catalog, line.socketConnectorId).name,
      csvNumber(line.length),
      String(line.count),
      csvNumber(line.length * line.count),
    ]);
  }
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

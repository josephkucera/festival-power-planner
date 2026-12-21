import { branchCables, isDirectPlug } from './branches';
import type { Catalog } from './catalog';
import { findCableType, findConnector } from './catalog';
import { csvNumber, toCsv } from './csv';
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
  /**
   * Sockets of the power strip at the end of the piece: the cable and the strip form one item
   * (PES, an extension cable with a socket block). Null for a plain cable.
   */
  stripSockets: number | null;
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
function branchPieces(branch: Branch, pieces: number[], stripSockets: number | null) {
  return pieces.map((length, i) => {
    const last = i === pieces.length - 1;
    return {
      length,
      plugConnectorId: branch.fromConnectorId,
      socketConnectorId: last ? branch.toConnectorId : branch.fromConnectorId,
      stripSockets: last ? stripSockets : null,
    };
  });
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
    if (isDirectPlug(branch, nodes)) continue;
    const cables = branchCables(catalog, branch, nodes, scale);
    // Manual pieces work even without a scale.
    const pieces =
      cables?.selection.ok === true ? cables.selection.pieces : (branch.override?.pieces ?? null);
    if (!pieces) {
      unresolvedBranchIds.push(branch.id);
      continue;
    }
    // A cable feeding a power strip ends in it: its last piece is a PES.
    const end = nodes.find((n) => n.id === branch.to.nodeId);
    const stripSockets = end?.kind === 'distributor' && end.strip ? end.outputs.length : null;
    for (const piece of branchPieces(branch, pieces, stripSockets)) {
      const key = [
        branch.cableTypeId,
        piece.plugConnectorId,
        piece.socketConnectorId,
        piece.length,
        piece.stripSockets ?? '',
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
      (a.stripSockets ?? 0) - (b.stripSockets ?? 0) ||
      a.length - b.length,
  );
  return { lines, metersByCableType, pieceCount, unresolvedBranchIds };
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
      line.stripSockets === null ? cable.name : `PES ${cable.name}`,
      csvNumber(cable.crossSection),
      findConnector(catalog, line.plugConnectorId).name,
      line.stripSockets === null
        ? findConnector(catalog, line.socketConnectorId).name
        : `lišta ${line.stripSockets}× ${findConnector(catalog, line.socketConnectorId).name}`,
      csvNumber(line.length),
      String(line.count),
      csvNumber(line.length * line.count),
    ]);
  }
  return toCsv(rows);
}

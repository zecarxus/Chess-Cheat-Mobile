import { Chess } from 'chess.js';
import type { EngineLine } from '../types/chess.ts';

export interface ParsedUciInfo {
  depth: number;
  multipv: number;
  scoreCp: number;
  mateIn: number | null;
  nodes: number;
  nps: number;
  timeMs: number;
  pvUci: string[];
  isBound: boolean;
}

export function parseUciInfoLine(line: string, sideToMove: 'w' | 'b'): ParsedUciInfo | null {
  if (!line.startsWith('info ')) return null;
  const pvIdx = line.indexOf(' pv ');
  if (pvIdx === -1) return null;

  const header = line.slice(5, pvIdx);
  const pvRaw = line.slice(pvIdx + 4).trim();
  const pvUci = pvRaw ? pvRaw.split(/\s+/).filter(Boolean) : [];
  if (pvUci.length === 0) return null;

  const tokens = header.trim().split(/\s+/);
  let depth = 0;
  let multipv = 1;
  let nodes = 0;
  let nps = 0;
  let timeMs = 0;
  let rawCp = 0;
  let rawMate: number | null = null;
  let isBound = false;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === 'depth' && i + 1 < tokens.length) {
      depth = Number(tokens[++i]) || 0;
    } else if (tok === 'multipv' && i + 1 < tokens.length) {
      multipv = Number(tokens[++i]) || 1;
    } else if (tok === 'nodes' && i + 1 < tokens.length) {
      nodes = Number(tokens[++i]) || 0;
    } else if (tok === 'nps' && i + 1 < tokens.length) {
      nps = Number(tokens[++i]) || 0;
    } else if (tok === 'time' && i + 1 < tokens.length) {
      timeMs = Number(tokens[++i]) || 0;
    } else if (tok === 'score' && i + 2 < tokens.length) {
      const kind = tokens[++i];
      const val = Number(tokens[++i]) || 0;
      if (kind === 'cp') {
        rawCp = val;
      } else if (kind === 'mate') {
        rawMate = val;
      }
      if (
        i + 1 < tokens.length &&
        (tokens[i + 1] === 'lowerbound' || tokens[i + 1] === 'upperbound')
      ) {
        isBound = true;
        i += 1;
      }
    }
  }

  if (depth <= 0) return null;

  // UCI reports scores from the side-to-move's perspective; convert to White perspective.
  const sideSign = sideToMove === 'b' ? -1 : 1;
  const mateIn = rawMate !== null ? rawMate * sideSign : null;
  const scoreCp =
    mateIn !== null
      ? mateIn > 0
        ? 30000 - Math.min(200, Math.abs(mateIn))
        : -30000 + Math.min(200, Math.abs(mateIn))
      : rawCp * sideSign;

  return {
    depth,
    multipv,
    scoreCp,
    mateIn,
    nodes,
    nps,
    timeMs,
    pvUci,
    isBound,
  };
}

export function buildEngineLinesFromPvMap(
  fen: string,
  pvMap: Map<number, ParsedUciInfo>,
  multiPv: number
): EngineLine[] {
  const ranks = Array.from(pvMap.keys())
    .filter((k) => k >= 1 && k <= multiPv)
    .sort((a, b) => a - b);

  const lines: EngineLine[] = [];

  for (const rank of ranks) {
    const info = pvMap.get(rank);
    if (!info || info.pvUci.length === 0) continue;

    let chess: Chess;
    try {
      chess = new Chess(fen);
    } catch {
      break;
    }

    const pvSan: string[] = [];
    for (const uci of info.pvUci.slice(0, 8)) {
      if (uci.length < 4) break;
      try {
        const mv = chess.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci[4] || undefined,
        });
        if (!mv) break;
        pvSan.push(mv.san);
      } catch {
        break;
      }
    }

    if (pvSan.length === 0) continue;
    const firstUci = info.pvUci[0];
    lines.push({
      rank,
      uci: firstUci,
      san: pvSan[0],
      from: firstUci.slice(0, 2),
      to: firstUci.slice(2, 4),
      promotion: firstUci[4] || undefined,
      scoreCp: info.scoreCp,
      mateIn: info.mateIn,
      pvSan,
      pvUci: info.pvUci.slice(0, pvSan.length),
    });
  }

  return lines;
}

import { Chess, type Square, validateFen } from 'chess.js';
import type { BoardOrientation, EngineLine, PieceColor } from '../types/chess';

export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface PresetPosition {
  id: string;
  title: string;
  subtitle: string;
  fen: string;
  orientation: BoardOrientation;
}

export const PRESET_POSITIONS: PresetPosition[] = [
  {
    id: 'starting',
    title: 'Starting Board',
    subtitle: 'Standard opening position',
    fen: INITIAL_FEN,
    orientation: 'white',
  },
  {
    id: 'lucena-tactic',
    title: 'Back-Rank Fork',
    subtitle: 'White to play and win material',
    fen: '3r2k1/5ppp/p7/1p1Q4/4P3/8/PP3PPP/4R1K1 w - - 0 1',
    orientation: 'white',
  },
  {
    id: 'fried-liver',
    title: 'Fried Liver Attack',
    subtitle: 'Sharp tactical sacrifice on f7',
    fen: 'r1bqkb1r/ppp2ppp/2n5/3np1N1/2B5/8/PPPP1PPP/RNBQK2R w KQkq - 0 6',
    orientation: 'white',
  },
  {
    id: 'queen-sac',
    title: 'Smothered Mate Pattern',
    subtitle: 'Classic tactical motif',
    fen: 'r1b2rk1/pppp1ppp/8/4N3/1bB1n2q/8/PPPP1PPP/RNBQR1K1 b - - 0 1',
    orientation: 'black',
  },
];

export function formatEvalLabel(line?: EngineLine): string {
  if (!line) return '0.0';
  if (line.mateIn !== null) {
    return line.mateIn > 0 ? `M${line.mateIn}` : `-M${Math.abs(line.mateIn)}`;
  }
  const pawns = line.scoreCp / 100;
  const sign = pawns > 0 ? '+' : '';
  return `${sign}${pawns.toFixed(1)}`;
}

export function evalToWhitePercent(line?: EngineLine): number {
  if (!line) return 50;
  if (line.mateIn !== null) {
    return line.mateIn > 0 ? 96 : 4;
  }
  // Smooth sigmoid mapping centipawns [-800..800] -> [5..95]%
  const clamped = Math.max(-1000, Math.min(1000, line.scoreCp));
  const pct = 50 + 45 * Math.tanh(clamped / 400);
  return Math.max(4, Math.min(96, pct));
}

export function getSquareCoords(
  sq: string,
  orientation: BoardOrientation
): { x: number; y: number } {
  const file = sq.charCodeAt(0) - 97; // 0..7 (a..h)
  const rank = Number(sq[1]) - 1; // 0..7 (1..8)
  if (orientation === 'white') {
    return { x: file * 12.5 + 6.25, y: (7 - rank) * 12.5 + 6.25 };
  }
  return { x: (7 - file) * 12.5 + 6.25, y: rank * 12.5 + 6.25 };
}

export function fenToBoardMatrix(fen: string): (string | null)[][] {
  const placement = fen.split(' ')[0] || '8/8/8/8/8/8/8/8';
  const rows = placement.split('/');
  const grid: (string | null)[][] = [];
  for (let r = 0; r < 8; r++) {
    const row: (string | null)[] = [];
    const str = rows[r] || '8';
    for (const ch of str) {
      if (ch >= '1' && ch <= '8') {
        const count = Number(ch);
        for (let i = 0; i < count; i++) row.push(null);
      } else {
        row.push(ch);
      }
    }
    while (row.length < 8) row.push(null);
    grid.push(row.slice(0, 8));
  }
  return grid;
}

export function boardMatrixToFen(
  grid: (string | null)[][],
  sideToMove: PieceColor,
  castling = '-',
  ep = '-'
): string {
  const placement = grid
    .map((row) => {
      let out = '';
      let empty = 0;
      for (const cell of row) {
        if (!cell) {
          empty += 1;
        } else {
          if (empty > 0) {
            out += String(empty);
            empty = 0;
          }
          out += cell;
        }
      }
      if (empty > 0) out += String(empty);
      return out;
    })
    .join('/');
  return `${placement} ${sideToMove} ${castling} ${ep} 0 1`;
}

export function toggleFenTurn(fen: string, newTurn: PieceColor): string {
  const parts = fen.split(' ');
  parts[1] = newTurn;
  parts[3] = '-'; // clear ep on manual turn switch
  const nextFen = parts.join(' ');
  const check = validateFen(nextFen);
  return check.ok ? nextFen : nextFen;
}

export function getLegalTargets(fen: string, from: Square): Square[] {
  try {
    const chess = new Chess(fen);
    return chess.moves({ square: from, verbose: true }).map((m) => m.to);
  } catch {
    return [];
  }
}

export function tryPlayMove(
  fen: string,
  from: string,
  to: string,
  promotion?: string
): { fen: string; san: string } | null {
  try {
    const chess = new Chess(fen);
    const move = chess.move({ from, to, promotion: promotion ?? 'q' });
    if (!move) return null;
    return { fen: chess.fen(), san: move.san };
  } catch {
    return null;
  }
}

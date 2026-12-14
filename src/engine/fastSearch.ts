import { Chess, type Move } from 'chess.js';
import type { EngineLine } from '../types/chess.ts';

const WP = 1, WN = 2, WB = 3, WR = 4, WQ = 5, WK = 6;
const BR = -4;

const MATE_SCORE = 30000;
const INF = 50000;

const MG_VAL = [0, 82, 337, 365, 477, 1025, 20000];
const EG_VAL = [0, 94, 281, 297, 512, 936, 20000];
const PHASE_WEIGHT = [0, 0, 1, 1, 2, 4, 0];

const PAWN_MG = [
  0,   0,   0,   0,   0,   0,  0,   0,
  98, 134,  61,  95,  68, 126, 34, -11,
  -6,   7,  26,  31,  65,  56, 25, -20,
  -14,  13,   6,  21,  23,  12, 17, -23,
  -27,  -2,  -5,  12,  17,   6, 10, -25,
  -26,  -4,  -4, -10,   3,   3, 33, -12,
  -35,  -1, -20, -23, -15,  24, 38, -22,
  0,   0,   0,   0,   0,   0,  0,   0,
];
const PAWN_EG = [
  0,   0,   0,   0,   0,   0,  0,   0,
  178, 173, 158, 134, 147, 132, 165, 187,
  94, 100,  85,  67,  56,  53,  82,  84,
  32,  24,  13,   5,  -2,   4,  17,  17,
  13,   9,  -3,  -7,  -7,  -8,   3,  -1,
  4,   7,  -6,   1,   0,  -5,  -1,  -8,
  13,   8,   8,  10,  13,   0,   2,  -7,
  0,   0,   0,   0,   0,   0,  0,   0,
];
const KNIGHT_MG = [
  -167, -89, -34, -49,  61, -97, -15, -107,
  -73, -41,  72,  36,  23,  62,   7,  -17,
  -47,  60,  37,  65,  84, 129,  73,   44,
  -9,  17,  19,  53,  37,  69,  18,   22,
  -13,   4,  16,  13,  28,  19,  21,   -8,
  -23,  -9,  12,  10,  19,  17,  25,  -16,
  -29, -53, -12,  -3,  -1,  18, -14,  -19,
  -105, -21, -58, -33, -17, -28, -19,  -23,
];
const KNIGHT_EG = [
  -58, -38, -13, -28, -31, -27, -63, -99,
  -25,  -8, -25,  -2,  -9, -25, -24, -52,
  -24, -20,  10,   9,  -1,  -9, -19, -41,
  -17,   3,  22,  22,  22,  11,   8, -18,
  -18,  -6,  16,  25,  16,  17,   4, -18,
  -23,  -3,  -1,  15,  10,  -3, -20, -22,
  -42, -20, -10,  -5,  -2, -20, -23, -44,
  -29, -51, -23, -15, -22, -18, -50, -64,
];
const BISHOP_MG = [
  -29,   4, -82, -37, -25, -42,   7,  -8,
  -26,  16, -18, -13,  30,  59,  18, -47,
  -16,  37,  43,  40,  35,  50,  37,  -2,
  -4,   5,  19,  50,  37,  37,   7,  -2,
  -6,  13,  13,  26,  34,  12,  10,   4,
  0,  15,  15,  15,  14,  27,  18,  10,
  4,  15,  16,   0,   7,  21,  33,   1,
  -33,  -3, -14, -21, -13, -12, -39, -21,
];
const BISHOP_EG = [
  -14, -21, -11,  -8, -7,  -9, -17, -24,
  -8,  -4,   7, -12, -3, -13,  -4, -14,
  2,  -8,   0,  -1, -2,   6,   0,   4,
  -3,   9,  12,   9, 14,  10,   3,   2,
  -6,   3,  13,  19,  7,  10,  -3,  -9,
  -12,  -3,   8,  10, 13,   3,  -7, -15,
  -14, -18,  -7,  -1,  4,  -9, -15, -27,
  -23,  -9, -23,  -5, -9, -16,  -5, -17,
];
const ROOK_MG = [
  32,  42,  32,  51, 63,  9,  31,  43,
  27,  32,  58,  62, 80, 67,  26,  44,
  -5,  19,  26,  36, 17, 45,  61,  16,
  -24, -11,   7,  26, 24, 35,  -8, -20,
  -36, -26, -12,  -1,  9, -7,   6, -23,
  -45, -25, -16, -17,  3,  0,  -5, -33,
  -44, -16, -20,  -9, -1, 11,  -6, -71,
  -19, -13,   1,  17, 16,  7, -37, -26,
];
const ROOK_EG = [
  13, 10, 18, 15, 12,  12,   8,   5,
  11, 13, 13, 11, -3,   3,   8,   3,
  7,  7,  7,  5,  4,  -3,  -5,  -3,
  4,  3, 13,  1,  2,   1,  -1,   2,
  3,  5,  8,  4, -5,  -6,  -8, -11,
  -4,  0, -5, -1, -7, -12,  -8, -16,
  -6, -6,  0,  2, -9,  -9, -11,  -3,
  -9,  2,  3, -1, -5, -13,   4, -20,
];
const QUEEN_MG = [
  -28,   0,  29,  12,  59,  44,  43,  45,
  -24, -39,  -5,   1, -16,  57,  28,  54,
  -13, -17,   7,   8,  29,  56,  47,  57,
  -27, -27, -16, -16,  -1,  17,  -2,   1,
  -9, -26,  -9, -10,  -2,  -4,   3,  -3,
  -14,   2, -11,  -2,  -5,   2,  14,   5,
  -35,  -8,  11,   2,   8,  15,  -3,   1,
  -1, -18,  -9,  10, -15, -25, -31, -50,
];
const QUEEN_EG = [
  -9,  22,  22,  27,  27,  19,  10,  20,
  -17,  20,  32,  41,  58,  25,  30,   0,
  -20,   6,   9,  49,  47,  35,  19,   9,
  3,  22,  24,  45,  57,  40,  57,  36,
  -18,  28,  19,  47,  31,  34,  39,  23,
  -16, -27,  15,   6,   9,  17,  10,   5,
  -22, -23, -30, -16, -16, -23, -36, -32,
  -33, -28, -22, -43,  -5, -32, -20, -41,
];
const KING_MG = [
  -65,  23,  16, -15, -56, -34,   2,  13,
  29,  -1, -20,  -7,  -8,  -4, -38, -29,
  -9,  24,   2, -16, -20,   6,  22, -22,
  -17, -20, -12, -27, -30, -25, -14, -36,
  -49,  -1, -27, -39, -46, -44, -33, -51,
  -14, -14, -22, -46, -44, -30, -15, -27,
  1,   7,  -8, -64, -43, -16,   9,   8,
  -15,  36,  12, -54,   8, -28,  24,  14,
];
const KING_EG = [
  -74, -35, -18, -18, -11,  15,   4, -17,
  -12,  17,  14,  17,  17,  38,  23,  11,
  10,  17,  23,  15,  20,  45,  44,  13,
  -8,  22,  24,  27,  26,  33,  26,   3,
  -18,  -4,  21,  24,  27,  23,   9, -11,
  -19,  -3,  11,  21,  23,  16,   7,  -9,
  -27, -11,   4,  13,  14,   4,  -5, -17,
  -53, -33, -21, -11, -28, -14, -24, -43,
];

const MG_PST = [null, PAWN_MG, KNIGHT_MG, BISHOP_MG, ROOK_MG, QUEEN_MG, KING_MG];
const EG_PST = [null, PAWN_EG, KNIGHT_EG, BISHOP_EG, ROOK_EG, QUEEN_EG, KING_EG];

interface FastState {
  board: Int8Array;
  turn: number;
  castling: number;
  ep: number;
}

interface FastMove {
  from: number;
  to: number;
  promo: number;
  captured: number;
  score: number;
  isEp?: boolean;
  isCastle?: boolean;
}

const KNIGHT_DELTAS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1],
];
const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const KING_DIRS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1],           [0, 1],
  [1, -1],  [1, 0],  [1, 1],
];

function sqToAlg(sq: number): string {
  const r = 8 - (sq >> 3);
  const f = sq & 7;
  return String.fromCharCode(97 + f) + String(r);
}

function algToSq(alg: string): number {
  const f = alg.charCodeAt(0) - 97;
  const r = 8 - Number(alg[1]);
  return (r << 3) | f;
}

function fenToFastState(fen: string): FastState {
  const parts = fen.split(' ');
  const board = new Int8Array(64);
  const rows = parts[0].split('/');
  const map: Record<string, number> = {
    P: 1, N: 2, B: 3, R: 4, Q: 5, K: 6,
    p: -1, n: -2, b: -3, r: -4, q: -5, k: -6,
  };
  for (let r = 0; r < 8; r++) {
    let c = 0;
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '8') {
        c += Number(ch);
      } else {
        board[(r << 3) | c] = map[ch] ?? 0;
        c += 1;
      }
    }
  }
  const turn = parts[1] === 'b' ? -1 : 1;
  let castling = 0;
  const cStr = parts[2] || '-';
  if (cStr.includes('K')) castling |= 1;
  if (cStr.includes('Q')) castling |= 2;
  if (cStr.includes('k')) castling |= 4;
  if (cStr.includes('q')) castling |= 8;
  const ep = parts[3] && parts[3] !== '-' ? algToSq(parts[3]) : -1;
  return { board, turn, castling, ep };
}

function isSquareAttacked(board: Int8Array, sq: number, bySide: number): boolean {
  const r = sq >> 3;
  const c = sq & 7;

  const pDir = bySide === 1 ? 1 : -1;
  const pr = r + pDir;
  if (pr >= 0 && pr < 8) {
    if (c - 1 >= 0 && board[(pr << 3) | (c - 1)] === bySide * WP) return true;
    if (c + 1 < 8 && board[(pr << 3) | (c + 1)] === bySide * WP) return true;
  }

  for (const [dr, dc] of KNIGHT_DELTAS) {
    const nr = r + dr, nc = c + dc;
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      if (board[(nr << 3) | nc] === bySide * WN) return true;
    }
  }

  for (const [dr, dc] of KING_DIRS) {
    const nr = r + dr, nc = c + dc;
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      if (board[(nr << 3) | nc] === bySide * WK) return true;
    }
  }

  for (const [dr, dc] of BISHOP_DIRS) {
    let nr = r + dr, nc = c + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[(nr << 3) | nc];
      if (p !== 0) {
        if (p === bySide * WB || p === bySide * WQ) return true;
        break;
      }
      nr += dr; nc += dc;
    }
  }

  for (const [dr, dc] of ROOK_DIRS) {
    let nr = r + dr, nc = c + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[(nr << 3) | nc];
      if (p !== 0) {
        if (p === bySide * WR || p === bySide * WQ) return true;
        break;
      }
      nr += dr; nc += dc;
    }
  }

  return false;
}

function findKing(board: Int8Array, side: number): number {
  const k = side * WK;
  for (let i = 0; i < 64; i++) {
    if (board[i] === k) return i;
  }
  return -1;
}

function generatePseudoMoves(state: FastState, capturesOnly = false): FastMove[] {
  const moves: FastMove[] = [];
  const { board, turn, castling, ep } = state;

  for (let sq = 0; sq < 64; sq++) {
    const piece = board[sq];
    if (piece === 0 || Math.sign(piece) !== turn) continue;
    const absType = Math.abs(piece);
    const r = sq >> 3;
    const c = sq & 7;

    if (absType === WP) {
      const dir = turn === 1 ? -1 : 1;
      const startRank = turn === 1 ? 6 : 1;
      const promoRank = turn === 1 ? 0 : 7;

      if (!capturesOnly) {
        const nr = r + dir;
        if (nr >= 0 && nr < 8) {
          const to1 = (nr << 3) | c;
          if (board[to1] === 0) {
            if (nr === promoRank) {
              moves.push({ from: sq, to: to1, promo: WQ, captured: 0, score: 900 });
              moves.push({ from: sq, to: to1, promo: WN, captured: 0, score: 300 });
            } else {
              moves.push({ from: sq, to: to1, promo: 0, captured: 0, score: 0 });
              if (r === startRank) {
                const to2 = ((r + 2 * dir) << 3) | c;
                if (board[to2] === 0) {
                  moves.push({ from: sq, to: to2, promo: 0, captured: 0, score: 5 });
                }
              }
            }
          }
        }
      }

      for (const dc of [-1, 1]) {
        const nr = r + dir, nc = c + dc;
        if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
          const to = (nr << 3) | nc;
          const target = board[to];
          if (target !== 0 && Math.sign(target) === -turn) {
            const capScore = 1000 + MG_VAL[Math.abs(target)] - 10;
            if (nr === promoRank) {
              moves.push({ from: sq, to, promo: WQ, captured: target, score: capScore + 800 });
              moves.push({ from: sq, to, promo: WN, captured: target, score: capScore + 200 });
            } else {
              moves.push({ from: sq, to, promo: 0, captured: target, score: capScore });
            }
          } else if (to === ep && ep !== -1) {
            moves.push({ from: sq, to, promo: 0, captured: -turn * WP, score: 1050, isEp: true });
          }
        }
      }
    } else if (absType === WN) {
      for (const [dr, dc] of KNIGHT_DELTAS) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
          const to = (nr << 3) | nc;
          const target = board[to];
          if (target === 0) {
            if (!capturesOnly) moves.push({ from: sq, to, promo: 0, captured: 0, score: 0 });
          } else if (Math.sign(target) === -turn) {
            moves.push({
              from: sq, to, promo: 0, captured: target,
              score: 1000 + MG_VAL[Math.abs(target)] - 30,
            });
          }
        }
      }
    } else if (absType === WB || absType === WR || absType === WQ) {
      const dirs = absType === WB ? BISHOP_DIRS : absType === WR ? ROOK_DIRS : KING_DIRS;
      for (const [dr, dc] of dirs) {
        let nr = r + dr, nc = c + dc;
        while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
          const to = (nr << 3) | nc;
          const target = board[to];
          if (target === 0) {
            if (!capturesOnly) moves.push({ from: sq, to, promo: 0, captured: 0, score: 0 });
          } else {
            if (Math.sign(target) === -turn) {
              moves.push({
                from: sq, to, promo: 0, captured: target,
                score: 1000 + MG_VAL[Math.abs(target)] - absType * 10,
              });
            }
            break;
          }
          nr += dr; nc += dc;
        }
      }
    } else if (absType === WK) {
      for (const [dr, dc] of KING_DIRS) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
          const to = (nr << 3) | nc;
          const target = board[to];
          if (target === 0) {
            if (!capturesOnly) moves.push({ from: sq, to, promo: 0, captured: 0, score: 0 });
          } else if (Math.sign(target) === -turn) {
            moves.push({
              from: sq, to, promo: 0, captured: target,
              score: 1000 + MG_VAL[Math.abs(target)] - 60,
            });
          }
        }
      }
      if (!capturesOnly) {
        if (turn === 1 && sq === 60) {
          if ((castling & 1) && board[61] === 0 && board[62] === 0 && board[63] === WR) {
            if (!isSquareAttacked(board, 60, -1) && !isSquareAttacked(board, 61, -1)) {
              moves.push({ from: 60, to: 62, promo: 0, captured: 0, score: 60, isCastle: true });
            }
          }
          if ((castling & 2) && board[59] === 0 && board[58] === 0 && board[57] === 0 && board[56] === WR) {
            if (!isSquareAttacked(board, 60, -1) && !isSquareAttacked(board, 59, -1)) {
              moves.push({ from: 60, to: 58, promo: 0, captured: 0, score: 50, isCastle: true });
            }
          }
        } else if (turn === -1 && sq === 4) {
          if ((castling & 4) && board[5] === 0 && board[6] === 0 && board[7] === BR) {
            if (!isSquareAttacked(board, 4, 1) && !isSquareAttacked(board, 5, 1)) {
              moves.push({ from: 4, to: 6, promo: 0, captured: 0, score: 60, isCastle: true });
            }
          }
          if ((castling & 8) && board[3] === 0 && board[2] === 0 && board[1] === 0 && board[0] === BR) {
            if (!isSquareAttacked(board, 4, 1) && !isSquareAttacked(board, 3, 1)) {
              moves.push({ from: 4, to: 2, promo: 0, captured: 0, score: 50, isCastle: true });
            }
          }
        }
      }
    }
  }
  return moves;
}

function applyMove(state: FastState, m: FastMove): FastState {
  const nb = new Int8Array(state.board);
  const piece = nb[m.from];
  nb[m.from] = 0;
  nb[m.to] = m.promo ? state.turn * m.promo : piece;

  if (m.isEp) {
    const capSq = ((m.from >> 3) << 3) | (m.to & 7);
    nb[capSq] = 0;
  }
  if (m.isCastle) {
    if (m.to === 62) { nb[63] = 0; nb[61] = WR; }
    else if (m.to === 58) { nb[56] = 0; nb[59] = WR; }
    else if (m.to === 6) { nb[7] = 0; nb[5] = BR; }
    else if (m.to === 2) { nb[0] = 0; nb[3] = BR; }
  }

  let castling = state.castling;
  if (m.from === 60) castling &= ~3;
  if (m.from === 4) castling &= ~12;
  if (m.from === 63 || m.to === 63) castling &= ~1;
  if (m.from === 56 || m.to === 56) castling &= ~2;
  if (m.from === 7 || m.to === 7) castling &= ~4;
  if (m.from === 0 || m.to === 0) castling &= ~8;

  let ep = -1;
  if (Math.abs(piece) === WP && Math.abs((m.to >> 3) - (m.from >> 3)) === 2) {
    ep = ((((m.from >> 3) + (m.to >> 3)) >> 1) << 3) | (m.from & 7);
  }

  return { board: nb, turn: -state.turn, castling, ep };
}

function evaluateBoard(state: FastState): number {
  const { board, turn } = state;
  let mg = 0;
  let eg = 0;
  let phase = 0;
  let wBishops = 0;
  let bBishops = 0;

  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq];
    if (p === 0) continue;
    const absP = Math.abs(p);
    phase += PHASE_WEIGHT[absP];

    if (p > 0) {
      mg += MG_VAL[absP] + (MG_PST[absP]?.[sq] ?? 0);
      eg += EG_VAL[absP] + (EG_PST[absP]?.[sq] ?? 0);
      if (absP === WB) wBishops += 1;
    } else {
      const mirrorSq = sq ^ 56;
      mg -= MG_VAL[absP] + (MG_PST[absP]?.[mirrorSq] ?? 0);
      eg -= EG_VAL[absP] + (EG_PST[absP]?.[mirrorSq] ?? 0);
      if (absP === WB) bBishops += 1;
    }
  }

  if (wBishops >= 2) { mg += 30; eg += 45; }
  if (bBishops >= 2) { mg -= 30; eg -= 45; }

  const clampedPhase = Math.min(24, phase);
  const whiteScore = Math.round((mg * clampedPhase + eg * (24 - clampedPhase)) / 24);
  return turn === 1 ? whiteScore : -whiteScore;
}

function pvToSan(fen: string, pv: FastMove[]): { pvSan: string[]; pvUci: string[] } {
  const chess = new Chess(fen);
  const pvSan: string[] = [];
  const pvUci: string[] = [];
  const promoChar = ['', '', 'n', 'b', 'r', 'q'];

  for (const m of pv) {
    const from = sqToAlg(m.from);
    const to = sqToAlg(m.to);
    const promo = m.promo ? promoChar[m.promo] : undefined;
    try {
      const res = chess.move({ from, to, promotion: promo });
      if (!res) break;
      pvSan.push(res.san);
      pvUci.push(from + to + (promo ?? ''));
    } catch {
      break;
    }
  }
  return { pvSan, pvUci };
}

function fastMoveFromChessJs(m: Move): FastMove {
  const promoMap: Record<string, number> = { n: WN, b: WB, r: WR, q: WQ };
  return {
    from: algToSq(m.from),
    to: algToSq(m.to),
    promo: m.promotion ? (promoMap[m.promotion] ?? 0) : 0,
    captured: m.captured ? 1 : 0,
    score: 0,
    isEp: m.flags.includes('e'),
    isCastle: m.flags.includes('k') || m.flags.includes('q'),
  };
}

export interface SearchProgress {
  depth: number;
  nodes: number;
  nps: number;
  elapsedMs: number;
  lines: EngineLine[];
}

export function searchBestMoves(
  fen: string,
  options: {
    timeBudgetMs?: number;
    multiPv?: number;
    shouldAbort?: () => boolean;
    onProgress?: (progress: SearchProgress) => void;
  } = {}
): SearchProgress {
  const timeBudgetMs = options.timeBudgetMs ?? 900;
  const multiPv = Math.max(1, Math.min(3, options.multiPv ?? 3));

  const chess = new Chess(fen);
  const legalRootMoves = chess.moves({ verbose: true });
  if (legalRootMoves.length === 0) {
    return { depth: 0, nodes: 0, nps: 0, elapsedMs: 0, lines: [] };
  }

  const rootState = fenToFastState(fen);
  const startTime = performance.now();
  const deadline = startTime + timeBudgetMs;
  let searchNodes = 0;
  let aborted = false;
  const killerMoves: number[][] = Array.from({ length: 32 }, () => [0, 0]);

  const moveKey = (m: FastMove) => (m.from << 10) | (m.to << 4) | m.promo;

  const checkAbort = () => {
    if (aborted) return true;
    if ((searchNodes & 2047) === 0) {
      if (performance.now() > deadline || options.shouldAbort?.()) {
        aborted = true;
        return true;
      }
    }
    return false;
  };

  function quiesce(state: FastState, alpha: number, beta: number, qDepth: number): number {
    searchNodes += 1;
    if (checkAbort()) return 0;

    const standPat = evaluateBoard(state);
    if (standPat >= beta) return beta;
    if (alpha < standPat) alpha = standPat;
    if (qDepth <= 0) return alpha;

    const caps = generatePseudoMoves(state, true);
    caps.sort((a, b) => b.score - a.score);

    for (const m of caps) {
      if (standPat + MG_VAL[Math.abs(m.captured)] + 200 < alpha && m.promo === 0) continue;
      const next = applyMove(state, m);
      const kSq = findKing(next.board, -next.turn);
      if (kSq === -1 || isSquareAttacked(next.board, kSq, next.turn)) continue;

      const score = -quiesce(next, -beta, -alpha, qDepth - 1);
      if (aborted) return 0;
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  function alphaBeta(
    state: FastState,
    depth: number,
    ply: number,
    alpha: number,
    beta: number,
    pvOut: FastMove[]
  ): number {
    searchNodes += 1;
    if (checkAbort()) return 0;

    const kSq = findKing(state.board, state.turn);
    const inCheck = kSq !== -1 && isSquareAttacked(state.board, kSq, -state.turn);
    const effDepth = inCheck && ply < 12 ? depth + 1 : depth;

    if (effDepth <= 0) {
      return quiesce(state, alpha, beta, 5);
    }

    const moves = generatePseudoMoves(state, false);
    for (const m of moves) {
      if (m.captured === 0) {
        const mk = moveKey(m);
        if (killerMoves[ply]?.[0] === mk) m.score += 800;
        else if (killerMoves[ply]?.[1] === mk) m.score += 700;
      }
    }
    moves.sort((a, b) => b.score - a.score);

    let legalCount = 0;
    let bestScore = -INF;
    let bestChildPv: FastMove[] = [];
    let bestMove: FastMove | null = null;

    for (const m of moves) {
      const next = applyMove(state, m);
      const nkSq = findKing(next.board, state.turn);
      if (nkSq === -1 || isSquareAttacked(next.board, nkSq, -state.turn)) continue;
      legalCount += 1;

      const childPv: FastMove[] = [];
      const score = -alphaBeta(next, effDepth - 1, ply + 1, -beta, -alpha, childPv);
      if (aborted) return 0;

      if (score > bestScore) {
        bestScore = score;
        bestMove = m;
        bestChildPv = childPv;
      }
      if (score > alpha) {
        alpha = score;
        if (alpha >= beta) {
          if (m.captured === 0 && ply < 32) {
            killerMoves[ply][1] = killerMoves[ply][0];
            killerMoves[ply][0] = moveKey(m);
          }
          break;
        }
      }
    }

    if (legalCount === 0) {
      if (inCheck) return -MATE_SCORE + ply;
      return 0;
    }

    if (bestMove) {
      pvOut.length = 0;
      pvOut.push(bestMove, ...bestChildPv);
    }
    return bestScore;
  }

  const rootFastMoves = legalRootMoves.map((m) => ({
    jsMove: m,
    fast: fastMoveFromChessJs(m),
    lastScore: 0,
    pv: [] as FastMove[],
  }));

  let bestLines: EngineLine[] = [];
  let completedDepth = 0;

  for (let depth = 1; depth <= 6; depth++) {
    if (options.shouldAbort?.()) break;
    rootFastMoves.sort((a, b) => b.lastScore - a.lastScore);

    const iterResults: { jsMove: Move; fast: FastMove; score: number; pv: FastMove[] }[] = [];

    for (const item of rootFastMoves) {
      const next = applyMove(rootState, item.fast);
      const childPv: FastMove[] = [];
      const score = -alphaBeta(next, depth - 1, 1, -INF, INF, childPv);
      if (aborted) break;

      const fullPv = [item.fast, ...childPv];
      item.lastScore = score;
      item.pv = fullPv;
      iterResults.push({ jsMove: item.jsMove, fast: item.fast, score, pv: fullPv });
    }

    if (aborted && iterResults.length === 0) break;
    if (aborted && depth > 1) break;

    iterResults.sort((a, b) => b.score - a.score);
    completedDepth = depth;

    bestLines = iterResults.slice(0, multiPv).map((res, idx) => {
      const whitePerspective = rootState.turn === 1 ? res.score : -res.score;
      let mateIn: number | null = null;
      if (Math.abs(whitePerspective) > MATE_SCORE - 100) {
        const pliesToMate = MATE_SCORE - Math.abs(whitePerspective);
        const movesToMate = Math.max(1, Math.ceil(pliesToMate / 2));
        mateIn = whitePerspective > 0 ? movesToMate : -movesToMate;
      }

      const { pvSan, pvUci } = pvToSan(fen, res.pv);
      return {
        rank: idx + 1,
        uci: res.jsMove.from + res.jsMove.to + (res.jsMove.promotion ?? ''),
        san: res.jsMove.san,
        from: res.jsMove.from,
        to: res.jsMove.to,
        promotion: res.jsMove.promotion,
        scoreCp: whitePerspective,
        mateIn,
        pvSan,
        pvUci,
      };
    });

    const elapsedMs = Math.max(1, Math.round(performance.now() - startTime));
    options.onProgress?.({
      depth: completedDepth,
      nodes: searchNodes,
      nps: Math.round((searchNodes / elapsedMs) * 1000),
      elapsedMs,
      lines: bestLines,
    });

    if (performance.now() > deadline - 15) break;
  }

  const totalElapsed = Math.max(1, Math.round(performance.now() - startTime));
  return {
    depth: completedDepth,
    nodes: searchNodes,
    nps: Math.round((searchNodes / totalElapsed) * 1000),
    elapsedMs: totalElapsed,
    lines: bestLines,
  };
}

export type PieceColor = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type BoardOrientation = 'white' | 'black';

export interface EngineLine {
  rank: number; // 1, 2, 3
  uci: string;
  san: string;
  from: string;
  to: string;
  promotion?: string;
  scoreCp: number; // White-perspective centipawns
  mateIn: number | null; // Positive = White mates, Negative = Black mates
  pvSan: string[];
  pvUci: string[];
}

export interface EngineAnalysis {
  fen: string;
  depth: number;
  nodes: number;
  nps: number;
  elapsedMs: number;
  source: 'stockfish' | 'local' | 'cloud';
  isSearching: boolean;
  lines: EngineLine[];
  gameOver: {
    isOver: boolean;
    reason: 'checkmate' | 'stalemate' | 'insufficient' | 'threefold' | 'draw' | null;
    winner: PieceColor | null;
  };
}

export interface ScanBoardResponse {
  fen: string;
  orientation: BoardOrientation;
  sideToMove: PieceColor;
  confidence: number;
  summary: string;
  valid: boolean;
  warning: string | null;
  bestMove?: (EngineLine & { evalLabel: string }) | null;
  lines?: EngineLine[];
  depth?: number;
  nodes?: number;
  nps?: number;
  elapsedMs?: number;
  engine?: string;
}

export interface SavedPosition {
  id: string;
  title: string;
  fen: string;
  orientation: BoardOrientation;
  createdAt: number;
  bestMoveSan?: string;
  evalLabel?: string;
  thumbnailDataUrl?: string;
}

export type EngineSpeed = 'quick' | 'balanced' | 'deep';

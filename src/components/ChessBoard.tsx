import React, { useMemo, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import type { BoardOrientation, EngineLine } from '../types/chess';
import { fenToBoardMatrix, getLegalTargets, getSquareCoords } from '../utils/chessHelpers';
import { ChessPieceSvg } from './ChessPieces';

export type BoardTheme = 'tournament' | 'emerald' | 'walnut';

const BOARD_THEMES: Record<
  BoardTheme,
  { light: string; dark: string; coordLight: string; coordDark: string }
> = {
  tournament: {
    light: '#E2E8F0',
    dark: '#475569',
    coordLight: '#475569',
    coordDark: '#CBD5E1',
  },
  emerald: {
    light: '#ECFDF5',
    dark: '#059669',
    coordLight: '#047857',
    coordDark: '#D1FAE5',
  },
  walnut: {
    light: '#F3E5D0',
    dark: '#8B5A3C',
    coordLight: '#6D4228',
    coordDark: '#F3E5D0',
  },
};

interface ChessBoardProps {
  fen: string;
  orientation: BoardOrientation;
  theme: BoardTheme;
  lines: EngineLine[];
  showArrows: boolean;
  showThreatArrow: boolean;
  multiPvCount: number;
  lastMove: { from: string; to: string } | null;
  editMode: boolean;
  selectedBrush: string | null; // piece char or 'erase'
  onMakeMove: (from: string, to: string, promotion?: string) => void;
  onEditSquare: (rowIdx: number, colIdx: number) => void;
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  orientation,
  theme,
  lines,
  showArrows,
  showThreatArrow,
  multiPvCount,
  lastMove,
  editMode,
  onMakeMove,
  onEditSquare,
}) => {
  const [selectedSq, setSelectedSq] = useState<Square | null>(null);
  const [pendingPromo, setPendingPromo] = useState<{ from: string; to: string } | null>(null);

  const matrix = useMemo(() => fenToBoardMatrix(fen), [fen]);
  const colors = BOARD_THEMES[theme];

  const turnColor = useMemo(() => {
    const parts = fen.split(' ');
    return parts[1] === 'b' ? 'b' : 'w';
  }, [fen]);

  const inCheckSq = useMemo(() => {
    if (editMode) return null;
    try {
      const chess = new Chess(fen);
      if (!chess.inCheck()) return null;
      const targetKing = chess.turn() === 'w' ? 'K' : 'k';
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          if (matrix[r][c] === targetKing) {
            return String.fromCharCode(97 + c) + String(8 - r);
          }
        }
      }
      return null;
    } catch {
      return null;
    }
  }, [fen, matrix, editMode]);

  const legalTargets = useMemo(() => {
    if (!selectedSq || editMode) return new Set<string>();
    return new Set<string>(getLegalTargets(fen, selectedSq));
  }, [fen, selectedSq, editMode]);

  const handleSquareTap = (r: number, c: number) => {
    if (editMode) {
      onEditSquare(r, c);
      return;
    }

    const sq = (String.fromCharCode(97 + c) + String(8 - r)) as Square;
    const piece = matrix[r][c];

    if (selectedSq) {
      if (selectedSq === sq) {
        setSelectedSq(null);
        return;
      }

      if (legalTargets.has(sq)) {
        // Check if pawn promotion
        const sr = 8 - Number(selectedSq[1]);
        const sc = selectedSq.charCodeAt(0) - 97;
        const movingPiece = matrix[sr]?.[sc];
        const isPromoRank =
          (movingPiece === 'P' && r === 0) || (movingPiece === 'p' && r === 7);

        if (isPromoRank) {
          setPendingPromo({ from: selectedSq, to: sq });
          setSelectedSq(null);
          return;
        }

        onMakeMove(selectedSq, sq);
        setSelectedSq(null);
        return;
      }
    }

    if (piece) {
      const isPieceWhite = piece === piece.toUpperCase();
      if ((turnColor === 'w' && isPieceWhite) || (turnColor === 'b' && !isPieceWhite)) {
        setSelectedSq(sq);
        return;
      }
    }
    setSelectedSq(null);
  };

  // Visual row/col order based on orientation
  const rowIndices = orientation === 'white' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
  const colIndices = orientation === 'white' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];

  // Build SVG arrows
  const arrowSpecs = useMemo(() => {
    if (!showArrows || editMode || lines.length === 0) return [];
    const specs: Array<{
      id: string;
      from: string;
      to: string;
      color: string;
      opacity: number;
      width: number;
      dashed?: boolean;
    }> = [];

    const visibleLines = lines.slice(0, multiPvCount);
    // Draw secondary arrows first so primary arrow sits cleanly on top
    for (let i = visibleLines.length - 1; i >= 0; i--) {
      const line = visibleLines[i];
      if (!line.from || !line.to) continue;
      if (i === 0) {
        specs.push({
          id: `pv-1-${line.uci}`,
          from: line.from,
          to: line.to,
          color: '#10B981',
          opacity: 0.92,
          width: 2.35,
        });
      } else if (i === 1) {
        specs.push({
          id: `pv-2-${line.uci}`,
          from: line.from,
          to: line.to,
          color: '#F59E0B',
          opacity: 0.62,
          width: 1.65,
        });
      } else {
        specs.push({
          id: `pv-3-${line.uci}`,
          from: line.from,
          to: line.to,
          color: '#38BDF8',
          opacity: 0.5,
          width: 1.45,
        });
      }
    }

    // Optional opponent best reply (ponder/threat arrow from pvUci[1])
    if (showThreatArrow && lines[0]?.pvUci?.[1]) {
      const replyUci = lines[0].pvUci[1];
      specs.push({
        id: `threat-${replyUci}`,
        from: replyUci.slice(0, 2),
        to: replyUci.slice(2, 4),
        color: '#F43F5E',
        opacity: 0.72,
        width: 1.45,
        dashed: true,
      });
    }

    return specs;
  }, [showArrows, editMode, lines, multiPvCount, showThreatArrow]);

  return (
    <div className="relative w-full aspect-square select-none rounded-xl overflow-hidden border border-slate-700/80 shadow-2xl shadow-black/40 bg-slate-900">
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {rowIndices.map((r, visualRow) =>
          colIndices.map((c, visualCol) => {
            const isLight = (r + c) % 2 === 0;
            const sq = String.fromCharCode(97 + c) + String(8 - r);
            const piece = matrix[r][c];
            const isSelected = selectedSq === sq;
            const isLegal = legalTargets.has(sq);
            const isLast = lastMove && (lastMove.from === sq || lastMove.to === sq);
            const isBestTarget =
              showArrows && !editMode && lines[0] && (lines[0].from === sq || lines[0].to === sq);
            const isCheck = inCheckSq === sq;

            const showRankLabel = visualCol === 0;
            const showFileLabel = visualRow === 7;
            const coordColor = isLight ? colors.coordLight : colors.coordDark;

            return (
              <button
                key={sq}
                type="button"
                onClick={() => handleSquareTap(r, c)}
                aria-label={`Square ${sq}${piece ? ` with ${piece}` : ''}`}
                style={{ backgroundColor: isLight ? colors.light : colors.dark }}
                className="relative w-full h-full flex items-center justify-center p-[6%] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400 active:brightness-95 transition-filter duration-100"
              >
                {/* Last move tint */}
                {isLast && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 bg-amber-400/30 pointer-events-none"
                  />
                )}

                {/* Best move subtle square highlight */}
                {isBestTarget && !isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 bg-emerald-400/20 pointer-events-none"
                  />
                )}

                {/* Selected square ring */}
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 bg-emerald-500/35 ring-2 ring-inset ring-emerald-400 pointer-events-none"
                  />
                )}

                {/* King in check indicator */}
                {isCheck && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 bg-rose-500/50 ring-2 ring-inset ring-rose-400 pointer-events-none"
                  />
                )}

                {/* Coordinates */}
                {showRankLabel && (
                  <span
                    aria-hidden="true"
                    style={{ color: coordColor }}
                    className="absolute top-0.5 left-1 text-[10px] font-semibold leading-none pointer-events-none opacity-85"
                  >
                    {8 - r}
                  </span>
                )}
                {showFileLabel && (
                  <span
                    aria-hidden="true"
                    style={{ color: coordColor }}
                    className="absolute bottom-0.5 right-1 text-[10px] font-semibold leading-none pointer-events-none opacity-85"
                  >
                    {String.fromCharCode(97 + c)}
                  </span>
                )}

                {/* Piece */}
                {piece && (
                  <div className="relative z-10 w-full h-full transition-transform duration-150">
                    <ChessPieceSvg piece={piece} />
                  </div>
                )}

                {/* Legal move indicator */}
                {isLegal && !piece && (
                  <span
                    aria-hidden="true"
                    className="relative z-20 w-[28%] h-[28%] rounded-full bg-slate-950/35 pointer-events-none"
                  />
                )}
                {isLegal && piece && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-[5%] z-20 rounded-full border-[3px] border-slate-950/40 pointer-events-none"
                  />
                )}
              </button>
            );
          })
        )}
      </div>

      {/* Best Move & Threat SVG Arrow Overlay */}
      {arrowSpecs.length > 0 && (
        <svg
          viewBox="0 0 100 100"
          className="absolute inset-0 w-full h-full pointer-events-none z-20"
          aria-hidden="true"
        >
          {arrowSpecs.map((arrow) => {
            const start = getSquareCoords(arrow.from, orientation);
            const end = getSquareCoords(arrow.to, orientation);
            const dx = end.x - start.x;
            const dy = end.y - start.y;
            const len = Math.hypot(dx, dy);
            if (len < 1) return null;

            const ux = dx / len;
            const uy = dy / len;
            const headLen = 4.2;
            const headWidth = 3.1;
            const shaftStartOffset = 2.0;
            const shaftEndOffset = headLen * 0.88;

            const sx = start.x + ux * shaftStartOffset;
            const sy = start.y + uy * shaftStartOffset;
            const ex = end.x - ux * shaftEndOffset;
            const ey = end.y - uy * shaftEndOffset;

            const tipX = end.x;
            const tipY = end.y;
            const baseX = end.x - ux * headLen;
            const baseY = end.y - uy * headLen;
            const px = -uy;
            const py = ux;

            const p1x = baseX + px * headWidth;
            const p1y = baseY + py * headWidth;
            const p2x = baseX - px * headWidth;
            const p2y = baseY - py * headWidth;

            return (
              <g key={arrow.id} opacity={arrow.opacity}>
                <line
                  x1={sx}
                  y1={sy}
                  x2={ex}
                  y2={ey}
                  stroke={arrow.color}
                  strokeWidth={arrow.width}
                  strokeLinecap="round"
                  strokeDasharray={arrow.dashed ? '2.2 2.0' : undefined}
                />
                <polygon
                  points={`${tipX},${tipY} ${p1x},${p1y} ${p2x},${p2y}`}
                  fill={arrow.color}
                />
              </g>
            );
          })}
        </svg>
      )}

      {/* Pawn Promotion Picker Modal */}
      {pendingPromo && (
        <div className="absolute inset-0 z-30 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-4 shadow-xl">
            <p className="text-xs font-medium text-slate-300 text-center mb-3">
              Choose promotion piece
            </p>
            <div className="grid grid-cols-4 gap-2">
              {(['q', 'r', 'b', 'n'] as const).map((promo) => {
                const pieceCode = turnColor === 'w' ? promo.toUpperCase() : promo;
                return (
                  <button
                    key={promo}
                    type="button"
                    onClick={() => {
                      onMakeMove(pendingPromo.from, pendingPromo.to, promo);
                      setPendingPromo(null);
                    }}
                    className="w-14 h-14 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 p-2 flex items-center justify-center transition-colors"
                  >
                    <ChessPieceSvg piece={pieceCode} />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

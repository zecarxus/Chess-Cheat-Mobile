import React, { useState } from 'react';
import { validateFen } from 'chess.js';
import { Eraser, FlipVertical, RotateCcw, Trash2 } from 'lucide-react';
import type { BoardOrientation, PieceColor } from '../types/chess';
import { ChessPieceSvg } from './ChessPieces';

interface BoardEditorPanelProps {
  fen: string;
  orientation: BoardOrientation;
  selectedBrush: string | null;
  onSelectBrush: (brush: string | null) => void;
  onSetSideToMove: (color: PieceColor) => void;
  onFlipBoard: () => void;
  onResetStart: () => void;
  onClearBoard: () => void;
  onApplyFen: (fen: string) => void;
}

const WHITE_PIECES = ['K', 'Q', 'R', 'B', 'N', 'P'];
const BLACK_PIECES = ['k', 'q', 'r', 'b', 'n', 'p'];

export const BoardEditorPanel: React.FC<BoardEditorPanelProps> = ({
  fen,
  selectedBrush,
  onSelectBrush,
  onSetSideToMove,
  onFlipBoard,
  onResetStart,
  onClearBoard,
  onApplyFen,
}) => {
  const [fenInput, setFenInput] = useState(fen);
  const [fenError, setFenError] = useState<string | null>(null);

  const sideToMove: PieceColor = fen.split(' ')[1] === 'b' ? 'b' : 'w';

  const handleLoadFen = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = fenInput.trim();
    const check = validateFen(trimmed);
    if (!check.ok) {
      setFenError(check.error || 'Invalid FEN string');
      return;
    }
    setFenError(null);
    onApplyFen(trimmed);
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-slate-100">Touch Board Editor</h2>
        <p className="text-sm text-slate-400 mt-1">
          Select a piece or eraser below, then tap any square on the board to place or clear it.
        </p>
      </div>

      {/* Piece Palette */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-6 gap-1.5">
          {WHITE_PIECES.map((p) => {
            const active = selectedBrush === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => onSelectBrush(active ? null : p)}
                aria-label={`Place White ${p}`}
                className={`min-h-[48px] aspect-square rounded-xl p-1.5 flex items-center justify-center border transition-colors ${
                  active
                    ? 'bg-emerald-500/20 border-emerald-400 ring-1 ring-emerald-400'
                    : 'bg-slate-800/80 border-slate-700 hover:bg-slate-800'
                }`}
              >
                <ChessPieceSvg piece={p} />
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-6 gap-1.5">
          {BLACK_PIECES.map((p) => {
            const active = selectedBrush === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => onSelectBrush(active ? null : p)}
                aria-label={`Place Black ${p}`}
                className={`min-h-[48px] aspect-square rounded-xl p-1.5 flex items-center justify-center border transition-colors ${
                  active
                    ? 'bg-emerald-500/20 border-emerald-400 ring-1 ring-emerald-400'
                    : 'bg-slate-800/80 border-slate-700 hover:bg-slate-800'
                }`}
              >
                <ChessPieceSvg piece={p} />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => onSelectBrush(selectedBrush === 'erase' ? null : 'erase')}
          className={`w-full min-h-[44px] rounded-xl border text-xs font-medium flex items-center justify-center gap-2 transition-colors ${
            selectedBrush === 'erase'
              ? 'bg-rose-500/20 border-rose-400 text-rose-200'
              : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Eraser className="w-4 h-4" />
          <span>{selectedBrush === 'erase' ? 'Eraser Active — Tap Squares to Remove' : 'Erase Square'}</span>
        </button>
      </div>

      {/* Turn & Board Controls */}
      <div className="space-y-2">
        <span className="block text-xs font-medium text-slate-400">Side to Move</span>
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-900 border border-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => onSetSideToMove('w')}
            className={`min-h-[44px] rounded-lg text-xs font-semibold transition-colors ${
              sideToMove === 'w'
                ? 'bg-slate-100 text-slate-950'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            White to Move
          </button>
          <button
            type="button"
            onClick={() => onSetSideToMove('b')}
            className={`min-h-[44px] rounded-lg text-xs font-semibold transition-colors ${
              sideToMove === 'b'
                ? 'bg-slate-700 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Black to Move
          </button>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={onFlipBoard}
          className="min-h-[44px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <FlipVertical className="w-3.5 h-3.5" />
          <span>Flip</span>
        </button>
        <button
          type="button"
          onClick={onResetStart}
          className="min-h-[44px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Start Pos</span>
        </button>
        <button
          type="button"
          onClick={onClearBoard}
          className="min-h-[44px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-rose-300 flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Clear</span>
        </button>
      </div>

      {/* Direct FEN Import */}
      <form onSubmit={handleLoadFen} className="pt-3 border-t border-slate-800/80 space-y-2">
        <label htmlFor="fen-input" className="block text-xs font-medium text-slate-400">
          Load or Paste FEN
        </label>
        <div className="flex gap-2">
          <input
            id="fen-input"
            type="text"
            value={fenInput}
            onChange={(e) => setFenInput(e.target.value)}
            placeholder="Paste FEN notation..."
            className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono text-slate-200 focus:outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            className="min-h-[44px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0"
          >
            Load
          </button>
        </div>
        {fenError && <p className="text-xs text-rose-400">{fenError}</p>}
      </form>
    </div>
  );
};

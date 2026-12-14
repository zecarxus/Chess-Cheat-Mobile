import React from 'react';
import { Bookmark, Trash2, ArrowUpRight } from 'lucide-react';
import type { BoardOrientation, SavedPosition } from '../types/chess';
import { PRESET_POSITIONS } from '../utils/chessHelpers';

interface SavedPositionsPanelProps {
  saved: SavedPosition[];
  onLoadPosition: (fen: string, orientation: BoardOrientation, title?: string) => void;
  onSaveCurrent: () => void;
  onDeleteSaved: (id: string) => void;
}

export const SavedPositionsPanel: React.FC<SavedPositionsPanelProps> = ({
  saved,
  onLoadPosition,
  onSaveCurrent,
  onDeleteSaved,
}) => {
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Saved & Tactics</h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Reload scanned boards or practice sharp tactical positions.
          </p>
        </div>
        <button
          type="button"
          onClick={onSaveCurrent}
          className="min-h-[44px] px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Bookmark className="w-3.5 h-3.5" />
          <span>Save Board</span>
        </button>
      </div>

      {/* Saved Scans */}
      <div className="space-y-2">
        <h3 className="text-xs font-medium text-slate-400">Your Saved Positions</h3>
        {saved.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-xs text-slate-400">
            No saved boards yet. Tap Save Board above after scanning or setting up a position.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80 border border-slate-800 rounded-xl bg-slate-900/60 overflow-hidden">
            {saved.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 p-3 hover:bg-slate-800/50 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onLoadPosition(item.fen, item.orientation, item.title)}
                  className="flex-1 min-w-0 text-left min-h-[44px] flex flex-col justify-center"
                >
                  <div className="text-sm font-medium text-slate-100 truncate">
                    {item.title}
                  </div>
                  <div className="text-xs text-slate-400 flex items-center gap-2 mt-0.5 font-mono tabular-nums">
                    {item.bestMoveSan && <span>Best: {item.bestMoveSan}</span>}
                    {item.evalLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{item.evalLabel}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{new Date(item.createdAt).toLocaleDateString()}</span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteSaved(item.id)}
                  aria-label={`Delete ${item.title}`}
                  className="min-h-[44px] min-w-[44px] rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 flex items-center justify-center shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Curated Presets */}
      <div className="space-y-2 pt-2 border-t border-slate-800/80">
        <h3 className="text-xs font-medium text-slate-400">Tactical Presets</h3>
        <div className="divide-y divide-slate-800/80 border border-slate-800 rounded-xl bg-slate-900/60 overflow-hidden">
          {PRESET_POSITIONS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onLoadPosition(preset.fen, preset.orientation, preset.title)}
              className="w-full min-h-[56px] p-3 text-left hover:bg-slate-800/60 flex items-center justify-between gap-3 transition-colors"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-100 truncate">
                  {preset.title}
                </div>
                <div className="text-xs text-slate-400 truncate mt-0.5">
                  {preset.subtitle}
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-emerald-400 shrink-0" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

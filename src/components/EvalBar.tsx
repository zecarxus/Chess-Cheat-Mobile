import React from 'react';
import type { BoardOrientation, EngineLine } from '../types/chess';
import { evalToWhitePercent, formatEvalLabel } from '../utils/chessHelpers';

interface EvalBarProps {
  topLine?: EngineLine;
  orientation: BoardOrientation;
  isSearching: boolean;
  depth: number;
}

export const EvalBar: React.FC<EvalBarProps> = ({
  topLine,
  orientation,
  isSearching,
  depth,
}) => {
  const whitePct = evalToWhitePercent(topLine);
  const label = formatEvalLabel(topLine);
  const whiteAdvantage = (topLine?.scoreCp ?? 0) >= 0;

  return (
    <div className="w-full flex items-center gap-3">
      <div className="min-w-[56px] text-left">
        <span
          className={`font-mono text-sm font-semibold tabular-nums ${
            whiteAdvantage ? 'text-slate-100' : 'text-slate-300'
          }`}
        >
          {label}
        </span>
      </div>

      <div
        className="relative flex-1 h-3 rounded-full overflow-hidden bg-slate-800 border border-slate-700/80"
        role="progressbar"
        aria-label={`Position evaluation ${label}`}
        aria-valuenow={Math.round(whitePct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full bg-slate-100 transition-transform duration-300 ease-out origin-left"
          style={{
            width: '100%',
            transform: `scaleX(${(orientation === 'white' ? whitePct : 100 - whitePct) / 100})`,
          }}
        />
        <span
          aria-hidden="true"
          className="absolute top-0 bottom-0 left-1/2 w-[1px] bg-emerald-500/70"
        />
      </div>

      <div className="min-w-[68px] text-right">
        <span className="font-mono text-xs text-slate-400 tabular-nums">
          {isSearching && depth === 0 ? 'Scan...' : `D${depth}`}
        </span>
      </div>
    </div>
  );
};

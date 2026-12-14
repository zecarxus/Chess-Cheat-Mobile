/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Chess, validateFen } from 'chess.js';
import {
  Bookmark,
  Camera,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FlipVertical,
  Grid2x2,
  Play,
  RotateCcw,
  ScanLine,
  ShieldAlert,
  SlidersHorizontal,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ChessBoard, type BoardTheme } from './components/ChessBoard';
import { EvalBar } from './components/EvalBar';
import { BoardScanner } from './components/BoardScanner';
import { LiveOverlay } from './components/LiveOverlay';
import { BoardEditorPanel } from './components/BoardEditorPanel';
import { SavedPositionsPanel } from './components/SavedPositionsPanel';
import { MobileAppModal } from './components/MobileAppModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { useChessEngine, type SeededEngineAnalysis } from './engine/useChessEngine';
import type {
  BoardOrientation,
  EngineSpeed,
  PieceColor,
  SavedPosition,
  ScanBoardResponse,
} from './types/chess';
import {
  boardMatrixToFen,
  fenToBoardMatrix,
  formatEvalLabel,
  INITIAL_FEN,
  toggleFenTurn,
  tryPlayMove,
} from './utils/chessHelpers';
import { playMoveSound } from './utils/sound';

type MobileTab = 'analyze' | 'live' | 'scan' | 'edit' | 'saved';

const SAVED_STORAGE_KEY = 'rooksight_saved_positions_v1';

export default function App() {
  const [activeTab, setActiveTab] = useState<MobileTab>('analyze');
  const [fen, setFen] = useState<string>(INITIAL_FEN);
  const [history, setHistory] = useState<Array<{ fen: string; lastMove: { from: string; to: string } | null }>>([]);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [orientation, setOrientation] = useState<BoardOrientation>('white');

  // Engine & Overlay Preferences
  const [engineSpeed, setEngineSpeed] = useState<EngineSpeed>('balanced');
  const [multiPv, setMultiPv] = useState<number>(3);
  const [showArrows, setShowArrows] = useState<boolean>(true);
  const [showThreatArrow, setShowThreatArrow] = useState<boolean>(true);
  const [boardTheme, setBoardTheme] = useState<BoardTheme>('tournament');
  const [muted, setMuted] = useState<boolean>(false);

  // Touch Editor state
  const [selectedBrush, setSelectedBrush] = useState<string | null>('Q');

  // Scan feedback banner + immediate seeded engine result from /api/scan-board
  const [scanNote, setScanNote] = useState<{
    summary: string;
    confidence: number;
    warning: string | null;
  } | null>(null);
  const [scanSeed, setScanSeed] = useState<SeededEngineAnalysis | null>(null);
  const [copiedFen, setCopiedFen] = useState(false);
  const [showMobileModal, setShowMobileModal] = useState(false);

  // Saved positions
  const [savedPositions, setSavedPositions] = useState<SavedPosition[]>(() => {
    try {
      const raw = localStorage.getItem(SAVED_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as SavedPosition[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(savedPositions));
    } catch {
      // Ignore storage quota issues
    }
  }, [savedPositions]);

  const isEditMode = activeTab === 'edit';
  const isFenValid = useMemo(() => {
    try {
      const check = validateFen(fen);
      if (!check.ok) return false;
      new Chess(fen);
      return true;
    } catch {
      return false;
    }
  }, [fen]);

  const analysis = useChessEngine(fen, {
    speed: engineSpeed,
    multiPv,
    enabled: !isEditMode && isFenValid,
    seededAnalysis: scanSeed,
  });

  const turnColor: PieceColor = fen.split(' ')[1] === 'b' ? 'b' : 'w';
  const topLine = analysis.lines[0];

  const pushPosition = useCallback(
    (nextFen: string, movePair: { from: string; to: string } | null) => {
      setScanSeed(null);
      setHistory((prev) => [...prev.slice(-40), { fen, lastMove }]);
      setFen(nextFen);
      setLastMove(movePair);
    },
    [fen, lastMove]
  );

  const handleMakeMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      const currentChess = new Chess(fen);
      const targetBefore = currentChess.get(to as Parameters<Chess['get']>[0]);
      const result = tryPlayMove(fen, from, to, promotion);
      if (!result) return;
      playMoveSound(targetBefore ? 'capture' : 'move', muted);
      pushPosition(result.fen, { from, to });
    },
    [fen, muted, pushPosition]
  );

  const handlePlayBestMove = () => {
    if (!topLine) return;
    handleMakeMove(topLine.from, topLine.to, topLine.promotion);
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setScanSeed(null);
    setHistory((h) => h.slice(0, -1));
    setFen(prev.fen);
    setLastMove(prev.lastMove);
  };

  const handleEditSquare = (r: number, c: number) => {
    const matrix = fenToBoardMatrix(fen);
    if (selectedBrush === 'erase') {
      matrix[r][c] = null;
    } else if (selectedBrush) {
      matrix[r][c] = matrix[r][c] === selectedBrush ? null : selectedBrush;
    } else {
      matrix[r][c] = null;
    }
    const nextFen = boardMatrixToFen(matrix, turnColor, '-');
    setScanSeed(null);
    setFen(nextFen);
    setLastMove(null);
    setScanNote(null);
  };

  const buildSeedFromScan = (result: ScanBoardResponse): SeededEngineAnalysis | null => {
    if (!result.valid || !Array.isArray(result.lines) || result.lines.length === 0) {
      return null;
    }
    return {
      fen: result.fen,
      lines: result.lines,
      depth: result.depth,
      nodes: result.nodes,
      nps: result.nps,
      elapsedMs: result.elapsedMs,
      source: 'stockfish',
    };
  };

  const handleScanComplete = (result: ScanBoardResponse) => {
    playMoveSound('scan', muted);
    setScanSeed(buildSeedFromScan(result));
    setHistory([]);
    setLastMove(null);
    setFen(result.fen);
    setOrientation(result.orientation);
    setScanNote({
      summary: result.summary,
      confidence: result.confidence,
      warning: result.warning,
    });
    setActiveTab(result.valid ? 'analyze' : 'edit');
  };

  const handleLiveDetectedPosition = useCallback(
    (result: ScanBoardResponse) => {
      playMoveSound('scan', muted);
      setScanSeed(buildSeedFromScan(result));
      setHistory([]);
      setLastMove(null);
      setFen(result.fen);
      setOrientation(result.orientation);
      setScanNote({
        summary: result.summary,
        confidence: result.confidence,
        warning: result.warning,
      });
    },
    [muted]
  );

  const handleCopyFen = async () => {
    try {
      await navigator.clipboard.writeText(fen);
      setCopiedFen(true);
      window.setTimeout(() => setCopiedFen(false), 1600);
    } catch {
      // Fallback ignored
    }
  };

  const handleSaveCurrent = () => {
    const entry: SavedPosition = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: scanNote?.summary
        ? scanNote.summary.slice(0, 46)
        : `Board · ${turnColor === 'w' ? 'White' : 'Black'} to move`,
      fen,
      orientation,
      createdAt: Date.now(),
      bestMoveSan: topLine?.san,
      evalLabel: topLine ? formatEvalLabel(topLine) : undefined,
    };
    setSavedPositions((prev) => [entry, ...prev].slice(0, 30));
  };

  const handleLoadSaved = (nextFen: string, nextOrientation: BoardOrientation) => {
    setScanSeed(null);
    setHistory([]);
    setLastMove(null);
    setScanNote(null);
    setFen(nextFen);
    setOrientation(nextOrientation);
    setActiveTab('analyze');
  };

  const showBoardColumn = activeTab === 'analyze' || activeTab === 'edit';

  return (
    <div className="min-h-dvh bg-[#0B1120] text-slate-100 flex flex-col">
      {/* Compact Sticky Top Header (48px mobile) */}
      <header className="sticky top-0 z-30 h-12 lg:h-14 bg-[#0B1120]/90 backdrop-blur-md border-b border-slate-800/80">
        <div className="max-w-6xl mx-auto h-full px-4 lg:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('analyze')}
            className="font-display text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0 flex items-center gap-2"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 text-emerald-400 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M4 8V4h4M16 4h4v4M4 16v4h4M16 20h4v-4" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M9 17h6M10 17v-5l-1.5-1.5V8h2v1.5h3V8h2v2.5L14 12v5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>RookSight</span>
          </button>

          {/* Zone 2: Desktop Single-Line Navigation */}
          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium">
            {(
              [
                { id: 'analyze', label: 'Analyze' },
                { id: 'live', label: 'Live Overlay' },
                { id: 'scan', label: 'Scan Photo' },
                { id: 'edit', label: 'Board Editor' },
                { id: 'saved', label: 'Saved & Tactics' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                  activeTab === item.id
                    ? 'border-emerald-400 text-slate-50'
                    : 'border-transparent text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Single Primary Action + Mute */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? 'Unmute move sounds' : 'Mute move sounds'}
              className="min-h-[40px] min-w-[40px] rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 flex items-center justify-center transition-colors"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setShowMobileModal(true)}
              className="min-h-[38px] px-3 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-100 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              <span>Get App</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('live')}
              className="hidden sm:flex min-h-[38px] px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>Live Overlay</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Responsive Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-4 lg:px-6 pt-3 pb-24 lg:py-6">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,540px)_1fr] gap-5 lg:gap-8 items-start">
          {/* Left Column: Board + Eval Bar + Thumb Controls (Always shown on Desktop; shown on Analyze/Edit on Mobile) */}
          <section
            className={`space-y-3 ${
              showBoardColumn ? 'block' : 'hidden lg:block'
            }`}
          >
            {/* Scan Notification Banner */}
            {scanNote && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/90 px-3.5 py-2.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-100 truncate">
                    {scanNote.summary}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                    Confidence {Math.round(scanNote.confidence * 100)}%
                    {scanNote.warning ? ` · ${scanNote.warning}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setScanNote(null)}
                  className="text-xs text-slate-400 hover:text-slate-200 shrink-0 px-1.5 py-1"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Eval Bar above board */}
            <EvalBar
              topLine={topLine}
              orientation={orientation}
              isSearching={analysis.isSearching}
              depth={analysis.depth}
            />

            {/* Interactive Touch Chessboard */}
            <ChessBoard
              fen={fen}
              orientation={orientation}
              theme={boardTheme}
              lines={analysis.lines}
              showArrows={showArrows}
              showThreatArrow={showThreatArrow}
              multiPvCount={multiPv}
              lastMove={lastMove}
              editMode={isEditMode}
              selectedBrush={selectedBrush}
              onMakeMove={handleMakeMove}
              onEditSquare={handleEditSquare}
            />

            {/* Thumb-Zone Quick Controls Bar */}
            <div className="grid grid-cols-5 gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={handlePlayBestMove}
                disabled={!topLine || isEditMode}
                className="col-span-2 min-h-[46px] px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current shrink-0" />
                <span>{topLine ? `Play ${topLine.san}` : 'Best Move'}</span>
              </button>

              <button
                type="button"
                onClick={handleUndo}
                disabled={history.length === 0}
                aria-label="Undo move"
                className="min-h-[46px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-800 text-slate-200 text-xs font-medium flex items-center justify-center gap-1"
              >
                <Undo2 className="w-4 h-4" />
                <span className="hidden sm:inline">Undo</span>
              </button>

              <button
                type="button"
                onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
                aria-label="Flip board"
                className="min-h-[46px] rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 text-xs font-medium flex items-center justify-center gap-1"
              >
                <FlipVertical className="w-4 h-4" />
                <span className="hidden sm:inline">Flip</span>
              </button>

              <button
                type="button"
                onClick={() => setShowArrows((a) => !a)}
                aria-label={showArrows ? 'Hide move arrows' : 'Show move arrows'}
                className={`min-h-[46px] rounded-xl border text-xs font-medium flex items-center justify-center gap-1 transition-colors ${
                  showArrows
                    ? 'bg-slate-800 border-emerald-500/50 text-emerald-400'
                    : 'bg-slate-900 border-slate-800 text-slate-400'
                }`}
              >
                {showArrows ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                <span className="hidden sm:inline">Arrows</span>
              </button>
            </div>
          </section>

          {/* Right Column: Active Tool / Engine Lines / Scan / Edit / Saved */}
          <section className="rounded-2xl border border-slate-800/90 bg-slate-900/55 p-4 sm:p-5 space-y-5">
            {activeTab === 'analyze' && (
              <div className="space-y-4">
                {/* Position Header & Turn Switch */}
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h1 className="font-display text-lg font-bold text-slate-50">
                      Best Move Analysis
                    </h1>
                    <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                      {analysis.gameOver.isOver
                        ? analysis.gameOver.reason === 'checkmate'
                          ? `Checkmate · ${analysis.gameOver.winner === 'w' ? 'White' : 'Black'} wins`
                          : `Game drawn · ${analysis.gameOver.reason}`
                        : `${turnColor === 'w' ? 'White' : 'Black'} to move · Depth ${analysis.depth} · ${analysis.nodes.toLocaleString()} nodes${
                            analysis.source === 'cloud'
                              ? ' · Cloud Stockfish'
                              : analysis.source === 'stockfish'
                                ? ' · Stockfish 15'
                                : ''
                          }`}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setScanSeed(null);
                      setFen(toggleFenTurn(fen, turnColor === 'w' ? 'b' : 'w'));
                    }}
                    className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <span
                      className={`w-2.5 h-2.5 rounded-full border ${
                        turnColor === 'w'
                          ? 'bg-slate-100 border-slate-400'
                          : 'bg-slate-900 border-slate-400'
                      }`}
                    />
                    <span>{turnColor === 'w' ? 'White Turn' : 'Black Turn'}</span>
                  </button>
                </div>

                {/* Invalid Position Notice */}
                {!isFenValid && (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3.5 text-xs text-amber-200 flex items-center justify-between gap-3">
                    <span>
                      This board needs both kings in legal squares before engine analysis can run.
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('edit')}
                      className="min-h-[36px] px-3 rounded-lg bg-amber-500 text-slate-950 font-semibold whitespace-nowrap shrink-0"
                    >
                      Fix in Editor
                    </button>
                  </div>
                )}

                {/* Top Engine Lines */}
                {isFenValid && !analysis.gameOver.isOver && (
                  <div className="divide-y divide-slate-800/80 border border-slate-800 rounded-xl bg-slate-950/50 overflow-hidden">
                    {analysis.lines.length === 0 ? (
                      <div className="p-4 text-xs text-slate-400">
                        Calculating candidate moves...
                      </div>
                    ) : (
                      analysis.lines.map((line, index) => {
                        const evalStr = formatEvalLabel(line);
                        const isBest = index === 0;
                        return (
                          <button
                            key={`${line.rank}-${line.uci}`}
                            type="button"
                            onClick={() => handleMakeMove(line.from, line.to, line.promotion)}
                            className="w-full min-h-[56px] px-3.5 py-2.5 text-left hover:bg-slate-900/80 flex items-center gap-3 transition-colors"
                          >
                            <span
                              className={`w-6 text-xs font-mono font-semibold tabular-nums shrink-0 ${
                                isBest ? 'text-emerald-400' : index === 1 ? 'text-amber-400' : 'text-sky-400'
                              }`}
                            >
                              #{line.rank}
                            </span>

                            <span className="min-w-[54px] font-mono text-sm font-bold tabular-nums text-slate-100 shrink-0">
                              {evalStr}
                            </span>

                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-mono font-semibold text-slate-100 truncate">
                                {line.san}
                                <span className="text-xs font-normal text-slate-400 ml-2">
                                  {line.pvSan.slice(1, 5).join(' ')}
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}

                {/* Engine & Visual Settings */}
                <div className="pt-2 border-t border-slate-800/80 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>Search Depth</span>
                    </span>
                    <div className="grid grid-cols-3 gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl">
                      {(['quick', 'balanced', 'deep'] as const).map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => setEngineSpeed(sp)}
                          className={`min-h-[36px] px-3 rounded-lg text-xs font-medium capitalize transition-colors ${
                            engineSpeed === sp
                              ? 'bg-slate-800 text-emerald-400'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {sp}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-400">Arrow Lines</span>
                    <div className="grid grid-cols-3 gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl">
                      {[1, 2, 3].map((count) => (
                        <button
                          key={count}
                          type="button"
                          onClick={() => setMultiPv(count)}
                          className={`min-h-[36px] px-3.5 rounded-lg text-xs font-mono font-medium transition-colors ${
                            multiPv === count
                              ? 'bg-slate-800 text-emerald-400'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {count}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-400">Board Theme</span>
                    <div className="grid grid-cols-3 gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl">
                      {(
                        [
                          { id: 'tournament', label: 'Slate' },
                          { id: 'emerald', label: 'Club' },
                          { id: 'walnut', label: 'Wood' },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setBoardTheme(t.id)}
                          className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors ${
                            boardTheme === t.id
                              ? 'bg-slate-800 text-emerald-400'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowThreatArrow((v) => !v)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-950/70 hover:bg-slate-800/70 border border-slate-800 text-xs font-medium text-slate-200 flex items-center justify-between"
                  >
                    <span className="flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-rose-400" />
                      <span>Show Opponent Best Reply Arrow</span>
                    </span>
                    <span className={showThreatArrow ? 'text-emerald-400' : 'text-slate-500'}>
                      {showThreatArrow ? 'On' : 'Off'}
                    </span>
                  </button>
                </div>

                {/* FEN Copy & Quick Reset */}
                <div className="pt-2 border-t border-slate-800/80 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyFen}
                    className="flex-1 min-h-[44px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5"
                  >
                    {copiedFen ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedFen ? 'Copied FEN' : 'Copy FEN'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveCurrent}
                    className="min-h-[44px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5"
                  >
                    <Bookmark className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Save</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setScanSeed(null);
                      setHistory([]);
                      setLastMove(null);
                      setScanNote(null);
                      setFen(INITIAL_FEN);
                    }}
                    aria-label="Reset to starting position"
                    className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 flex items-center justify-center"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'live' && (
              <LiveOverlay
                fen={fen}
                orientation={orientation}
                lines={analysis.lines}
                depth={analysis.depth}
                isSearching={analysis.isSearching}
                onDetectedPosition={handleLiveDetectedPosition}
                onOpenOnBoard={() => setActiveTab('analyze')}
                onOpenGetApp={() => setShowMobileModal(true)}
              />
            )}

            {activeTab === 'scan' && <BoardScanner onScanComplete={handleScanComplete} />}

            {activeTab === 'edit' && (
              <BoardEditorPanel
                fen={fen}
                orientation={orientation}
                selectedBrush={selectedBrush}
                onSelectBrush={setSelectedBrush}
                onSetSideToMove={(color) => {
                  setScanSeed(null);
                  setFen(toggleFenTurn(fen, color));
                }}
                onFlipBoard={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
                onResetStart={() => {
                  setScanSeed(null);
                  setFen(INITIAL_FEN);
                  setLastMove(null);
                  setScanNote(null);
                }}
                onClearBoard={() => {
                  setScanSeed(null);
                  setFen('8/8/8/8/8/8/8/8 w - - 0 1');
                  setLastMove(null);
                  setScanNote(null);
                }}
                onApplyFen={(newFen) => {
                  setScanSeed(null);
                  setFen(newFen);
                  setLastMove(null);
                  setScanNote(null);
                  setActiveTab('analyze');
                }}
              />
            )}

            {activeTab === 'saved' && (
              <SavedPositionsPanel
                saved={savedPositions}
                onLoadPosition={handleLoadSaved}
                onSaveCurrent={() => {
                  handleSaveCurrent();
                }}
                onDeleteSaved={(id) =>
                  setSavedPositions((prev) => prev.filter((item) => item.id !== id))
                }
              />
            )}
          </section>
        </div>
      </main>

      <OfflineIndicator />
      <MobileAppModal open={showMobileModal} onClose={() => setShowMobileModal(false)} />

      {/* Mobile Bottom Thumb Navigation Bar (64px height) */}
      <nav
        aria-label="Primary mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-[#0B1120]/95 backdrop-blur-md border-t border-slate-800 grid grid-cols-5 items-center"
      >
        {(
          [
            { id: 'analyze', label: 'Board', icon: Play },
            { id: 'live', label: 'Live', icon: ScanLine },
            { id: 'scan', label: 'Scan', icon: Camera },
            { id: 'edit', label: 'Edit', icon: Grid2x2 },
            { id: 'saved', label: 'Saved', icon: Bookmark },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[48px] h-full flex flex-col items-center justify-center gap-1 transition-colors ${
                active ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[11px] font-medium leading-none">{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

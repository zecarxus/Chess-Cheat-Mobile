import { useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { EngineAnalysis, EngineLine, EngineSpeed } from '../types/chess';
import { apiEndpoint } from '../utils/api';
import {
  buildEngineLinesFromPvMap,
  parseUciInfoLine,
  type ParsedUciInfo,
} from './uciParser';

const SPEED_BUDGET_MS: Record<EngineSpeed, number> = {
  quick: 140,
  balanced: 320,
  deep: 750,
};

const MAX_CLIENT_CACHE = 128;
const clientAnalysisCache = new Map<string, EngineAnalysis>();

function getCachedAnalysis(key: string): EngineAnalysis | null {
  const hit = clientAnalysisCache.get(key);
  if (!hit) return null;
  // Refresh LRU order
  clientAnalysisCache.delete(key);
  clientAnalysisCache.set(key, hit);
  return hit;
}

function setCachedAnalysis(key: string, value: EngineAnalysis): void {
  if (clientAnalysisCache.has(key)) {
    clientAnalysisCache.delete(key);
  } else if (clientAnalysisCache.size >= MAX_CLIENT_CACHE) {
    const oldestKey = clientAnalysisCache.keys().next().value;
    if (oldestKey) clientAnalysisCache.delete(oldestKey);
  }
  clientAnalysisCache.set(key, value);
}

export interface SeededEngineAnalysis {
  fen: string;
  lines: EngineLine[];
  depth?: number;
  nodes?: number;
  nps?: number;
  elapsedMs?: number;
  source?: 'stockfish' | 'local' | 'cloud';
}

function getGameOverState(fen: string): EngineAnalysis['gameOver'] {
  try {
    const chess = new Chess(fen);
    if (chess.isCheckmate()) {
      return {
        isOver: true,
        reason: 'checkmate',
        winner: chess.turn() === 'w' ? 'b' : 'w',
      };
    }
    if (chess.isStalemate()) {
      return { isOver: true, reason: 'stalemate', winner: null };
    }
    if (chess.isInsufficientMaterial()) {
      return { isOver: true, reason: 'insufficient', winner: null };
    }
    if (chess.isThreefoldRepetition()) {
      return { isOver: true, reason: 'threefold', winner: null };
    }
    if (chess.isDraw()) {
      return { isOver: true, reason: 'draw', winner: null };
    }
    return { isOver: false, reason: null, winner: null };
  } catch {
    return { isOver: false, reason: null, winner: null };
  }
}

export function useChessEngine(
  fen: string,
  options: {
    speed: EngineSpeed;
    multiPv: number;
    enabled: boolean;
    seededAnalysis?: SeededEngineAnalysis | null;
  }
) {
  const sfWorkerRef = useRef<Worker | null>(null);
  const sfReadyRef = useRef<boolean>(false);
  const sfFailedRef = useRef<boolean>(false);
  const fallbackWorkerRef = useRef<Worker | null>(null);
  const jobIdRef = useRef(0);

  const [analysis, setAnalysis] = useState<EngineAnalysis>({
    fen,
    depth: 0,
    nodes: 0,
    nps: 0,
    elapsedMs: 0,
    source: 'stockfish',
    isSearching: false,
    lines: [],
    gameOver: getGameOverState(fen),
  });

  // Always keep lightweight fallback worker ready for instant ~60ms arrow preview
  useEffect(() => {
    const fb = new Worker(new URL('./chessWorker.ts', import.meta.url), {
      type: 'module',
    });
    fallbackWorkerRef.current = fb;
    return () => {
      fb.terminate();
      fallbackWorkerRef.current = null;
    };
  }, []);

  // Initialize Stockfish 15 WASM Web Worker when SharedArrayBuffer is available
  useEffect(() => {
    const hasSab =
      typeof SharedArrayBuffer !== 'undefined' &&
      (typeof crossOriginIsolated === 'undefined' || crossOriginIsolated);

    if (!hasSab) {
      sfFailedRef.current = true;
      return;
    }

    try {
      const sf = new Worker('/stockfish/stockfish.js');
      sfWorkerRef.current = sf;
      sfReadyRef.current = false;

      const onBoot = (e: MessageEvent<string>) => {
        const line = typeof e.data === 'string' ? e.data.trim() : '';
        if (line === 'uciok') {
          sf.postMessage('setoption name Threads value 1');
          sf.postMessage('setoption name Hash value 32');
          sf.postMessage('isready');
        } else if (line === 'readyok') {
          sfReadyRef.current = true;
        }
      };

      const onError = () => {
        sfFailedRef.current = true;
        sfReadyRef.current = false;
        try {
          sf.terminate();
        } catch {
          // Ignore terminate error
        }
        sfWorkerRef.current = null;
      };

      sf.addEventListener('message', onBoot);
      sf.addEventListener('error', onError);
      sf.postMessage('uci');

      return () => {
        sf.removeEventListener('message', onBoot);
        sf.removeEventListener('error', onError);
        sf.terminate();
        sfWorkerRef.current = null;
        sfReadyRef.current = false;
      };
    } catch {
      sfFailedRef.current = true;
    }
  }, []);

  useEffect(() => {
    const gameOver = getGameOverState(fen);
    if (!options.enabled || gameOver.isOver) {
      setAnalysis({
        fen,
        depth: 0,
        nodes: 0,
        nps: 0,
        elapsedMs: 0,
        source: 'stockfish',
        isSearching: false,
        lines: [],
        gameOver,
      });
      return;
    }

    const cacheKey = `${fen}|${options.speed}|${options.multiPv}`;
    const cached = getCachedAnalysis(cacheKey);
    if (cached && cached.lines.length > 0) {
      setAnalysis({ ...cached, gameOver, isSearching: false });
      return;
    }

    const seeded = options.seededAnalysis;
    if (seeded && seeded.fen === fen && seeded.lines.length > 0) {
      const seededState: EngineAnalysis = {
        fen,
        depth: seeded.depth ?? 10,
        nodes: seeded.nodes ?? 0,
        nps: seeded.nps ?? 0,
        elapsedMs: seeded.elapsedMs ?? 0,
        source: seeded.source ?? 'stockfish',
        isSearching: false,
        lines: seeded.lines.slice(0, options.multiPv),
        gameOver,
      };
      setAnalysis(seededState);
      if (seeded.lines.length >= options.multiPv && options.speed !== 'deep') {
        setCachedAnalysis(cacheKey, seededState);
        return;
      }
      // If user wants more lines or deep search, keep seeded arrow on screen immediately while refining
    }

    const jobId = ++jobIdRef.current;
    const budgetMs = SPEED_BUDGET_MS[options.speed];
    const sideToMove: 'w' | 'b' = fen.split(' ')[1] === 'b' ? 'b' : 'w';
    const engineAbortController = new AbortController();
    const cloudAbortController = new AbortController();

    const hasSeededLines = Boolean(seeded && seeded.fen === fen && seeded.lines.length > 0);
    if (!hasSeededLines) {
      // Clear stale arrows from previous position immediately so arrows never freeze/lag behind
      setAnalysis({
        fen,
        depth: 0,
        nodes: 0,
        nps: 0,
        elapsedMs: 0,
        source: 'stockfish',
        isSearching: true,
        lines: [],
        gameOver,
      });
    }

    let sfStartedInWorker = false;
    let sfGotOutput = false;
    let serverRequestStarted = false;
    let sfWatchdogTimer: number | null = null;
    const sfWorker = sfWorkerRef.current;
    const pvMap = new Map<number, ParsedUciInfo>();
    const startedAt = performance.now();
    let maxDepth = 0;
    let maxNodes = 0;
    let maxNps = 0;
    let lastEmitAt = 0;

    const triggerServerBestMove = () => {
      if (serverRequestStarted) return;
      serverRequestStarted = true;
      let bestMoveUrl = '';
      try {
        bestMoveUrl = apiEndpoint('/api/best-move');
      } catch {
        bestMoveUrl = '';
      }
      if (!bestMoveUrl) return;

      fetch(bestMoveUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fen,
          timeBudgetMs: budgetMs,
          multiPv: options.multiPv,
        }),
        signal: engineAbortController.signal,
      })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              engine?: string;
              depth?: number;
              nodes?: number;
              nps?: number;
              elapsedMs?: number;
              lines?: EngineLine[];
            } | null
          ) => {
            if (!data || !Array.isArray(data.lines) || data.lines.length === 0) return;
            if (jobIdRef.current !== jobId) return;
            const nextState: EngineAnalysis = {
              fen,
              depth: data.depth ?? 10,
              nodes: data.nodes ?? 0,
              nps: data.nps ?? 0,
              elapsedMs: data.elapsedMs ?? Math.max(1, Math.round(performance.now() - startedAt)),
              source: data.engine === 'stockfish15' || data.engine === 'stockfish-15' ? 'stockfish' : 'local',
              isSearching: false,
              lines: data.lines,
              gameOver,
            };
            setCachedAnalysis(cacheKey, nextState);
            setAnalysis((prev) => {
              if (prev.source === 'cloud' && prev.fen === fen) return prev;
              return nextState;
            });
          }
        )
        .catch(() => {
          if (jobIdRef.current === jobId) {
            setAnalysis((prev) => ({ ...prev, isSearching: false }));
          }
        });
    };

    const handleSfMessage = (e: MessageEvent<string>) => {
      if (jobIdRef.current !== jobId) return;
      const line = typeof e.data === 'string' ? e.data.trim() : '';
      if (!line) return;

      if (line.startsWith('info ')) {
        sfGotOutput = true;
        const parsed = parseUciInfoLine(line, sideToMove);
        if (!parsed) return;
        const existing = pvMap.get(parsed.multipv);
        if (
          !existing ||
          parsed.depth > existing.depth ||
          (parsed.depth === existing.depth && !parsed.isBound)
        ) {
          pvMap.set(parsed.multipv, parsed);
        }
        if (parsed.depth > maxDepth) maxDepth = parsed.depth;
        if (parsed.nodes > maxNodes) maxNodes = parsed.nodes;
        if (parsed.nps > maxNps) maxNps = parsed.nps;

        const now = performance.now();
        if (now - lastEmitAt > 55) {
          lastEmitAt = now;
          const lines = buildEngineLinesFromPvMap(fen, pvMap, options.multiPv);
          if (lines.length > 0) {
            setAnalysis((prev) => {
              if (prev.source === 'cloud' && prev.fen === fen) return prev;
              return {
                fen,
                depth: maxDepth,
                nodes: maxNodes,
                nps: maxNps,
                elapsedMs: Math.max(1, Math.round(now - startedAt)),
                source: 'stockfish',
                isSearching: true,
                lines,
                gameOver,
              };
            });
          }
        }
      } else if (line.startsWith('bestmove ')) {
        sfGotOutput = true;
        if (sfWatchdogTimer !== null) {
          window.clearTimeout(sfWatchdogTimer);
          sfWatchdogTimer = null;
        }
        const lines = buildEngineLinesFromPvMap(fen, pvMap, options.multiPv);
        setAnalysis((prev) => {
          if (prev.source === 'cloud' && prev.fen === fen) return prev;
          const finalLines = lines.length > 0 ? lines : prev.lines;
          const nextState: EngineAnalysis = {
            fen,
            depth: maxDepth || prev.depth,
            nodes: maxNodes || prev.nodes,
            nps: maxNps || prev.nps,
            elapsedMs: Math.max(1, Math.round(performance.now() - startedAt)),
            source: 'stockfish',
            isSearching: false,
            lines: finalLines,
            gameOver,
          };
          if (finalLines.length > 0) {
            setCachedAnalysis(cacheKey, nextState);
          }
          return nextState;
        });
      }
    };

    if (sfWorker && !sfFailedRef.current) {
      sfStartedInWorker = true;
      sfWorker.addEventListener('message', handleSfMessage);
      sfWorker.postMessage('stop');
      sfWorker.postMessage(`setoption name MultiPV value ${options.multiPv}`);
      sfWorker.postMessage(`position fen ${fen}`);
      sfWorker.postMessage(`go movetime ${budgetMs}`);

      // If browser WASM worker stalls or fails to respond quickly, fall back to warmed server Stockfish 15
      sfWatchdogTimer = window.setTimeout(() => {
        if (jobIdRef.current !== jobId) return;
        if (!sfGotOutput) {
          sfFailedRef.current = true;
          triggerServerBestMove();
        }
      }, 420);
    }

    // Ultra-fast (~65ms) client worker preview so an arrow snaps onto the board immediately while Stockfish finishes
    const fbWorker = fallbackWorkerRef.current;
    const handleFbMessage = (
      e: MessageEvent<{
        jobId: number;
        done?: boolean;
        depth?: number;
        nodes?: number;
        nps?: number;
        elapsedMs?: number;
        lines?: EngineLine[];
        error?: string;
      }>
    ) => {
      if (e.data.jobId !== jobId) return;
      if (e.data.error) return;
      setAnalysis((prev) => {
        if (
          (prev.source === 'cloud' || prev.source === 'stockfish') &&
          prev.fen === fen &&
          prev.lines.length > 0
        ) {
          return prev;
        }
        return {
          fen,
          depth: e.data.depth ?? prev.depth,
          nodes: e.data.nodes ?? prev.nodes,
          nps: e.data.nps ?? prev.nps,
          elapsedMs: e.data.elapsedMs ?? prev.elapsedMs,
          source: 'local',
          isSearching: prev.isSearching,
          lines: e.data.lines ?? prev.lines,
          gameOver,
        };
      });
    };

    if (fbWorker && !hasSeededLines) {
      fbWorker.addEventListener('message', handleFbMessage);
      fbWorker.postMessage({
        jobId,
        fen,
        timeBudgetMs: sfStartedInWorker ? 65 : 85,
        multiPv: options.multiPv,
      });
    }

    if (!sfStartedInWorker) {
      triggerServerBestMove();
    }

    // Optional Lichess Cloud Eval enhancement when online (non-blocking)
    const cloudTimeout = window.setTimeout(() => cloudAbortController.abort(), 1100);
    if (typeof navigator !== 'undefined' && navigator.onLine && !hasSeededLines) {
      fetch(
        `https://lichess.org/api/cloud-eval?fen=${encodeURIComponent(fen)}&multiPv=${options.multiPv}`,
        { signal: cloudAbortController.signal }
      )
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              depth?: number;
              knodes?: number;
              pvs?: Array<{ moves: string; cp?: number; mate?: number }>;
            } | null
          ) => {
            if (!data || !Array.isArray(data.pvs) || data.pvs.length === 0) return;
            if (jobIdRef.current !== jobId) return;

            const cloudLines: EngineLine[] = [];
            data.pvs.slice(0, options.multiPv).forEach((pv, idx) => {
              const uciMoves = pv.moves.trim().split(/\s+/).filter(Boolean);
              if (uciMoves.length === 0) return;
              const chess = new Chess(fen);
              const pvSan: string[] = [];
              for (const u of uciMoves.slice(0, 6)) {
                try {
                  const mv = chess.move({
                    from: u.slice(0, 2),
                    to: u.slice(2, 4),
                    promotion: u[4] || undefined,
                  });
                  if (!mv) break;
                  pvSan.push(mv.san);
                } catch {
                  break;
                }
              }
              if (pvSan.length === 0) return;
              const firstUci = uciMoves[0];
              cloudLines.push({
                rank: idx + 1,
                uci: firstUci,
                san: pvSan[0],
                from: firstUci.slice(0, 2),
                to: firstUci.slice(2, 4),
                promotion: firstUci[4] || undefined,
                scoreCp:
                  typeof pv.cp === 'number'
                    ? pv.cp
                    : pv.mate
                      ? pv.mate > 0
                        ? 30000
                        : -30000
                      : 0,
                mateIn: typeof pv.mate === 'number' ? pv.mate : null,
                pvSan,
                pvUci: uciMoves.slice(0, 6),
              });
            });

            if (cloudLines.length > 0 && jobIdRef.current === jobId) {
              const cloudState: EngineAnalysis = {
                fen,
                depth: data.depth ?? 30,
                nodes: (data.knodes ?? 1000) * 1000,
                nps: 0,
                elapsedMs: Math.max(1, Math.round(performance.now() - startedAt)),
                source: 'cloud',
                isSearching: false,
                lines: cloudLines,
                gameOver,
              };
              setCachedAnalysis(cacheKey, cloudState);
              setAnalysis(cloudState);
            }
          }
        )
        .catch(() => {
          // Stockfish 15 handles it cleanly
        })
        .finally(() => {
          window.clearTimeout(cloudTimeout);
        });
    } else {
      window.clearTimeout(cloudTimeout);
    }

    return () => {
      if (sfWatchdogTimer !== null) {
        window.clearTimeout(sfWatchdogTimer);
      }
      if (sfStartedInWorker && sfWorker) {
        sfWorker.removeEventListener('message', handleSfMessage);
        sfWorker.postMessage('stop');
      }
      if (fbWorker) {
        fbWorker.removeEventListener('message', handleFbMessage);
      }
      engineAbortController.abort();
      cloudAbortController.abort();
      window.clearTimeout(cloudTimeout);
    };
  }, [fen, options.speed, options.multiPv, options.enabled, options.seededAnalysis]);

  return analysis;
}

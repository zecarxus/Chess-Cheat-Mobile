import { useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { EngineAnalysis, EngineLine, EngineSpeed } from '../types/chess';

const SPEED_BUDGET_MS: Record<EngineSpeed, number> = {
  quick: 350,
  balanced: 1100,
  deep: 2600,
};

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
  options: { speed: EngineSpeed; multiPv: number; enabled: boolean }
) {
  const workerRef = useRef<Worker | null>(null);
  const jobIdRef = useRef(0);

  const [analysis, setAnalysis] = useState<EngineAnalysis>({
    fen,
    depth: 0,
    nodes: 0,
    nps: 0,
    elapsedMs: 0,
    source: 'local',
    isSearching: false,
    lines: [],
    gameOver: getGameOverState(fen),
  });

  useEffect(() => {
    const worker = new Worker(new URL('./chessWorker.ts', import.meta.url), {
      type: 'module',
    });
    workerRef.current = worker;
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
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
        source: 'local',
        isSearching: false,
        lines: [],
        gameOver,
      });
      return;
    }

    const jobId = ++jobIdRef.current;
    const worker = workerRef.current;
    if (!worker) return;

    setAnalysis((prev) => ({
      ...prev,
      fen,
      isSearching: true,
      gameOver,
    }));

    const handleMessage = (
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
      if (e.data.error) {
        setAnalysis((prev) => ({ ...prev, isSearching: false }));
        return;
      }
      setAnalysis((prev) => {
        // Don't overwrite a superior cloud eval with shallower local updates
        if (prev.source === 'cloud' && prev.fen === fen && !e.data.done) {
          return prev;
        }
        return {
          fen,
          depth: e.data.depth ?? prev.depth,
          nodes: e.data.nodes ?? prev.nodes,
          nps: e.data.nps ?? prev.nps,
          elapsedMs: e.data.elapsedMs ?? prev.elapsedMs,
          source: 'local',
          isSearching: !e.data.done,
          lines: e.data.lines ?? prev.lines,
          gameOver,
        };
      });
    };

    worker.addEventListener('message', handleMessage);
    worker.postMessage({
      jobId,
      fen,
      timeBudgetMs: SPEED_BUDGET_MS[options.speed],
      multiPv: options.multiPv,
    });

    // Optional Lichess Cloud Eval enhancement when online
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 1400);

    if (typeof navigator !== 'undefined' && navigator.onLine) {
      fetch(
        `https://lichess.org/api/cloud-eval?fen=${encodeURIComponent(fen)}&multiPv=${options.multiPv}`,
        { signal: controller.signal }
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((data: {
          depth?: number;
          knodes?: number;
          pvs?: Array<{ moves: string; cp?: number; mate?: number }>;
        } | null) => {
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
              scoreCp: typeof pv.cp === 'number' ? pv.cp : pv.mate ? (pv.mate > 0 ? 30000 : -30000) : 0,
              mateIn: typeof pv.mate === 'number' ? pv.mate : null,
              pvSan,
              pvUci: uciMoves.slice(0, 6),
            });
          });

          if (cloudLines.length > 0 && jobIdRef.current === jobId) {
            setAnalysis({
              fen,
              depth: data.depth ?? 30,
              nodes: (data.knodes ?? 1000) * 1000,
              nps: 0,
              elapsedMs: 120,
              source: 'cloud',
              isSearching: false,
              lines: cloudLines,
              gameOver,
            });
          }
        })
        .catch(() => {
          // Offline or position not in cloud table -> local engine handles it cleanly
        })
        .finally(() => {
          window.clearTimeout(timeout);
        });
    } else {
      window.clearTimeout(timeout);
    }

    return () => {
      worker.removeEventListener('message', handleMessage);
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [fen, options.speed, options.multiPv, options.enabled]);

  return analysis;
}

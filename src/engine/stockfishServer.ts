import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import {
  buildEngineLinesFromPvMap,
  parseUciInfoLine,
  type ParsedUciInfo,
} from './uciParser.ts';
import { searchBestMoves, type SearchProgress } from './fastSearch.ts';

export type StockfishResult = SearchProgress & { engine: 'stockfish15' | 'fallback' };

interface SearchJob {
  fen: string;
  timeBudgetMs: number;
  multiPv: number;
  cacheKey: string;
  resolve: (result: StockfishResult) => void;
}

class Stockfish15Pool {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private isReady = false;
  private initPromise: Promise<void> | null = null;
  private queue: SearchJob[] = [];
  private cache = new Map<string, StockfishResult>();
  private activeJob: {
    job: SearchJob;
    sideToMove: 'w' | 'b';
    startedAt: number;
    pvMap: Map<number, ParsedUciInfo>;
    maxDepth: number;
    maxNodes: number;
    maxNps: number;
    timer: NodeJS.Timeout;
  } | null = null;

  public warmUp(): void {
    this.ensureStarted().catch(() => {
      // Non-fatal: fallback will handle if Stockfish cannot boot
    });
  }

  private ensureStarted(): Promise<void> {
    if (this.proc && this.isReady) {
      return Promise.resolve();
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = new Promise<void>((resolve, reject) => {
      const runnerPath = path.resolve(process.cwd(), 'scripts/stockfish15-runner.cjs');
      const child = spawn(process.execPath, [runnerPath], {
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      this.proc = child;
      this.isReady = false;

      const bootTimer = setTimeout(() => {
        if (!this.isReady) {
          this.destroyProc();
          reject(new Error('Stockfish 15 initialization timed out'));
        }
      }, 6000);

      const rl = readline.createInterface({ input: child.stdout });
      rl.on('line', (rawLine) => {
        const line = rawLine.trim();
        if (!line) return;

        if (line === 'uciok') {
          child.stdin.write('setoption name Threads value 1\n');
          child.stdin.write('setoption name Hash value 32\n');
          child.stdin.write('isready\n');
          return;
        }

        if (line === 'readyok' && !this.isReady) {
          clearTimeout(bootTimer);
          this.isReady = true;
          this.initPromise = null;
          resolve();
          return;
        }

        this.handleEngineLine(line);
      });

      child.stderr.on('data', () => {
        // Ignore WASM pthread diagnostic messages
      });

      child.on('exit', () => {
        clearTimeout(bootTimer);
        this.proc = null;
        this.isReady = false;
        this.initPromise = null;
        if (this.activeJob) {
          const { job, timer } = this.activeJob;
          clearTimeout(timer);
          this.activeJob = null;
          const fallback = searchBestMoves(job.fen, {
            timeBudgetMs: Math.min(250, job.timeBudgetMs),
            multiPv: job.multiPv,
          });
          job.resolve({ ...fallback, engine: 'fallback' });
        }
        reject(new Error('Stockfish 15 process exited'));
      });

      child.stdin.write('uci\n');
    }).catch((err) => {
      this.initPromise = null;
      throw err;
    });

    return this.initPromise;
  }

  private destroyProc() {
    if (this.proc) {
      try {
        this.proc.kill('SIGKILL');
      } catch {
        // Ignore kill error
      }
      this.proc = null;
      this.isReady = false;
    }
  }

  private handleEngineLine(line: string) {
    const active = this.activeJob;
    if (!active) return;

    if (line.startsWith('info ')) {
      const parsed = parseUciInfoLine(line, active.sideToMove);
      if (parsed) {
        const existing = active.pvMap.get(parsed.multipv);
        if (
          !existing ||
          parsed.depth > existing.depth ||
          (parsed.depth === existing.depth && !parsed.isBound)
        ) {
          active.pvMap.set(parsed.multipv, parsed);
        }
        if (parsed.depth > active.maxDepth) active.maxDepth = parsed.depth;
        if (parsed.nodes > active.maxNodes) active.maxNodes = parsed.nodes;
        if (parsed.nps > active.maxNps) active.maxNps = parsed.nps;
      }
      return;
    }

    if (line.startsWith('bestmove ')) {
      this.finishActiveJob();
    }
  }

  private setCache(key: string, value: StockfishResult) {
    if (this.cache.size >= 256) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(key, value);
  }

  private finishActiveJob() {
    const active = this.activeJob;
    if (!active) return;
    clearTimeout(active.timer);
    this.activeJob = null;

    const elapsedMs = Math.max(1, Date.now() - active.startedAt);
    const lines = buildEngineLinesFromPvMap(
      active.job.fen,
      active.pvMap,
      active.job.multiPv
    );

    if (lines.length === 0) {
      const fallback = searchBestMoves(active.job.fen, {
        timeBudgetMs: Math.min(250, active.job.timeBudgetMs),
        multiPv: active.job.multiPv,
      });
      active.job.resolve({ ...fallback, engine: 'fallback' });
    } else {
      const result: StockfishResult = {
        depth: active.maxDepth || 1,
        nodes: active.maxNodes || 1,
        nps:
          active.maxNps ||
          Math.round(((active.maxNodes || 1) / elapsedMs) * 1000),
        elapsedMs,
        lines,
        engine: 'stockfish15',
      };
      this.setCache(active.job.cacheKey, result);
      active.job.resolve(result);
    }

    this.pumpQueue();
  }

  private async pumpQueue() {
    if (this.activeJob || this.queue.length === 0) return;
    const job = this.queue.shift()!;

    const cached = this.cache.get(job.cacheKey);
    if (cached) {
      job.resolve({ ...cached, elapsedMs: 1 });
      this.pumpQueue();
      return;
    }

    try {
      await this.ensureStarted();
    } catch {
      const fallback = searchBestMoves(job.fen, {
        timeBudgetMs: Math.min(250, job.timeBudgetMs),
        multiPv: job.multiPv,
      });
      job.resolve({ ...fallback, engine: 'fallback' });
      this.pumpQueue();
      return;
    }

    if (!this.proc) {
      const fallback = searchBestMoves(job.fen, {
        timeBudgetMs: Math.min(250, job.timeBudgetMs),
        multiPv: job.multiPv,
      });
      job.resolve({ ...fallback, engine: 'fallback' });
      this.pumpQueue();
      return;
    }

    const sideToMove: 'w' | 'b' = job.fen.split(' ')[1] === 'b' ? 'b' : 'w';
    const maxBudget = Math.max(100, Math.min(2000, job.timeBudgetMs));

    const timer = setTimeout(() => {
      if (this.activeJob?.job === job) {
        try {
          this.proc?.stdin.write('stop\n');
        } catch {
          this.finishActiveJob();
        }
        setTimeout(() => {
          if (this.activeJob?.job === job) {
            this.finishActiveJob();
          }
        }, 350);
      }
    }, maxBudget + 900);

    this.activeJob = {
      job,
      sideToMove,
      startedAt: Date.now(),
      pvMap: new Map(),
      maxDepth: 0,
      maxNodes: 0,
      maxNps: 0,
      timer,
    };

    this.proc.stdin.write(`setoption name MultiPV value ${job.multiPv}\n`);
    this.proc.stdin.write(`position fen ${job.fen}\n`);
    this.proc.stdin.write(`go movetime ${maxBudget}\n`);
  }

  public analyze(
    fen: string,
    opts: { timeBudgetMs?: number; multiPv?: number } = {}
  ): Promise<StockfishResult> {
    const timeBudgetMs = Math.max(100, Math.min(2000, opts.timeBudgetMs ?? 350));
    const multiPv = Math.max(1, Math.min(3, Math.round(opts.multiPv ?? 1)));
    const bucket = Math.round(timeBudgetMs / 100) * 100;
    const cacheKey = `${fen}|${multiPv}|${bucket}`;

    const cached = this.cache.get(cacheKey);
    if (cached) {
      return Promise.resolve({ ...cached, elapsedMs: 1 });
    }

    return new Promise((resolve) => {
      if (this.queue.length > 4) {
        const dropped = this.queue.shift();
        if (dropped) {
          const fallback = searchBestMoves(dropped.fen, {
            timeBudgetMs: 180,
            multiPv: dropped.multiPv,
          });
          dropped.resolve({ ...fallback, engine: 'fallback' });
        }
      }
      this.queue.push({ fen, timeBudgetMs, multiPv, cacheKey, resolve });
      this.pumpQueue();
    });
  }
}

const pool = new Stockfish15Pool();

export function warmUpStockfish15(): void {
  pool.warmUp();
}

export function analyzeWithStockfish15(
  fen: string,
  opts: { timeBudgetMs?: number; multiPv?: number } = {}
) {
  return pool.analyze(fen, opts);
}

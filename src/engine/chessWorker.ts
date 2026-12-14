import { searchBestMoves } from './fastSearch.ts';

let currentJobId = 0;

self.onmessage = (
  e: MessageEvent<{ jobId: number; fen: string; timeBudgetMs: number; multiPv: number }>
) => {
  const { jobId, fen, timeBudgetMs, multiPv } = e.data;
  currentJobId = jobId;

  try {
    const finalResult = searchBestMoves(fen, {
      timeBudgetMs,
      multiPv,
      shouldAbort: () => currentJobId !== jobId,
      onProgress: (progress) => {
        if (currentJobId !== jobId) return;
        self.postMessage({
          jobId,
          done: false,
          ...progress,
        });
      },
    });

    if (currentJobId === jobId) {
      self.postMessage({
        jobId,
        done: true,
        ...finalResult,
      });
    }
  } catch {
    self.postMessage({ jobId, error: 'Invalid FEN position' });
  }
};

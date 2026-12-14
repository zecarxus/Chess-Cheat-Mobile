import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { GoogleGenAI, MediaResolution, ThinkingLevel, Type } from '@google/genai';
import { Chess, validateFen } from 'chess.js';
import { analyzeWithStockfish15, warmUpStockfish15 } from './src/engine/stockfishServer.ts';
import { buildZipArchive } from './src/utils/zipBuilder.ts';
import { buildAndroidOverlayProjectFiles } from './src/utils/androidProjectTemplate.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function createRateLimiter(windowMs: number, maxRequests: number, message: string) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  let checks = 0;
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    checks += 1;
    if (checks % 500 === 0) {
      for (const [client, value] of buckets) {
        if (value.resetAt <= now) buckets.delete(client);
      }
    }
    if (bucket.count > maxRequests) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      res.status(429).json({ error: message });
      return;
    }
    next();
  };
}

const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const VALID_PIECES = new Set([
  'P', 'N', 'B', 'R', 'Q', 'K',
  'p', 'n', 'b', 'r', 'q', 'k',
  '.',
]);

function rowsToFenPlacement(
  visualRows: string[],
  bottomColor: 'white' | 'black'
): string {
  // Normalize 8 rows of 8 chars
  const grid = visualRows.slice(0, 8).map((row) => {
    const cleaned = row
      .replace(/[^PNBRQKpnbrqk.]/g, '.')
      .padEnd(8, '.')
      .slice(0, 8);
    return Array.from(cleaned, (ch) => (VALID_PIECES.has(ch) ? ch : '.'));
  });
  while (grid.length < 8) {
    grid.push(['.', '.', '.', '.', '.', '.', '.', '.']);
  }

  // If bottom of image is Black, visual top-left is h1, so reverse both rows and cols
  const standardGrid =
    bottomColor === 'black'
      ? grid
          .slice()
          .reverse()
          .map((r) => r.slice().reverse())
      : grid;

  return standardGrid
    .map((row) => {
      let fenRow = '';
      let emptyCount = 0;
      for (const cell of row) {
        if (cell === '.') {
          emptyCount += 1;
        } else {
          if (emptyCount > 0) {
            fenRow += String(emptyCount);
            emptyCount = 0;
          }
          fenRow += cell;
        }
      }
      if (emptyCount > 0) {
        fenRow += String(emptyCount);
      }
      return fenRow;
    })
    .join('/');
}

function inferCastlingRights(placement: string): string {
  const ranks = placement.split('/');
  if (ranks.length !== 8) return '-';

  const expand = (r: string) => {
    let out = '';
    for (const c of r) {
      if (c >= '1' && c <= '8') {
        out += '.'.repeat(Number(c));
      } else {
        out += c;
      }
    }
    return out;
  };

  const rank8 = expand(ranks[0]);
  const rank1 = expand(ranks[7]);
  let rights = '';
  if (rank1[4] === 'K') {
    if (rank1[7] === 'R') rights += 'K';
    if (rank1[0] === 'R') rights += 'Q';
  }
  if (rank8[4] === 'k') {
    if (rank8[7] === 'r') rights += 'k';
    if (rank8[0] === 'r') rights += 'q';
  }
  return rights || '-';
}

function extractJsonObject(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    return cleaned.slice(start, end + 1);
  }
  return cleaned || '{}';
}

async function startServer() {
  const app = express();
  warmUpStockfish15();
  app.set('trust proxy', 1);
  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'rooksight-api',
      engine: 'stockfish-15',
      scanConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  const scanRateLimit = createRateLimiter(60_000, 60, 'Too many board scans. Wait a minute and try again.');
  const moveRateLimit = createRateLimiter(60_000, 120, 'Too many analysis requests. Wait a moment and try again.');

  app.post('/api/scan-board', scanRateLimit, async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'GEMINI_API_KEY is not configured in environment secrets.',
        });
        return;
      }

      const body = req.body as {
        imageBase64?: unknown;
        mimeType?: unknown;
        perspectiveHint?: unknown;
        includeBestMove?: unknown;
        timeBudgetMs?: unknown;
        multiPv?: unknown;
      };

      if (typeof body?.imageBase64 !== 'string' || body.imageBase64.length < 32) {
        res.status(400).json({ error: 'Invalid or missing board image data.' });
        return;
      }

      const rawBase64 = body.imageBase64.includes(',')
        ? body.imageBase64.split(',')[1]
        : body.imageBase64;

      const mimeType =
        typeof body.mimeType === 'string' && ALLOWED_MIME.has(body.mimeType)
          ? body.mimeType === 'image/jpg'
            ? 'image/jpeg'
            : body.mimeType
          : 'image/jpeg';

      const perspectiveHint =
        body.perspectiveHint === 'white' || body.perspectiveHint === 'black'
          ? body.perspectiveHint
          : 'auto';

      const includeBestMove = body.includeBestMove === true;
      const moveBudgetMs =
        typeof body.timeBudgetMs === 'number'
          ? Math.max(120, Math.min(1200, body.timeBudgetMs))
          : 300;
      const moveMultiPv =
        typeof body.multiPv === 'number'
          ? Math.max(1, Math.min(3, Math.round(body.multiPv)))
          : 2;

      const prompt = [
        'Transcribe the 8x8 chessboard into visualRows (8 strings top-to-bottom, 8 chars left-to-right: PNBRQK for White, pnbrqk for Black, . for empty).',
        perspectiveHint === 'auto'
          ? 'Set bottomColor to "white" if rank 1 is at bottom, or "black" if rank 8 is at bottom.'
          : `Bottom edge is ${perspectiveHint}.`,
        'Estimate sideToMove ("w" or "b"), confidence (0-1), and a brief 5-word summary.',
      ].join(' ');

      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const baseConfig = {
        systemInstruction:
          'Chessboard OCR engine. Return strictly valid JSON matching the schema.',
        responseMimeType: 'application/json',
        mediaResolution: MediaResolution.MEDIA_RESOLUTION_MEDIUM,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            visualRows: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description:
                '8 strings top-to-bottom, 8 chars each from PNBRQKpnbrqk.',
            },
            bottomColor: {
              type: Type.STRING,
              description: '"white" or "black".',
            },
            sideToMove: {
              type: Type.STRING,
              description: '"w" or "b".',
            },
            confidence: {
              type: Type.NUMBER,
              description: 'Confidence 0-1.',
            },
            summary: {
              type: Type.STRING,
              description: 'Brief 5-word summary.',
            },
          },
          required: ['visualRows', 'bottomColor', 'sideToMove', 'confidence', 'summary'],
        },
      };

      const contents = {
        parts: [
          {
            inlineData: {
              mimeType,
              data: rawBase64,
            },
          },
          { text: prompt },
        ],
      };

      const primaryModel = process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';
      const modelsToTry = [
        primaryModel,
        primaryModel,
        ...(primaryModel === 'gemini-4-hydrogen' ? [] : ['gemini-4-hydrogen']),
        'gemini-3.5-flash-lite',
      ];
      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
      let lastErr: unknown = null;

      for (let attempt = 0; attempt < modelsToTry.length; attempt++) {
        const model = modelsToTry[attempt];
        const thinkingConfig =
          model === 'gemini-3.5-flash-lite'
            ? { thinkingLevel: ThinkingLevel.MINIMAL }
            : { thinkingLevel: ThinkingLevel.LOW };
        try {
          response = await ai.models.generateContent({
            model,
            contents,
            config: { ...baseConfig, thinkingConfig },
          });
          break;
        } catch (err) {
          lastErr = err;
          const msg = err instanceof Error ? err.message : String(err);
          const isTransient =
            msg.includes('503') ||
            msg.includes('UNAVAILABLE') ||
            msg.includes('429') ||
            msg.includes('overloaded');
          if (!isTransient || attempt === modelsToTry.length - 1) {
            throw err;
          }
          await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        }
      }

      if (!response) {
        throw lastErr ?? new Error('No response from board scanner.');
      }

      const rawText = extractJsonObject(response.text ?? '{}');
      const parsed = JSON.parse(rawText) as {
        visualRows?: string[];
        bottomColor?: string;
        sideToMove?: string;
        confidence?: number;
        summary?: string;
      };

      if (!Array.isArray(parsed.visualRows) || parsed.visualRows.length !== 8) {
        res.status(422).json({
          error: 'Could not detect a complete 8x8 chessboard in this image. Try cropping closer to the board.',
        });
        return;
      }

      const bottomColor: 'white' | 'black' =
        parsed.bottomColor === 'black' ? 'black' : 'white';
      const sideToMove: 'w' | 'b' = parsed.sideToMove === 'b' ? 'b' : 'w';
      const placement = rowsToFenPlacement(parsed.visualRows, bottomColor);
      const castling = inferCastlingRights(placement);
      let fen = `${placement} ${sideToMove} ${castling} - 0 1`;

      let validation = validateFen(fen);
      let warning: string | null = null;

      // Try testing with Chess constructor to ensure legal movegen works
      if (!validation.ok) {
        // Fallback: clear castling rights in case that caused a mismatch
        const fallbackFen = `${placement} ${sideToMove} - - 0 1`;
        const fallbackCheck = validateFen(fallbackFen);
        if (fallbackCheck.ok) {
          fen = fallbackFen;
          validation = fallbackCheck;
        } else {
          warning = validation.error || 'Position needs minor manual adjustment in the editor.';
        }
      } else {
        try {
          new Chess(fen);
        } catch (err) {
          warning = err instanceof Error ? err.message : 'Check king placement or side to move.';
        }
      }

      let solvePayload: Record<string, unknown> = {};
      if (includeBestMove && validation.ok) {
        try {
          const sfResult = await analyzeWithStockfish15(fen, {
            timeBudgetMs: moveBudgetMs,
            multiPv: moveMultiPv,
          });
          const top = sfResult.lines[0];
          const evalLabel = top
            ? top.mateIn !== null
              ? top.mateIn > 0
                ? `M${top.mateIn}`
                : `-M${Math.abs(top.mateIn)}`
              : `${top.scoreCp > 0 ? '+' : ''}${(top.scoreCp / 100).toFixed(1)}`
            : '0.0';
          solvePayload = {
            engine: sfResult.engine,
            depth: sfResult.depth,
            nodes: sfResult.nodes,
            nps: sfResult.nps,
            elapsedMs: sfResult.elapsedMs,
            bestMove: top ? { ...top, evalLabel } : null,
            lines: sfResult.lines,
          };
        } catch {
          // Non-fatal: client can still run local engine if solve failed
        }
      }

      res.json({
        fen,
        orientation: bottomColor,
        sideToMove,
        confidence: typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : 0.85,
        summary: typeof parsed.summary === 'string' ? parsed.summary : 'Board scanned successfully.',
        valid: validation.ok,
        warning,
        ...solvePayload,
      });
    } catch (err: unknown) {
      const rawMessage = err instanceof Error ? err.message : 'Board scan failed.';
      let friendlyMessage = rawMessage;
      let status = 500;
      if (rawMessage.includes('503') || rawMessage.includes('UNAVAILABLE')) {
        status = 503;
        friendlyMessage = 'Board vision service is temporarily busy. Please tap Scan again in a moment.';
      } else if (rawMessage.includes('429') || rawMessage.includes('RESOURCE_EXHAUSTED')) {
        status = 429;
        friendlyMessage = 'Rate limit reached. Wait a few seconds and try scanning again.';
      } else if (rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('403')) {
        status = 403;
        friendlyMessage = 'Check GEMINI_API_KEY in Settings > Secrets.';
      }
      console.error('Scan board error:', rawMessage);
      res.status(status).json({ error: friendlyMessage });
    }
  });

  app.post('/api/best-move', moveRateLimit, async (req, res) => {
    try {
      const body = req.body as {
        fen?: unknown;
        timeBudgetMs?: unknown;
        multiPv?: unknown;
      };
      if (typeof body?.fen !== 'string' || !body.fen.trim()) {
        res.status(400).json({ error: 'Missing FEN string.' });
        return;
      }
      const check = validateFen(body.fen);
      if (!check.ok) {
        res.status(400).json({ error: check.error || 'Invalid FEN position.' });
        return;
      }
      const timeBudgetMs =
        typeof body.timeBudgetMs === 'number'
          ? Math.max(150, Math.min(2500, body.timeBudgetMs))
          : 650;
      const multiPv =
        typeof body.multiPv === 'number'
          ? Math.max(1, Math.min(3, Math.round(body.multiPv)))
          : 1;

      const result = await analyzeWithStockfish15(body.fen, { timeBudgetMs, multiPv });
      const top = result.lines[0];
      const evalLabel = top
        ? top.mateIn !== null
          ? top.mateIn > 0
            ? `M${top.mateIn}`
            : `-M${Math.abs(top.mateIn)}`
          : `${top.scoreCp > 0 ? '+' : ''}${(top.scoreCp / 100).toFixed(1)}`
        : '0.0';

      res.json({
        engine: result.engine,
        depth: result.depth,
        nodes: result.nodes,
        nps: result.nps,
        elapsedMs: result.elapsedMs,
        bestMove: top ? { ...top, evalLabel } : null,
        lines: result.lines,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Engine search failed.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/download-android-project', (req, res) => {
    try {
      const requestedOrigin =
        typeof req.query.origin === 'string' && /^https?:\/\//i.test(req.query.origin)
          ? req.query.origin
          : process.env.APP_URL || `${req.protocol}://${req.get('host')}`;

      const entries = buildAndroidOverlayProjectFiles(requestedOrigin);
      const zipBuffer = buildZipArchive(entries);

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="rooksight-android-overlay.zip"'
      );
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to build Android project ZIP.';
      res.status(500).json({ error: message });
    }
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Request body must contain valid JSON.' });
      return;
    }
    console.error('Unhandled API error:', err);
    if (res.headersSent) {
      next(err);
      return;
    }
    res.status(500).json({ error: 'Unexpected server error.' });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RookSight server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

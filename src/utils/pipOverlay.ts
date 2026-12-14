import type { BoardOrientation, EngineLine } from '../types/chess';
import { fenToBoardMatrix, formatEvalLabel, getSquareCoords } from './chessHelpers';

const PIECE_UNICODE: Record<string, string> = {
  K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙',
  k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟',
};

export function renderPipCanvas(
  canvas: HTMLCanvasElement,
  fen: string,
  orientation: BoardOrientation,
  lines: EngineLine[],
  depth: number
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  const headerH = 52;
  const boardSize = Math.min(w, h - headerH);
  const sqSize = boardSize / 8;
  const offsetX = (w - boardSize) / 2;
  const offsetY = headerH;

  // Background
  ctx.fillStyle = '#0B1120';
  ctx.fillRect(0, 0, w, h);

  // Header bar with top move and eval
  const topLine = lines[0];
  const evalLabel = formatEvalLabel(topLine);
  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, w, headerH);

  ctx.fillStyle = '#10B981';
  ctx.font = 'bold 20px monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(topLine ? `Best: ${topLine.san}` : 'Scanning...', 14, headerH / 2);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 17px monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`${evalLabel} · D${depth}`, w - 14, headerH / 2);

  // Board squares
  const matrix = fenToBoardMatrix(fen);
  const rowIndices = orientation === 'white' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
  const colIndices = orientation === 'white' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];

  rowIndices.forEach((r, vr) => {
    colIndices.forEach((c, vc) => {
      const isLight = (r + c) % 2 === 0;
      const x = offsetX + vc * sqSize;
      const y = offsetY + vr * sqSize;
      ctx.fillStyle = isLight ? '#E2E8F0' : '#475569';
      ctx.fillRect(x, y, sqSize, sqSize);

      const piece = matrix[r][c];
      if (piece) {
        const isWhite = piece === piece.toUpperCase();
        ctx.font = `${Math.round(sqSize * 0.74)}px serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isWhite ? '#FFFFFF' : '#0F172A';
        ctx.strokeStyle = isWhite ? '#0F172A' : '#E2E8F0';
        ctx.lineWidth = 1.5;
        const glyph = PIECE_UNICODE[piece] ?? '';
        if (!isWhite) {
          ctx.strokeText(glyph, x + sqSize / 2, y + sqSize / 2 + 1);
        }
        ctx.fillText(glyph, x + sqSize / 2, y + sqSize / 2 + 1);
        if (isWhite) {
          ctx.strokeText(glyph, x + sqSize / 2, y + sqSize / 2 + 1);
        }
      }
    });
  });

  // Draw best move arrow(s)
  lines.slice(0, 2).forEach((line, idx) => {
    if (!line.from || !line.to) return;
    const startPct = getSquareCoords(line.from, orientation);
    const endPct = getSquareCoords(line.to, orientation);
    const sx = offsetX + (startPct.x / 100) * boardSize;
    const sy = offsetY + (startPct.y / 100) * boardSize;
    const ex = offsetX + (endPct.x / 100) * boardSize;
    const ey = offsetY + (endPct.y / 100) * boardSize;

    const dx = ex - sx;
    const dy = ey - sy;
    const len = Math.hypot(dx, dy);
    if (len < 2) return;

    const ux = dx / len;
    const uy = dy / len;
    const headLen = sqSize * 0.36;
    const headW = sqSize * 0.24;

    ctx.save();
    ctx.globalAlpha = idx === 0 ? 0.92 : 0.6;
    ctx.strokeStyle = idx === 0 ? '#10B981' : '#F59E0B';
    ctx.fillStyle = idx === 0 ? '#10B981' : '#F59E0B';
    ctx.lineWidth = idx === 0 ? sqSize * 0.16 : sqSize * 0.11;
    ctx.lineCap = 'round';

    ctx.beginPath();
    ctx.moveTo(sx + ux * (sqSize * 0.14), sy + uy * (sqSize * 0.14));
    ctx.lineTo(ex - ux * (headLen * 0.85), ey - uy * (headLen * 0.85));
    ctx.stroke();

    const baseX = ex - ux * headLen;
    const baseY = ey - uy * headLen;
    const px = -uy;
    const py = ux;

    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(baseX + px * headW, baseY + py * headW);
    ctx.lineTo(baseX - px * headW, baseY - py * headW);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  });
}

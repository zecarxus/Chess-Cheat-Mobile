import React, { useEffect, useRef, useState } from 'react';
import { apiEndpoint } from '../utils/api';
import { Camera, ImagePlus, Loader2, RefreshCw, ScanLine, Upload, X } from 'lucide-react';
import type { ScanBoardResponse } from '../types/chess';

const SAMPLE_BOARDS = [
  {
    id: 'wood',
    title: 'Tournament Wood',
    subtitle: 'Overhead physical board photo',
    src: '/src/assets/images/sample_wood_chessboard_1797252423083.jpg',
  },
  {
    id: 'digital',
    title: '2D Screenshot',
    subtitle: 'Clean digital chess endgame',
    src: '/src/assets/images/sample_digital_chessboard_1797252423483.jpg',
  },
];


async function readScanResponse(res: Response): Promise<ScanBoardResponse> {
  const contentType = res.headers.get('content-type') || '';
  const body = await res.text();
  if (!contentType.toLowerCase().includes('application/json')) {
    if (body.trimStart().startsWith('<')) {
      throw new Error(
        'The scan server returned a webpage instead of JSON. Check that the saved server URL is https://rooksight-api.onrender.com.'
      );
    }
    throw new Error(`Unexpected server response (HTTP ${res.status}). Please retry.`);
  }
  let data: (ScanBoardResponse & { error?: string }) | null = null;
  try {
    data = JSON.parse(body) as ScanBoardResponse & { error?: string };
  } catch {
    throw new Error('The scan server returned invalid JSON. Please retry in a moment.');
  }
  if (!res.ok) throw new Error(data.error || `Scan failed (HTTP ${res.status}).`);
  return data;
}

interface BoardScannerProps {
  onScanComplete: (result: ScanBoardResponse, previewDataUrl: string) => void;
}

async function compressImageToBase64(
  source: Blob | HTMLVideoElement,
  maxDim = 768
): Promise<{ dataUrl: string; mimeType: string }> {
  const canvas = document.createElement('canvas');
  let width = 0;
  let height = 0;

  if (source instanceof HTMLVideoElement) {
    width = source.videoWidth;
    height = source.videoHeight;
    const scale = Math.min(1, maxDim / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not supported');
    ctx.drawImage(source, 0, 0, targetW, targetH);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    return { dataUrl, mimeType: 'image/jpeg' };
  }

  const bitmapUrl = URL.createObjectURL(source);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image'));
      el.src = bitmapUrl;
    });
    width = img.naturalWidth;
    height = img.naturalHeight;
    const scale = Math.min(1, maxDim / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not supported');
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    return { dataUrl, mimeType: 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export const BoardScanner: React.FC<BoardScannerProps> = ({ onScanComplete }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraFileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [perspectiveHint, setPerspectiveHint] = useState<'auto' | 'white' | 'black'>('auto');
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setIsCameraOpen(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const submitToScannerApi = async (dataUrl: string, mimeType: string) => {
    setIsScanning(true);
    setScanError(null);
    setPreviewUrl(dataUrl);

    try {
      const res = await fetch(apiEndpoint('/api/scan-board'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType,
          perspectiveHint,
          includeBestMove: true,
          timeBudgetMs: 300,
          multiPv: 3,
        }),
      });
      const data = await readScanResponse(res);
      onScanComplete(data, dataUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Scan request failed.';
      setScanError(msg);
    } finally {
      setIsScanning(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanError(null);
    try {
      const { dataUrl, mimeType } = await compressImageToBase64(file);
      await submitToScannerApi(dataUrl, mimeType);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Unable to read image file.');
    }
  };

  const handleOpenLiveCamera = async () => {
    setScanError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      cameraFileInputRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 1280 } },
        audio: false,
      });
      streamRef.current = stream;
      setIsCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      // Fallback to native mobile camera file picker if live stream permission is blocked
      cameraFileInputRef.current?.click();
    }
  };

  const handleCaptureFrame = async () => {
    if (!videoRef.current) return;
    try {
      const { dataUrl, mimeType } = await compressImageToBase64(videoRef.current);
      stopCamera();
      await submitToScannerApi(dataUrl, mimeType);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Failed to capture camera frame.');
    }
  };

  const handleSampleScan = async (src: string) => {
    setScanError(null);
    try {
      const res = await fetch(src);
      if (!res.ok) throw new Error('Sample board image could not be loaded.');
      const blob = await res.blob();
      const { dataUrl, mimeType } = await compressImageToBase64(blob);
      await submitToScannerApi(dataUrl, mimeType);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Sample scan failed.');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-slate-100">Board Scanner</h2>
        <p className="text-sm text-slate-400 mt-1">
          Capture a chessboard photo or screenshot to extract the position and plot the best move.
        </p>
      </div>

      {/* Perspective Selector */}
      <div className="space-y-2">
        <span className="block text-xs font-medium text-slate-400">
          Bottom Edge Perspective
        </span>
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-900 border border-slate-800 rounded-xl">
          {(['auto', 'white', 'black'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setPerspectiveHint(mode)}
              className={`min-h-[44px] px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                perspectiveHint === mode
                  ? 'bg-slate-800 text-emerald-400 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {mode === 'auto' ? 'Auto Detect' : mode === 'white' ? 'White Bottom' : 'Black Bottom'}
            </button>
          ))}
        </div>
      </div>

      {/* Live Camera Viewfinder */}
      {isCameraOpen ? (
        <div className="relative rounded-2xl overflow-hidden border border-slate-700 bg-black">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="w-full aspect-square object-cover"
          />
          {/* Alignment Reticle */}
          <div className="absolute inset-6 border-2 border-emerald-400/70 rounded-xl pointer-events-none flex items-center justify-center">
            <div className="w-full h-full grid grid-cols-8 grid-rows-8 opacity-20">
              {Array.from({ length: 64 }).map((_, i) => (
                <div key={i} className="border-[0.5px] border-emerald-300" />
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={stopCamera}
            aria-label="Close camera"
            className="absolute top-3 right-3 min-h-[44px] min-w-[44px] rounded-full bg-slate-950/80 text-slate-100 flex items-center justify-center border border-slate-700"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="p-3 bg-slate-950/90 border-t border-slate-800">
            <button
              type="button"
              onClick={handleCaptureFrame}
              disabled={isScanning}
              className="w-full min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <ScanLine className="w-4 h-4" />
              Capture and Read Board
            </button>
          </div>
        </div>
      ) : (
        /* Primary Capture Actions */
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleOpenLiveCamera}
            disabled={isScanning}
            className="min-h-[52px] px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors whitespace-nowrap"
          >
            <Camera className="w-4 h-4 shrink-0" />
            <span>Scan with Camera</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isScanning}
            className="min-h-[52px] px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-100 border border-slate-700 font-medium text-sm flex items-center justify-center gap-2.5 transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span>Upload Screenshot</span>
          </button>
        </div>
      )}

      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleFileSelected}
        className="hidden"
      />
      <input
        ref={cameraFileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileSelected}
        className="hidden"
      />

      {/* Scanning Status / Preview */}
      {isScanning && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 flex items-center gap-4">
          {previewUrl && (
            <img
              src={previewUrl}
              alt="Scanned board preview"
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-xl object-cover border border-slate-700 shrink-0"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-100">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-400 shrink-0" />
              <span>Recognizing 64 squares...</span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Mapping pieces and orientation into FEN notation
            </p>
          </div>
        </div>
      )}

      {/* Scan Error */}
      {scanError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3.5 text-sm text-rose-200 flex items-start justify-between gap-3">
          <span>{scanError}</span>
          {previewUrl && (
            <button
              type="button"
              onClick={() => submitToScannerApi(previewUrl, 'image/jpeg')}
              className="min-h-[36px] px-3 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-medium text-rose-100 flex items-center gap-1.5 shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          )}
        </div>
      )}

      {/* Sample Boards to Test Immediately */}
      <div className="pt-2 border-t border-slate-800/80 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium text-slate-200">Try a Sample Board</h3>
          <span className="text-xs text-slate-500">Instant test</span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {SAMPLE_BOARDS.map((sample) => (
            <button
              key={sample.id}
              type="button"
              disabled={isScanning}
              onClick={() => handleSampleScan(sample.src)}
              className="group text-left rounded-xl border border-slate-800 bg-slate-900/70 hover:border-emerald-500/50 hover:bg-slate-900 p-2.5 transition-colors disabled:opacity-50"
            >
              <div className="relative aspect-square rounded-lg overflow-hidden bg-slate-800 mb-2.5">
                <img
                  src={sample.src}
                  alt={sample.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                />
              </div>
              <div className="text-xs font-semibold text-slate-100 truncate">
                {sample.title}
              </div>
              <div className="text-[11px] text-slate-400 truncate mt-0.5 flex items-center gap-1">
                <ImagePlus className="w-3 h-3 shrink-0 text-emerald-400" />
                <span>{sample.subtitle}</span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

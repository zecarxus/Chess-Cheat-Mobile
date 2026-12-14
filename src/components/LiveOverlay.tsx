import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Camera,
  Check,
  Copy,
  Download,
  ImagePlus,
  Loader2,
  Monitor,
  PictureInPicture2,
  RefreshCw,
  ScanLine,
  Square,
  Zap,
} from 'lucide-react';
import type { BoardOrientation, EngineLine, ScanBoardResponse } from '../types/chess';
import { formatEvalLabel, getSquareCoords } from '../utils/chessHelpers';
import { renderPipCanvas } from '../utils/pipOverlay';
import { apiEndpoint, getApiBaseUrl, saveApiBaseUrl } from '../utils/api';
import { ScreenWatch } from '../utils/screenWatch';

type CaptureSource = 'camera' | 'screen';

async function readOverlayScanResponse(res: Response): Promise<ScanBoardResponse> {
  const contentType = res.headers.get('content-type') || '';
  const body = await res.text();
  if (!contentType.toLowerCase().includes('application/json')) {
    if (body.trimStart().startsWith('<')) {
      throw new Error(
        'The scan server returned a webpage instead of JSON. Check that your saved server URL points to your RookSight backend.'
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
  if (!res.ok) throw new Error(data.error || `Could not detect a chessboard (HTTP ${res.status}).`);
  return data;
}

interface LiveOverlayProps {
  fen: string;
  orientation: BoardOrientation;
  lines: EngineLine[];
  depth: number;
  isSearching: boolean;
  onDetectedPosition: (result: ScanBoardResponse) => void;
  onOpenOnBoard: () => void;
  onOpenGetApp?: () => void;
}

function sampleGrayscale(
  video: HTMLVideoElement,
  cropSquare: boolean,
  sampleCanvas: HTMLCanvasElement
): Uint8ClampedArray | null {
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  let sx = 0, sy = 0, sw = vw, sh = vh;
  if (cropSquare) {
    const side = Math.min(vw, vh);
    sx = Math.floor((vw - side) / 2);
    sy = Math.floor((vh - side) / 2);
    sw = side;
    sh = side;
  }

  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, 48, 48);
  const img = ctx.getImageData(0, 0, 48, 48).data;
  const gray = new Uint8ClampedArray(48 * 48);
  for (let i = 0, j = 0; i < img.length; i += 4, j++) {
    gray[j] = (img[i] * 77 + img[i + 1] * 150 + img[i + 2] * 29) >> 8;
  }
  return gray;
}

function meanAbsDiff(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / a.length;
}

export const LiveOverlay: React.FC<LiveOverlayProps> = ({
  fen,
  orientation,
  lines,
  depth,
  isSearching,
  onDetectedPosition,
  onOpenOnBoard,
  onOpenGetApp,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pipCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  const pipStreamRef = useRef<MediaStream | null>(null);

  const prevSampleRef = useRef<Uint8ClampedArray | null>(null);
  const lastScannedSampleRef = useRef<Uint8ClampedArray | null>(null);
  const lastScanTimeRef = useRef<number>(0);
  const isScanningRef = useRef<boolean>(false);

  const quickShotInputRef = useRef<HTMLInputElement | null>(null);
  const [source, setSource] = useState<CaptureSource>('camera');
  const [isStreaming, setIsStreaming] = useState(false);
  const [autoWatch, setAutoWatch] = useState(true);
  const [cropSquare, setCropSquare] = useState(true);
  const [perspectiveHint, setPerspectiveHint] = useState<'auto' | 'white' | 'black'>('auto');
  const [isScanning, setIsScanning] = useState(false);
  const [watchStatus, setWatchStatus] = useState<string>('Idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [screenNotice, setScreenNotice] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [lastSummary, setLastSummary] = useState<string | null>(null);
  const [isPipActive, setIsPipActive] = useState(false);

  const isAndroidNative = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(() => getApiBaseUrl());
  const [nativeWatchActive, setNativeWatchActive] = useState(false);
  const [apiUrlSaved, setApiUrlSaved] = useState(false);

  const canScreenShare =
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function';
  const canPip =
    typeof document !== 'undefined' && Boolean(document.pictureInPictureEnabled);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    prevSampleRef.current = null;
    lastScannedSampleRef.current = null;
    setIsStreaming(false);
    setWatchStatus('Stopped');
  }, []);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (pipStreamRef.current) {
        pipStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const captureAndScanFrame = useCallback(async () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || isScanningRef.current) return;

    if (!captureCanvasRef.current) {
      captureCanvasRef.current = document.createElement('canvas');
    }
    const canvas = captureCanvasRef.current;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return;

    let sx = 0, sy = 0, sw = vw, sh = vh;
    if (cropSquare) {
      const side = Math.min(vw, vh);
      sx = Math.floor((vw - side) / 2);
      sy = Math.floor((vh - side) / 2);
      sw = side;
      sh = side;
    }

    const scale = Math.min(1, 640 / Math.max(sw, sh));
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.76);

    if (!sampleCanvasRef.current) {
      sampleCanvasRef.current = document.createElement('canvas');
      sampleCanvasRef.current.width = 48;
      sampleCanvasRef.current.height = 48;
    }
    const snapshotSample = sampleGrayscale(video, cropSquare, sampleCanvasRef.current);

    isScanningRef.current = true;
    setIsScanning(true);
    setErrorMsg(null);
    setWatchStatus('Recognizing board...');
    lastScanTimeRef.current = Date.now();

    try {
      const res = await fetch(apiEndpoint('/api/scan-board'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: 'image/jpeg',
          perspectiveHint,
          includeBestMove: true,
          timeBudgetMs: 280,
          multiPv: 2,
        }),
      });
      const data = await readOverlayScanResponse(res);

      if (snapshotSample) {
        lastScannedSampleRef.current = snapshotSample;
      }
      setLastSummary(data.summary);
      setWatchStatus('Synced · Watching for moves');
      onDetectedPosition(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Live scan failed';
      setErrorMsg(msg);
      setWatchStatus('Scan retry ready');
    } finally {
      isScanningRef.current = false;
      setIsScanning(false);
    }
  }, [cropSquare, onDetectedPosition, perspectiveHint]);

  const handleSaveApiUrl = () => {
    try {
      const saved = saveApiBaseUrl(apiBaseUrl);
      setApiBaseUrl(saved);
      setApiUrlSaved(true);
      setErrorMsg(null);
    } catch (err) {
      setApiUrlSaved(false);
      setErrorMsg(err instanceof Error ? err.message : 'Could not save server URL.');
    }
  };

  const handleStartNativeWatch = async () => {
    try {
      const serverUrl = saveApiBaseUrl(apiBaseUrl);
      setApiBaseUrl(serverUrl);
      setErrorMsg(null);
      setWatchStatus('Requesting Android screen capture permission...');
      await ScreenWatch.start({ serverUrl, perspectiveHint });
      setNativeWatchActive(true);
      setWatchStatus('Android screen watch active');
    } catch (err) {
      setNativeWatchActive(false);
      const message = err instanceof Error ? err.message : 'Could not start Android screen watch.';
      setErrorMsg(message);
      setWatchStatus('Screen watch not started');
    }
  };

  const handleStopNativeWatch = async () => {
    try {
      await ScreenWatch.stop();
      setNativeWatchActive(false);
      setWatchStatus('Screen watch stopped');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not stop screen watch.');
    }
  };

  const startLiveCapture = async (targetSource: CaptureSource) => {
    stopStream();
    setErrorMsg(null);
    setScreenNotice(null);
    setSource(targetSource);

    try {
      let stream: MediaStream;
      if (targetSource === 'screen') {
        if (!canScreenShare) {
          setScreenNotice(
            'This browser cannot capture its own Android screen. Install the RookSight Android APK and use its native Screen Watch control, or use Camera AR / Quick Screenshot.'
          );
          return;
        }
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 10, max: 15 } },
          audio: false,
        });
      } else {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera access is not available in this browser.');
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 1280 },
          },
          audio: false,
        });
      }

      streamRef.current = stream;
      const [track] = stream.getVideoTracks();
      if (track) {
        track.onended = () => {
          stopStream();
        };
      }

      setIsStreaming(true);
      setWatchStatus('Aligned · Ready to scan');

      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Permission denied or capture cancelled.';
      if (
        targetSource === 'screen' &&
        (msg.toLowerCase().includes('policy') ||
          msg.toLowerCase().includes('permission') ||
          msg.toLowerCase().includes('not allowed'))
      ) {
        setScreenNotice(
          'Screen capture was blocked by this browser or embedded frame. Copy the app URL into a standalone desktop Chrome tab, or use Camera AR / Quick Screenshot below.'
        );
      } else {
        setErrorMsg(msg);
      }
      setIsStreaming(false);
    }
  };

  const handleQuickScreenshot = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setIsScanning(true);
    setWatchStatus('Reading screenshot...');

    try {
      const blobUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not decode screenshot'));
        el.src = blobUrl;
      });
      URL.revokeObjectURL(blobUrl);

      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 768 / Math.max(img.naturalWidth, img.naturalHeight));
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);

      const res = await fetch(apiEndpoint('/api/scan-board'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: 'image/jpeg',
          perspectiveHint,
          includeBestMove: true,
          timeBudgetMs: 280,
          multiPv: 2,
        }),
      });
      const data = await readOverlayScanResponse(res);
      setLastSummary(data.summary);
      setWatchStatus('Screenshot synced');
      onDetectedPosition(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Screenshot scan failed.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleCopyAppUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  // Auto-watch frame-diff loop
  useEffect(() => {
    if (!isStreaming || !autoWatch) return;
    if (!sampleCanvasRef.current) {
      sampleCanvasRef.current = document.createElement('canvas');
      sampleCanvasRef.current.width = 48;
      sampleCanvasRef.current.height = 48;
    }

    const interval = window.setInterval(() => {
      const video = videoRef.current;
      const sampleCanvas = sampleCanvasRef.current;
      if (!video || !sampleCanvas || isScanningRef.current) return;

      const current = sampleGrayscale(video, cropSquare, sampleCanvas);
      if (!current) return;

      if (!lastScannedSampleRef.current) {
        // Trigger initial scan once stream warms up (~450ms)
        if (Date.now() - lastScanTimeRef.current > 450) {
          captureAndScanFrame();
        }
        prevSampleRef.current = current;
        return;
      }

      const prev = prevSampleRef.current;
      const motionBetweenFrames = prev ? meanAbsDiff(current, prev) : 99;
      const changeFromLastScan = meanAbsDiff(current, lastScannedSampleRef.current);
      prevSampleRef.current = current;

      if (changeFromLastScan > 6.5) {
        if (motionBetweenFrames < 3.5) {
          if (Date.now() - lastScanTimeRef.current > 900) {
            captureAndScanFrame();
          }
        } else {
          setWatchStatus('Movement detected · Waiting to settle');
        }
      } else {
        setWatchStatus('Watching · Position unchanged');
      }
    }, 350);

    return () => window.clearInterval(interval);
  }, [isStreaming, autoWatch, cropSquare, captureAndScanFrame]);

  // Keep PiP canvas updated whenever FEN or engine lines update
  useEffect(() => {
    if (!pipCanvasRef.current) return;
    renderPipCanvas(pipCanvasRef.current, fen, orientation, lines, depth);
  }, [fen, orientation, lines, depth, isPipActive]);

  const handleTogglePip = async () => {
    setErrorMsg(null);
    const pipVideo = pipVideoRef.current;
    const pipCanvas = pipCanvasRef.current;
    if (!pipVideo || !pipCanvas) return;

    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        setIsPipActive(false);
        return;
      }

      renderPipCanvas(pipCanvas, fen, orientation, lines, depth);

      if (!pipStreamRef.current) {
        const capFn = (
          pipCanvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }
        ).captureStream;
        if (!capFn) {
          throw new Error('Floating PiP canvas streaming is not supported in this browser.');
        }
        pipStreamRef.current = capFn.call(pipCanvas, 5);
        pipVideo.srcObject = pipStreamRef.current;
      }

      await pipVideo.play();
      await pipVideo.requestPictureInPicture();
      setIsPipActive(true);
      pipVideo.onleavepictureinpicture = () => setIsPipActive(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not open floating Picture-in-Picture overlay.'
      );
    }
  };

  // Overlay arrow coordinates
  const overlayArrows = useMemo(() => {
    if (!isStreaming || lines.length === 0) return [];
    return lines.slice(0, 2).map((line, idx) => {
      const start = getSquareCoords(line.from, orientation);
      const end = getSquareCoords(line.to, orientation);
      return {
        id: `${line.uci}-${idx}`,
        start,
        end,
        color: idx === 0 ? '#10B981' : '#F59E0B',
        opacity: idx === 0 ? 0.92 : 0.65,
        width: idx === 0 ? 2.4 : 1.7,
      };
    });
  }, [isStreaming, lines, orientation]);

  const topLine = lines[0];

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-50">
            Live Board Overlay
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Watch another chessboard via camera or shared screen and project live best-move arrows.
          </p>
        </div>

        {canPip && (
          <button
            type="button"
            onClick={handleTogglePip}
            className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              isPipActive
                ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-100 border-slate-700'
            }`}
          >
            <PictureInPicture2 className="w-3.5 h-3.5" />
            <span>{isPipActive ? 'Close PiP' : 'Float PiP'}</span>
          </button>
        )}
      </div>

      {/* Source Switcher + Start / Stop */}
      {isAndroidNative && (
        <div className="rounded-xl border border-slate-700 bg-slate-950/70 p-3.5 space-y-2.5">
          <div>
            <p className="text-xs font-semibold text-slate-100">Hosted RookSight server</p>
            <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
              The APK contains the chess engine, but board recognition runs on your hosted RookSight server. Enter the website's HTTPS origin (for example, https://your-app.example), not a page path.
            </p>
          </div>
          <input
            type="url"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={apiBaseUrl}
            onChange={(event) => {
              setApiBaseUrl(event.target.value);
              setApiUrlSaved(false);
            }}
            placeholder="https://rooksight-api.onrender.com"
            className="w-full min-h-[44px] rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-emerald-500"
          />
          <button
            type="button"
            onClick={handleSaveApiUrl}
            className="min-h-[40px] w-full rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-100"
          >
            {apiUrlSaved ? 'Server URL Saved' : 'Save Server URL'}
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => startLiveCapture('camera')}
          className={`min-h-[48px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 border transition-colors ${
            isStreaming && source === 'camera'
              ? 'bg-emerald-500 text-slate-950 border-emerald-400'
              : 'bg-slate-800 hover:bg-slate-700 text-slate-100 border-slate-700'
          }`}
        >
          <Camera className="w-4 h-4 shrink-0" />
          <span>{isStreaming && source === 'camera' ? 'Restart Camera' : 'Camera AR'}</span>
        </button>

        {isAndroidNative ? (
          <button
            type="button"
            onClick={nativeWatchActive ? handleStopNativeWatch : handleStartNativeWatch}
            disabled={!apiBaseUrl.trim()}
            className={`min-h-[48px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 border transition-colors disabled:opacity-40 ${
              nativeWatchActive
                ? 'bg-rose-600 text-white border-rose-500'
                : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 border-emerald-400'
            }`}
          >
            {nativeWatchActive ? <Square className="w-4 h-4 shrink-0" /> : <Monitor className="w-4 h-4 shrink-0" />}
            <span>{nativeWatchActive ? 'Stop Screen Watch' : 'Start Screen Watch'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => startLiveCapture('screen')}
            className={`min-h-[48px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 border transition-colors ${
              isStreaming && source === 'screen'
                ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-100 border-slate-700'
            }`}
          >
            <Monitor className="w-4 h-4 shrink-0" />
            <span>Watch Screen</span>
          </button>
        )}
      </div>

      <input
        ref={quickShotInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleQuickScreenshot}
        className="hidden"
      />

      {screenNotice && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-3.5 space-y-3">
          <p className="text-xs text-amber-100 leading-relaxed">{screenNotice}</p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setScreenNotice(null);
                startLiveCapture('camera');
              }}
              className="min-h-[42px] px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Use Camera AR</span>
            </button>
            <button
              type="button"
              onClick={() => quickShotInputRef.current?.click()}
              className="min-h-[42px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-medium flex items-center justify-center gap-1.5"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Quick Screenshot</span>
            </button>
            <button
              type="button"
              onClick={handleCopyAppUrl}
              className="min-h-[42px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-medium flex items-center justify-center gap-1.5"
            >
              {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedUrl ? 'Link Copied' : 'Copy App URL'}</span>
            </button>
            {onOpenGetApp && (
              <button
                type="button"
                onClick={onOpenGetApp}
                className="min-h-[42px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Android App (.zip)</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Live Video + AR SVG Arrow Viewport */}
      <div className="relative w-full aspect-square rounded-2xl overflow-hidden bg-slate-950 border border-slate-800">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`w-full h-full ${cropSquare ? 'object-cover' : 'object-contain'} ${
            isStreaming ? 'block' : 'hidden'
          }`}
        />

        {!isStreaming && (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-emerald-400">
              <ScanLine className="w-6 h-6" />
            </div>
            <div className="space-y-1 max-w-xs">
              <p className="text-sm font-semibold text-slate-200">
                Point at any chessboard or share a game tab
              </p>
              <p className="text-xs text-slate-400">
                Auto-Watch detects piece moves and draws best-move arrows directly over the feed.
              </p>
            </div>
          </div>
        )}

        {/* 8x8 Alignment Grid + Live Arrow Overlay */}
        {isStreaming && (
          <div className="absolute inset-0 pointer-events-none">
            <div className="w-full h-full grid grid-cols-8 grid-rows-8">
              {Array.from({ length: 64 }).map((_, i) => (
                <div key={i} className="border-[0.5px] border-emerald-400/20" />
              ))}
            </div>

            {overlayArrows.length > 0 && (
              <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full">
                {overlayArrows.map((arrow) => {
                  const dx = arrow.end.x - arrow.start.x;
                  const dy = arrow.end.y - arrow.start.y;
                  const len = Math.hypot(dx, dy);
                  if (len < 1) return null;
                  const ux = dx / len;
                  const uy = dy / len;
                  const headLen = 4.4;
                  const headW = 3.1;
                  const sx = arrow.start.x + ux * 2;
                  const sy = arrow.start.y + uy * 2;
                  const ex = arrow.end.x - ux * (headLen * 0.85);
                  const ey = arrow.end.y - uy * (headLen * 0.85);
                  const bx = arrow.end.x - ux * headLen;
                  const by = arrow.end.y - uy * headLen;
                  const px = -uy;
                  const py = ux;
                  return (
                    <g key={arrow.id} opacity={arrow.opacity}>
                      <line
                        x1={sx}
                        y1={sy}
                        x2={ex}
                        y2={ey}
                        stroke={arrow.color}
                        strokeWidth={arrow.width}
                        strokeLinecap="round"
                      />
                      <polygon
                        points={`${arrow.end.x},${arrow.end.y} ${bx + px * headW},${by + py * headW} ${bx - px * headW},${by - py * headW}`}
                        fill={arrow.color}
                      />
                    </g>
                  );
                })}
              </svg>
            )}

            {/* Top HUD inside viewfinder */}
            <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-slate-950/85 border border-slate-700/80 text-[11px] font-mono text-slate-200 truncate">
                {watchStatus}
              </span>
              {topLine && (
                <span className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 text-xs font-mono font-bold tabular-nums shrink-0">
                  {topLine.san} · {formatEvalLabel(topLine)}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Live Controls */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={captureAndScanFrame}
          disabled={!isStreaming || isScanning}
          className="min-h-[44px] px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5"
        >
          {isScanning ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          <span>Scan Now</span>
        </button>

        <button
          type="button"
          onClick={() => setAutoWatch((w) => !w)}
          className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
            autoWatch
              ? 'bg-slate-800 border-emerald-500/50 text-emerald-400'
              : 'bg-slate-900 border-slate-800 text-slate-400'
          }`}
        >
          <Zap className="w-3.5 h-3.5" />
          <span>{autoWatch ? 'Auto: On' : 'Auto: Off'}</span>
        </button>

        {isStreaming ? (
          <button
            type="button"
            onClick={stopStream}
            className="min-h-[44px] px-3 rounded-xl bg-rose-950/50 hover:bg-rose-900/60 border border-rose-500/40 text-rose-200 text-xs font-medium flex items-center justify-center gap-1.5"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            <span>Stop</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCropSquare((c) => !c)}
            className="min-h-[44px] px-3 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 text-xs font-medium"
          >
            {cropSquare ? 'Square Crop' : 'Full Frame'}
          </button>
        )}
      </div>

      {/* Perspective & Crop Options */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl">
          {(['auto', 'white', 'black'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setPerspectiveHint(mode)}
              className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium transition-colors ${
                perspectiveHint === mode
                  ? 'bg-slate-800 text-emerald-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {mode === 'auto' ? 'Auto' : mode === 'white' ? 'White Bot' : 'Black Bot'}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onOpenOnBoard}
          className="min-h-[36px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200"
        >
          Open on Board
        </button>
      </div>

      {/* Latest Detected Move & Summary */}
      {lastSummary && (
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-200 truncate">{lastSummary}</p>
            <p className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
              {isSearching
                ? 'Calculating best line...'
                : topLine
                  ? `Best: ${topLine.san} (${formatEvalLabel(topLine)}) · Depth ${depth}`
                  : 'Position synced'}
            </p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      <p className="text-[11px] text-slate-500 leading-relaxed">
        Mobile browsers sandbox native apps, so use Camera AR to overlay arrows on another phone or physical board, or use Watch Screen + Float PiP on supported browsers to float a live best-move board over other tabs.
      </p>

      {/* Hidden Canvas & Video for Picture-in-Picture Floating Overlay */}
      <canvas ref={pipCanvasRef} width={360} height={412} className="hidden" />
      <video ref={pipVideoRef} muted playsInline className="hidden" />
    </div>
  );
};

import React, { useState } from 'react';
import { Check, Copy, Download, ExternalLink, Layers, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface MobileAppModalProps {
  open: boolean;
  onClose: () => void;
}

export const MobileAppModal: React.FC<MobileAppModalProps> = ({ open, onClose }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [copiedLink, setCopiedLink] = useState(false);

  if (!open) return null;

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const downloadHref = `/api/download-android-project?origin=${encodeURIComponent(currentOrigin)}`;

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mobile-app-modal-title"
    >
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-slate-900 border border-slate-700/80 p-5 sm:p-6 shadow-2xl max-h-[88dvh] overflow-y-auto space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="mobile-app-modal-title"
              className="font-display text-lg font-bold text-slate-50"
            >
              Get RookSight on Mobile
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Choose between installing the web app directly or exporting the Android screen-overlay app project.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close download options"
            className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Option 1: Android Native Overlay App (Screen Watch + Draw Over Other Apps) */}
        <div className="rounded-2xl border border-emerald-500/40 bg-slate-950/70 p-4 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Android Screen Overlay App (APK Source)
              </h3>
              <p className="text-[11px] text-slate-400">
                Requests Draw Over Other Apps & Screen Capture permissions
              </p>
            </div>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            This preview server cannot compile binary APKs directly, so this ZIP bundles the full Kotlin overlay app plus a <span className="font-mono text-emerald-300">.github/workflows/build-apk.yml</span> cloud builder. Upload the unzipped folder to a free GitHub repo to compile <span className="font-mono">app-debug.apk</span> automatically in 2 minutes (no PC needed), or open it on PC in Android Studio (<span className="text-slate-200">developer.android.com/studio</span>) → <span className="font-semibold">Build APK(s)</span>.
          </p>

          <a
            href={downloadHref}
            download="rooksight-android-overlay.zip"
            className="w-full min-h-[46px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors"
          >
            <Download className="w-4 h-4" />
            <span>Download Android Project + Cloud Builder (.zip)</span>
          </a>
        </div>

        {/* Option 2: Instant Mobile Web App (PWA) */}
        <div className="rounded-2xl border border-slate-800 bg-slate-950/50 p-4 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-800 text-slate-200 flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Instant Mobile Web App (PWA)
              </h3>
              <p className="text-[11px] text-slate-400">
                No computer needed · Camera AR, Board Scanner & Offline Engine
              </p>
            </div>
          </div>

          {isInstalled ? (
            <p className="text-xs text-emerald-400 font-medium">
              RookSight is already installed on this device.
            </p>
          ) : isInstallable ? (
            <button
              type="button"
              onClick={install}
              className="w-full min-h-[46px] px-4 rounded-xl bg-slate-100 hover:bg-white text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Install Mobile App Now</span>
            </button>
          ) : (
            <div className="space-y-2.5">
              <p className="text-xs text-slate-300 leading-relaxed">
                {isIOS
                  ? 'Open this link directly in Safari, tap Share, then choose Add to Home Screen.'
                  : 'Open this link directly in mobile Chrome (outside any preview frame), then tap Menu (⋮) → Install app.'}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="flex-1 min-h-[44px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-100 flex items-center justify-center gap-1.5"
                >
                  {copiedLink ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedLink ? 'Link Copied' : 'Copy App Link'}</span>
                </button>
                <a
                  href="/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Tab</span>
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

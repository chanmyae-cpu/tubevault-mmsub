import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  Server,
  Terminal,
  WifiOff,
  X,
} from 'lucide-react';
import type { HealthResponse } from '../types/api';
import {
  DEFAULT_LOCAL_ENGINE_URL,
  getDefaultApiBase,
  isLocalHostOrigin,
} from '../lib/api';
import { GITHUB_ACTIONS_URL, LOCAL_LAUNCH_CMD } from '../lib/demoData';

interface EnginePopoverProps {
  open: boolean;
  onClose: () => void;
  apiBase: string;
  health: HealthResponse | null;
  healthError: string | null;
  healthLoading: boolean;
  demoMode: boolean;
  onSaveApiBase: (nextBase: string) => void;
  onResetApiBase: () => void;
  onReconnect: () => void;
  onEnableDemoMode: () => void;
}

export function EnginePopover({
  open,
  onClose,
  apiBase,
  health,
  healthError,
  healthLoading,
  demoMode,
  onSaveApiBase,
  onResetApiBase,
  onReconnect,
  onEnableDemoMode,
}: EnginePopoverProps) {
  const prefersReducedMotion = useReducedMotion();
  const [draftUrl, setDraftUrl] = useState(apiBase);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraftUrl(apiBase);
  }, [apiBase, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onClickOutside);
    };
  }, [open, onClose]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSaveApiBase(draftUrl);
  };

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(LOCAL_LAUNCH_CMD);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const defaultHint = getDefaultApiBase() || 'Same Origin (/api)';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={panelRef}
          role="dialog"
          aria-label="Engine connection settings"
          initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -8, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="studio-card absolute right-0 top-[calc(100%+10px)] z-50 w-[min(92vw,390px)] rounded-2xl p-4 text-left shadow-floating"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-3">
            <div className="flex items-center gap-2.5">
              <div
                className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
                  health && !healthError
                    ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                    : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                }`}
              >
                {health && !healthError ? (
                  <Server className="h-4 w-4" />
                ) : (
                  <Cloud className="h-4 w-4" />
                )}
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">
                  {health && !healthError
                    ? 'Local Engine Connected'
                    : 'Demo & Cloud Mode'}
                </h3>
                <p className="font-mono text-[11px] text-slate-400">
                  {apiBase || 'Same-Origin Localhost (/api)'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close engine popover"
              className="rounded-lg p-1 text-slate-400 transition hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Engine Health Telemetry */}
          <div className="mt-3 space-y-2 rounded-xl border border-white/[0.07] bg-[#070a14]/80 p-3 text-xs">
            {health && !healthError ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">yt-dlp Engine</span>
                  <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    {health.yt_dlp}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">FFmpeg Muxer</span>
                  {health.ffmpeg ? (
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Ready
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-medium text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Not detected
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                  <span className="shrink-0 text-slate-400">Vault Dir</span>
                  <span className="truncate font-mono text-[10px] text-slate-300">
                    {health.default_output_dir}
                  </span>
                </div>
              </>
            ) : (
              <div className="flex items-start gap-2.5 text-slate-300">
                <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div className="space-y-1">
                  <p className="font-semibold text-amber-200">
                    Local engine not reachable
                  </p>
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    Start <code className="font-mono text-slate-200">start.bat</code> /{' '}
                    <code className="font-mono text-slate-200">python run.py</code> on
                    your PC, enter a custom tunnel URL below, or explore Interactive Demo
                    Mode.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Custom Engine Base URL Form */}
          <form onSubmit={handleSubmit} className="mt-3 space-y-2">
            <label
              htmlFor="engine-base-url"
              className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400"
            >
              <span>Engine API URL</span>
              <span className="font-mono text-[10px] normal-case text-slate-500">
                Default: {defaultHint}
              </span>
            </label>
            <input
              id="engine-base-url"
              type="text"
              value={draftUrl}
              onChange={(e) => setDraftUrl(e.target.value)}
              placeholder={
                isLocalHostOrigin()
                  ? 'Leave blank for same-origin or http://127.0.0.1:8000'
                  : DEFAULT_LOCAL_ENGINE_URL
              }
              className="h-9 w-full rounded-xl border border-white/[0.1] bg-[#060912] px-3 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-[#ff3b5c]/60"
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={healthLoading}
                className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#ff3b5c] to-[#e11d48] px-3 text-xs font-bold text-white shadow-glowCrimson transition hover:brightness-110 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${healthLoading ? 'animate-spin' : ''}`}
                />
                Save &amp; Reconnect
              </button>
              <button
                type="button"
                onClick={onResetApiBase}
                title="Reset API URL to default"
                className="inline-flex h-9 items-center justify-center gap-1 rounded-xl border border-white/[0.1] bg-white/[0.04] px-2.5 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.08] hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            </div>
          </form>

          {/* Quick Local Launch / Demo / Cloud Actions when offline */}
          {(!health || healthError) && (
            <div className="mt-3 space-y-2 border-t border-white/[0.08] pt-3">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-300">
                  <Terminal className="h-3.5 w-3.5 text-emerald-400" />
                  Launch Local Engine
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyCommand()}
                  className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-slate-200 transition hover:bg-white/[0.1]"
                >
                  {copiedCmd ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy
                    </>
                  )}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg border border-white/[0.06] bg-[#05070e] px-2.5 py-2 font-mono text-[10px] text-emerald-300">
                {LOCAL_LAUNCH_CMD}
              </pre>
              <div className="flex items-center gap-2 pt-1">
                {!demoMode && (
                  <button
                    type="button"
                    onClick={() => {
                      onEnableDemoMode();
                      onClose();
                    }}
                    className="flex-1 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 py-2 text-center text-[11px] font-bold text-emerald-200 transition hover:bg-emerald-500/25"
                  >
                    Try Interactive Demo
                  </button>
                )}
                <button
                  type="button"
                  onClick={onReconnect}
                  className="rounded-xl border border-white/[0.1] bg-white/[0.05] px-3 py-2 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.1]"
                >
                  Ping Now
                </button>
                <a
                  href={GITHUB_ACTIONS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-sky-500/30 bg-sky-500/10 px-2.5 py-2 text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/20"
                >
                  Cloud
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

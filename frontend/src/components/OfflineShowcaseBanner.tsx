import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Check,
  Cloud,
  Copy,
  ExternalLink,
  Play,
  RefreshCw,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import { GITHUB_ACTIONS_URL, LOCAL_LAUNCH_CMD } from '../lib/demoData';

interface OfflineShowcaseBannerProps {
  visible: boolean;
  demoMode: boolean;
  healthLoading: boolean;
  onTryDemo: () => void;
  onReconnect: () => void;
  onDismiss: () => void;
}

export function OfflineShowcaseBanner({
  visible,
  demoMode,
  healthLoading,
  onTryDemo,
  onReconnect,
  onDismiss,
}: OfflineShowcaseBannerProps) {
  const prefersReducedMotion = useReducedMotion();
  const [showLocalCmd, setShowLocalCmd] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(LOCAL_LAUNCH_CMD);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Ignore clipboard denial
    }
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.section
          initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
          transition={{ duration: 0.28, ease: 'easeOut' }}
          aria-label="Demo and Cloud Mode options"
          className="studio-card relative overflow-hidden rounded-2xl p-4 sm:p-5"
        >
          {/* Ambient glow highlight */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -left-20 -top-20 h-48 w-48 rounded-full bg-emerald-500/[0.12] blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -bottom-20 h-52 w-52 rounded-full bg-[#ff3b5c]/[0.1] blur-3xl"
          />

          <div className="relative space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                    <Sparkles className="h-3 w-3" />
                    {demoMode ? 'Interactive Demo Active' : 'Live Web Preview · Demo & Cloud Mode'}
                  </span>
                  <span className="font-myanmar text-xs font-medium text-emerald-200/80">
                    မြန်မာစာတန်းထိုး စတူဒီယို
                  </span>
                </div>
                <h2 className="text-sm font-bold text-white sm:text-base">
                  {demoMode
                    ? 'Exploring curated @TechSkyEH studio dataset — test 3D selection & live 5-stage pipeline right in your browser.'
                    : 'Local yt-dlp engine is not running yet — explore the interactive showcase, connect locally, or run in GitHub Actions.'}
                </h2>
              </div>
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss banner"
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 3 Clear Actions */}
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Action 1: Try Interactive Demo */}
              <button
                type="button"
                onClick={onTryDemo}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#ff3b5c] to-[#e11d48] px-4 py-2.5 text-xs font-bold text-white shadow-glowCrimson transition hover:brightness-110 active:scale-[0.99]"
              >
                <Play className="h-3.5 w-3.5 fill-white" />
                <span>{demoMode ? 'Load @TechSkyEH Demo Channel' : 'Try Interactive Demo'}</span>
              </button>

              {/* Action 2: Launch Local Engine */}
              <button
                type="button"
                onClick={() => setShowLocalCmd((prev) => !prev)}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold transition ${
                  showLocalCmd
                    ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-100'
                    : 'border-white/[0.12] bg-white/[0.05] text-slate-100 hover:border-white/[0.22] hover:bg-white/[0.1]'
                }`}
              >
                <Terminal className="h-3.5 w-3.5 text-emerald-400" />
                <span>Launch Local Engine</span>
              </button>

              {/* Action 3: Run in GitHub Actions */}
              <a
                href={GITHUB_ACTIONS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-sky-400/30 bg-sky-500/10 px-4 py-2.5 text-xs font-bold text-sky-200 transition hover:border-sky-400/55 hover:bg-sky-500/20"
              >
                <Cloud className="h-3.5 w-3.5 text-sky-300" />
                <span>Run in GitHub Actions</span>
                <ExternalLink className="h-3 w-3 opacity-80" />
              </a>

              {/* Quick Reconnect */}
              <button
                type="button"
                onClick={onReconnect}
                disabled={healthLoading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2.5 text-xs font-semibold text-slate-300 transition hover:border-white/[0.18] hover:text-white disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${healthLoading ? 'animate-spin text-[#ff3b5c]' : ''}`}
                />
                <span>Reconnect</span>
              </button>
            </div>

            {/* Expandable 1-Click Local Launch Command */}
            <AnimatePresence initial={false}>
              {showLocalCmd && (
                <motion.div
                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                  transition={{ duration: 0.2 }}
                  className="overflow-hidden"
                >
                  <div className="flex flex-col gap-2.5 rounded-xl border border-emerald-500/25 bg-[#060912]/90 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-[11px] font-semibold text-emerald-300">
                        Run on your machine, then click Reconnect to link this live page to{' '}
                        <code className="font-mono text-white">http://127.0.0.1:8000</code>
                      </p>
                      <code className="block overflow-x-auto whitespace-nowrap font-mono text-[11px] text-slate-200">
                        {LOCAL_LAUNCH_CMD}
                      </code>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopy()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.06] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/[0.12]"
                      >
                        {copied ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                            Copied!
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copy Command
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={onReconnect}
                        disabled={healthLoading}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/30 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${healthLoading ? 'animate-spin' : ''}`}
                        />
                        Reconnect
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}

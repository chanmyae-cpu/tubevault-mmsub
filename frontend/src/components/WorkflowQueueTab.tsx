import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Film,
  FolderOpen,
  Loader2,
  Minus,
  Radio,
  RefreshCw,
  Sparkles,
  StopCircle,
  Subtitles,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ItemStatus,
  JobItemState,
  JobState,
  JobStatus,
  StageStatus,
} from '../types/api';
import { cancelJob, fetchJob, getJobEventsUrl } from '../lib/api';
import { isDemoJobId } from '../lib/demoData';
import {
  PIPELINE_STAGES,
  formatDateTime,
  formatLogTime,
  isTerminalJobStatus,
} from '../lib/format';

interface WorkflowQueueTabProps {
  jobs: JobState[];
  selectedJobId: string | null;
  onSelectJob: (jobId: string) => void;
  onJobUpdated: (job: JobState) => void;
  onCancelDemoJob: (jobId: string) => void;
  onRefreshJobs: () => void;
  onOpenLibrary: (outputDir: string) => void;
  onGoExplore: () => void;
  isOffline: boolean;
  onTryDemo: () => void;
}

type ItemFilter = 'all' | 'active' | 'completed' | 'issues';

function statusBadgeStyle(status: JobStatus): string {
  switch (status) {
    case 'running':
      return 'border-[#ff3b5c]/45 bg-[#ff3b5c]/15 text-[#fb7185]';
    case 'queued':
      return 'border-amber-400/40 bg-amber-500/15 text-amber-300';
    case 'completed':
      return 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300';
    case 'completed_with_errors':
      return 'border-amber-400/40 bg-amber-500/15 text-amber-200';
    case 'cancelled':
      return 'border-slate-500/40 bg-slate-500/15 text-slate-300';
    case 'failed':
      return 'border-rose-500/45 bg-rose-500/15 text-rose-300';
  }
}

function statusLabel(status: JobStatus): string {
  switch (status) {
    case 'queued':
      return 'Queued';
    case 'running':
      return 'Running Pipeline';
    case 'completed':
      return 'Completed';
    case 'completed_with_errors':
      return 'Completed with Warnings';
    case 'cancelled':
      return 'Cancelled';
    case 'failed':
      return 'Failed';
  }
}

function itemBadge(status: ItemStatus): { label: string; className: string } {
  switch (status) {
    case 'running':
      return {
        label: 'Active',
        className: 'border-[#ff3b5c]/45 bg-[#ff3b5c]/15 text-[#fb7185]',
      };
    case 'completed':
      return {
        label: 'Completed',
        className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
      };
    case 'skipped':
      return {
        label: 'Skipped',
        className: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
      };
    case 'failed':
      return {
        label: 'Error',
        className: 'border-rose-500/45 bg-rose-500/15 text-rose-300',
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        className: 'border-slate-500/35 bg-slate-500/15 text-slate-400',
      };
    default:
      return {
        label: 'Pending',
        className: 'border-white/[0.1] bg-white/[0.04] text-slate-400',
      };
  }
}

function formatSubtitleBadge(item: JobItemState): {
  label: string;
  tone: 'emerald' | 'amber' | 'sky';
} | null {
  const info = item.subtitle_info?.trim();
  const hasMySrt = item.subtitle_files?.some((f) => f.toLowerCase().endsWith('.my.srt'));
  if (info) {
    const lower = info.toLowerCase();
    if (lower.includes('translat')) {
      return { label: `MMSub (Translated) · ${info}`, tone: 'amber' };
    }
    if (lower.includes('my') || lower.includes('burmese') || lower.includes('youtube')) {
      return { label: `MMSub (YouTube) · ${info}`, tone: 'emerald' };
    }
    return { label: info, tone: hasMySrt ? 'emerald' : 'sky' };
  }
  if (hasMySrt) {
    return { label: 'MMSub (.my.srt)', tone: 'emerald' };
  }
  if (item.subtitle_files && item.subtitle_files.length > 0) {
    return { label: `${item.subtitle_files.length} subtitle(s)`, tone: 'sky' };
  }
  return null;
}

function StageNode({
  step,
  label,
  status,
  isLast,
}: {
  step: number;
  label: string;
  status: StageStatus;
  isLast: boolean;
}) {
  const prefersReducedMotion = useReducedMotion();

  const circleClass = (() => {
    switch (status) {
      case 'done':
        return 'border-emerald-400 bg-emerald-500 text-slate-950 shadow-glowEmerald';
      case 'running':
        return 'border-[#ff3b5c] bg-[#ff3b5c]/25 text-[#fb7185] shadow-glowCrimson';
      case 'error':
        return 'border-rose-500 bg-rose-500/20 text-rose-300';
      case 'skipped':
        return 'border-amber-500/45 bg-amber-500/12 text-amber-300';
      default:
        return 'border-white/[0.14] bg-[#080c17] text-slate-500';
    }
  })();

  const labelClass = (() => {
    switch (status) {
      case 'done':
        return 'text-emerald-300 font-medium';
      case 'running':
        return 'text-white font-bold';
      case 'error':
        return 'text-rose-300';
      case 'skipped':
        return 'text-amber-300/85';
      default:
        return 'text-slate-500';
    }
  })();

  const connectorFill =
    status === 'done'
      ? '100%'
      : status === 'running'
        ? '55%'
        : '0%';

  return (
    <div className="flex flex-1 items-center">
      <div className="flex flex-col items-center gap-1.5 text-center">
        <motion.div
          animate={
            prefersReducedMotion
              ? undefined
              : status === 'running'
                ? { scale: [1, 1.08, 1] }
                : status === 'done'
                  ? { scale: 1 }
                  : { scale: 0.96 }
          }
          transition={
            status === 'running'
              ? { repeat: Infinity, duration: 1.6, ease: 'easeInOut' }
              : { type: 'spring', stiffness: 360, damping: 24 }
          }
          title={`${step}. ${label}: ${status}`}
          className={`flex h-8 w-8 items-center justify-center rounded-full border text-[11px] font-bold transition-colors ${circleClass}`}
        >
          {status === 'done' ? (
            <Check className="h-3.5 w-3.5 stroke-[3]" />
          ) : status === 'running' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : status === 'error' ? (
            <X className="h-3.5 w-3.5 stroke-[3]" />
          ) : status === 'skipped' ? (
            <Minus className="h-3.5 w-3.5" />
          ) : (
            <span className="font-mono text-[10px]">{step}</span>
          )}
        </motion.div>
        <span className={`text-[10px] leading-tight sm:text-[11px] ${labelClass}`}>
          {step}. {label}
        </span>
      </div>
      {!isLast && (
        <div className="mx-1.5 mb-5 h-[2px] flex-1 overflow-hidden rounded-full bg-white/[0.08]">
          <motion.div
            initial={false}
            animate={{ width: connectorFill }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.35, ease: 'easeOut' }}
            className={`h-full rounded-full ${
              status === 'done'
                ? 'bg-gradient-to-r from-emerald-400 to-teal-300'
                : 'bg-gradient-to-r from-[#ff3b5c] to-amber-400'
            }`}
          />
        </div>
      )}
    </div>
  );
}

export function WorkflowQueueTab({
  jobs,
  selectedJobId,
  onSelectJob,
  onJobUpdated,
  onCancelDemoJob,
  onRefreshJobs,
  onOpenLibrary,
  onGoExplore,
  isOffline,
  onTryDemo,
}: WorkflowQueueTabProps) {
  const prefersReducedMotion = useReducedMotion();
  const [sseMode, setSseMode] = useState<'idle' | 'sse' | 'polling' | 'demo'>('idle');
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [logsExpanded, setLogsExpanded] = useState(true);
  const [autoScrollLogs, setAutoScrollLogs] = useState(true);
  const [itemFilter, setItemFilter] = useState<ItemFilter>('all');
  const logContainerRef = useRef<HTMLDivElement | null>(null);

  const activeJob = useMemo(() => {
    if (jobs.length === 0) return null;
    if (selectedJobId) {
      const found = jobs.find((j) => j.id === selectedJobId);
      if (found) return found;
    }
    return jobs[0];
  }, [jobs, selectedJobId]);

  const activeJobId = activeJob?.id ?? null;
  const activeJobTerminal = activeJob ? isTerminalJobStatus(activeJob.status) : true;
  const activeJobIsDemo = activeJobId ? isDemoJobId(activeJobId) : false;

  // Live EventSource + automatic reconnect & polling fallback (skipped for local demo jobs)
  useEffect(() => {
    if (!activeJobId || activeJobTerminal) {
      setSseMode('idle');
      return;
    }

    if (activeJobIsDemo) {
      setSseMode('demo');
      return;
    }

    let cancelled = false;
    let es: EventSource | null = null;
    let pollTimer: number | null = null;
    let reconnectTimer: number | null = null;

    const startPolling = () => {
      if (pollTimer !== null || cancelled) return;
      setSseMode('polling');
      const pollOnce = async () => {
        if (cancelled) return;
        try {
          const latest = await fetchJob(activeJobId);
          if (!cancelled) {
            onJobUpdated(latest);
            if (isTerminalJobStatus(latest.status)) {
              stopPolling();
            }
          }
        } catch {
          // Ignore transient network hiccups during poll
        }
      };
      void pollOnce();
      pollTimer = window.setInterval(pollOnce, 2500);
    };

    const stopPolling = () => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const handlePayload = (raw: string) => {
      if (cancelled) return;
      try {
        const parsed = JSON.parse(raw) as JobState;
        onJobUpdated(parsed);
        if (isTerminalJobStatus(parsed.status)) {
          es?.close();
          stopPolling();
          setSseMode('idle');
        }
      } catch {
        // Ignore malformed SSE payload
      }
    };

    const connectSse = () => {
      if (cancelled) return;
      if (typeof EventSource === 'undefined') {
        startPolling();
        return;
      }
      try {
        es = new EventSource(getJobEventsUrl(activeJobId));
        es.onopen = () => {
          if (!cancelled) {
            setSseMode('sse');
            stopPolling();
          }
        };
        es.addEventListener('update', (evt) => {
          handlePayload((evt as MessageEvent<string>).data);
        });
        es.onmessage = (evt) => {
          if (evt.data) handlePayload(evt.data);
        };
        es.onerror = () => {
          es?.close();
          es = null;
          if (!cancelled) {
            startPolling();
            reconnectTimer = window.setTimeout(() => {
              if (!cancelled) connectSse();
            }, 6000);
          }
        };
      } catch {
        startPolling();
      }
    };

    connectSse();

    return () => {
      cancelled = true;
      es?.close();
      stopPolling();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    };
  }, [activeJobId, activeJobTerminal, activeJobIsDemo, onJobUpdated]);

  // Auto-scroll activity logs
  useEffect(() => {
    if (!logsExpanded || !autoScrollLogs || !logContainerRef.current) return;
    logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
  }, [activeJob?.logs.length, logsExpanded, autoScrollLogs]);

  const handleCancel = async () => {
    if (!activeJob || cancelling) return;
    if (isDemoJobId(activeJob.id)) {
      onCancelDemoJob(activeJob.id);
      return;
    }
    setCancelling(true);
    setCancelError(null);
    try {
      const updated = await cancelJob(activeJob.id);
      onJobUpdated(updated);
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Failed to cancel job');
    } finally {
      setCancelling(false);
    }
  };

  const filteredItems = useMemo(() => {
    if (!activeJob) return [];
    return activeJob.items.filter((item) => {
      if (itemFilter === 'active') {
        return item.status === 'running' || item.status === 'pending';
      }
      if (itemFilter === 'completed') {
        return item.status === 'completed';
      }
      if (itemFilter === 'issues') {
        return (
          item.status === 'failed' ||
          item.status === 'skipped' ||
          item.status === 'cancelled'
        );
      }
      return true;
    });
  }, [activeJob, itemFilter]);

  if (!activeJob) {
    return (
      <section className="studio-card rounded-2xl p-12 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-white/[0.12] bg-[#080c17] text-slate-400 shadow-floating">
          <Activity className="h-7 w-7 text-[#ff3b5c]" />
        </div>
        <h2 className="mt-4 text-lg font-bold text-white">No workflow jobs yet</h2>
        <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-400">
          Inspect a YouTube channel, playlist, or video in Explore &amp; Select, choose
          your Myanmar subtitle options, and launch a live 5-stage download workflow.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={onGoExplore}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#ff3b5c] to-[#e11d48] px-5 py-2.5 text-xs font-bold text-white shadow-glowCrimson transition hover:brightness-110"
          >
            Go to Explore &amp; Select
          </button>
          {isOffline && (
            <button
              type="button"
              onClick={onTryDemo}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-2.5 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/25"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Try Interactive Demo
            </button>
          )}
        </div>
      </section>
    );
  }

  const isRunning = activeJob.status === 'running' || activeJob.status === 'queued';
  const overallPercent = Math.min(100, Math.max(0, activeJob.progress?.percent ?? 0));

  return (
    <div className="space-y-5">
      {/* Job Selector Strip */}
      {jobs.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {jobs.map((job) => {
            const selected = job.id === activeJob.id;
            const running = job.status === 'running' || job.status === 'queued';
            return (
              <button
                key={job.id}
                type="button"
                onClick={() => onSelectJob(job.id)}
                className={`flex shrink-0 items-center gap-2.5 rounded-xl border px-3.5 py-2 text-left backdrop-blur-md transition ${
                  selected
                    ? 'border-[#ff3b5c]/65 bg-[#ff3b5c]/15 text-white shadow-glowCrimson'
                    : 'border-white/[0.08] bg-[#0c101d]/80 text-slate-300 hover:border-white/[0.18]'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    running
                      ? 'animate-pulse bg-[#ff3b5c]'
                      : job.status === 'completed'
                        ? 'bg-emerald-400'
                        : job.status === 'failed'
                          ? 'bg-rose-400'
                          : 'bg-amber-400'
                  }`}
                />
                <div className="max-w-[210px]">
                  <div className="truncate font-myanmar-safe text-xs font-semibold">
                    {job.source_title}
                  </div>
                  <div className="font-mono text-[10px] text-slate-400">
                    {job.progress.completed}/{job.progress.total} ·{' '}
                    {formatDateTime(job.created_at)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Job Summary Header Card */}
      <section className="studio-card rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusBadgeStyle(
                  activeJob.status,
                )}`}
              >
                {isRunning && <Loader2 className="h-3 w-3 animate-spin" />}
                {activeJob.status === 'completed' && <CheckCircle2 className="h-3 w-3" />}
                {statusLabel(activeJob.status)}
              </span>

              {isRunning && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.05] px-2.5 py-0.5 font-mono text-[10px] text-slate-200">
                  <Radio
                    className={`h-3 w-3 ${
                      sseMode === 'sse' || sseMode === 'demo'
                        ? 'animate-pulse text-emerald-400'
                        : 'text-amber-400'
                    }`}
                  />
                  {sseMode === 'demo'
                    ? 'Interactive Demo Stream'
                    : sseMode === 'sse'
                      ? 'Live SSE Stream'
                      : 'Polling Fallback'}
                </span>
              )}

              <span className="font-mono text-[11px] text-slate-500">
                #{activeJob.id.slice(0, 10)}
              </span>
            </div>

            <h2 className="font-myanmar-safe text-lg font-bold text-white sm:text-xl">
              {activeJob.source_title}
            </h2>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                <FolderOpen className="h-3.5 w-3.5 text-slate-500" />
                {activeJob.output_dir}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-slate-500" />
                Started {formatDateTime(activeJob.created_at)}
              </span>
              {activeJob.source_url && (
                <a
                  href={activeJob.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-slate-300 transition hover:text-[#fb7185]"
                >
                  Source
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!activeJobIsDemo && (
              <button
                type="button"
                onClick={onRefreshJobs}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.11] bg-white/[0.05] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.1]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenLibrary(activeJob.output_dir)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/22"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Open Library
            </button>
            {isRunning && (
              <button
                type="button"
                onClick={() => void handleCancel()}
                disabled={cancelling}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/45 bg-rose-500/15 px-3.5 py-2 text-xs font-bold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50"
              >
                {cancelling ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <StopCircle className="h-3.5 w-3.5" />
                )}
                Cancel Job
              </button>
            )}
          </div>
        </div>

        {cancelError && (
          <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {cancelError}
          </div>
        )}

        {/* Overall Progress Bar */}
        <div className="mt-5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3 font-mono">
              <span className="font-semibold text-white">
                {activeJob.progress.completed} / {activeJob.progress.total} completed
              </span>
              {activeJob.progress.skipped > 0 && (
                <span className="text-amber-300">
                  {activeJob.progress.skipped} skipped
                </span>
              )}
              {activeJob.progress.failed > 0 && (
                <span className="text-rose-400">
                  {activeJob.progress.failed} failed
                </span>
              )}
            </div>
            <span className="font-mono text-sm font-bold text-white">
              {overallPercent.toFixed(0)}%
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <motion.div
              initial={false}
              animate={{ width: `${overallPercent}%` }}
              transition={{ duration: prefersReducedMotion ? 0.01 : 0.45, ease: 'easeOut' }}
              className={`h-full rounded-full ${
                activeJob.status === 'completed'
                  ? 'bg-gradient-to-r from-emerald-500 to-teal-300'
                  : activeJob.status === 'failed' || activeJob.status === 'cancelled'
                    ? 'bg-gradient-to-r from-rose-500 to-amber-500'
                    : 'bg-gradient-to-r from-[#ff3b5c] via-rose-400 to-emerald-400'
              }`}
            />
          </div>
        </div>
      </section>

      {/* Per-Video 5-Stage Visual Pipeline Cards */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold uppercase tracking-wider text-slate-300">
            5-Stage Pipeline ({activeJob.items.length}{' '}
            {activeJob.items.length === 1 ? 'Video' : 'Videos'})
          </h3>
          {activeJob.items.length > 3 && (
            <div className="flex items-center rounded-lg border border-white/[0.09] bg-[#0a0e1a] p-0.5 text-[11px]">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'active', label: 'Active' },
                  { id: 'completed', label: 'Done' },
                  { id: 'issues', label: 'Skipped / Errors' },
                ] as Array<{ id: ItemFilter; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setItemFilter(f.id)}
                  className={`rounded-md px-2.5 py-1 font-semibold transition ${
                    itemFilter === f.id
                      ? 'bg-white/[0.13] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3">
          {filteredItems.map((item, idx) => {
            const badge = itemBadge(item.status);
            const subBadge = formatSubtitleBadge(item);
            const pct = Math.min(100, Math.max(0, item.percent ?? 0));

            return (
              <motion.article
                key={`${item.id}-${idx}`}
                initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.28,
                  delay: prefersReducedMotion ? 0 : Math.min(idx, 6) * 0.05,
                }}
                className={`studio-surface rounded-2xl p-4 transition ${
                  item.status === 'running'
                    ? 'border-[#ff3b5c]/50 shadow-[0_18px_42px_-16px_rgba(255,59,92,0.45)]'
                    : item.status === 'completed'
                      ? 'border-emerald-500/25'
                      : ''
                }`}
              >
                {/* Video Header Row */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-[#05070e] sm:w-32 sm:shrink-0">
                    {item.thumbnail ? (
                      <img
                        src={item.thumbnail}
                        alt={item.title}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-slate-600">
                        <Film className="h-6 w-6" />
                      </div>
                    )}
                  </div>

                  {/* Title & Telemetry */}
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h4 className="font-myanmar-safe text-sm font-bold text-white">
                        {item.title}
                      </h4>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {subBadge && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              subBadge.tone === 'emerald'
                                ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                                : subBadge.tone === 'amber'
                                  ? 'border-amber-500/35 bg-amber-500/15 text-amber-200'
                                  : 'border-sky-500/35 bg-sky-500/15 text-sky-200'
                            }`}
                          >
                            <Subtitles className="h-3 w-3" />
                            {subBadge.label}
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                    </div>

                    {/* Progress Bar + Speed / ETA */}
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-400">
                        <div className="flex items-center gap-3">
                          <span className="font-semibold text-slate-200">
                            {pct.toFixed(0)}%
                          </span>
                          {item.speed && item.speed !== '-' && (
                            <span className="text-emerald-300">{item.speed}</span>
                          )}
                          {item.eta && item.eta !== '-' && <span>ETA {item.eta}</span>}
                        </div>
                        {item.output_file && (
                          <span className="max-w-[260px] truncate text-[10px] text-slate-500">
                            {item.output_file.split(/[\\/]/).pop()}
                          </span>
                        )}
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                        <motion.div
                          initial={false}
                          animate={{ width: `${pct}%` }}
                          transition={{
                            duration: prefersReducedMotion ? 0.01 : 0.3,
                            ease: 'easeOut',
                          }}
                          className={`h-full rounded-full ${
                            item.status === 'completed'
                              ? 'bg-emerald-400'
                              : item.status === 'failed'
                                ? 'bg-rose-500'
                                : item.status === 'skipped'
                                  ? 'bg-amber-400'
                                  : 'bg-gradient-to-r from-[#ff3b5c] to-amber-400'
                          }`}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* 5-Stage Spatial Visual Stepper */}
                <div className="mt-4 overflow-x-auto border-t border-white/[0.07] pt-4">
                  <div className="flex min-w-[460px] items-center justify-between px-1">
                    {PIPELINE_STAGES.map((stage, sIdx) => (
                      <StageNode
                        key={stage.key}
                        step={stage.step}
                        label={stage.label}
                        status={item.stages?.[stage.key] ?? 'pending'}
                        isLast={sIdx === PIPELINE_STAGES.length - 1}
                      />
                    ))}
                  </div>
                </div>

                {/* Error or Skip Reason */}
                {item.error && (
                  <div
                    title={item.error}
                    className={`mt-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                      item.status === 'skipped'
                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                        : 'border-rose-500/35 bg-rose-500/10 text-rose-200'
                    }`}
                  >
                    {item.status === 'skipped' ? (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    ) : (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                    )}
                    <span className="break-words">{item.error}</span>
                  </div>
                )}
              </motion.article>
            );
          })}
        </div>
      </section>

      {/* Collapsible Live Workflow Activity Log */}
      <section className="studio-card overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <button
            type="button"
            onClick={() => setLogsExpanded((prev) => !prev)}
            className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-200 hover:text-white"
          >
            <Terminal className="h-4 w-4 text-emerald-400" />
            <span>Live Workflow Activity Log</span>
            <span className="rounded-md bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
              {activeJob.logs.length}
            </span>
            {logsExpanded ? (
              <ChevronUp className="h-4 w-4 text-slate-400" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-400" />
            )}
          </button>

          {logsExpanded && (
            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-400">
              <input
                type="checkbox"
                checked={autoScrollLogs}
                onChange={(e) => setAutoScrollLogs(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-white/20 bg-[#060912] accent-[#ff3b5c]"
              />
              Auto-scroll
            </label>
          )}
        </div>

        {logsExpanded && (
          <div
            ref={logContainerRef}
            className="max-h-64 overflow-y-auto bg-[#05070e]/90 p-4 font-mono text-[11px] leading-relaxed"
          >
            {activeJob.logs.length === 0 ? (
              <p className="text-slate-500">Waiting for pipeline events...</p>
            ) : (
              activeJob.logs.map((entry, idx) => (
                <div key={`${entry.ts}-${idx}`} className="flex gap-3 py-0.5">
                  <span className="shrink-0 text-slate-500">
                    {formatLogTime(entry.ts)}
                  </span>
                  <span
                    className={`w-10 shrink-0 font-semibold uppercase ${
                      entry.level === 'error'
                        ? 'text-rose-400'
                        : entry.level === 'warn'
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                    }`}
                  >
                    {entry.level}
                  </span>
                  <span
                    className={`break-words ${
                      entry.level === 'error'
                        ? 'text-rose-200'
                        : entry.level === 'warn'
                          ? 'text-amber-200'
                          : 'text-slate-300'
                    }`}
                  >
                    {entry.message}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </section>
    </div>
  );
}

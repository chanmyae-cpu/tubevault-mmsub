import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Cloud,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  GitBranch,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Server,
  Sparkles,
  Terminal,
  Trash2,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import type {
  GitHubWorkflowRun,
  HealthResponse,
  SubtitleLang,
  VideoQuality,
} from '../types/api';
import {
  GITHUB_ACTIONS_RUNNER_URL,
  GITHUB_PAGES_URL,
  GITHUB_REPO,
  GITHUB_REPO_URL,
  dispatchGitHubWorkflow,
  fetchGitHubWorkflowRuns,
  getDefaultApiBase,
  getStoredGitHubToken,
  isLocalHostOrigin,
  setStoredGitHubToken,
} from '../lib/api';
import { formatDateTime } from '../lib/format';

interface CloudTabProps {
  health: HealthResponse | null;
  healthError: string | null;
  healthLoading: boolean;
  apiBase: string;
  onSaveApiBase: (nextBase: string) => void;
  onResetApiBase: () => void;
  onTestConnection: () => void;
}

function runStatusBadge(run: GitHubWorkflowRun): {
  label: string;
  className: string;
  pulse?: boolean;
} {
  if (run.status === 'in_progress' || run.status === 'queued') {
    return {
      label: run.status === 'queued' ? 'Queued' : 'Running',
      className: 'border-[#ff3b5c]/40 bg-[#ff3b5c]/15 text-[#fb7185]',
      pulse: true,
    };
  }
  switch (run.conclusion) {
    case 'success':
      return {
        label: 'Success',
        className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
      };
    case 'failure':
      return {
        label: 'Failed',
        className: 'border-rose-500/45 bg-rose-500/15 text-rose-300',
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        className: 'border-slate-500/40 bg-slate-500/15 text-slate-300',
      };
    default:
      return {
        label: run.conclusion || run.status || 'Unknown',
        className: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
      };
  }
}

export function CloudTab({
  health,
  healthError,
  healthLoading,
  apiBase,
  onSaveApiBase,
  onResetApiBase,
  onTestConnection,
}: CloudTabProps) {
  const [engineInput, setEngineInput] = useState(apiBase);

  // GitHub Actions Cloud Runner form
  const [ghUrl, setGhUrl] = useState('https://www.youtube.com/@TechSkyEH/videos');
  const [ghQuality, setGhQuality] = useState<VideoQuality>('1080p');
  const [ghSubtitleLang, setGhSubtitleLang] = useState<SubtitleLang>('my');
  const [ghMaxItems, setGhMaxItems] = useState('10');
  const [ghEmbedSubtitles, setGhEmbedSubtitles] = useState(true);
  const [ghUseAiWhisper, setGhUseAiWhisper] = useState(true);
  const [ghWhisperModel, setGhWhisperModel] = useState<'tiny' | 'base'>('base');
  const [ghToken, setGhToken] = useState<string>(() => getStoredGitHubToken());
  const [showToken, setShowToken] = useState(false);

  const [dispatching, setDispatching] = useState(false);
  const [dispatchSuccess, setDispatchSuccess] = useState<string | null>(null);
  const [dispatchError, setDispatchError] = useState<string | null>(null);

  // Recent workflow runs
  const [runs, setRuns] = useState<GitHubWorkflowRun[]>([]);
  const [runsLoading, setRunsLoading] = useState(false);
  const [runsError, setRunsError] = useState<string | null>(null);

  useEffect(() => {
    setEngineInput(apiBase);
  }, [apiBase]);

  const loadRuns = useCallback(async () => {
    setRunsLoading(true);
    setRunsError(null);
    try {
      const list = await fetchGitHubWorkflowRuns(ghToken || undefined);
      setRuns(list);
    } catch (err) {
      setRunsError(
        err instanceof Error
          ? err.message
          : 'Unable to fetch GitHub Actions workflow runs.',
      );
    } finally {
      setRunsLoading(false);
    }
  }, [ghToken]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  const handleEngineSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSaveApiBase(engineInput);
  };

  const handleTokenChange = (val: string) => {
    setGhToken(val);
    setStoredGitHubToken(val);
  };

  const handleDispatch = async (e: FormEvent) => {
    e.preventDefault();
    if (!ghUrl.trim() || dispatching) return;
    setDispatching(true);
    setDispatchError(null);
    setDispatchSuccess(null);

    try {
      await dispatchGitHubWorkflow(ghToken, {
        url: ghUrl.trim(),
        quality: ghQuality,
        subtitle_lang: ghSubtitleLang,
        max_items: ghMaxItems,
        embed_subtitles: ghEmbedSubtitles,
        use_ai_whisper: ghUseAiWhisper,
        whisper_model: ghWhisperModel,
      });
      setDispatchSuccess(
        'Cloud workflow dispatched to GitHub Actions! Refreshing live runs in 3 seconds...',
      );
      window.setTimeout(() => {
        void loadRuns();
      }, 3000);
    } catch (err) {
      setDispatchError(
        err instanceof Error ? err.message : 'Failed to dispatch GitHub Actions workflow',
      );
    } finally {
      setDispatching(false);
    }
  };

  const connected = Boolean(health && !healthError);
  const localOrigin = isLocalHostOrigin();

  return (
    <div className="space-y-6">
      {/* Top Dual-Mode Hero & Repo Links */}
      <section className="studio-card relative overflow-hidden rounded-2xl p-5 shadow-studio sm:p-6">
        <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-emerald-500/[0.08] blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                  connected
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    connected
                      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]'
                      : 'bg-sky-400 animate-pulse'
                  }`}
                />
                {connected ? 'Local AI Engine Connected' : 'Cloud Mode (GitHub Pages)'}
              </span>
              <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-0.5 font-mono text-[10px] text-slate-300">
                {GITHUB_REPO}
              </span>
            </div>
            <h1 className="text-xl font-bold tracking-tight text-white">
              Dual-Mode Engine Connector &amp; GitHub Actions Cloud Runner
            </h1>
            <p className="max-w-2xl text-xs leading-relaxed text-slate-400">
              Connect this interface directly to your local AI Whisper engine (
              <code className="font-mono text-emerald-300">http://127.0.0.1:8000</code> or
              any tunnel URL) OR dispatch cloud AI Myanmar Subtitle jobs on GitHub Actions
              from anywhere — even when your PC is off.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 py-2.5 text-xs font-semibold text-white transition hover:border-white/[0.22] hover:bg-white/[0.1]"
            >
              <GitBranch className="h-3.5 w-3.5 text-emerald-400" />
              GitHub Repository
              <ExternalLink className="h-3 w-3 text-slate-400" />
            </a>
            <a
              href={GITHUB_ACTIONS_RUNNER_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-[#ff3b5c]/40 bg-[#ff3b5c]/15 px-3.5 py-2.5 text-xs font-bold text-[#fb7185] transition hover:bg-[#ff3b5c]/25"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Open GitHub Actions Runner
              <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={GITHUB_PAGES_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-sky-500/35 bg-sky-500/10 px-3.5 py-2.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/20"
            >
              <Globe className="h-3.5 w-3.5" />
              Live Pages URL
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Local AI Engine Connector */}
        <section className="studio-card flex flex-col justify-between space-y-5 rounded-2xl p-5 shadow-studio xl:col-span-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                  <Server className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-white">Local AI Engine URL</h2>
                  <p className="text-[11px] text-slate-400">
                    Connect to local FastAPI + Whisper backend or HTTPS tunnel
                  </p>
                </div>
              </div>
              {connected ? (
                <Wifi className="h-4 w-4 text-emerald-400" />
              ) : (
                <WifiOff className="h-4 w-4 text-amber-400" />
              )}
            </div>

            <form onSubmit={handleEngineSubmit} className="space-y-3">
              <div>
                <label
                  htmlFor="engine-url-input"
                  className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400"
                >
                  <span className="flex items-center gap-1.5">
                    <Link2 className="h-3.5 w-3.5" />
                    Engine Base URL
                  </span>
                  <span className="font-mono text-[10px] font-normal normal-case text-slate-500">
                    Default: {getDefaultApiBase() || 'Same Origin (localhost)'}
                  </span>
                </label>
                <input
                  id="engine-url-input"
                  type="text"
                  value={engineInput}
                  onChange={(e) => setEngineInput(e.target.value)}
                  placeholder={
                    localOrigin
                      ? 'Leave blank for same-origin or enter http://127.0.0.1:8000'
                      : 'http://127.0.0.1:8000'
                  }
                  className="h-11 w-full rounded-xl border border-white/[0.1] bg-[#090b10]/90 px-3 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-400/60"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={healthLoading}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-glowEmerald transition hover:brightness-110 disabled:opacity-50"
                >
                  {healthLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Save &amp; Test Connection
                </button>
                <button
                  type="button"
                  onClick={onTestConnection}
                  disabled={healthLoading}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.08]"
                >
                  Reconnect
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onResetApiBase();
                    setEngineInput(getDefaultApiBase());
                  }}
                  title="Reset to default engine URL"
                  className="inline-flex items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.03] px-2.5 py-2.5 text-xs text-slate-400 transition hover:bg-white/[0.08] hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>

            {/* Live Engine Capabilities */}
            {connected && health ? (
              <div className="space-y-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] p-3.5">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  Connected to Local AI Engine
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded-lg border border-white/[0.06] bg-[#090b10]/70 px-2.5 py-2">
                    <div className="text-slate-400">yt-dlp</div>
                    <div className="mt-0.5 font-mono font-semibold text-white">
                      {health.yt_dlp}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/[0.06] bg-[#090b10]/70 px-2.5 py-2">
                    <div className="text-slate-400">FFmpeg</div>
                    <div className="mt-0.5 font-semibold text-emerald-300">
                      {health.ffmpeg ? 'Ready' : 'Not detected'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/[0.06] bg-[#090b10]/70 px-2.5 py-2">
                    <div className="flex items-center gap-1 text-slate-400">
                      <Cpu className="h-3 w-3 text-emerald-400" />
                      AI Whisper
                    </div>
                    <div className="mt-0.5 font-semibold text-emerald-300">
                      {health.whisper_available
                        ? `Ready (${health.whisper_device || 'cpu'})`
                        : 'Not installed'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/[0.06] bg-[#090b10]/70 px-2.5 py-2">
                    <div className="text-slate-400">AI Translate Keys</div>
                    <div className="mt-0.5 font-medium text-slate-200">
                      {health.gemini_key_configured
                        ? 'Gemini Env Ready'
                        : health.openai_key_configured
                          ? 'OpenAI Env Ready'
                          : 'Free AI Active'}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-3.5 text-xs">
                <div className="flex items-start gap-2 text-amber-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  <div>
                    <p className="font-bold">Local engine not reachable right now</p>
                    <p className="mt-0.5 text-[11px] text-amber-200/80">
                      {healthError ||
                        'Start your local TubeVault server to unlock Library browsing, Cinema MMSub playback, and instant local AI Whisper.'}
                    </p>
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#090b10]/90 p-3 font-mono text-[11px] text-slate-300">
                  <div className="flex items-center gap-1.5 text-slate-400">
                    <Terminal className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Run locally on Windows / macOS / Linux:</span>
                  </div>
                  <code className="mt-1.5 block text-emerald-300">
                    start.bat &nbsp;# or: python run.py
                  </code>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-white/[0.06] bg-[#0d1018]/80 p-3 text-[11px] leading-relaxed text-slate-400">
            <strong className="text-slate-200">Tip:</strong> When viewing this app on{' '}
            <code className="font-mono text-sky-300">github.io</code>, your browser can
            talk directly to <code className="font-mono text-emerald-300">http://127.0.0.1:8000</code>{' '}
            because the backend enables CORS for{' '}
            <code className="font-mono text-slate-300">https://chanmyae-cpu.github.io</code>.
          </div>
        </section>

        {/* Right: GitHub Actions AI MMSub Cloud Runner */}
        <section className="studio-card space-y-4 rounded-2xl p-5 shadow-studio xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#ff3b5c]/35 bg-[#ff3b5c]/15 text-[#fb7185]">
                <Cloud className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-white">
                  GitHub Actions AI MMSub Cloud Runner
                </h2>
                <p className="text-[11px] text-slate-400">
                  Run <code className="font-mono text-slate-300">yt-download.yml</code> in
                  GitHub&apos;s cloud with AI Whisper + Burmese translation &amp; download
                  artifacts
                </p>
              </div>
            </div>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
              AI Whisper Enabled
            </span>
          </div>

          <form onSubmit={handleDispatch} className="space-y-4">
            {/* Target URL */}
            <div>
              <label
                htmlFor="cloud-yt-url"
                className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
              >
                YouTube Channel, Playlist, or Video URL
              </label>
              <input
                id="cloud-yt-url"
                type="text"
                required
                value={ghUrl}
                onChange={(e) => setGhUrl(e.target.value)}
                placeholder="https://www.youtube.com/@TechSkyEH/videos"
                className="h-11 w-full rounded-xl border border-white/[0.1] bg-[#090b10]/90 px-3 text-xs text-white placeholder-slate-500 focus:border-[#ff3b5c]/60"
              />
            </div>

            {/* Grid Options */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-400">
                  Quality
                </label>
                <select
                  value={ghQuality}
                  onChange={(e) => setGhQuality(e.target.value as VideoQuality)}
                  className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#090b10]/90 px-2.5 text-xs text-slate-100"
                >
                  <option value="1080p" className="bg-[#111520]">1080p MP4</option>
                  <option value="720p" className="bg-[#111520]">720p MP4</option>
                  <option value="best" className="bg-[#111520]">Best (4K)</option>
                  <option value="audio" className="bg-[#111520]">Audio (M4A)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-400">
                  Subtitles
                </label>
                <select
                  value={ghSubtitleLang}
                  onChange={(e) => setGhSubtitleLang(e.target.value as SubtitleLang)}
                  className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#090b10]/90 px-2.5 text-xs text-slate-100"
                >
                  <option value="my" className="bg-[#111520]">Myanmar (my)</option>
                  <option value="my+en" className="bg-[#111520]">Myanmar + EN</option>
                  <option value="en" className="bg-[#111520]">English (en)</option>
                  <option value="none" className="bg-[#111520]">None</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-400">
                  Max Videos
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={ghMaxItems}
                  onChange={(e) => setGhMaxItems(e.target.value)}
                  className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#090b10]/90 px-3 font-mono text-xs text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-400">
                  Whisper Model
                </label>
                <select
                  value={ghWhisperModel}
                  onChange={(e) => setGhWhisperModel(e.target.value as 'tiny' | 'base')}
                  disabled={!ghUseAiWhisper}
                  className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#090b10]/90 px-2.5 text-xs text-slate-100 disabled:opacity-45"
                >
                  <option value="base" className="bg-[#111520]">base (Balanced)</option>
                  <option value="tiny" className="bg-[#111520]">tiny (Fastest)</option>
                </select>
              </div>
            </div>

            {/* Toggles */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] px-3 py-2.5">
                <div>
                  <span className="block text-xs font-semibold text-slate-100">
                    AI Whisper Fallback
                  </span>
                  <span className="block text-[10px] text-slate-400">
                    Transcribe + Burmese AI translate when captions missing
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={ghUseAiWhisper}
                  onClick={() => setGhUseAiWhisper((v) => !v)}
                  className={`relative inline-flex h-5 w-10 shrink-0 items-center rounded-full transition ${
                    ghUseAiWhisper ? 'bg-emerald-500' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                      ghUseAiWhisper ? 'translate-x-5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#0d1018]/80 px-3 py-2.5">
                <div>
                  <span className="block text-xs font-semibold text-slate-100">
                    Embed Soft Subtitles
                  </span>
                  <span className="block text-[10px] text-slate-400">
                    Mux .my.srt directly into MP4 artifact
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={ghEmbedSubtitles}
                  onClick={() => setGhEmbedSubtitles((v) => !v)}
                  className={`relative inline-flex h-5 w-10 shrink-0 items-center rounded-full transition ${
                    ghEmbedSubtitles ? 'bg-[#ff3b5c]' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                      ghEmbedSubtitles ? 'translate-x-5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </label>
            </div>

            {/* Optional GitHub Token (stored ONLY in localStorage) */}
            <div className="rounded-xl border border-white/[0.08] bg-[#0d1018]/85 p-3">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="gh-pat-input"
                  className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300"
                >
                  <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                  Optional GitHub Token (Direct Dispatch)
                </label>
                {ghToken && (
                  <button
                    type="button"
                    onClick={() => handleTokenChange('')}
                    className="inline-flex items-center gap-1 text-[10px] text-rose-300 hover:text-rose-200"
                  >
                    <Trash2 className="h-3 w-3" />
                    Clear saved token
                  </button>
                )}
              </div>
              <div className="relative mt-2">
                <input
                  id="gh-pat-input"
                  type={showToken ? 'text' : 'password'}
                  autoComplete="off"
                  value={ghToken}
                  onChange={(e) => handleTokenChange(e.target.value)}
                  placeholder="github_pat_... (stored only in your browser localStorage)"
                  className="h-9 w-full rounded-lg border border-white/[0.08] bg-[#090b10] pl-3 pr-9 font-mono text-xs text-slate-100 placeholder-slate-600 focus:border-amber-400/50"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  aria-label={showToken ? 'Hide token' : 'Show token'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  {showToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
              <p className="mt-1.5 text-[10px] text-slate-500">
                No token? Use the zero-token <strong>Open GitHub Actions Runner</strong>{' '}
                button below to trigger runs directly on GitHub.com.
              </p>
            </div>

            {dispatchError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200"
              >
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{dispatchError}</span>
              </div>
            )}

            {dispatchSuccess && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>{dispatchSuccess}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                disabled={dispatching || !ghUrl.trim() || !ghToken.trim()}
                title={
                  !ghToken.trim()
                    ? 'Enter a GitHub Token above to dispatch via API, or use the zero-token Runner button'
                    : 'Dispatch yt-download.yml workflow'
                }
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#ff3b5c] to-[#e11d48] px-4 py-2.5 text-xs font-bold text-white shadow-glowCrimson transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
              >
                {dispatching ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                Dispatch Cloud AI MMSub Job
              </button>

              <a
                href={GITHUB_ACTIONS_RUNNER_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/[0.14] bg-white/[0.06] px-4 py-2.5 text-xs font-semibold text-white transition hover:border-emerald-400/50 hover:bg-emerald-500/15 hover:text-emerald-200"
              >
                <Play className="h-3.5 w-3.5 text-emerald-400" />
                Open GitHub Actions Runner
                <ExternalLink className="h-3 w-3 opacity-75" />
              </a>
            </div>
          </form>
        </section>
      </div>

      {/* Live Public GitHub Actions Runs Table */}
      <section className="studio-card overflow-hidden rounded-2xl shadow-studio">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-5 py-4">
          <div>
            <h2 className="text-sm font-bold text-white">
              Recent Cloud Workflow Runs ({GITHUB_REPO})
            </h2>
            <p className="text-[11px] text-slate-400">
              Live public runs from <code className="font-mono text-slate-300">yt-download.yml</code> — works with zero API token
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadRuns()}
            disabled={runsLoading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.08] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${runsLoading ? 'animate-spin' : ''}`} />
            Refresh Runs
          </button>
        </div>

        {runsError && (
          <div className="m-4 flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>{runsError}</span>
          </div>
        )}

        {runsLoading && runs.length === 0 ? (
          <div className="flex items-center justify-center gap-2 p-10 text-xs text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-[#ff3b5c]" />
            <span>Fetching recent GitHub Actions runs...</span>
          </div>
        ) : runs.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            No workflow runs yet for <code className="font-mono">yt-download.yml</code>.
            Trigger your first cloud AI MMSub run above!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.06] bg-[#0d1018]/70 text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-semibold">Run</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Trigger</th>
                  <th className="px-4 py-3 font-semibold">Started</th>
                  <th className="px-5 py-3 text-right font-semibold">Artifacts / Logs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {runs.map((run) => {
                  const badge = runStatusBadge(run);
                  return (
                    <tr
                      key={run.id}
                      className="transition hover:bg-white/[0.025]"
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-bold text-slate-300">
                            #{run.run_number}
                          </span>
                          <span className="max-w-xs truncate font-medium text-white">
                            {run.display_title || run.name || 'YouTube MMSub Download'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${badge.className}`}
                        >
                          {badge.pulse && (
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
                          )}
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-400">
                        {run.event}
                      </td>
                      <td className="px-4 py-3 text-slate-400">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3 w-3 text-slate-500" />
                          {formatDateTime(run.created_at)}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <a
                          href={run.html_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition hover:border-emerald-400/40 hover:bg-emerald-500/15 hover:text-emerald-200"
                        >
                          View Run
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

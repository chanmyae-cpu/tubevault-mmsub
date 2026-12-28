import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCheck,
  CheckCircle2,
  Cloud,
  Cookie,
  Cpu,
  Download,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
  Globe,
  HardDrive,
  KeyRound,
  Languages,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  Music,
  PlayCircle,
  RefreshCw,
  Search,
  Sparkles,
  Subtitles,
  Tv,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AiProvider,
  CookiesBrowser,
  CreateJobRequest,
  HealthResponse,
  InspectResponse,
  SubtitleLang,
  SubtitleMode,
  VideoPostItem,
  VideoQuality,
  WhisperModel,
} from '../types/api';
import { formatDuration, formatUploadDate } from '../lib/format';

export interface DownloadSettings {
  quality: VideoQuality;
  subtitleLang: SubtitleLang;
  subtitleMode: SubtitleMode;
  whisperModel: WhisperModel;
  aiProvider: AiProvider;
  aiApiKey: string;
  embedSubtitles: boolean;
  useArchive: boolean;
  cookiesBrowser: CookiesBrowser;
  outputDir: string;
}

interface ExploreTabProps {
  urlInput: string;
  onUrlInputChange: (val: string) => void;
  settings: DownloadSettings;
  onSettingsChange: (patch: Partial<DownloadSettings>) => void;
  health: HealthResponse | null;
  engineOffline: boolean;
  onReconnect: () => void;
  onOpenCloud: () => void;
  inspectData: InspectResponse | null;
  inspectLoading: boolean;
  inspectError: string | null;
  onDismissInspectError: () => void;
  onInspect: (urlOverride?: string) => void;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onSelectMany: (ids: string[]) => void;
  onClearSelection: () => void;
  startingJob: boolean;
  startJobError: string | null;
  onStartWorkflow: (payload: CreateJobRequest) => void;
}

type StatusFilter = 'all' | 'not_downloaded' | 'public_only';
type ViewMode = 'grid' | 'list';

const COOKIE_OPTIONS: Array<{ value: CookiesBrowser; label: string }> = [
  { value: 'none', label: 'No Cookies' },
  { value: 'chrome', label: 'Chrome' },
  { value: 'edge', label: 'Edge' },
  { value: 'firefox', label: 'Firefox' },
  { value: 'brave', label: 'Brave' },
];

const QUALITY_OPTIONS: Array<{
  value: VideoQuality;
  label: string;
  sublabel: string;
  badge?: string;
}> = [
  { value: '1080p', label: '1080p MP4', sublabel: 'Full HD H.264 + AAC', badge: 'Recommended' },
  { value: '720p', label: '720p MP4', sublabel: 'Balanced size & speed' },
  { value: 'best', label: 'Best up to 4K', sublabel: 'Highest available stream' },
  { value: 'audio', label: 'Audio Only (M4A)', sublabel: 'Compact podcast / music' },
];

const SUBTITLE_LANG_OPTIONS: Array<{
  value: SubtitleLang;
  label: string;
  myanmarLabel?: string;
  desc: string;
}> = [
  {
    value: 'my',
    label: 'Myanmar (MMSub)',
    myanmarLabel: 'မြန်မာ',
    desc: 'Burmese .my.srt subtitles',
  },
  {
    value: 'my+en',
    label: 'Myanmar + English',
    myanmarLabel: 'မြန်မာ + EN',
    desc: 'Bilingual .my.srt & .en.srt',
  },
  {
    value: 'en',
    label: 'English',
    desc: 'English .en.srt captions',
  },
  {
    value: 'none',
    label: 'None',
    desc: 'Skip subtitle extraction',
  },
];

const WHISPER_MODEL_OPTIONS: Array<{
  value: WhisperModel;
  label: string;
  sublabel: string;
}> = [
  { value: 'tiny', label: 'tiny', sublabel: 'Fast' },
  { value: 'base', label: 'base', sublabel: 'Balanced' },
  { value: 'small', label: 'small', sublabel: 'Best' },
];

const AI_PROVIDER_OPTIONS: Array<{ value: AiProvider; label: string }> = [
  { value: 'auto', label: 'Auto (Free / Gemini)' },
  { value: 'gemini', label: 'Gemini AI (Best Burmese)' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'google_free', label: 'Free Translator' },
];

const EXAMPLE_SOURCES = [
  { label: '@TechSkyEH', url: 'https://www.youtube.com/@TechSkyEH/videos' },
  { label: 'Sample Video', url: 'https://www.youtube.com/watch?v=k9W3HVe3PiI' },
];

export function ExploreTab({
  urlInput,
  onUrlInputChange,
  settings,
  onSettingsChange,
  health,
  engineOffline,
  onReconnect,
  onOpenCloud,
  inspectData,
  inspectLoading,
  inspectError,
  onDismissInspectError,
  onInspect,
  selectedIds,
  onToggleSelect,
  onSelectMany,
  onClearSelection,
  startingJob,
  startJobError,
  onStartWorkflow,
}: ExploreTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});
  const [showApiKey, setShowApiKey] = useState(false);

  const filteredItems = useMemo(() => {
    if (!inspectData) return [];
    const q = searchQuery.trim().toLowerCase();
    return inspectData.items.filter((item) => {
      if (statusFilter === 'not_downloaded' && item.already_downloaded) return false;
      if (statusFilter === 'public_only' && item.availability === 'members_only') return false;
      if (q && !item.title.toLowerCase().includes(q) && !item.id.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [inspectData, searchQuery, statusFilter]);

  const publicItems = useMemo(() => {
    if (!inspectData) return [];
    return inspectData.items.filter((item) => item.availability !== 'members_only');
  }, [inspectData]);

  const downloadedCount = useMemo(() => {
    if (!inspectData) return 0;
    return inspectData.items.filter((i) => i.already_downloaded).length;
  }, [inspectData]);

  const selectedItems = useMemo(() => {
    if (!inspectData) return [];
    return inspectData.items.filter((item) => selectedIds.has(item.id));
  }, [inspectData, selectedIds]);

  const handleSubmitInspect = (e: FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim() || inspectLoading) return;
    onInspect();
  };

  const buildJobPayload = (itemsToQueue: VideoPostItem[]): CreateJobRequest => ({
    source_title: inspectData?.title || 'YouTube Download',
    source_url: inspectData?.url || urlInput.trim(),
    items: itemsToQueue.map((item) => ({
      id: item.id,
      title: item.title,
      url: item.url,
      thumbnail: item.thumbnail || null,
    })),
    quality: settings.quality,
    subtitle_lang: settings.subtitleLang,
    subtitle_mode: settings.subtitleMode,
    whisper_model: settings.whisperModel,
    ai_provider: settings.aiProvider,
    ...(settings.aiApiKey.trim() ? { ai_api_key: settings.aiApiKey.trim() } : {}),
    embed_subtitles: settings.embedSubtitles,
    cookies_browser: settings.cookiesBrowser,
    output_dir: settings.outputDir.trim(),
    use_archive: settings.useArchive,
  });

  const handleStartSelected = () => {
    if (selectedItems.length === 0 || startingJob) return;
    onStartWorkflow(buildJobPayload(selectedItems));
  };

  const handleStartWholeSource = () => {
    if (!inspectData || startingJob) return;
    const targets = publicItems.length > 0 ? publicItems : inspectData.items;
    if (targets.length === 0) return;
    onSelectMany(targets.map((i) => i.id));
    onStartWorkflow(buildJobPayload(targets));
  };

  const handleSelectAllPublic = () => {
    const visiblePublic = filteredItems
      .filter((item) => item.availability !== 'members_only')
      .map((item) => item.id);
    const ids =
      visiblePublic.length > 0 ? visiblePublic : publicItems.map((item) => item.id);
    onSelectMany(ids);
  };

  const showSubtitleStrategy = settings.subtitleLang !== 'none';
  const showAiEngineSettings =
    showSubtitleStrategy && settings.subtitleMode !== 'youtube_only';
  const showApiKeyField =
    showAiEngineSettings &&
    (settings.aiProvider === 'gemini' || settings.aiProvider === 'openai');

  const envKeyConfigured =
    (settings.aiProvider === 'gemini' && Boolean(health?.gemini_key_configured)) ||
    (settings.aiProvider === 'openai' && Boolean(health?.openai_key_configured));

  const sourceLabel =
    inspectData?.source_type === 'channel'
      ? 'Channel'
      : inspectData?.source_type === 'playlist'
        ? 'Playlist'
        : 'Video';

  const wholeSourceCta =
    inspectData?.source_type === 'channel'
      ? 'Start Whole Channel Workflow'
      : inspectData?.source_type === 'playlist'
        ? 'Start Whole Playlist Workflow'
        : 'Start Video Workflow';

  return (
    <div className="space-y-6">
      {/* Non-intrusive Local Engine Offline / GitHub Pages Banner */}
      {engineOffline && (
        <div className="flex flex-col gap-3 rounded-2xl border border-sky-500/30 bg-sky-500/[0.07] px-4 py-3.5 text-xs text-sky-100 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
            <div>
              <p className="font-bold text-white">
                Local AI Engine is not running — Cloud Mode active
              </p>
              <p className="mt-0.5 text-[11px] text-sky-200/85">
                Start <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-emerald-300">start.bat</code>{' '}
                (or <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-emerald-300">python run.py</code>)
                locally for instant AI Whisper + Library playback, or run jobs in the cloud via GitHub Actions.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onReconnect}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/25"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reconnect Local Engine
            </button>
            <button
              type="button"
              onClick={onOpenCloud}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#ff3b5c] to-[#e11d48] px-3 py-2 text-xs font-bold text-white shadow-glowCrimson transition hover:brightness-110"
            >
              <Cloud className="h-3.5 w-3.5" />
              GitHub Actions Cloud Runner
            </button>
          </div>
        </div>
      )}

      {/* URL Inspect Bar */}
      <section className="studio-card relative overflow-hidden rounded-2xl p-4 shadow-studio sm:p-6">
        <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-[#ff3b5c]/[0.07] blur-3xl" />
        <div className="relative space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#ff3b5c]/25 bg-[#ff3b5c]/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#fb7185]">
                <Sparkles className="h-3 w-3" />
                Step 1 · Inspect Source
              </div>
              <h1 className="mt-1.5 text-lg font-bold tracking-tight text-white sm:text-xl">
                Browse any YouTube Channel, Playlist, or Video
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
              <span>Quick try:</span>
              {EXAMPLE_SOURCES.map((ex) => (
                <button
                  key={ex.label}
                  type="button"
                  onClick={() => {
                    onUrlInputChange(ex.url);
                    onInspect(ex.url);
                  }}
                  disabled={inspectLoading}
                  className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono text-[11px] text-slate-300 transition hover:border-[#ff3b5c]/40 hover:bg-[#ff3b5c]/10 hover:text-white disabled:opacity-50"
                >
                  {ex.label}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSubmitInspect} className="flex flex-col gap-3 lg:flex-row">
            {/* URL Input */}
            <div className="relative flex-1">
              <Globe className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={urlInput}
                onChange={(e) => onUrlInputChange(e.target.value)}
                placeholder="Paste @ChannelHandle, youtube.com/@channel, playlist URL, or video link..."
                aria-label="YouTube Channel, Playlist, or Video URL"
                className="h-12 w-full rounded-xl border border-white/[0.1] bg-[#090b10]/90 pl-10 pr-10 text-sm text-white placeholder-slate-500 transition focus:border-[#ff3b5c]/60 focus:bg-[#0b0e16]"
              />
              {urlInput && (
                <button
                  type="button"
                  onClick={() => onUrlInputChange('')}
                  aria-label="Clear URL"
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-500 transition hover:bg-white/[0.06] hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {/* Browser Cookies Selector */}
            <div className="flex items-center gap-2 sm:w-auto">
              <div
                className="relative flex h-12 flex-1 items-center rounded-xl border border-white/[0.1] bg-[#090b10]/90 px-3 sm:w-44 sm:flex-none"
                title="Optional browser cookies for members-only or age-restricted videos/captions"
              >
                <Cookie className="mr-2 h-4 w-4 shrink-0 text-amber-400/90" />
                <select
                  value={settings.cookiesBrowser}
                  onChange={(e) =>
                    onSettingsChange({
                      cookiesBrowser: e.target.value as CookiesBrowser,
                    })
                  }
                  aria-label="Browser cookies source"
                  className="h-full w-full cursor-pointer bg-transparent text-xs font-medium text-slate-200 outline-none"
                >
                  {COOKIE_OPTIONS.map((opt) => (
                    <option
                      key={opt.value}
                      value={opt.value}
                      className="bg-[#111520] text-slate-100"
                    >
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Inspect CTA */}
              <button
                type="submit"
                disabled={inspectLoading || !urlInput.trim()}
                className="flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#ff3b5c] to-[#e11d48] px-5 text-sm font-bold text-white shadow-glowCrimson transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
              >
                {inspectLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Inspecting...</span>
                  </>
                ) : (
                  <>
                    <Search className="h-4 w-4" />
                    <span>Inspect Posts</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {inspectError && (
            <div
              role="alert"
              className="flex items-start justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-100"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <div>
                  <p className="font-semibold text-rose-200">Unable to inspect source</p>
                  <p className="mt-0.5 text-xs text-rose-200/85">{inspectError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onDismissInspectError}
                aria-label="Dismiss error"
                className="rounded-lg p-1 text-rose-300 hover:bg-rose-500/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Main Split Workspace: Left (Onboarding / Loading / Video Posts) + Right (AI MMSub Studio Sidebar) */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        {/* Left Column */}
        <div className="space-y-4 xl:col-span-8">
          {inspectLoading ? (
            <>
              <div className="studio-surface h-24 rounded-2xl p-5">
                <div className="skeleton-shimmer h-5 w-48 animate-shimmer rounded-lg" />
                <div className="mt-3 skeleton-shimmer h-3.5 w-80 animate-shimmer rounded-lg" />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="studio-surface overflow-hidden rounded-2xl p-3"
                  >
                    <div className="skeleton-shimmer aspect-video animate-shimmer rounded-xl" />
                    <div className="mt-3 skeleton-shimmer h-4 w-11/12 animate-shimmer rounded" />
                    <div className="mt-2 skeleton-shimmer h-3 w-1/2 animate-shimmer rounded" />
                  </div>
                ))}
              </div>
            </>
          ) : !inspectData ? (
            /* Rich Onboarding Feature Cards */
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="studio-surface rounded-2xl p-5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#ff3b5c]/30 bg-[#ff3b5c]/10 text-[#fb7185]">
                    <Tv className="h-5 w-5" />
                  </div>
                  <h2 className="mt-4 text-sm font-bold text-white">
                    Channel &amp; Playlist Browser
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    Inspect every upload on a YouTube channel or playlist with thumbnails,
                    durations, archive status, and one-click bulk or selective video picking.
                  </p>
                </div>

                <div className="studio-surface rounded-2xl border-emerald-500/20 p-5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                    <Languages className="h-5 w-5" />
                  </div>
                  <h2 className="mt-4 flex items-center gap-2 text-sm font-bold text-white">
                    <span>AI Whisper + Burmese MMSub</span>
                    <span className="font-myanmar text-xs font-medium text-emerald-300">
                      မြန်မာ
                    </span>
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    Guaranteed Myanmar subtitles: pulls YouTube captions first or transcribes
                    audio locally with <strong className="text-emerald-300">AI Whisper</strong>{' '}
                    + Gemini / OpenAI / Free Burmese AI translation into{' '}
                    <code className="font-mono text-emerald-300">.my.srt</code>.
                  </p>
                </div>

                <div className="studio-surface rounded-2xl p-5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
                    <PlayCircle className="h-5 w-5" />
                  </div>
                  <h2 className="mt-4 text-sm font-bold text-white">
                    Live 5-Stage Pipeline &amp; Player
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    Watch live SSE telemetry through Download, FFmpeg Merge, AI Whisper MMSub,
                    and Verification — then stream videos with live Burmese WebVTT captions in
                    the Library.
                  </p>
                </div>
              </div>

              <div className="studio-card rounded-2xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Ready to start? Paste any YouTube link above or pick a quick source.
                    </h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Your AI MMSub Studio settings on the right are saved and ready for your
                      next workflow. Already have videos downloaded? Switch to{' '}
                      <strong className="text-emerald-300">Library</strong> to generate AI
                      Myanmar subtitles on existing local folders like{' '}
                      <code className="font-mono text-slate-300">TechSkyEH</code>!
                    </p>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Inspected Channel / Playlist Posts */
            <>
              {/* Summary Header */}
              <div className="studio-card rounded-2xl p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#ff3b5c]/30 bg-[#ff3b5c]/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#fb7185]">
                        {sourceLabel}
                      </span>
                      <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] text-slate-300">
                        {inspectData.total_count}{' '}
                        {inspectData.total_count === 1 ? 'post' : 'posts'}
                      </span>
                      {downloadedCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          {downloadedCount} downloaded
                        </span>
                      )}
                      <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] text-white">
                        {selectedItems.length} selected
                      </span>
                    </div>
                    <h2 className="mt-2 truncate text-lg font-bold text-white font-myanmar-safe">
                      {inspectData.title}
                    </h2>
                    {inspectData.channel && inspectData.channel !== inspectData.title && (
                      <p className="text-xs text-slate-400 font-myanmar-safe">
                        {inspectData.channel}
                      </p>
                    )}
                  </div>

                  {/* Quick Top CTA */}
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedItems.length > 0 &&
                    selectedItems.length < inspectData.items.length ? (
                      <button
                        type="button"
                        onClick={handleStartSelected}
                        disabled={startingJob}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff3b5c] px-3.5 py-2 text-xs font-bold text-white shadow-glowCrimson transition hover:brightness-110 disabled:opacity-50"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download Selected ({selectedItems.length})
                      </button>
                    ) : null}
                    {inspectData.items.length > 1 && (
                      <button
                        type="button"
                        onClick={handleStartWholeSource}
                        disabled={startingJob}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download Whole {sourceLabel}
                      </button>
                    )}
                  </div>
                </div>

                {/* Filter & Selection Toolbar */}
                <div className="mt-4 flex flex-col gap-3 border-t border-white/[0.07] pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <div className="relative flex-1 sm:min-w-[200px] sm:max-w-xs">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter posts by title..."
                      aria-label="Filter video posts"
                      className="h-9 w-full rounded-lg border border-white/[0.08] bg-[#090b10]/85 pl-8 pr-7 text-xs text-slate-100 placeholder-slate-500 focus:border-[#ff3b5c]/50"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear filter"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center rounded-lg border border-white/[0.08] bg-[#090b10]/80 p-0.5 text-[11px]">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'not_downloaded', label: 'Not Downloaded' },
                          { id: 'public_only', label: 'Public Only' },
                        ] as Array<{ id: StatusFilter; label: string }>
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setStatusFilter(f.id)}
                          className={`rounded-md px-2.5 py-1 font-semibold transition ${
                            statusFilter === f.id
                              ? 'bg-white/[0.12] text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={handleSelectAllPublic}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-white/[0.18] hover:bg-white/[0.07]"
                    >
                      <CheckCheck className="h-3.5 w-3.5 text-emerald-400" />
                      Select All Public
                    </button>
                    <button
                      type="button"
                      onClick={onClearSelection}
                      disabled={selectedIds.size === 0}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-white/[0.18] hover:bg-white/[0.07] disabled:opacity-40"
                    >
                      <XCircle className="h-3.5 w-3.5 text-slate-400" />
                      Deselect All
                    </button>

                    <div className="flex items-center rounded-lg border border-white/[0.08] bg-[#090b10]/80 p-0.5">
                      <button
                        type="button"
                        onClick={() => setViewMode('grid')}
                        aria-label="Grid view"
                        className={`rounded-md p-1.5 transition ${
                          viewMode === 'grid'
                            ? 'bg-white/[0.12] text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <LayoutGrid className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('list')}
                        aria-label="List view"
                        className={`rounded-md p-1.5 transition ${
                          viewMode === 'list'
                            ? 'bg-white/[0.12] text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <List className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Video Posts Grid or List */}
              {filteredItems.length === 0 ? (
                <div className="studio-surface rounded-2xl p-10 text-center">
                  <Film className="mx-auto h-8 w-8 text-slate-600" />
                  <p className="mt-3 text-sm font-semibold text-slate-300">
                    No posts match your current filter
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Try clearing the search query or switching the status filter to All.
                  </p>
                </div>
              ) : viewMode === 'grid' ? (
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredItems.map((item) => {
                    const isSelected = selectedIds.has(item.id);
                    const isMembers = item.availability === 'members_only';
                    const thumbBroken = brokenThumbs[item.id] || !item.thumbnail;

                    return (
                      <div
                        key={item.id}
                        role="checkbox"
                        aria-checked={isSelected}
                        tabIndex={0}
                        onClick={() => onToggleSelect(item.id)}
                        onKeyDown={(e) => {
                          if (e.key === ' ' || e.key === 'Enter') {
                            e.preventDefault();
                            onToggleSelect(item.id);
                          }
                        }}
                        className={`group relative cursor-pointer overflow-hidden rounded-2xl border p-2.5 transition duration-200 ${
                          isSelected
                            ? 'border-[#ff3b5c]/75 bg-[#ff3b5c]/[0.06] shadow-[0_0_0_1px_rgba(255,59,92,0.35)]'
                            : 'border-white/[0.08] bg-[#111520]/85 hover:border-white/[0.18] hover:bg-[#161b29]/90'
                        }`}
                      >
                        <div className="relative aspect-video overflow-hidden rounded-xl bg-[#090b10]">
                          {!thumbBroken ? (
                            <img
                              src={item.thumbnail}
                              alt={item.title}
                              loading="lazy"
                              onError={() =>
                                setBrokenThumbs((prev) => ({ ...prev, [item.id]: true }))
                              }
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#161b29] to-[#090b10] text-slate-600">
                              <Film className="h-8 w-8" />
                            </div>
                          )}
                          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/25" />

                          <div
                            className={`absolute left-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded-lg border transition ${
                              isSelected
                                ? 'border-[#ff3b5c] bg-[#ff3b5c] text-white shadow-glowCrimson'
                                : 'border-white/30 bg-black/55 text-transparent backdrop-blur-md group-hover:border-white/60'
                            }`}
                          >
                            <Check className="h-3.5 w-3.5 stroke-[3]" />
                          </div>

                          <div className="absolute right-2 top-2 flex flex-col items-end gap-1">
                            {item.already_downloaded && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/40 bg-emerald-950/85 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300 backdrop-blur-md">
                                <CheckCircle2 className="h-3 w-3" />
                                Downloaded
                              </span>
                            )}
                            {isMembers && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-950/85 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 backdrop-blur-md">
                                <Lock className="h-2.5 w-2.5" />
                                Members Only
                              </span>
                            )}
                          </div>

                          <span className="absolute bottom-2 right-2 rounded-md bg-black/80 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-100 backdrop-blur-sm">
                            {formatDuration(item.duration, item.duration_string)}
                          </span>
                        </div>

                        <div className="mt-2.5 px-0.5">
                          <h3 className="line-clamp-2 min-h-[2.6rem] text-[13px] font-semibold text-slate-100 font-myanmar-safe group-hover:text-white">
                            {item.title}
                          </h3>
                          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                            <span>{formatUploadDate(item.upload_date)}</span>
                            <span className="font-mono text-[10px] text-slate-500">
                              {item.id}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredItems.map((item) => {
                    const isSelected = selectedIds.has(item.id);
                    const isMembers = item.availability === 'members_only';
                    const thumbBroken = brokenThumbs[item.id] || !item.thumbnail;

                    return (
                      <div
                        key={item.id}
                        role="checkbox"
                        aria-checked={isSelected}
                        tabIndex={0}
                        onClick={() => onToggleSelect(item.id)}
                        onKeyDown={(e) => {
                          if (e.key === ' ' || e.key === 'Enter') {
                            e.preventDefault();
                            onToggleSelect(item.id);
                          }
                        }}
                        className={`group flex cursor-pointer items-center gap-3 rounded-xl border p-2.5 transition ${
                          isSelected
                            ? 'border-[#ff3b5c]/70 bg-[#ff3b5c]/[0.06]'
                            : 'border-white/[0.08] bg-[#111520]/85 hover:border-white/[0.16] hover:bg-[#161b29]/90'
                        }`}
                      >
                        <div
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                            isSelected
                              ? 'border-[#ff3b5c] bg-[#ff3b5c] text-white'
                              : 'border-white/25 bg-[#090b10] text-transparent group-hover:border-white/50'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5 stroke-[3]" />
                        </div>

                        <div className="relative aspect-video w-28 shrink-0 overflow-hidden rounded-lg bg-[#090b10] sm:w-36">
                          {!thumbBroken ? (
                            <img
                              src={item.thumbnail}
                              alt={item.title}
                              loading="lazy"
                              onError={() =>
                                setBrokenThumbs((prev) => ({ ...prev, [item.id]: true }))
                              }
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-slate-600">
                              <Film className="h-5 w-5" />
                            </div>
                          )}
                          <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 font-mono text-[10px] text-slate-100">
                            {formatDuration(item.duration, item.duration_string)}
                          </span>
                        </div>

                        <div className="min-w-0 flex-1">
                          <h3 className="line-clamp-2 text-sm font-semibold text-slate-100 font-myanmar-safe">
                            {item.title}
                          </h3>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                            <span>{formatUploadDate(item.upload_date)}</span>
                            <span className="font-mono text-[10px] text-slate-500">
                              {item.id}
                            </span>
                            {item.already_downloaded && (
                              <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                                <CheckCircle2 className="h-2.5 w-2.5" />
                                Downloaded
                              </span>
                            )}
                            {isMembers && (
                              <span className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                                <Lock className="h-2.5 w-2.5" />
                                Members Only
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Right: Sticky AI MMSub & Workflow Studio Sidebar */}
        <aside className="xl:sticky xl:top-24 xl:col-span-4">
          <div className="studio-card space-y-5 rounded-2xl p-5 shadow-studio">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
              <div>
                <h2 className="text-base font-bold text-white">
                  AI MMSub &amp; Workflow Studio
                </h2>
                <p className="text-xs text-slate-400">
                  Local AI Whisper, Burmese translator &amp; quality
                </p>
              </div>
              <span className="rounded-lg border border-[#ff3b5c]/30 bg-[#ff3b5c]/15 px-2.5 py-1 font-mono text-xs font-bold text-[#fb7185]">
                {selectedItems.length} picked
              </span>
            </div>

            {/* Featured AI Myanmar Subtitles Section */}
            <div className="space-y-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] p-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Subtitles className="h-4 w-4 text-emerald-400" />
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                    Subtitle Language
                  </span>
                </div>
                <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 font-myanmar">
                  မြန်မာစာတန်းထိုး
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {SUBTITLE_LANG_OPTIONS.map((opt) => {
                  const active = settings.subtitleLang === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onSettingsChange({ subtitleLang: opt.value })}
                      className={`rounded-xl border p-2.5 text-left transition ${
                        active
                          ? 'border-emerald-400/70 bg-emerald-500/15 text-white shadow-glowEmerald'
                          : 'border-white/[0.08] bg-[#0d1018]/90 text-slate-300 hover:border-white/[0.16]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold">{opt.label}</span>
                      </div>
                      {opt.myanmarLabel ? (
                        <div className="mt-0.5 text-[11px] font-medium text-emerald-300 font-myanmar">
                          {opt.myanmarLabel}
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[11px] text-slate-400">{opt.desc}</div>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* 3 AI MMSub Strategy Cards */}
              {showSubtitleStrategy && (
                <div className="space-y-2 border-t border-emerald-500/15 pt-3">
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                    AI MMSub Strategy
                  </label>
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onSettingsChange({ subtitleMode: 'auto_with_ai_fallback' })
                      }
                      className={`w-full rounded-xl border p-2.5 text-left transition ${
                        settings.subtitleMode === 'auto_with_ai_fallback' ||
                        settings.subtitleMode === 'auto_with_translate_fallback'
                          ? 'border-emerald-400/65 bg-emerald-500/12 text-white'
                          : 'border-white/[0.08] bg-[#0d1018]/80 text-slate-300 hover:border-white/[0.15]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold">
                          Auto + AI Whisper Fallback
                        </span>
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                          Recommended
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-slate-400">
                        YouTube captions first; falls back to local AI Whisper + Burmese AI
                        translation if blocked or missing (Guaranteed MMSub).
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onSettingsChange({ subtitleMode: 'ai_whisper_translate' })
                      }
                      className={`w-full rounded-xl border p-2.5 text-left transition ${
                        settings.subtitleMode === 'ai_whisper_translate'
                          ? 'border-sky-400/65 bg-sky-500/12 text-white'
                          : 'border-white/[0.08] bg-[#0d1018]/80 text-slate-300 hover:border-white/[0.15]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold">
                          AI Whisper + AI Translate
                        </span>
                        <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                          100% Offline STT
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-slate-400">
                        100% offline local speech-to-text + Burmese AI translation — works on
                        any video even with zero YouTube captions.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onSettingsChange({ subtitleMode: 'youtube_only' })
                      }
                      className={`w-full rounded-xl border p-2.5 text-left transition ${
                        settings.subtitleMode === 'youtube_only'
                          ? 'border-amber-400/60 bg-amber-500/10 text-white'
                          : 'border-white/[0.08] bg-[#0d1018]/80 text-slate-300 hover:border-white/[0.15]'
                      }`}
                    >
                      <span className="text-xs font-semibold">
                        YouTube Captions Only
                      </span>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        Only download subtitles published directly on YouTube.
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {/* Compact AI Engine Settings (Whisper Model + AI Translator + Optional API Key) */}
              {showAiEngineSettings && (
                <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#090b10]/70 p-3">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                      <Cpu className="h-3.5 w-3.5 text-emerald-400" />
                      AI Engine Settings
                    </span>
                    {health?.whisper_available && (
                      <span className="font-mono text-[10px] text-emerald-300">
                        {health.whisper_device || 'cpu'}
                      </span>
                    )}
                  </div>

                  {/* Whisper Model Pills */}
                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-slate-400">
                      Whisper Model
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {WHISPER_MODEL_OPTIONS.map((m) => {
                        const active = settings.whisperModel === m.value;
                        return (
                          <button
                            key={m.value}
                            type="button"
                            onClick={() => onSettingsChange({ whisperModel: m.value })}
                            className={`rounded-lg border px-2 py-1.5 text-center transition ${
                              active
                                ? 'border-emerald-400/70 bg-emerald-500/20 text-white'
                                : 'border-white/[0.08] bg-[#111520] text-slate-300 hover:border-white/[0.16]'
                            }`}
                          >
                            <div className="font-mono text-xs font-bold">{m.label}</div>
                            <div className="text-[10px] text-slate-400">{m.sublabel}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* AI Translator Selector */}
                  <div>
                    <label
                      htmlFor="ai-translator-select"
                      className="mb-1.5 block text-[11px] font-medium text-slate-400"
                    >
                      AI Translator
                    </label>
                    <select
                      id="ai-translator-select"
                      value={settings.aiProvider}
                      onChange={(e) =>
                        onSettingsChange({ aiProvider: e.target.value as AiProvider })
                      }
                      className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#111520] px-2.5 text-xs font-medium text-slate-100 focus:border-emerald-400/60"
                    >
                      {AI_PROVIDER_OPTIONS.map((p) => (
                        <option key={p.value} value={p.value} className="bg-[#111520]">
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Optional AI API Key (only shown when Gemini or OpenAI selected) */}
                  {showApiKeyField && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="ai-api-key-input"
                          className="flex items-center gap-1 text-[11px] font-medium text-slate-300"
                        >
                          <KeyRound className="h-3 w-3 text-amber-400" />
                          {settings.aiProvider === 'gemini' ? 'Gemini' : 'OpenAI'} API Key
                        </label>
                        {envKeyConfigured && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                            Env key ready
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          id="ai-api-key-input"
                          type={showApiKey ? 'text' : 'password'}
                          autoComplete="off"
                          value={settings.aiApiKey}
                          onChange={(e) =>
                            onSettingsChange({ aiApiKey: e.target.value })
                          }
                          placeholder={
                            settings.aiProvider === 'gemini'
                              ? 'AIza... (optional)'
                              : 'sk-... (optional)'
                          }
                          className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#111520] pl-3 pr-9 font-mono text-xs text-slate-100 placeholder-slate-600 focus:border-emerald-400/60"
                        />
                        <button
                          type="button"
                          onClick={() => setShowApiKey((v) => !v)}
                          aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                        >
                          {showApiKey ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                      <p className="text-[10px] leading-snug text-slate-500">
                        Optional — Free AI Translator + Local Whisper work with no key.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Embed soft subtitles toggle */}
              {settings.subtitleLang !== 'none' && settings.quality !== 'audio' && (
                <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-emerald-500/15 pt-3">
                  <div>
                    <span className="block text-xs font-semibold text-slate-100">
                      Embed soft subtitles in MP4 (+ keep .srt)
                    </span>
                    <span className="block text-[11px] text-slate-400">
                      Muxes subtitle track via FFmpeg while preserving external .srt
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.embedSubtitles}
                    onClick={() =>
                      onSettingsChange({ embedSubtitles: !settings.embedSubtitles })
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                      settings.embedSubtitles ? 'bg-emerald-500' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                        settings.embedSubtitles ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </label>
              )}
            </div>

            {/* Video Quality Selector */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                {settings.quality === 'audio' ? (
                  <Music className="h-4 w-4 text-[#fb7185]" />
                ) : (
                  <Film className="h-4 w-4 text-[#fb7185]" />
                )}
                <span>Video Quality</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {QUALITY_OPTIONS.map((q) => {
                  const active = settings.quality === q.value;
                  return (
                    <button
                      key={q.value}
                      type="button"
                      onClick={() => onSettingsChange({ quality: q.value })}
                      className={`rounded-xl border p-2.5 text-left transition ${
                        active
                          ? 'border-[#ff3b5c]/70 bg-[#ff3b5c]/15 text-white'
                          : 'border-white/[0.08] bg-[#0d1018]/90 text-slate-300 hover:border-white/[0.16]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold">{q.label}</span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-400">
                        {q.badge ? (
                          <span className="font-semibold text-[#fb7185]">{q.badge}</span>
                        ) : (
                          q.sublabel
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Archive Toggle & Output Folder */}
            <div className="space-y-3 border-t border-white/[0.08] pt-4">
              <label className="flex cursor-pointer items-center justify-between gap-3">
                <div className="flex items-start gap-2">
                  <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <div>
                    <span className="block text-xs font-semibold text-slate-100">
                      Use resume archive
                    </span>
                    <span className="block text-[11px] text-slate-400">
                      Skip videos already recorded in archive.txt
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.useArchive}
                  onClick={() =>
                    onSettingsChange({ useArchive: !settings.useArchive })
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                    settings.useArchive ? 'bg-[#ff3b5c]' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                      settings.useArchive ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </label>

              <div>
                <label
                  htmlFor="output-dir-input"
                  className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  Output Folder
                </label>
                <input
                  id="output-dir-input"
                  type="text"
                  value={settings.outputDir}
                  onChange={(e) => onSettingsChange({ outputDir: e.target.value })}
                  placeholder="C:\Users\Admin\Videos\TubeVault"
                  className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#090b10]/90 px-3 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-[#ff3b5c]/60"
                />
              </div>
            </div>

            {startJobError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{startJobError}</span>
              </div>
            )}

            {/* Primary Workflow Launch CTAs */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={handleStartSelected}
                disabled={startingJob || selectedItems.length === 0}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#ff3b5c] via-[#f43f5e] to-rose-600 px-4 text-sm font-bold text-white shadow-glowCrimson transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
              >
                {startingJob ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Starting Workflow...</span>
                  </>
                ) : selectedItems.length === 0 ? (
                  <>
                    <Download className="h-4 w-4" />
                    <span>Inspect a Source to Start</span>
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" />
                    <span>
                      Start Workflow — {selectedItems.length}{' '}
                      {selectedItems.length === 1 ? 'Video' : 'Videos'}
                    </span>
                  </>
                )}
              </button>

              {inspectData && inspectData.items.length > 1 && (
                <button
                  type="button"
                  onClick={handleStartWholeSource}
                  disabled={startingJob}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.04] px-4 text-xs font-semibold text-slate-200 transition hover:border-emerald-400/40 hover:bg-emerald-500/10 hover:text-emerald-200 disabled:opacity-45"
                >
                  <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                  <span>
                    {wholeSourceCta} ({publicItems.length || inspectData.items.length})
                  </span>
                </button>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

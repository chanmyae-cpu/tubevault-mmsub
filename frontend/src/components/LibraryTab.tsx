import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Cpu,
  Download,
  FileAudio,
  FileVideo,
  Folder,
  FolderOpen,
  HardDrive,
  Languages,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Subtitles,
} from 'lucide-react';
import type {
  AiProvider,
  DownloadFolderInfo,
  DownloadedFileInfo,
  DownloadsResponse,
  GenerateSubtitlesRequest,
  SubtitleLang,
  WhisperModel,
} from '../types/api';
import {
  fetchDownloadFolders,
  fetchDownloads,
  getFileDownloadUrl,
} from '../lib/api';
import { formatBytes, formatDateTime } from '../lib/format';
import { VideoPlayerModal } from './VideoPlayerModal';
import type { DownloadSettings } from './ExploreTab';

interface LibraryTabProps {
  outputDir: string;
  onOutputDirChange: (dir: string) => void;
  settings: DownloadSettings;
  onSettingsChange: (patch: Partial<DownloadSettings>) => void;
  onGenerateSubtitles: (payload: GenerateSubtitlesRequest) => Promise<void>;
  generatingSubtitles: boolean;
  generateError: string | null;
  engineOffline: boolean;
  onOpenCloud: () => void;
  onGoExplore: () => void;
}

function getFileExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toUpperCase() : 'FILE';
}

function isAudioExt(ext: string): boolean {
  return ext === 'M4A' || ext === 'MP3' || ext === 'OPUS' || ext === 'WAV';
}

function hasMyanmarSubtitle(file: DownloadedFileInfo): boolean {
  return file.subtitles.some(
    (s) =>
      s.lang.toLowerCase().startsWith('my') ||
      s.name.toLowerCase().endsWith('.my.srt'),
  );
}

function normalizePathKey(p: string): string {
  return p.trim().replace(/[\\/]+$/, '').toLowerCase();
}

export function LibraryTab({
  outputDir,
  onOutputDirChange,
  settings,
  onSettingsChange,
  onGenerateSubtitles,
  generatingSubtitles,
  generateError,
  engineOffline,
  onOpenCloud,
  onGoExplore,
}: LibraryTabProps) {
  const [folderInput, setFolderInput] = useState(outputDir);
  const [folders, setFolders] = useState<DownloadFolderInfo[]>([]);
  const [data, setData] = useState<DownloadsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [playingFile, setPlayingFile] = useState<DownloadedFileInfo | null>(null);
  const [libSubLang, setLibSubLang] = useState<Exclude<SubtitleLang, 'none'>>(
    settings.subtitleLang === 'none' ? 'my' : settings.subtitleLang,
  );

  useEffect(() => {
    setFolderInput(outputDir);
  }, [outputDir]);

  const loadFolders = useCallback(async () => {
    try {
      const res = await fetchDownloadFolders();
      setFolders(res.folders ?? []);
    } catch {
      // Ignore if endpoint unavailable or offline
    }
  }, []);

  const loadLibrary = useCallback(async (targetDir: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchDownloads(targetDir);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load downloads library');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFolders();
  }, [loadFolders]);

  useEffect(() => {
    void loadLibrary(outputDir);
  }, [outputDir, loadLibrary]);

  const handleFolderSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = folderInput.trim();
    if (cleaned !== outputDir) {
      onOutputDirChange(cleaned);
    } else {
      void loadLibrary(cleaned);
      void loadFolders();
    }
  };

  const handleSelectFolderChip = (folderPath: string) => {
    setFolderInput(folderPath);
    if (normalizePathKey(folderPath) !== normalizePathKey(outputDir)) {
      onOutputDirChange(folderPath);
    } else {
      void loadLibrary(folderPath);
    }
  };

  const filteredFiles = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    if (!q) return data.files;
    return data.files.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.subtitles.some((s) => s.name.toLowerCase().includes(q)),
    );
  }, [data, search]);

  const myanmarSubCount = useMemo(() => {
    if (!data) return 0;
    return data.files.filter(hasMyanmarSubtitle).length;
  }, [data]);

  const missingMmsubVideos = useMemo(() => {
    if (!data) return [];
    return data.files.filter(
      (f) => !isAudioExt(getFileExt(f.name)) && !hasMyanmarSubtitle(f),
    );
  }, [data]);

  const triggerGenerate = (filePaths: string[]) => {
    if (filePaths.length === 0 || generatingSubtitles) return;
    void onGenerateSubtitles({
      file_paths: filePaths,
      subtitle_lang: libSubLang,
      whisper_model: settings.whisperModel,
      ai_provider: settings.aiProvider,
      ...(settings.aiApiKey.trim() ? { ai_api_key: settings.aiApiKey.trim() } : {}),
      embed_subtitles: settings.embedSubtitles,
      output_dir: data?.output_dir || outputDir || undefined,
    });
  };

  const activeFolderKey = normalizePathKey(data?.output_dir || outputDir);

  return (
    <div className="space-y-5">
      {/* Folder Selector, Quick Folder Chips & Stats Bar */}
      <section className="studio-card rounded-2xl p-5 shadow-studio">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-lg font-bold text-white">
              Downloaded Media &amp; AI MMSub Library
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Watch videos with live Burmese WebVTT subtitles or generate AI Whisper{' '}
              <code className="font-mono text-emerald-300">.my.srt</code> captions on any
              local folder.
            </p>
          </div>

          <form
            onSubmit={handleFolderSubmit}
            className="flex flex-1 flex-col gap-2 sm:flex-row lg:max-w-xl"
          >
            <div className="relative flex-1">
              <FolderOpen className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={folderInput}
                onChange={(e) => setFolderInput(e.target.value)}
                placeholder="Output directory path..."
                aria-label="Library folder path"
                className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#090b10]/90 pl-9 pr-3 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-[#ff3b5c]/60"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.06] px-4 text-xs font-semibold text-white transition hover:bg-white/[0.12] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </form>
        </div>

        {/* Quick Folder Chips from /api/downloads/folders */}
        {folders.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-3.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Quick Folders:
            </span>
            {folders.map((folder) => {
              const isActive = normalizePathKey(folder.path) === activeFolderKey;
              return (
                <button
                  key={folder.path}
                  type="button"
                  onClick={() => handleSelectFolderChip(folder.path)}
                  title={folder.path}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    isActive
                      ? 'border-emerald-400/65 bg-emerald-500/15 text-white shadow-glowEmerald'
                      : 'border-white/[0.09] bg-[#0d1018]/90 text-slate-300 hover:border-white/[0.2] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <Folder
                    className={`h-3.5 w-3.5 ${
                      isActive ? 'text-emerald-400' : 'text-slate-400'
                    }`}
                  />
                  <span>{folder.name}</span>
                  <span className="rounded-md bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                    {folder.video_count} {folder.video_count === 1 ? 'video' : 'videos'}
                  </span>
                  {folder.missing_mmsub_count > 0 && (
                    <span className="rounded-md border border-amber-500/30 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                      {folder.missing_mmsub_count} missing MMSub
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Summary Metrics */}
        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-white/[0.07] pt-4 sm:grid-cols-3">
          <div className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-[#0d1018]/80 px-3.5 py-2.5">
            <FileVideo className="h-5 w-5 text-[#fb7185]" />
            <div>
              <div className="font-mono text-base font-bold text-white">
                {data?.files.length ?? 0}
              </div>
              <div className="text-[11px] text-slate-400">Media Files</div>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] px-3.5 py-2.5">
            <Languages className="h-5 w-5 text-emerald-400" />
            <div>
              <div className="font-mono text-base font-bold text-emerald-300">
                {myanmarSubCount}
                {missingMmsubVideos.length > 0 && (
                  <span className="ml-2 text-xs font-normal text-amber-300">
                    ({missingMmsubVideos.length} missing)
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-400">
                Videos with Myanmar Subtitles (.my.srt)
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-[#0d1018]/80 px-3.5 py-2.5">
            <HardDrive className="h-5 w-5 text-sky-400" />
            <div>
              <div className="font-mono text-base font-bold text-white">
                {formatBytes(data?.total_size_bytes ?? 0)}
              </div>
              <div className="text-[11px] text-slate-400">Total Storage Used</div>
            </div>
          </div>
        </div>
      </section>

      {/* Compact AI MMSub Generator Bar */}
      <section className="studio-card rounded-2xl border-emerald-500/25 bg-gradient-to-r from-emerald-500/[0.06] via-[#111520]/95 to-[#161b29]/95 p-4 shadow-studio">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-300">
                <Cpu className="h-4 w-4" />
              </div>
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  AI MMSub Generator
                </div>
                <div className="text-[11px] text-slate-400">
                  Local Whisper STT + Burmese AI Translation
                </div>
              </div>
            </div>

            <div className="h-6 w-px bg-white/10 hidden sm:block" />

            {/* Whisper Model Pills */}
            <div className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-[#090b10]/90 p-1">
              {(['tiny', 'base', 'small'] as WhisperModel[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onSettingsChange({ whisperModel: m })}
                  className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                    settings.whisperModel === m
                      ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            {/* AI Translator */}
            <select
              aria-label="Library AI Translator"
              value={settings.aiProvider}
              onChange={(e) =>
                onSettingsChange({ aiProvider: e.target.value as AiProvider })
              }
              className="h-9 rounded-xl border border-white/[0.1] bg-[#090b10]/90 px-2.5 text-xs font-medium text-slate-200 focus:border-emerald-400/60"
            >
              <option value="auto" className="bg-[#111520]">Auto (Free / Gemini)</option>
              <option value="gemini" className="bg-[#111520]">Gemini AI</option>
              <option value="openai" className="bg-[#111520]">OpenAI</option>
              <option value="google_free" className="bg-[#111520]">Free Translator</option>
            </select>

            {/* Subtitle Lang */}
            <select
              aria-label="Library Subtitle Language"
              value={libSubLang}
              onChange={(e) =>
                setLibSubLang(e.target.value as Exclude<SubtitleLang, 'none'>)
              }
              className="h-9 rounded-xl border border-white/[0.1] bg-[#090b10]/90 px-2.5 text-xs font-medium text-slate-200 focus:border-emerald-400/60"
            >
              <option value="my" className="bg-[#111520]">Myanmar (.my.srt)</option>
              <option value="my+en" className="bg-[#111520]">Myanmar + EN</option>
              <option value="en" className="bg-[#111520]">English (.en.srt)</option>
            </select>

            {/* Embed in MP4 Toggle */}
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/[0.08] bg-[#090b10]/80 px-3 py-1.5 text-xs font-medium text-slate-200">
              <button
                type="button"
                role="switch"
                aria-checked={settings.embedSubtitles}
                onClick={() =>
                  onSettingsChange({ embedSubtitles: !settings.embedSubtitles })
                }
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${
                  settings.embedSubtitles ? 'bg-emerald-500' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                    settings.embedSubtitles ? 'translate-x-4' : 'translate-x-1'
                  }`}
                />
              </button>
              <span>Embed in MP4</span>
            </label>
          </div>

          {/* Bulk Generate Missing CTA */}
          <button
            type="button"
            disabled={generatingSubtitles || missingMmsubVideos.length === 0}
            onClick={() => triggerGenerate(missingMmsubVideos.map((v) => v.path))}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 text-xs font-bold text-slate-950 shadow-glowEmerald transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
          >
            {generatingSubtitles ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>
              Generate AI MMSub for Missing ({missingMmsubVideos.length})
            </span>
          </button>
        </div>

        {generateError && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{generateError}</span>
          </div>
        )}
      </section>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs text-rose-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
          {engineOffline && (
            <button
              type="button"
              onClick={onOpenCloud}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
            >
              <Cloud className="h-3.5 w-3.5" />
              Configure Engine / Cloud Mode
            </button>
          )}
        </div>
      )}

      {/* Filter Bar */}
      {data && data.files.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search downloaded files..."
              className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#111520] pl-8 pr-3 text-xs text-slate-100 placeholder-slate-500 focus:border-[#ff3b5c]/50"
            />
          </div>
          <span className="font-mono text-[11px] text-slate-400">
            Showing {filteredFiles.length} of {data.files.length} files
          </span>
        </div>
      )}

      {/* Loading State */}
      {loading && !data && (
        <div className="studio-surface flex items-center justify-center gap-2 rounded-2xl p-12 text-sm text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin text-[#ff3b5c]" />
          <span>Scanning library folder...</span>
        </div>
      )}

      {/* Empty Library State */}
      {!loading && data && data.files.length === 0 && (
        <div className="studio-surface rounded-2xl p-12 text-center">
          <FolderOpen className="mx-auto h-10 w-10 text-slate-600" />
          <h3 className="mt-3 text-base font-bold text-white">
            No downloads found in this folder
          </h3>
          <p className="mt-1 font-mono text-xs text-slate-500">
            {data.output_dir || folderInput}
          </p>
          <button
            type="button"
            onClick={onGoExplore}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#ff3b5c] px-4 py-2 text-xs font-bold text-white shadow-glowCrimson transition hover:brightness-110"
          >
            Explore YouTube Sources
          </button>
        </div>
      )}

      {/* Downloaded Files List */}
      {filteredFiles.length > 0 && (
        <div className="space-y-2.5">
          {filteredFiles.map((file) => {
            const ext = getFileExt(file.name);
            const audio = isAudioExt(ext);
            const hasMy = hasMyanmarSubtitle(file);

            return (
              <div
                key={file.path}
                className="studio-surface flex flex-col justify-between gap-4 rounded-2xl p-4 transition hover:border-white/[0.16] lg:flex-row lg:items-center"
              >
                <div className="flex min-w-0 items-start gap-3.5">
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                      audio
                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                        : hasMy
                          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                          : 'border-[#ff3b5c]/30 bg-[#ff3b5c]/10 text-[#fb7185]'
                    }`}
                  >
                    {audio ? (
                      <FileAudio className="h-5 w-5" />
                    ) : (
                      <FileVideo className="h-5 w-5" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-200">
                        {ext}
                      </span>
                      {!audio &&
                        (hasMy ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            MMSub Ready
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                            Missing MMSub
                          </span>
                        ))}
                      <h3 className="truncate text-sm font-bold text-white font-myanmar-safe">
                        {file.name}
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-400">
                      <span>{formatBytes(file.size_bytes)}</span>
                      <span>·</span>
                      <span>{formatDateTime(file.modified_at)}</span>
                    </div>

                    {/* Paired Subtitles Pills */}
                    {file.subtitles.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {file.subtitles.map((sub) => {
                          const isMy =
                            sub.lang.toLowerCase().startsWith('my') ||
                            sub.name.toLowerCase().endsWith('.my.srt');
                          return (
                            <a
                              key={sub.path}
                              href={getFileDownloadUrl(sub.path)}
                              download={sub.name}
                              title={`Download ${sub.name}`}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition ${
                                isMy
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                                  : 'border-sky-500/35 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20'
                              }`}
                            >
                              <Subtitles className="h-3 w-3" />
                              <span className="font-mono">
                                {isMy ? '.my.srt' : `.${sub.lang}.srt`}
                              </span>
                              {isMy && (
                                <span className="font-myanmar text-[10px] text-emerald-300">
                                  မြန်မာ
                                </span>
                              )}
                              <Download className="h-2.5 w-2.5 opacity-80" />
                            </a>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Per-Video Action Buttons */}
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {!audio && (
                    <button
                      type="button"
                      onClick={() => setPlayingFile(file)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                        hasMy
                          ? 'bg-gradient-to-r from-[#ff3b5c] to-[#e11d48] text-white shadow-glowCrimson hover:brightness-110'
                          : 'border border-white/[0.14] bg-white/[0.06] text-white hover:border-[#ff3b5c]/50 hover:bg-[#ff3b5c]/20'
                      }`}
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Watch with MMSub
                    </button>
                  )}

                  {!audio && (
                    <button
                      type="button"
                      disabled={generatingSubtitles}
                      onClick={() => triggerGenerate([file.path])}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition disabled:opacity-45 ${
                        hasMy
                          ? 'border-white/[0.1] bg-white/[0.03] text-slate-300 hover:border-emerald-400/45 hover:bg-emerald-500/10 hover:text-emerald-200'
                          : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                      }`}
                    >
                      {generatingSubtitles ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                      )}
                      {hasMy ? 'Re-Gen AI MMSub' : 'Generate AI MMSub'}
                    </button>
                  )}

                  <a
                    href={getFileDownloadUrl(file.path)}
                    download={file.name}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-white/[0.25] hover:bg-white/[0.1] hover:text-white"
                  >
                    <Download className="h-3.5 w-3.5 text-slate-400" />
                    Download
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* In-Browser Cinema Video Player Modal */}
      <VideoPlayerModal
        file={playingFile}
        onClose={() => setPlayingFile(null)}
        onGenerateSubtitles={(file) => triggerGenerate([file.path])}
        generating={generatingSubtitles}
      />
    </div>
  );
}

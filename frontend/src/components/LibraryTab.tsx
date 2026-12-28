import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  Download,
  FileAudio,
  FileVideo,
  FolderOpen,
  HardDrive,
  Languages,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Subtitles,
} from 'lucide-react';
import type { DownloadedFileInfo, DownloadsResponse } from '../types/api';
import { fetchDownloads, getFileDownloadUrl } from '../lib/api';
import { DEMO_DOWNLOADS, triggerDemoFileDownload } from '../lib/demoData';
import { formatBytes, formatDateTime } from '../lib/format';
import { TiltCard } from './TiltCard';

interface LibraryTabProps {
  outputDir: string;
  onOutputDirChange: (dir: string) => void;
  onGoExplore: () => void;
  demoMode: boolean;
  isOffline: boolean;
  demoExtraFiles: DownloadedFileInfo[];
}

function getFileExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toUpperCase() : 'FILE';
}

function isAudioExt(ext: string): boolean {
  return ext === 'M4A' || ext === 'MP3' || ext === 'OPUS' || ext === 'WAV';
}

export function LibraryTab({
  outputDir,
  onOutputDirChange,
  onGoExplore,
  demoMode,
  isOffline,
  demoExtraFiles,
}: LibraryTabProps) {
  const prefersReducedMotion = useReducedMotion();
  const [folderInput, setFolderInput] = useState(outputDir);
  const [data, setData] = useState<DownloadsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const useDemoLibrary = demoMode || isOffline;

  useEffect(() => {
    setFolderInput(outputDir);
  }, [outputDir]);

  const loadLibrary = async (targetDir: string) => {
    if (useDemoLibrary) {
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchDownloads(targetDir);
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load downloads library',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLibrary(outputDir);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outputDir, useDemoLibrary]);

  const activeData: DownloadsResponse | null = useMemo(() => {
    if (!useDemoLibrary) return data;
    const mergedFiles = [...demoExtraFiles, ...DEMO_DOWNLOADS.files];
    const unique = new Map<string, DownloadedFileInfo>();
    for (const f of mergedFiles) {
      if (!unique.has(f.path)) unique.set(f.path, f);
    }
    const files = Array.from(unique.values());
    return {
      output_dir: outputDir || DEMO_DOWNLOADS.output_dir,
      total_size_bytes: files.reduce((sum, f) => sum + f.size_bytes, 0),
      files,
    };
  }, [useDemoLibrary, data, demoExtraFiles, outputDir]);

  const handleFolderSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = folderInput.trim();
    if (cleaned !== outputDir) {
      onOutputDirChange(cleaned);
    } else {
      void loadLibrary(cleaned);
    }
  };

  const filteredFiles = useMemo(() => {
    if (!activeData) return [];
    const q = search.trim().toLowerCase();
    if (!q) return activeData.files;
    return activeData.files.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.subtitles.some((s) => s.name.toLowerCase().includes(q)),
    );
  }, [activeData, search]);

  const myanmarSubCount = useMemo(() => {
    if (!activeData) return 0;
    return activeData.files.reduce(
      (acc, f) =>
        acc +
        f.subtitles.filter(
          (s) =>
            s.lang.toLowerCase().startsWith('my') ||
            s.name.toLowerCase().endsWith('.my.srt'),
        ).length,
      0,
    );
  }, [activeData]);

  return (
    <div className="space-y-5">
      {/* Folder Selector & Spatial KPI Glass Cards */}
      <section className="studio-card rounded-2xl p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-white">
                Downloaded Media Library
              </h2>
              {useDemoLibrary && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  <Sparkles className="h-3 w-3" />
                  Demo Vault · Downloadable .my.srt Samples
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Browse downloaded videos, audio tracks, and paired Myanmar{' '}
              <code className="font-mono text-emerald-300">.my.srt</code> subtitle files.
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
                className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#060912]/90 pl-9 pr-3 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-[#ff3b5c]/60"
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

        {/* Spatial Storage KPI Glass Cards */}
        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-white/[0.08] pt-4 sm:grid-cols-3">
          <TiltCard maxTiltDeg={3} className="rounded-xl">
            <div className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#070a14]/85 px-4 py-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#ff3b5c]/30 bg-[#ff3b5c]/15 text-[#fb7185]">
                <FileVideo className="h-5 w-5" />
              </div>
              <div>
                <div className="font-mono text-lg font-bold text-white">
                  {activeData?.files.length ?? 0}
                </div>
                <div className="text-[11px] text-slate-400">Media Files</div>
              </div>
            </div>
          </TiltCard>

          <TiltCard maxTiltDeg={3} className="rounded-xl">
            <div className="flex items-center gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] px-4 py-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-400/35 bg-emerald-500/20 text-emerald-300">
                <Languages className="h-5 w-5" />
              </div>
              <div>
                <div className="font-mono text-lg font-bold text-emerald-300">
                  {myanmarSubCount}
                </div>
                <div className="text-[11px] text-slate-400">
                  Myanmar Subtitles (.my.srt)
                </div>
              </div>
            </div>
          </TiltCard>

          <TiltCard maxTiltDeg={3} className="rounded-xl">
            <div className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#070a14]/85 px-4 py-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/15 text-sky-300">
                <HardDrive className="h-5 w-5" />
              </div>
              <div>
                <div className="font-mono text-lg font-bold text-white">
                  {formatBytes(activeData?.total_size_bytes ?? 0)}
                </div>
                <div className="text-[11px] text-slate-400">Total Storage Used</div>
              </div>
            </div>
          </TiltCard>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Search Filter Bar */}
      {activeData && activeData.files.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search downloaded files..."
              className="h-9 w-full rounded-xl border border-white/[0.09] bg-[#0c101d]/85 pl-8 pr-3 text-xs text-slate-100 placeholder-slate-500 backdrop-blur-md focus:border-[#ff3b5c]/55"
            />
          </div>
          <span className="font-mono text-[11px] text-slate-400">
            Showing {filteredFiles.length} of {activeData.files.length} files
          </span>
        </div>
      )}

      {/* Loading State */}
      {loading && !activeData && (
        <div className="studio-surface flex items-center justify-center gap-2 rounded-2xl p-12 text-sm text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin text-[#ff3b5c]" />
          <span>Scanning library folder...</span>
        </div>
      )}

      {/* Empty Library State */}
      {!loading && activeData && activeData.files.length === 0 && (
        <div className="studio-surface rounded-2xl p-12 text-center">
          <FolderOpen className="mx-auto h-10 w-10 text-slate-600" />
          <h3 className="mt-3 text-base font-bold text-white">
            No downloads found in this folder
          </h3>
          <p className="mt-1 font-mono text-xs text-slate-500">
            {activeData.output_dir || folderInput}
          </p>
          <button
            type="button"
            onClick={onGoExplore}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#ff3b5c] to-[#e11d48] px-4 py-2 text-xs font-bold text-white shadow-glowCrimson transition hover:brightness-110"
          >
            Explore YouTube Sources
          </button>
        </div>
      )}

      {/* Downloaded Media Cards */}
      {filteredFiles.length > 0 && (
        <div className="space-y-2.5">
          {filteredFiles.map((file, idx) => {
            const ext = getFileExt(file.name);
            const audio = isAudioExt(ext);
            const isDemoFile = file.path.startsWith('demo://');

            return (
              <motion.div
                key={file.path}
                initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.25,
                  delay: prefersReducedMotion ? 0 : Math.min(idx, 8) * 0.05,
                }}
                className="studio-surface flex flex-col justify-between gap-4 rounded-2xl p-4 transition hover:border-white/[0.18] sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 items-start gap-3.5">
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                      audio
                        ? 'border-amber-500/35 bg-amber-500/12 text-amber-300'
                        : 'border-[#ff3b5c]/35 bg-[#ff3b5c]/12 text-[#fb7185]'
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
                      <span className="rounded bg-white/[0.09] px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-200">
                        {ext}
                      </span>
                      <h3 className="truncate font-myanmar-safe text-sm font-bold text-white">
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
                          const pillClass = `inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition ${
                            isMy
                              ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                              : 'border-sky-500/35 bg-sky-500/12 text-sky-200 hover:bg-sky-500/22'
                          }`;

                          if (isDemoFile || sub.path.startsWith('demo://')) {
                            return (
                              <button
                                key={sub.path}
                                type="button"
                                onClick={() =>
                                  triggerDemoFileDownload(sub.name, isMy, true)
                                }
                                title={`Download sample ${sub.name}`}
                                className={pillClass}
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
                              </button>
                            );
                          }

                          return (
                            <a
                              key={sub.path}
                              href={getFileDownloadUrl(sub.path)}
                              download={sub.name}
                              title={`Download ${sub.name}`}
                              className={pillClass}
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

                <div className="flex shrink-0 items-center gap-2">
                  {isDemoFile ? (
                    <button
                      type="button"
                      onClick={() => triggerDemoFileDownload(file.name, false, false)}
                      className="inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.06] px-3.5 py-2 text-xs font-bold text-white transition hover:border-[#ff3b5c]/50 hover:bg-[#ff3b5c]/20"
                    >
                      <Download className="h-3.5 w-3.5 text-[#fb7185]" />
                      Download Sample Info
                    </button>
                  ) : (
                    <a
                      href={getFileDownloadUrl(file.path)}
                      download={file.name}
                      className="inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.06] px-3.5 py-2 text-xs font-bold text-white transition hover:border-[#ff3b5c]/50 hover:bg-[#ff3b5c]/20"
                    >
                      <Download className="h-3.5 w-3.5 text-[#fb7185]" />
                      Download
                    </a>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}

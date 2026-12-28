import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Header, type ActiveTab } from './components/Header';
import { ExploreTab, type DownloadSettings } from './components/ExploreTab';
import { WorkflowQueueTab } from './components/WorkflowQueueTab';
import { LibraryTab } from './components/LibraryTab';
import { SpatialBackdrop } from './components/SpatialBackdrop';
import { OfflineShowcaseBanner } from './components/OfflineShowcaseBanner';
import { StudioFooter } from './components/StudioFooter';
import {
  createJob,
  fetchHealth,
  fetchJobs,
  getApiBase,
  inspectUrl,
  resetApiBase,
  setApiBase,
} from './lib/api';
import {
  DEMO_CHANNEL_INSPECT,
  DEMO_SINGLE_VIDEO_INSPECT,
  createDemoJob,
  isDemoJobId,
} from './lib/demoData';
import type {
  CreateJobRequest,
  DownloadedFileInfo,
  HealthResponse,
  InspectResponse,
  JobState,
  StageName,
} from './types/api';

const DEFAULT_SETTINGS: DownloadSettings = {
  quality: '1080p',
  subtitleLang: 'my',
  subtitleMode: 'auto_with_translate_fallback',
  embedSubtitles: true,
  useArchive: true,
  cookiesBrowser: 'none',
  outputDir: '',
};

const DEMO_STAGE_ORDER: StageName[] = [
  'inspect',
  'download',
  'merge',
  'subtitles',
  'verify',
];

export function App() {
  const prefersReducedMotion = useReducedMotion();
  const [activeTab, setActiveTab] = useState<ActiveTab>('explore');

  // Engine API Base & Health state
  const [apiBase, setApiBaseState] = useState<string>(() => getApiBase());
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  // Interactive Showcase / Demo mode state
  const [demoMode, setDemoMode] = useState(false);
  const [demoExtraFiles, setDemoExtraFiles] = useState<DownloadedFileInfo[]>([]);

  // Explore & settings state
  const [urlInput, setUrlInput] = useState('');
  const [settings, setSettings] = useState<DownloadSettings>(DEFAULT_SETTINGS);
  const [inspectData, setInspectData] = useState<InspectResponse | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Jobs state
  const [jobs, setJobs] = useState<JobState[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [startingJob, setStartingJob] = useState(false);
  const [startJobError, setStartJobError] = useState<string | null>(null);

  const demoTickRef = useRef<Record<string, number>>({});

  const isOffline = !health || Boolean(healthError);

  const loadJobs = useCallback(async () => {
    try {
      const list = await fetchJobs();
      setJobs((prev) => {
        const localDemoJobs = prev.filter((j) => isDemoJobId(j.id));
        return [...localDemoJobs, ...list];
      });
      setSelectedJobId((prev) => {
        if (prev && list.some((j) => j.id === prev)) return prev;
        return prev ?? list[0]?.id ?? null;
      });
    } catch {
      // Silently ignore initial jobs load failure when local engine is offline
    }
  }, []);

  const loadHealth = useCallback(
    async (baseOverride?: string) => {
      setHealthLoading(true);
      try {
        const data = await fetchHealth(baseOverride);
        setHealth(data);
        setHealthError(null);
        setDemoMode(false);
        setSettings((prev) =>
          prev.outputDir.trim()
            ? prev
            : { ...prev, outputDir: data.default_output_dir || '' },
        );
        void loadJobs();
      } catch (err) {
        setHealth(null);
        setHealthError(
          err instanceof Error ? err.message : 'Unable to reach local engine API',
        );
      } finally {
        setHealthLoading(false);
      }
    },
    [loadJobs],
  );

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const handleSaveApiBase = useCallback(
    (nextBase: string) => {
      const saved = setApiBase(nextBase);
      setApiBaseState(saved);
      void loadHealth(saved);
    },
    [loadHealth],
  );

  const handleResetApiBase = useCallback(() => {
    const restored = resetApiBase();
    setApiBaseState(restored);
    void loadHealth(restored);
  }, [loadHealth]);

  const activeJobCount = useMemo(
    () => jobs.filter((j) => j.status === 'running' || j.status === 'queued').length,
    [jobs],
  );

  // Periodically refresh real backend jobs while active and user is on another tab
  useEffect(() => {
    const hasActiveRealJob = jobs.some(
      (j) =>
        !isDemoJobId(j.id) && (j.status === 'running' || j.status === 'queued'),
    );
    if (!hasActiveRealJob || activeTab === 'workflow' || isOffline) return;
    const timer = window.setInterval(() => {
      void loadJobs();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [jobs, activeTab, isOffline, loadJobs]);

  // Browser-side live simulator for Interactive Demo Mode 5-stage workflows
  const hasActiveDemoJob = useMemo(
    () => jobs.some((j) => isDemoJobId(j.id) && j.status === 'running'),
    [jobs],
  );

  useEffect(() => {
    if (!hasActiveDemoJob) return;

    const timer = window.setInterval(() => {
      const newlyFinishedFiles: DownloadedFileInfo[] = [];

      setJobs((prevJobs) =>
        prevJobs.map((job) => {
          if (!isDemoJobId(job.id) || job.status !== 'running') return job;

          const now = new Date().toISOString();
          const tick = (demoTickRef.current[job.id] ?? 0) + 1;
          demoTickRef.current[job.id] = tick;

          const items = job.items.map((item) => ({
            ...item,
            stages: { ...item.stages },
          }));
          const logs = [...job.logs];

          let activeIdx = items.findIndex((i) => i.status === 'running');
          if (activeIdx === -1) {
            activeIdx = items.findIndex((i) => i.status === 'pending');
          }

          if (activeIdx === -1) {
            return {
              ...job,
              status: 'completed',
              updated_at: now,
              progress: {
                ...job.progress,
                completed: items.length,
                percent: 100,
              },
            };
          }

          const current = items[activeIdx];
          const subtitleLang = String(job.options.subtitle_lang || 'my');
          const quality = String(job.options.quality || '1080p');

          if (current.status === 'pending') {
            current.status = 'running';
            current.current_stage = 'inspect';
            current.stages.inspect = 'running';
            current.percent = 8;
            current.speed = '—';
            current.eta = '00:12';
            logs.push({
              ts: now,
              level: 'info',
              message: `[1/5 Inspect] Resolving stream & caption tracks for "${current.title}"`,
            });
          } else {
            const stageIdx = DEMO_STAGE_ORDER.indexOf(current.current_stage);
            const isDownloadMid =
              current.current_stage === 'download' && current.percent < 56;

            if (isDownloadMid) {
              current.percent = Math.min(58, current.percent + 24);
              current.speed = `${(7.8 + (tick % 4) * 0.9).toFixed(1)} MiB/s`;
              current.eta = '00:05';
            } else if (stageIdx >= 0 && stageIdx < DEMO_STAGE_ORDER.length - 1) {
              const finishedStage = DEMO_STAGE_ORDER[stageIdx];
              const nextStage = DEMO_STAGE_ORDER[stageIdx + 1];
              current.stages[finishedStage] = 'done';
              current.current_stage = nextStage;
              current.stages[nextStage] =
                nextStage === 'subtitles' && subtitleLang === 'none'
                  ? 'skipped'
                  : 'running';

              if (nextStage === 'download') {
                current.percent = 28;
                current.speed = '8.6 MiB/s';
                current.eta = '00:08';
                logs.push({
                  ts: now,
                  level: 'info',
                  message: `[2/5 Download] Fetching ${quality} stream via yt-dlp...`,
                });
              } else if (nextStage === 'merge') {
                current.percent = 68;
                current.speed = 'FFmpeg';
                current.eta = '00:03';
                logs.push({
                  ts: now,
                  level: 'info',
                  message: `[3/5 Merge] Remuxing video + audio into MP4 container...`,
                });
              } else if (nextStage === 'subtitles') {
                current.percent = 84;
                current.speed = 'MMSub';
                current.eta = '00:02';
                if (subtitleLang === 'none') {
                  current.stages.subtitles = 'skipped';
                  logs.push({
                    ts: now,
                    level: 'info',
                    message: `[4/5 MMSub] Subtitle extraction skipped per studio setting.`,
                  });
                } else {
                  const translated = activeIdx % 2 === 1;
                  current.subtitle_info = translated
                    ? 'Auto-translated en→my (.my.srt)'
                    : 'YouTube native Burmese (.my.srt)';
                  logs.push({
                    ts: now,
                    level: 'info',
                    message: `[4/5 MMSub] Generated clean UTF-8 .my.srt (${current.subtitle_info})`,
                  });
                }
              } else if (nextStage === 'verify') {
                current.percent = 95;
                current.speed = 'Verify';
                current.eta = '00:01';
                logs.push({
                  ts: now,
                  level: 'info',
                  message: `[5/5 Verify] Verifying MP4 integrity & soft-embedded subtitle track...`,
                });
              }
            } else {
              // Complete item
              current.stages.verify = 'done';
              current.status = 'completed';
              current.percent = 100;
              current.speed = '-';
              current.eta = '00:00';
              const ext = quality === 'audio' ? 'm4a' : 'mp4';
              const outName = `${current.title.slice(0, 62)} [${current.id}].${ext}`;
              current.output_file = outName;
              const subs: DownloadedFileInfo['subtitles'] = [];
              if (subtitleLang === 'my' || subtitleLang === 'my+en') {
                current.subtitle_files = [`${outName.replace(`.${ext}`, '')}.my.srt`];
                subs.push({
                  name: `${outName.replace(`.${ext}`, '')}.my.srt`,
                  lang: 'my',
                  path: `demo://${current.id}.my.srt`,
                });
              }
              if (subtitleLang === 'en' || subtitleLang === 'my+en') {
                current.subtitle_files = [
                  ...current.subtitle_files,
                  `${outName.replace(`.${ext}`, '')}.en.srt`,
                ];
                subs.push({
                  name: `${outName.replace(`.${ext}`, '')}.en.srt`,
                  lang: 'en',
                  path: `demo://${current.id}.en.srt`,
                });
              }
              logs.push({
                ts: now,
                level: 'info',
                message: `✓ Completed "${current.title}" → ${outName}`,
              });
              newlyFinishedFiles.push({
                name: outName,
                path: `demo://${current.id}.${ext}`,
                size_bytes: quality === 'audio' ? 24_110_000 : 138_420_000,
                modified_at: now,
                subtitles: subs,
              });
            }
          }

          const completedCount = items.filter((i) => i.status === 'completed').length;
          const totalPct =
            items.reduce((sum, item) => sum + item.percent, 0) /
            Math.max(1, items.length);
          const allDone = completedCount === items.length;

          if (allDone) {
            logs.push({
              ts: now,
              level: 'info',
              message: `★ Demo pipeline finished (${completedCount}/${items.length} ready in Demo Library).`,
            });
          }

          return {
            ...job,
            status: allDone ? 'completed' : 'running',
            updated_at: now,
            progress: {
              completed: completedCount,
              failed: 0,
              skipped: 0,
              total: items.length,
              percent: Math.round(totalPct),
            },
            items,
            logs: logs.slice(-80),
          };
        }),
      );

      if (newlyFinishedFiles.length > 0) {
        setDemoExtraFiles((prev) => [...newlyFinishedFiles, ...prev]);
      }
    }, 650);

    return () => window.clearInterval(timer);
  }, [hasActiveDemoJob]);

  const handleSettingsChange = useCallback((patch: Partial<DownloadSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const applyInspectSelection = useCallback((res: InspectResponse) => {
    if (res.source_type === 'video' && res.items.length > 0) {
      setSelectedIds(new Set([res.items[0].id]));
    } else {
      const initial = res.items
        .filter(
          (item) => item.availability !== 'members_only' && !item.already_downloaded,
        )
        .map((item) => item.id);
      setSelectedIds(
        new Set(
          initial.length > 0
            ? initial
            : res.items
                .filter((item) => item.availability !== 'members_only')
                .map((item) => item.id),
        ),
      );
    }
  }, []);

  const handleTryDemo = useCallback(() => {
    setDemoMode(true);
    setInspectError(null);
    setStartJobError(null);
    setUrlInput(DEMO_CHANNEL_INSPECT.url);
    setInspectData(DEMO_CHANNEL_INSPECT);
    applyInspectSelection(DEMO_CHANNEL_INSPECT);
    setActiveTab('explore');
  }, [applyInspectSelection]);

  const handleInspect = useCallback(
    async (urlOverride?: string) => {
      const target = (urlOverride ?? urlInput).trim();
      if (!target) return;

      setInspectLoading(true);
      setInspectError(null);
      setStartJobError(null);

      // In offline or interactive demo mode, serve curated showcase data smoothly
      if (demoMode || isOffline) {
        window.setTimeout(() => {
          setDemoMode(true);
          const isSingle =
            target.includes('watch?v=') || target.includes('youtu.be/');
          const demoRes = isSingle
            ? {
                ...DEMO_SINGLE_VIDEO_INSPECT,
                url: target,
              }
            : {
                ...DEMO_CHANNEL_INSPECT,
                url: target,
              };
          setInspectData(demoRes);
          applyInspectSelection(demoRes);
          setInspectLoading(false);
        }, 320);
        return;
      }

      try {
        const res = await inspectUrl({
          url: target,
          cookies_browser: settings.cookiesBrowser,
          output_dir: settings.outputDir.trim() || undefined,
        });
        setInspectData(res);
        applyInspectSelection(res);
      } catch (err) {
        setInspectError(
          err instanceof Error
            ? err.message
            : 'Failed to inspect YouTube URL. Check the link and try again.',
        );
      } finally {
        setInspectLoading(false);
      }
    },
    [
      urlInput,
      demoMode,
      isOffline,
      settings.cookiesBrowser,
      settings.outputDir,
      applyInspectSelection,
    ],
  );

  const handleToggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const handleSelectMany = useCallback((ids: string[]) => {
    setSelectedIds(new Set(ids));
  }, []);

  const handleClearSelection = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  const handleJobUpdated = useCallback((updated: JobState) => {
    setJobs((prev) => {
      const exists = prev.some((j) => j.id === updated.id);
      if (!exists) return [updated, ...prev];
      return prev.map((j) => (j.id === updated.id ? updated : j));
    });
  }, []);

  const handleCancelDemoJob = useCallback((jobId: string) => {
    const now = new Date().toISOString();
    setJobs((prev) =>
      prev.map((job) => {
        if (job.id !== jobId) return job;
        return {
          ...job,
          status: 'cancelled',
          updated_at: now,
          items: job.items.map((item) =>
            item.status === 'running' || item.status === 'pending'
              ? { ...item, status: 'cancelled', speed: '-', eta: '-' }
              : item,
          ),
          logs: [
            ...job.logs,
            {
              ts: now,
              level: 'warn',
              message: '[Demo Studio] Simulation cancelled by user.',
            },
          ],
        };
      }),
    );
  }, []);

  const handleStartWorkflow = useCallback(
    async (payload: CreateJobRequest) => {
      setStartingJob(true);
      setStartJobError(null);

      if (demoMode || isOffline) {
        const createdDemo = createDemoJob(payload);
        handleJobUpdated(createdDemo);
        setSelectedJobId(createdDemo.id);
        setActiveTab('workflow');
        setStartingJob(false);
        return;
      }

      try {
        const created = await createJob({
          ...payload,
          output_dir: payload.output_dir || health?.default_output_dir || '',
        });
        handleJobUpdated(created);
        setSelectedJobId(created.id);
        setActiveTab('workflow');
      } catch (err) {
        setStartJobError(
          err instanceof Error
            ? err.message
            : 'Failed to create download workflow job',
        );
      } finally {
        setStartingJob(false);
      }
    },
    [demoMode, isOffline, handleJobUpdated, health?.default_output_dir],
  );

  const handleOpenLibrary = useCallback((dir: string) => {
    if (dir && !dir.startsWith('Demo Vault')) {
      setSettings((prev) => ({ ...prev, outputDir: dir }));
    }
    setActiveTab('library');
  }, []);

  const showOfflineBanner = !healthLoading && isOffline && !bannerDismissed;

  return (
    <div className="relative flex min-h-screen flex-col">
      {/* Multi-Layer Deep Space Parallax Backdrop */}
      <SpatialBackdrop />

      {/* Floating Glass Header */}
      <Header
        activeTab={activeTab}
        onTabChange={setActiveTab}
        apiBase={apiBase}
        health={health}
        healthError={healthError}
        healthLoading={healthLoading}
        demoMode={demoMode}
        onSaveApiBase={handleSaveApiBase}
        onResetApiBase={handleResetApiBase}
        onRefreshHealth={() => void loadHealth()}
        onEnableDemoMode={handleTryDemo}
        activeJobCount={activeJobCount}
        totalJobCount={jobs.length}
      />

      <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-5 px-4 py-6 sm:px-6">
        {/* Zero-Dead-End Offline / GitHub Pages Showcase Banner */}
        <OfflineShowcaseBanner
          visible={showOfflineBanner}
          demoMode={demoMode}
          healthLoading={healthLoading}
          onTryDemo={handleTryDemo}
          onReconnect={() => void loadHealth()}
          onDismiss={() => setBannerDismissed(true)}
        />

        {/* Animated Spatial Tab Viewport */}
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.22, ease: 'easeOut' }}
          >
            {activeTab === 'explore' && (
              <ExploreTab
                urlInput={urlInput}
                onUrlInputChange={setUrlInput}
                settings={settings}
                onSettingsChange={handleSettingsChange}
                inspectData={inspectData}
                inspectLoading={inspectLoading}
                inspectError={inspectError}
                onDismissInspectError={() => setInspectError(null)}
                onInspect={(override) => void handleInspect(override)}
                selectedIds={selectedIds}
                onToggleSelect={handleToggleSelect}
                onSelectMany={handleSelectMany}
                onClearSelection={handleClearSelection}
                startingJob={startingJob}
                startJobError={startJobError}
                onStartWorkflow={(payload) => void handleStartWorkflow(payload)}
                demoMode={demoMode}
                isOffline={isOffline}
                onTryDemo={handleTryDemo}
              />
            )}

            {activeTab === 'workflow' && (
              <WorkflowQueueTab
                jobs={jobs}
                selectedJobId={selectedJobId}
                onSelectJob={setSelectedJobId}
                onJobUpdated={handleJobUpdated}
                onCancelDemoJob={handleCancelDemoJob}
                onRefreshJobs={() => void loadJobs()}
                onOpenLibrary={handleOpenLibrary}
                onGoExplore={() => setActiveTab('explore')}
                isOffline={isOffline}
                onTryDemo={handleTryDemo}
              />
            )}

            {activeTab === 'library' && (
              <LibraryTab
                outputDir={settings.outputDir || health?.default_output_dir || ''}
                onOutputDirChange={(dir) => handleSettingsChange({ outputDir: dir })}
                onGoExplore={() => setActiveTab('explore')}
                demoMode={demoMode}
                isOffline={isOffline}
                demoExtraFiles={demoExtraFiles}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Studio Footer with Explicit Project Links */}
      <StudioFooter />
    </div>
  );
}

export default App;

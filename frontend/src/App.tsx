import { useCallback, useEffect, useMemo, useState } from 'react';
import { Header, type ActiveTab } from './components/Header';
import { ExploreTab, type DownloadSettings } from './components/ExploreTab';
import { WorkflowQueueTab } from './components/WorkflowQueueTab';
import { LibraryTab } from './components/LibraryTab';
import { CloudTab } from './components/CloudTab';
import {
  createJob,
  fetchHealth,
  fetchJobs,
  generateSubtitles,
  getApiBase,
  inspectUrl,
  resetApiBase,
  setApiBase,
} from './lib/api';
import type {
  CreateJobRequest,
  GenerateSubtitlesRequest,
  HealthResponse,
  InspectResponse,
  JobState,
} from './types/api';

const DEFAULT_SETTINGS: DownloadSettings = {
  quality: '1080p',
  subtitleLang: 'my',
  subtitleMode: 'auto_with_ai_fallback',
  whisperModel: 'base',
  aiProvider: 'auto',
  aiApiKey: '',
  embedSubtitles: true,
  useArchive: true,
  cookiesBrowser: 'none',
  outputDir: '',
};

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('explore');
  const [apiBase, setApiBaseState] = useState<string>(() => getApiBase());

  // Health state
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);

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
  const [generatingSubtitles, setGeneratingSubtitles] = useState(false);
  const [generateSubtitlesError, setGenerateSubtitlesError] = useState<string | null>(
    null,
  );

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const data = await fetchHealth();
      setHealth(data);
      setHealthError(null);
      setSettings((prev) =>
        prev.outputDir.trim()
          ? prev
          : { ...prev, outputDir: data.default_output_dir || '' },
      );
    } catch (err) {
      setHealth(null);
      setHealthError(
        err instanceof Error ? err.message : 'Unable to reach local AI engine',
      );
    } finally {
      setHealthLoading(false);
    }
  }, []);

  const loadJobs = useCallback(async () => {
    try {
      const list = await fetchJobs();
      setJobs(list);
      setSelectedJobId((prev) => {
        if (prev && list.some((j) => j.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch {
      // Silently ignore initial jobs load failure if backend is offline
    }
  }, []);

  useEffect(() => {
    void loadHealth();
    void loadJobs();
  }, [apiBase, loadHealth, loadJobs]);

  const handleSaveApiBase = useCallback((nextBase: string) => {
    const saved = setApiBase(nextBase);
    setApiBaseState(saved);
    void loadHealth();
    void loadJobs();
  }, [loadHealth, loadJobs]);

  const handleResetApiBase = useCallback(() => {
    const fallback = resetApiBase();
    setApiBaseState(fallback);
    void loadHealth();
    void loadJobs();
  }, [loadHealth, loadJobs]);

  // Periodically refresh jobs list while any job is running and user is on another tab
  const activeJobCount = useMemo(
    () => jobs.filter((j) => j.status === 'running' || j.status === 'queued').length,
    [jobs],
  );

  useEffect(() => {
    if (activeJobCount === 0 || activeTab === 'workflow') return;
    const timer = window.setInterval(() => {
      void loadJobs();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [activeJobCount, activeTab, loadJobs]);

  const handleSettingsChange = useCallback((patch: Partial<DownloadSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleInspect = useCallback(
    async (urlOverride?: string) => {
      const target = (urlOverride ?? urlInput).trim();
      if (!target) return;

      setInspectLoading(true);
      setInspectError(null);
      setStartJobError(null);

      try {
        const res = await inspectUrl({
          url: target,
          cookies_browser: settings.cookiesBrowser,
          output_dir: settings.outputDir.trim() || undefined,
        });
        setInspectData(res);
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
      } catch (err) {
        setInspectError(
          err instanceof Error
            ? err.message
            : 'Failed to inspect YouTube URL. Check the link or start the local engine.',
        );
      } finally {
        setInspectLoading(false);
      }
    },
    [urlInput, settings.cookiesBrowser, settings.outputDir],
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

  const handleStartWorkflow = useCallback(
    async (payload: CreateJobRequest) => {
      setStartingJob(true);
      setStartJobError(null);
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
          err instanceof Error ? err.message : 'Failed to create download workflow job',
        );
      } finally {
        setStartingJob(false);
      }
    },
    [handleJobUpdated, health?.default_output_dir],
  );

  const handleGenerateSubtitles = useCallback(
    async (payload: GenerateSubtitlesRequest) => {
      setGeneratingSubtitles(true);
      setGenerateSubtitlesError(null);
      try {
        const created = await generateSubtitles(payload);
        handleJobUpdated(created);
        setSelectedJobId(created.id);
        setActiveTab('workflow');
      } catch (err) {
        setGenerateSubtitlesError(
          err instanceof Error
            ? err.message
            : 'Failed to start AI Myanmar subtitle generation job',
        );
      } finally {
        setGeneratingSubtitles(false);
      }
    },
    [handleJobUpdated],
  );

  const handleOpenLibrary = useCallback((dir: string) => {
    if (dir) {
      setSettings((prev) => ({ ...prev, outputDir: dir }));
    }
    setActiveTab('library');
  }, []);

  const engineOffline = Boolean(healthError);

  return (
    <div className="flex min-h-screen flex-col">
      <Header
        activeTab={activeTab}
        onTabChange={setActiveTab}
        health={health}
        healthError={healthError}
        healthLoading={healthLoading}
        onRefreshHealth={() => void loadHealth()}
        activeJobCount={activeJobCount}
        totalJobCount={jobs.length}
      />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">
        {activeTab === 'explore' && (
          <ExploreTab
            urlInput={urlInput}
            onUrlInputChange={setUrlInput}
            settings={settings}
            onSettingsChange={handleSettingsChange}
            health={health}
            engineOffline={engineOffline}
            onReconnect={() => {
              void loadHealth();
              void loadJobs();
            }}
            onOpenCloud={() => setActiveTab('cloud')}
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
          />
        )}

        {activeTab === 'workflow' && (
          <WorkflowQueueTab
            jobs={jobs}
            selectedJobId={selectedJobId}
            onSelectJob={setSelectedJobId}
            onJobUpdated={handleJobUpdated}
            onRefreshJobs={() => void loadJobs()}
            onOpenLibrary={handleOpenLibrary}
            onGoExplore={() => setActiveTab('explore')}
          />
        )}

        {activeTab === 'library' && (
          <LibraryTab
            outputDir={settings.outputDir || health?.default_output_dir || ''}
            onOutputDirChange={(dir) => handleSettingsChange({ outputDir: dir })}
            settings={settings}
            onSettingsChange={handleSettingsChange}
            onGenerateSubtitles={handleGenerateSubtitles}
            generatingSubtitles={generatingSubtitles}
            generateError={generateSubtitlesError}
            engineOffline={engineOffline}
            onOpenCloud={() => setActiveTab('cloud')}
            onGoExplore={() => setActiveTab('explore')}
          />
        )}

        {activeTab === 'cloud' && (
          <CloudTab
            health={health}
            healthError={healthError}
            healthLoading={healthLoading}
            apiBase={apiBase}
            onSaveApiBase={handleSaveApiBase}
            onResetApiBase={handleResetApiBase}
            onTestConnection={() => {
              void loadHealth();
              void loadJobs();
            }}
          />
        )}
      </main>

      <footer className="border-t border-white/[0.06] bg-[#090b10]/70 py-4">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 text-[11px] text-slate-500 sm:px-6">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-300">TubeVault MMSub</span>
            <span>·</span>
            <span className="font-myanmar">
              AI Whisper မြန်မာစာတန်းထိုး YouTube Downloader Studio
            </span>
          </div>
          <div className="font-mono text-[10px] text-slate-500">
            5-Stage Pipeline: Inspect → Download → Merge → AI Whisper MMSub → Verify
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;

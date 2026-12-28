import {
  Activity,
  CheckCircle2,
  Compass,
  FolderDown,
  Play,
  RefreshCw,
  AlertTriangle,
  WifiOff,
} from 'lucide-react';
import type { HealthResponse } from '../types/api';

export type ActiveTab = 'explore' | 'workflow' | 'library';

interface HeaderProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  health: HealthResponse | null;
  healthError: string | null;
  healthLoading: boolean;
  onRefreshHealth: () => void;
  activeJobCount: number;
  totalJobCount: number;
}

export function Header({
  activeTab,
  onTabChange,
  health,
  healthError,
  healthLoading,
  onRefreshHealth,
  activeJobCount,
  totalJobCount,
}: HeaderProps) {
  const tabs: Array<{
    id: ActiveTab;
    label: string;
    icon: typeof Compass;
    badge?: number;
    badgeActive?: boolean;
  }> = [
    { id: 'explore', label: 'Explore & Select', icon: Compass },
    {
      id: 'workflow',
      label: 'Workflow Queue',
      icon: Activity,
      badge: activeJobCount > 0 ? activeJobCount : totalJobCount > 0 ? totalJobCount : undefined,
      badgeActive: activeJobCount > 0,
    },
    { id: 'library', label: 'Library', icon: FolderDown },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#090b10]/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Brand */}
        <button
          type="button"
          onClick={() => onTabChange('explore')}
          className="group flex items-center gap-3 rounded-xl text-left transition hover:opacity-95"
        >
          <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#ff3b5c] via-[#f43f5e] to-amber-500 p-[1px] shadow-glowCrimson">
            <div className="flex h-full w-full items-center justify-center rounded-[11px] bg-[#111520] transition group-hover:bg-[#161b29]">
              <Play className="h-4 w-4 fill-[#ff3b5c] text-[#ff3b5c] translate-x-[1px]" />
            </div>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-extrabold tracking-tight text-white sm:text-lg">
                TubeVault <span className="text-[#ff3b5c]">MMSub</span>
              </span>
              <span className="hidden rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-emerald-300 sm:inline-block font-myanmar">
                မြန်မာစာတန်းထိုး
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Channel &amp; Playlist Studio Pipeline
            </p>
          </div>
        </button>

        {/* Navigation Tabs */}
        <nav
          aria-label="Primary navigation"
          className="order-3 flex w-full items-center gap-1 rounded-xl border border-white/[0.08] bg-[#111520]/90 p-1 sm:order-2 sm:w-auto"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition sm:flex-initial sm:text-sm ${
                  isActive
                    ? 'bg-white/[0.1] text-white shadow-sm ring-1 ring-white/[0.1]'
                    : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${
                    isActive ? 'text-[#ff3b5c]' : 'text-slate-400'
                  }`}
                />
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`inline-flex min-w-[20px] items-center justify-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                      tab.badgeActive
                        ? 'bg-[#ff3b5c]/20 text-[#fb7185] ring-1 ring-[#ff3b5c]/40'
                        : 'bg-white/[0.08] text-slate-300'
                    }`}
                  >
                    {tab.badgeActive && (
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#ff3b5c]" />
                    )}
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Backend Health Status Pill */}
        <div className="order-2 flex items-center gap-2 sm:order-3">
          <button
            type="button"
            onClick={onRefreshHealth}
            title={
              health
                ? `Backend online • yt-dlp ${health.yt_dlp} • FFmpeg: ${health.ffmpeg ?? 'Not found'} • Click to refresh`
                : healthError ?? 'Checking backend health...'
            }
            className={`group flex items-center gap-2.5 rounded-xl border px-3 py-1.5 text-xs transition ${
              healthError
                ? 'border-rose-500/35 bg-rose-500/10 text-rose-200 hover:bg-rose-500/15'
                : 'border-white/[0.08] bg-[#111520]/90 text-slate-200 hover:border-white/[0.16]'
            }`}
          >
            {healthError ? (
              <>
                <WifiOff className="h-3.5 w-3.5 text-rose-400" />
                <span className="font-medium">API Offline</span>
              </>
            ) : health ? (
              <>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
                  <span className="font-mono text-[11px] text-slate-300">
                    yt-dlp {health.yt_dlp}
                  </span>
                </span>
                <span className="h-3 w-px bg-white/10" />
                {health.ffmpeg ? (
                  <span className="flex items-center gap-1 font-medium text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="hidden md:inline">FFmpeg Ready</span>
                    <span className="md:hidden">FFmpeg</span>
                  </span>
                ) : (
                  <span className="flex items-center gap-1 font-medium text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                    <span>No FFmpeg</span>
                  </span>
                )}
              </>
            ) : (
              <span className="text-slate-400">Connecting...</span>
            )}
            <RefreshCw
              className={`h-3 w-3 text-slate-400 transition group-hover:text-white ${
                healthLoading ? 'animate-spin text-[#ff3b5c]' : ''
              }`}
            />
          </button>
        </div>
      </div>
    </header>
  );
}

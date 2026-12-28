import { useState } from 'react';
import { LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Compass,
  ExternalLink,
  FolderDown,
  Github,
  Play,
  RefreshCw,
} from 'lucide-react';
import type { HealthResponse } from '../types/api';
import { REPO_SLUG, REPO_URL } from '../lib/demoData';
import { EnginePopover } from './EnginePopover';

export type ActiveTab = 'explore' | 'workflow' | 'library';

interface HeaderProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  apiBase: string;
  health: HealthResponse | null;
  healthError: string | null;
  healthLoading: boolean;
  demoMode: boolean;
  onSaveApiBase: (nextBase: string) => void;
  onResetApiBase: () => void;
  onRefreshHealth: () => void;
  onEnableDemoMode: () => void;
  activeJobCount: number;
  totalJobCount: number;
}

export function Header({
  activeTab,
  onTabChange,
  apiBase,
  health,
  healthError,
  healthLoading,
  demoMode,
  onSaveApiBase,
  onResetApiBase,
  onRefreshHealth,
  onEnableDemoMode,
  activeJobCount,
  totalJobCount,
}: HeaderProps) {
  const prefersReducedMotion = useReducedMotion();
  const [popoverOpen, setPopoverOpen] = useState(false);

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
      badge:
        activeJobCount > 0
          ? activeJobCount
          : totalJobCount > 0
            ? totalJobCount
            : undefined,
      badgeActive: activeJobCount > 0,
    },
    { id: 'library', label: 'Library', icon: FolderDown },
  ];

  const isConnected = Boolean(health && !healthError);

  return (
    <header className="sticky top-0 z-40 px-3 pt-3 sm:px-5">
      <div className="glass-header mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2.5 rounded-2xl px-3 py-2.5 sm:px-4 xl:flex-nowrap xl:gap-3">
        {/* Brand Cluster */}
        <button
          type="button"
          onClick={() => onTabChange('explore')}
          className="group flex shrink-0 items-center gap-2.5 rounded-xl text-left transition hover:opacity-95"
        >
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#ff3b5c] via-[#f43f5e] to-emerald-400 p-[1px] shadow-glowCrimson">
            <div className="flex h-full w-full items-center justify-center rounded-[11px] bg-[#080b14] transition group-hover:bg-[#101627]">
              <Play className="h-3.5 w-3.5 translate-x-[1px] fill-[#ff3b5c] text-[#ff3b5c]" />
            </div>
          </div>
          <div className="whitespace-nowrap">
            <div className="flex items-center gap-1.5">
              <span className="text-[15px] font-extrabold tracking-tight text-white sm:text-base">
                TubeVault <span className="text-[#ff3b5c]">MMSub</span>
              </span>
              <span className="hidden rounded-md border border-emerald-400/35 bg-emerald-500/15 px-1.5 py-0.5 font-myanmar text-[10px] font-semibold tracking-wide text-emerald-300 sm:inline-block">
                မြန်မာစာတန်းထိုး
              </span>
            </div>
            <p className="text-[10.5px] leading-tight text-slate-400">
              Spatial Channel &amp; Playlist Studio
            </p>
          </div>
        </button>

        {/* Spring-Animated Segmented Navigation */}
        <LayoutGroup id="primary-nav">
          <nav
            aria-label="Primary navigation"
            className="order-3 flex w-full shrink-0 items-center gap-0.5 rounded-xl border border-white/[0.08] bg-[#060912]/85 p-1 xl:order-2 xl:w-auto"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  className={`relative flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors xl:flex-initial xl:px-3 xl:text-[13px] ${
                    isActive ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="activeNavPill"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0.01 }
                          : { type: 'spring', stiffness: 420, damping: 32 }
                      }
                      className="absolute inset-0 rounded-lg border border-white/[0.14] bg-gradient-to-b from-white/[0.13] to-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1.5">
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isActive ? 'text-[#ff3b5c]' : 'text-slate-400'
                      }`}
                    />
                    <span>{tab.label}</span>
                    {tab.badge !== undefined && (
                      <span
                        className={`inline-flex min-w-[18px] items-center justify-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          tab.badgeActive
                            ? 'bg-[#ff3b5c]/25 text-[#fb7185] ring-1 ring-[#ff3b5c]/45'
                            : 'bg-white/[0.09] text-slate-300'
                        }`}
                      >
                        {tab.badgeActive && (
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#ff3b5c]" />
                        )}
                        {tab.badge}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </nav>
        </LayoutGroup>

        {/* Right Cluster: Engine Status Pill + Prominent GitHub Repo Button */}
        <div className="relative order-2 flex shrink-0 items-center gap-2 xl:order-3">
          {/* Clickable Engine Status Pill */}
          <button
            type="button"
            onClick={() => setPopoverOpen((prev) => !prev)}
            aria-expanded={popoverOpen}
            aria-haspopup="dialog"
            title={
              isConnected && health
                ? `Local Engine · yt-dlp ${health.yt_dlp} · FFmpeg: ${health.ffmpeg ? 'Ready' : 'Not found'} — Click to configure`
                : 'Demo & Cloud Mode — Click to connect Local Engine or set custom API URL'
            }
            className={`group flex items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 py-1.5 text-xs transition ${
              isConnected
                ? 'border-emerald-500/25 bg-emerald-500/[0.08] text-slate-100 hover:border-emerald-400/45 hover:bg-emerald-500/[0.13]'
                : 'border-amber-400/30 bg-amber-500/[0.09] text-amber-100 hover:border-amber-400/50 hover:bg-amber-500/[0.15]'
            }`}
          >
            {isConnected && health ? (
              <>
                <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
                <span className="hidden text-[11px] font-semibold text-white xl:inline">
                  Local Engine
                </span>
                <span className="hidden text-white/25 xl:inline">·</span>
                <span className="font-mono text-[11px] text-emerald-200">
                  yt-dlp {health.yt_dlp}
                </span>
                <span className="hidden h-3 w-px bg-white/15 md:inline-block" />
                {health.ffmpeg ? (
                  <span className="hidden items-center gap-1 text-[11px] font-medium text-emerald-300 md:inline-flex">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>FFmpeg</span>
                  </span>
                ) : (
                  <span className="hidden items-center gap-1 text-[11px] font-medium text-amber-300 md:inline-flex">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>No FFmpeg</span>
                  </span>
                )}
              </>
            ) : healthLoading && !healthError ? (
              <>
                <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-[#ff3b5c]" />
                <span className="font-medium text-slate-300">Connecting...</span>
              </>
            ) : (
              <>
                <Cloud className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                <span className="text-[11px] font-semibold text-amber-100">
                  {demoMode ? 'Demo & Cloud Mode' : 'Demo & Cloud Mode'}
                </span>
              </>
            )}
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
                popoverOpen ? 'rotate-180 text-white' : 'group-hover:text-white'
              }`}
            />
          </button>

          {/* Prominent GitHub Repo Link Button */}
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            title={`Open ${REPO_SLUG} on GitHub`}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.14] bg-white/[0.06] px-2.5 py-1.5 text-xs font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] transition hover:border-white/[0.28] hover:bg-white/[0.12]"
          >
            <Github className="h-3.5 w-3.5 shrink-0 text-white" />
            <span className="hidden font-mono text-[11px] lg:inline">
              {REPO_SLUG}
            </span>
            <span className="font-mono text-[11px] lg:hidden">GitHub</span>
            <ExternalLink className="h-3 w-3 shrink-0 text-slate-400" />
          </a>

          {/* Engine Connection Popover */}
          <EnginePopover
            open={popoverOpen}
            onClose={() => setPopoverOpen(false)}
            apiBase={apiBase}
            health={health}
            healthError={healthError}
            healthLoading={healthLoading}
            demoMode={demoMode}
            onSaveApiBase={onSaveApiBase}
            onResetApiBase={onResetApiBase}
            onReconnect={onRefreshHealth}
            onEnableDemoMode={onEnableDemoMode}
          />
        </div>
      </div>
    </header>
  );
}

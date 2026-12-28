import { Cloud, ExternalLink, Github, Globe } from 'lucide-react';
import {
  GITHUB_ACTIONS_URL,
  LIVE_WEB_URL,
  REPO_SLUG,
  REPO_URL,
} from '../lib/demoData';

export function StudioFooter() {
  return (
    <footer className="mt-8 border-t border-white/[0.07] bg-[#05070e]/75 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-4 px-4 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        {/* Brand & Pipeline Legend */}
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold tracking-tight text-white">
              TubeVault <span className="text-[#ff3b5c]">MMSub</span>
            </span>
            <span className="text-slate-600">·</span>
            <span className="font-myanmar text-emerald-300/90">
              မြန်မာစာတန်းထိုး Spatial YouTube Studio
            </span>
          </div>
          <div className="font-mono text-[11px] text-slate-400">
            Pipeline:{' '}
            <span className="text-slate-300">
              Inspect → Download → Merge → MMSub → Verify
            </span>
          </div>
        </div>

        {/* Explicit Clickable Project Links */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.09] bg-white/[0.04] px-3 py-1.5 font-medium text-slate-200 transition hover:border-white/[0.2] hover:bg-white/[0.09] hover:text-white"
          >
            <Github className="h-3.5 w-3.5 text-white" />
            <span className="font-mono text-[11px]">{REPO_SLUG}</span>
            <ExternalLink className="h-3 w-3 text-slate-400" />
          </a>

          <a
            href={LIVE_WEB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] px-3 py-1.5 font-medium text-emerald-200 transition hover:border-emerald-400/45 hover:bg-emerald-500/15"
          >
            <Globe className="h-3.5 w-3.5 text-emerald-400" />
            <span>Live Web Page</span>
            <ExternalLink className="h-3 w-3 opacity-75" />
          </a>

          <a
            href={GITHUB_ACTIONS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/25 bg-sky-500/[0.07] px-3 py-1.5 font-medium text-sky-200 transition hover:border-sky-400/45 hover:bg-sky-500/15"
          >
            <Cloud className="h-3.5 w-3.5 text-sky-300" />
            <span>GitHub Actions Downloader</span>
            <ExternalLink className="h-3 w-3 opacity-75" />
          </a>
        </div>
      </div>
    </footer>
  );
}

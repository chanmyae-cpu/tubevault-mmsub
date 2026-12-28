import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Film,
  Languages,
  Loader2,
  Sparkles,
  Subtitles,
  Type,
  X,
} from 'lucide-react';
import type { DownloadedFileInfo, SubtitleFileInfo } from '../types/api';
import {
  getFileDownloadUrl,
  getFileStreamUrl,
  getFileVttUrl,
} from '../lib/api';
import { formatBytes, formatDateTime } from '../lib/format';

interface VideoPlayerModalProps {
  file: DownloadedFileInfo | null;
  onClose: () => void;
  onGenerateSubtitles?: (file: DownloadedFileInfo) => void;
  generating?: boolean;
}

type TrackChoice = 'my' | 'en' | 'off';
type CaptionSize = 'sm' | 'md' | 'lg';

function isMyanmarSub(sub: SubtitleFileInfo): boolean {
  return (
    sub.lang.toLowerCase().startsWith('my') ||
    sub.name.toLowerCase().endsWith('.my.srt')
  );
}

function isEnglishSub(sub: SubtitleFileInfo): boolean {
  return (
    sub.lang.toLowerCase().startsWith('en') ||
    sub.name.toLowerCase().endsWith('.en.srt')
  );
}

export function VideoPlayerModal({
  file,
  onClose,
  onGenerateSubtitles,
  generating = false,
}: VideoPlayerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [captionSize, setCaptionSize] = useState<CaptionSize>('md');

  const mySub = useMemo(
    () => file?.subtitles.find(isMyanmarSub) ?? null,
    [file],
  );
  const enSub = useMemo(
    () => file?.subtitles.find(isEnglishSub) ?? null,
    [file],
  );

  const [activeTrack, setActiveTrack] = useState<TrackChoice>(() =>
    mySub ? 'my' : enSub ? 'en' : 'off',
  );

  useEffect(() => {
    setActiveTrack(mySub ? 'my' : enSub ? 'en' : 'off');
  }, [file?.path, mySub, enSub]);

  // Close on Escape key
  useEffect(() => {
    if (!file) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [file, onClose]);

  const applyTrackSelection = (choice: TrackChoice) => {
    const video = videoRef.current;
    if (!video || !video.textTracks) return;
    for (let i = 0; i < video.textTracks.length; i += 1) {
      const track = video.textTracks[i];
      if (choice === 'off') {
        track.mode = 'disabled';
      } else if (track.language.toLowerCase().startsWith(choice)) {
        track.mode = 'showing';
      } else {
        track.mode = 'hidden';
      }
    }
  };

  useEffect(() => {
    applyTrackSelection(activeTrack);
  }, [activeTrack, file?.path]);

  if (!file) return null;

  const streamSrc = getFileStreamUrl(file.path);
  const myVttSrc = mySub ? getFileVttUrl(mySub.path) : null;
  const enVttSrc = enSub ? getFileVttUrl(enSub.path) : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Watching ${file.name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 backdrop-blur-md sm:p-6"
    >
      <div className="studio-card relative flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/[0.14] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.95)]">
        {/* Top Cinema Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0d1018]/95 px-4 py-3 sm:px-5">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#ff3b5c]/35 bg-[#ff3b5c]/15 text-[#fb7185]">
              <Film className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-sm font-bold text-white font-myanmar-safe sm:text-base">
                  {file.name}
                </h2>
                {mySub ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                    <Languages className="h-3 w-3" />
                    <span className="font-myanmar">မြန်မာ MMSub Live</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                    No MMSub yet
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px] text-slate-400">
                <span>{formatBytes(file.size_bytes)}</span>
                <span>·</span>
                <span>{formatDateTime(file.modified_at)}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close video player"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] text-slate-300 transition hover:border-white/[0.2] hover:bg-white/[0.1] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Video Cinema Viewport */}
        <div className="relative flex-1 bg-black">
          <video
            key={file.path}
            ref={videoRef}
            controls
            autoPlay
            playsInline
            crossOrigin="anonymous"
            src={streamSrc}
            onLoadedMetadata={() => applyTrackSelection(activeTrack)}
            className={`cinema-video cinema-video-${captionSize} max-h-[65vh] w-full bg-black object-contain`}
          >
            {myVttSrc && (
              <track
                kind="subtitles"
                srcLang="my"
                label="Myanmar (MMSub)"
                src={myVttSrc}
                default
              />
            )}
            {enVttSrc && (
              <track
                kind="subtitles"
                srcLang="en"
                label="English"
                src={enVttSrc}
                default={!myVttSrc}
              />
            )}
          </video>
        </div>

        {/* Bottom Subtitle Controls & Download Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-[#0d1018]/95 px-4 py-3 sm:px-5">
          {/* Subtitle Track & Size Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-[#111520] p-1 text-[11px]">
              <span className="flex items-center gap-1 px-2 text-slate-400">
                <Subtitles className="h-3.5 w-3.5 text-emerald-400" />
                CC:
              </span>
              {mySub && (
                <button
                  type="button"
                  onClick={() => setActiveTrack('my')}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                    activeTrack === 'my'
                      ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <span className="font-myanmar">မြန်မာ</span> (MY)
                </button>
              )}
              {enSub && (
                <button
                  type="button"
                  onClick={() => setActiveTrack('en')}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                    activeTrack === 'en'
                      ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  English
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveTrack('off')}
                className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                  activeTrack === 'off'
                    ? 'bg-white/[0.12] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Off
              </button>
            </div>

            {(mySub || enSub) && (
              <div className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-[#111520] p-1 text-[11px]">
                <Type className="ml-1.5 h-3.5 w-3.5 text-slate-400" />
                {(['sm', 'md', 'lg'] as CaptionSize[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setCaptionSize(sz)}
                    className={`rounded-md px-2 py-0.5 font-mono uppercase transition ${
                      captionSize === sz
                        ? 'bg-white/[0.14] font-bold text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {!mySub && onGenerateSubtitles && (
              <button
                type="button"
                onClick={() => {
                  onGenerateSubtitles(file);
                  onClose();
                }}
                disabled={generating}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-glowEmerald transition hover:brightness-110 disabled:opacity-50"
              >
                {generating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Generate AI MMSub Now
              </button>
            )}

            {mySub && (
              <a
                href={getFileDownloadUrl(mySub.path)}
                download={mySub.name}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
              >
                <Download className="h-3.5 w-3.5" />
                .my.srt
              </a>
            )}

            <a
              href={getFileDownloadUrl(file.path)}
              download={file.name}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.06] px-3 py-2 text-xs font-semibold text-white transition hover:border-[#ff3b5c]/50 hover:bg-[#ff3b5c]/20"
            >
              <Download className="h-3.5 w-3.5 text-[#fb7185]" />
              Download Video
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

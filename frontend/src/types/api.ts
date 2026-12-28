export type CookiesBrowser = 'none' | 'chrome' | 'edge' | 'firefox' | 'brave';
export type VideoQuality = '1080p' | '720p' | 'best' | 'audio';
export type SubtitleLang = 'none' | 'my' | 'en' | 'my+en';
export type SubtitleMode = 'auto_with_translate_fallback' | 'youtube_only';
export type SourceType = 'channel' | 'playlist' | 'video';
export type AvailabilityStatus = 'public' | 'members_only' | 'unknown';

export type JobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'completed_with_errors'
  | 'cancelled'
  | 'failed';

export type ItemStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'skipped'
  | 'failed'
  | 'cancelled';

export type StageName = 'inspect' | 'download' | 'merge' | 'subtitles' | 'verify';
export type StageStatus = 'pending' | 'running' | 'done' | 'skipped' | 'error';

export interface HealthResponse {
  status: string;
  yt_dlp: string;
  ffmpeg: string | null;
  default_output_dir: string;
}

export interface InspectRequest {
  url: string;
  cookies_browser: CookiesBrowser;
  output_dir?: string;
}

export interface VideoPostItem {
  id: string;
  title: string;
  url: string;
  duration: number | null;
  duration_string: string;
  thumbnail: string;
  upload_date: string | null;
  availability: AvailabilityStatus;
  already_downloaded: boolean;
}

export interface InspectResponse {
  source_type: SourceType;
  title: string;
  channel: string;
  url: string;
  total_count: number;
  items: VideoPostItem[];
}

export interface CreateJobItem {
  id: string;
  title: string;
  url: string;
  thumbnail?: string | null;
}

export interface CreateJobRequest {
  source_title: string;
  source_url: string;
  items: CreateJobItem[];
  quality: VideoQuality;
  subtitle_lang: SubtitleLang;
  subtitle_mode: SubtitleMode;
  embed_subtitles: boolean;
  cookies_browser: CookiesBrowser;
  output_dir: string;
  use_archive: boolean;
}

export interface JobProgress {
  completed: number;
  failed: number;
  skipped: number;
  total: number;
  percent: number;
}

export interface JobItemState {
  id: string;
  title: string;
  url: string;
  thumbnail: string;
  status: ItemStatus;
  percent: number;
  speed: string;
  eta: string;
  current_stage: StageName;
  stages: Record<StageName, StageStatus>;
  subtitle_info: string | null;
  output_file: string | null;
  subtitle_files: string[];
  error: string | null;
}

export interface JobLogEntry {
  ts: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface JobState {
  id: string;
  source_title: string;
  source_url: string;
  status: JobStatus;
  created_at: string;
  updated_at: string;
  output_dir: string;
  options: Record<string, unknown>;
  progress: JobProgress;
  items: JobItemState[];
  logs: JobLogEntry[];
}

export interface SubtitleFileInfo {
  name: string;
  lang: string;
  path: string;
}

export interface DownloadedFileInfo {
  name: string;
  path: string;
  size_bytes: number;
  modified_at: string;
  subtitles: SubtitleFileInfo[];
}

export interface DownloadsResponse {
  output_dir: string;
  total_size_bytes: number;
  files: DownloadedFileInfo[];
}

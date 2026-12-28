export type CookiesBrowser = 'none' | 'chrome' | 'edge' | 'firefox' | 'brave';
export type VideoQuality = '1080p' | '720p' | 'best' | 'audio';
export type SubtitleLang = 'none' | 'my' | 'en' | 'my+en';
export type SubtitleMode =
  | 'auto_with_ai_fallback'
  | 'ai_whisper_translate'
  | 'auto_with_translate_fallback'
  | 'youtube_only';
export type WhisperModel = 'tiny' | 'base' | 'small';
export type AiProvider = 'auto' | 'gemini' | 'openai' | 'google_free';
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
  whisper_available?: boolean;
  whisper_device?: string;
  ai_translate_providers?: string[];
  gemini_key_configured?: boolean;
  openai_key_configured?: boolean;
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
  whisper_model?: WhisperModel;
  ai_provider?: AiProvider;
  ai_api_key?: string;
  ai_model?: string;
  embed_subtitles: boolean;
  cookies_browser: CookiesBrowser;
  output_dir: string;
  use_archive: boolean;
}

export interface GenerateSubtitlesRequest {
  file_paths: string[];
  subtitle_lang: Exclude<SubtitleLang, 'none'>;
  whisper_model: WhisperModel;
  ai_provider: AiProvider;
  ai_api_key?: string;
  ai_model?: string;
  embed_subtitles: boolean;
  output_dir?: string;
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

export interface DownloadFolderInfo {
  name: string;
  path: string;
  video_count: number;
  missing_mmsub_count: number;
}

export interface DownloadFoldersResponse {
  folders: DownloadFolderInfo[];
}

export interface GitHubWorkflowRun {
  id: number;
  name: string | null;
  display_title?: string;
  run_number: number;
  status: string | null;
  conclusion: string | null;
  html_url: string;
  created_at: string;
  updated_at: string;
  event: string;
  head_branch: string | null;
}

export interface GitHubWorkflowRunsResponse {
  total_count: number;
  workflow_runs: GitHubWorkflowRun[];
}

export interface GitHubDispatchInputs {
  url: string;
  quality: VideoQuality;
  subtitle_lang: SubtitleLang;
  max_items: string;
  embed_subtitles: boolean;
  use_ai_whisper: boolean;
  whisper_model?: 'tiny' | 'base';
}

"""Pydantic request and response schemas for the TubeVault MMSub API."""

from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import BaseModel, Field

from .config import get_default_output_dir

CookiesBrowser = Literal["none", "chrome", "edge", "firefox", "brave"]
SourceType = Literal["channel", "playlist", "video"]
AvailabilityType = Literal["public", "members_only", "unknown"]
QualityOption = Literal["1080p", "720p", "best", "audio"]
SubtitleLangOption = Literal["none", "my", "en", "my+en"]
LocalSubtitleLangOption = Literal["my", "en", "my+en"]
SubtitleModeOption = Literal[
    "auto_with_ai_fallback",
    "ai_whisper_translate",
    "auto_with_translate_fallback",
    "youtube_only",
]
WhisperModelOption = Literal["tiny", "base", "small"]
AiProviderOption = Literal["auto", "gemini", "openai", "google_free"]

StageName = Literal["inspect", "download", "merge", "subtitles", "verify"]
StageStatus = Literal["pending", "running", "done", "skipped", "error"]
ItemStatus = Literal["pending", "running", "completed", "skipped", "failed", "cancelled"]
JobStatus = Literal[
    "queued",
    "running",
    "completed",
    "completed_with_errors",
    "cancelled",
    "failed",
]
LogLevel = Literal["info", "warn", "error"]

STAGE_ORDER: tuple[StageName, ...] = (
    "inspect",
    "download",
    "merge",
    "subtitles",
    "verify",
)


def default_stages() -> dict[StageName, StageStatus]:
    return {
        "inspect": "pending",
        "download": "pending",
        "merge": "pending",
        "subtitles": "pending",
        "verify": "pending",
    }


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    yt_dlp: str
    ffmpeg: Optional[str] = None
    default_output_dir: str
    whisper_available: bool = False
    whisper_device: str = "unavailable"
    ai_translate_providers: list[str] = Field(
        default_factory=lambda: ["gemini", "openai", "google_free"]
    )
    gemini_key_configured: bool = False
    openai_key_configured: bool = False


class InspectRequest(BaseModel):
    url: str = Field(..., min_length=1)
    cookies_browser: CookiesBrowser = "none"
    output_dir: Optional[str] = None


class InspectItem(BaseModel):
    id: str
    title: str
    url: str
    duration: Optional[int] = None
    duration_string: str = ""
    thumbnail: str = ""
    upload_date: Optional[str] = None
    availability: AvailabilityType = "unknown"
    already_downloaded: bool = False


class InspectResponse(BaseModel):
    source_type: SourceType
    title: str
    channel: str
    url: str
    total_count: int
    items: list[InspectItem]


class JobItemInput(BaseModel):
    id: str
    title: str
    url: str
    thumbnail: Optional[str] = None


class CreateJobRequest(BaseModel):
    source_title: str
    source_url: str
    items: list[JobItemInput] = Field(..., min_length=1)
    quality: QualityOption = "1080p"
    subtitle_lang: SubtitleLangOption = "my"
    subtitle_mode: SubtitleModeOption = "auto_with_ai_fallback"
    embed_subtitles: bool = True
    cookies_browser: CookiesBrowser = "none"
    output_dir: str = Field(default_factory=lambda: str(get_default_output_dir()))
    use_archive: bool = True
    whisper_model: WhisperModelOption = "base"
    ai_provider: AiProviderOption = "auto"
    ai_api_key: Optional[str] = None
    ai_model: Optional[str] = None


class GenerateSubtitlesRequest(BaseModel):
    file_paths: list[str] = Field(..., min_length=1)
    subtitle_lang: LocalSubtitleLangOption = "my"
    whisper_model: WhisperModelOption = "base"
    ai_provider: AiProviderOption = "auto"
    ai_api_key: Optional[str] = None
    ai_model: Optional[str] = None
    embed_subtitles: bool = True
    output_dir: Optional[str] = None


class JobProgress(BaseModel):
    completed: int = 0
    failed: int = 0
    skipped: int = 0
    total: int = 0
    percent: float = 0.0


class JobItemState(BaseModel):
    id: str
    title: str
    url: str
    thumbnail: str = ""
    status: ItemStatus = "pending"
    percent: float = 0.0
    speed: str = ""
    eta: str = ""
    current_stage: StageName = "inspect"
    stages: dict[StageName, StageStatus] = Field(default_factory=default_stages)
    subtitle_info: Optional[str] = None
    output_file: Optional[str] = None
    subtitle_files: list[str] = Field(default_factory=list)
    error: Optional[str] = None


class LogEntry(BaseModel):
    ts: str
    level: LogLevel = "info"
    message: str


class JobState(BaseModel):
    id: str
    source_title: str
    source_url: str
    status: JobStatus = "queued"
    created_at: str
    updated_at: str
    output_dir: str
    options: dict[str, Any]
    progress: JobProgress
    items: list[JobItemState]
    logs: list[LogEntry] = Field(default_factory=list)


class SubtitleFileInfo(BaseModel):
    name: str
    lang: str
    path: str


class DownloadedFileInfo(BaseModel):
    name: str
    path: str
    size_bytes: int
    modified_at: str
    subtitles: list[SubtitleFileInfo] = Field(default_factory=list)


class DownloadsResponse(BaseModel):
    output_dir: str
    total_size_bytes: int
    files: list[DownloadedFileInfo]


class FolderInfo(BaseModel):
    name: str
    path: str
    video_count: int
    missing_mmsub_count: int


class FoldersResponse(BaseModel):
    folders: list[FolderInfo]

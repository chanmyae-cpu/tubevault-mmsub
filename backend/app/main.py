"""FastAPI application for TubeVault MMSub."""

from __future__ import annotations

import asyncio
import mimetypes
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import AsyncGenerator, Optional

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse

from .config import (
    FRONTEND_DIST_DIR,
    detect_ffmpeg,
    get_default_output_dir,
    get_videos_root,
    get_yt_dlp_version,
    is_path_allowed,
)
from .inspector import InspectError, inspect_url
from .jobs import TERMINAL_JOB_STATUSES, job_manager
from .models import (
    CreateJobRequest,
    DownloadedFileInfo,
    DownloadsResponse,
    FolderInfo,
    FoldersResponse,
    GenerateSubtitlesRequest,
    HealthResponse,
    InspectRequest,
    InspectResponse,
    JobState,
    SubtitleFileInfo,
)
from .subtitles import (
    AI_TRANSLATE_PROVIDERS,
    get_whisper_status,
    has_gemini_key,
    has_openai_key,
    srt_to_vtt,
)

DOWNLOAD_MEDIA_EXTENSIONS = {".mp4", ".m4a", ".mp3", ".mkv", ".webm"}
VIDEO_EXTENSIONS = {".mp4", ".mkv", ".webm", ".mov", ".m4v"}
STREAM_MIME_TYPES = {
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".mkv": "video/x-matroska",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
    ".m4a": "audio/mp4",
    ".mp3": "audio/mpeg",
}

app = FastAPI(
    title="TubeVault MMSub API",
    version="2.0.0",
    description="YouTube downloader & local AI Myanmar (MMSub) subtitle studio.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
        "https://chanmyae-cpu.github.io",
    ],
    allow_origin_regex=r"^https://[a-zA-Z0-9-]+\.github\.io$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health", response_model=HealthResponse)
def api_health() -> HealthResponse:
    whisper_available, whisper_device = get_whisper_status()
    return HealthResponse(
        status="ok",
        yt_dlp=get_yt_dlp_version(),
        ffmpeg=detect_ffmpeg(),
        default_output_dir=str(get_default_output_dir()),
        whisper_available=whisper_available,
        whisper_device=whisper_device,
        ai_translate_providers=list(AI_TRANSLATE_PROVIDERS),
        gemini_key_configured=has_gemini_key(),
        openai_key_configured=has_openai_key(),
    )


@app.post("/api/inspect", response_model=InspectResponse)
async def api_inspect(payload: InspectRequest) -> InspectResponse:
    try:
        return await asyncio.to_thread(
            inspect_url,
            payload.url,
            payload.cookies_browser,
            payload.output_dir,
        )
    except InspectError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/jobs", response_model=JobState, status_code=201)
def api_create_job(payload: CreateJobRequest) -> JobState:
    return job_manager.create_job(payload)


@app.post("/api/subtitles/generate", response_model=JobState, status_code=201)
def api_generate_subtitles(payload: GenerateSubtitlesRequest) -> JobState:
    for raw_path in payload.file_paths:
        if not is_path_allowed(raw_path):
            raise HTTPException(
                status_code=403,
                detail="Access denied: requested file path is outside allowed media directories.",
            )
        resolved = Path(raw_path).expanduser().resolve()
        if not resolved.is_file():
            raise HTTPException(
                status_code=404,
                detail=f"Media file not found: {resolved.name}",
            )

    if payload.output_dir and not is_path_allowed(payload.output_dir):
        raise HTTPException(
            status_code=403,
            detail="Access denied: output_dir is outside allowed media directories.",
        )

    return job_manager.create_local_subtitle_job(payload)


@app.get("/api/jobs", response_model=list[JobState])
def api_list_jobs() -> list[JobState]:
    return job_manager.list_jobs()


@app.get("/api/jobs/{job_id}", response_model=JobState)
def api_get_job(job_id: str) -> JobState:
    job = job_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found.")
    return job


@app.post("/api/jobs/{job_id}/cancel", response_model=JobState)
def api_cancel_job(job_id: str) -> JobState:
    job = job_manager.cancel_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found.")
    return job


@app.get("/api/jobs/{job_id}/events")
async def api_job_events(job_id: str, request: Request) -> StreamingResponse:
    loop = asyncio.get_running_loop()
    initial_state, queue = job_manager.subscribe(job_id, loop)
    if initial_state is None or queue is None:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found.")

    async def event_stream() -> AsyncGenerator[str, None]:
        try:
            yield f"event: update\ndata: {initial_state.model_dump_json()}\n\n"
            if initial_state.status in TERMINAL_JOB_STATUSES:
                return

            while True:
                if await request.is_disconnected():
                    break
                try:
                    state = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield f"event: update\ndata: {state.model_dump_json()}\n\n"
                    if state.status in TERMINAL_JOB_STATUSES:
                        break
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            job_manager.unsubscribe(job_id, queue)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


def _find_paired_subtitles(media_file: Path) -> list[SubtitleFileInfo]:
    """Find .srt files in the same directory matching media_file's stem."""
    parent = media_file.parent
    stem = media_file.stem
    prefix = f"{stem}."
    subtitles: list[SubtitleFileInfo] = []

    try:
        for candidate in sorted(parent.iterdir()):
            if not candidate.is_file() or candidate.suffix.lower() != ".srt":
                continue
            name = candidate.name
            if name == f"{stem}.srt":
                lang = "unknown"
            elif name.startswith(prefix):
                lang = name[len(prefix) : -4] or "unknown"
            else:
                continue
            subtitles.append(
                SubtitleFileInfo(
                    name=name,
                    lang=lang,
                    path=str(candidate.resolve()),
                )
            )
    except OSError:
        pass

    # Prioritize Myanmar ('my') subtitles first for UI clarity
    subtitles.sort(key=lambda s: (0 if s.lang.lower().startswith("my") else 1, s.name.lower()))
    return subtitles


def _count_folder_videos(folder: Path) -> tuple[int, int]:
    """Return (video_count, missing_mmsub_count) for videos inside folder."""
    if not folder.is_dir():
        return 0, 0

    video_count = 0
    missing_mmsub = 0
    try:
        for entry in folder.rglob("*"):
            if not entry.is_file() or entry.suffix.lower() not in VIDEO_EXTENSIONS:
                continue
            video_count += 1
            subs = _find_paired_subtitles(entry)
            has_my = any(s.lang.lower() == "my" or s.lang.lower().startswith("my-") for s in subs)
            if not has_my:
                missing_mmsub += 1
    except OSError:
        pass
    return video_count, missing_mmsub


@app.get("/api/downloads/folders", response_model=FoldersResponse)
def api_downloads_folders() -> FoldersResponse:
    """List video folders under the user's Videos directory (always including default_output_dir)."""
    default_dir = get_default_output_dir().resolve()
    videos_root = get_videos_root()

    seen: set[str] = set()
    folders: list[FolderInfo] = []

    def _norm(p: Path) -> str:
        return os.path.normcase(str(p.resolve()))

    # Always include default_output_dir first
    def_videos, def_missing = _count_folder_videos(default_dir)
    seen.add(_norm(default_dir))
    folders.append(
        FolderInfo(
            name=default_dir.name or str(default_dir),
            path=str(default_dir),
            video_count=def_videos,
            missing_mmsub_count=def_missing,
        )
    )

    # Scan immediate subdirectories under ~/Videos that contain videos
    extras: list[FolderInfo] = []
    if videos_root.is_dir():
        try:
            for child in sorted(videos_root.iterdir(), key=lambda p: p.name.lower()):
                if not child.is_dir():
                    continue
                norm_child = _norm(child)
                if norm_child in seen:
                    continue
                v_count, m_count = _count_folder_videos(child)
                if v_count > 0:
                    seen.add(norm_child)
                    extras.append(
                        FolderInfo(
                            name=child.name,
                            path=str(child.resolve()),
                            video_count=v_count,
                            missing_mmsub_count=m_count,
                        )
                    )
        except OSError:
            pass

    extras.sort(key=lambda f: (-f.video_count, f.name.lower()))
    folders.extend(extras)
    return FoldersResponse(folders=folders)


@app.get("/api/downloads", response_model=DownloadsResponse)
def api_downloads(output_dir: Optional[str] = Query(default=None)) -> DownloadsResponse:
    target_dir = Path(output_dir).expanduser().resolve() if output_dir else get_default_output_dir().resolve()
    if not target_dir.is_dir():
        return DownloadsResponse(output_dir=str(target_dir), total_size_bytes=0, files=[])

    files: list[tuple[float, DownloadedFileInfo]] = []
    total_size = 0

    for entry in target_dir.rglob("*"):
        if not entry.is_file() or entry.suffix.lower() not in DOWNLOAD_MEDIA_EXTENSIONS:
            continue
        try:
            stat = entry.stat()
        except OSError:
            continue

        total_size += stat.st_size
        modified_iso = datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat()
        subs = _find_paired_subtitles(entry)
        files.append(
            (
                stat.st_mtime,
                DownloadedFileInfo(
                    name=entry.name,
                    path=str(entry.resolve()),
                    size_bytes=stat.st_size,
                    modified_at=modified_iso,
                    subtitles=subs,
                ),
            )
        )

    files.sort(key=lambda pair: pair[0], reverse=True)
    return DownloadsResponse(
        output_dir=str(target_dir),
        total_size_bytes=total_size,
        files=[info for _, info in files],
    )


@app.get("/api/files/download")
def api_file_download(path: str = Query(..., min_length=1)) -> FileResponse:
    if not is_path_allowed(path):
        raise HTTPException(
            status_code=403,
            detail="Access denied: requested path is outside allowed download directories.",
        )

    resolved = Path(path).expanduser().resolve()
    if not resolved.is_file():
        raise HTTPException(status_code=404, detail="Requested file not found.")

    return FileResponse(
        path=str(resolved),
        filename=resolved.name,
        media_type="application/octet-stream",
    )


@app.get("/api/files/stream")
def api_file_stream(path: str = Query(..., min_length=1)) -> FileResponse:
    """Serve an allowed media file inline (with Range support) for HTML5 <video> playback."""
    if not is_path_allowed(path):
        raise HTTPException(
            status_code=403,
            detail="Access denied: requested path is outside allowed media directories.",
        )

    resolved = Path(path).expanduser().resolve()
    if not resolved.is_file():
        raise HTTPException(status_code=404, detail="Requested media file not found.")

    ext = resolved.suffix.lower()
    media_type = STREAM_MIME_TYPES.get(ext) or mimetypes.guess_type(resolved.name)[0] or "application/octet-stream"
    return FileResponse(
        path=str(resolved),
        media_type=media_type,
    )


@app.get("/api/files/vtt")
def api_file_vtt(path: str = Query(..., min_length=1)) -> Response:
    """Serve an allowed .srt subtitle file converted cleanly to UTF-8 WebVTT for HTML5 <track>."""
    if not is_path_allowed(path):
        raise HTTPException(
            status_code=403,
            detail="Access denied: requested subtitle path is outside allowed media directories.",
        )

    resolved = Path(path).expanduser().resolve()
    if not resolved.is_file():
        raise HTTPException(status_code=404, detail="Requested subtitle file not found.")

    raw_srt = resolved.read_text(encoding="utf-8", errors="replace")
    vtt_text = srt_to_vtt(raw_srt)
    return Response(
        content=vtt_text.encode("utf-8"),
        media_type="text/vtt; charset=utf-8",
        headers={"Cache-Control": "no-cache"},
    )


@app.get("/{full_path:path}", include_in_schema=False)
def serve_frontend_spa(full_path: str):
    """Serve built Vite SPA assets from frontend/dist when available."""
    if full_path.startswith("api/") or full_path == "api":
        raise HTTPException(status_code=404, detail="API endpoint not found.")

    index_file = FRONTEND_DIST_DIR / "index.html"
    if not index_file.is_file():
        return JSONResponse(
            status_code=200,
            content={
                "app": "TubeVault MMSub",
                "status": "backend_running",
                "message": "Frontend build not found at frontend/dist/index.html. Run the Vite dev server or build the frontend.",
            },
        )

    if full_path:
        dist_root = FRONTEND_DIST_DIR.resolve()
        candidate = (dist_root / full_path).resolve()
        try:
            if candidate.is_relative_to(dist_root) and candidate.is_file():
                return FileResponse(str(candidate))
        except ValueError:
            pass

    return FileResponse(str(index_file))

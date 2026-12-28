"""FastAPI application for TubeVault MMSub."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from pathlib import Path
from typing import AsyncGenerator, Optional

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse

from .config import (
    FRONTEND_DIST_DIR,
    detect_ffmpeg,
    get_default_output_dir,
    get_yt_dlp_version,
    is_path_allowed,
)
from .inspector import InspectError, inspect_url
from .jobs import TERMINAL_JOB_STATUSES, job_manager
from .models import (
    CreateJobRequest,
    DownloadedFileInfo,
    DownloadsResponse,
    HealthResponse,
    InspectRequest,
    InspectResponse,
    JobState,
    SubtitleFileInfo,
)

DOWNLOAD_MEDIA_EXTENSIONS = {".mp4", ".m4a", ".mp3", ".mkv"}

app = FastAPI(
    title="TubeVault MMSub API",
    version="1.0.0",
    description="YouTube channel/playlist/video downloader with Myanmar (MMSub) subtitle pipeline.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health", response_model=HealthResponse)
def api_health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        yt_dlp=get_yt_dlp_version(),
        ffmpeg=detect_ffmpeg(),
        default_output_dir=str(get_default_output_dir()),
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

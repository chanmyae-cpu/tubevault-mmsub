"""Background job orchestration, 5-stage pipeline execution, local AI MMSub jobs, cancellation, and SSE fanout."""

from __future__ import annotations

import asyncio
import os
import re
import subprocess
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Optional

from .config import detect_ffmpeg, get_yt_dlp_cmd, register_allowed_dir
from .inspector import load_archive_ids
from .models import (
    CreateJobRequest,
    GenerateSubtitlesRequest,
    JobItemState,
    JobProgress,
    JobState,
    JobStatus,
    LogEntry,
    LogLevel,
    StageName,
    StageStatus,
    default_stages,
)
from .subtitles import process_subtitles

TERMINAL_JOB_STATUSES: set[JobStatus] = {
    "completed",
    "completed_with_errors",
    "cancelled",
    "failed",
}

MAX_LOG_ENTRIES = 500
MEDIA_EXTENSIONS = {".mp4", ".m4a", ".mp3", ".mkv", ".webm"}

PERCENT_RE = re.compile(r"(\d+(?:\.\d+)?)%")
STD_DL_RE = re.compile(
    r"\[download\]\s+(\d+(?:\.\d+)?)%.*?at\s+(\S+).*?ETA\s+(\S+)",
    re.IGNORECASE,
)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_percent(raw: str) -> Optional[float]:
    m = PERCENT_RE.search(raw or "")
    if not m:
        return None
    try:
        return max(0.0, min(100.0, float(m.group(1))))
    except ValueError:
        return None


def _clean_metric(val: str) -> str:
    cleaned = (val or "").strip()
    if cleaned in ("NA", "N/A", "Unknown", "~", ""):
        return ""
    return cleaned


def _terminate_process_tree(proc: subprocess.Popen[Any]) -> None:
    """Terminate a running subprocess cleanly (including children on Windows)."""
    if proc.poll() is not None:
        return
    try:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                capture_output=True,
                timeout=5,
                check=False,
            )
        else:
            proc.terminate()
            try:
                proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                proc.kill()
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass


def build_yt_dlp_download_command(
    item_url: str,
    output_dir: Path,
    quality: str,
    cookies_browser: str,
    use_archive: bool,
    ffmpeg_path: Optional[str],
) -> list[str]:
    """Construct the yt-dlp download CLI command for a single video item."""
    output_template = str(output_dir / "%(title).120B [%(id)s].%(ext)s")

    cmd: list[str] = [
        *get_yt_dlp_cmd(),
        "--newline",
        "--no-playlist",
        "--windows-filenames",
        "--progress-template",
        "download:TVPROG|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s",
        "--print",
        "after_move:TVFILE|%(filepath)s",
        "-o",
        output_template,
    ]

    if quality == "1080p":
        cmd.extend(
            [
                "-f",
                "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1080]+bestaudio/best[height<=1080]/best",
                "--merge-output-format",
                "mp4",
            ]
        )
    elif quality == "720p":
        cmd.extend(
            [
                "-f",
                "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=720]+bestaudio/best[height<=720]/best",
                "--merge-output-format",
                "mp4",
            ]
        )
    elif quality == "best":
        cmd.extend(
            [
                "-f",
                "bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best",
                "--merge-output-format",
                "mp4",
            ]
        )
    elif quality == "audio":
        if ffmpeg_path:
            cmd.extend(
                [
                    "-f",
                    "bestaudio/best",
                    "-x",
                    "--audio-format",
                    "m4a",
                    "--audio-quality",
                    "0",
                ]
            )
        else:
            cmd.extend(["-f", "bestaudio[ext=m4a]/bestaudio/best"])

    if ffmpeg_path:
        cmd.extend(["--ffmpeg-location", ffmpeg_path])

    if cookies_browser and cookies_browser != "none":
        cmd.extend(["--cookies-from-browser", cookies_browser])

    if use_archive:
        cmd.extend(["--download-archive", str(output_dir / "archive.txt")])

    cmd.append(item_url)
    return cmd


class JobManager:
    """In-memory job store with background worker threads, cancellation, and SSE notifications."""

    def __init__(self, item_executor: Optional[Callable[["JobManager", str, int], None]] = None) -> None:
        self._lock = threading.RLock()
        self._jobs: dict[str, JobState] = {}
        # Transient in-memory API keys keyed by job_id — NEVER stored in JobState, logs, or SSE events.
        self._job_secrets: dict[str, Optional[str]] = {}
        self._cancel_events: dict[str, threading.Event] = {}
        self._active_procs: dict[str, set[subprocess.Popen[Any]]] = {}
        self._subscribers: dict[str, list[tuple[asyncio.AbstractEventLoop, asyncio.Queue[JobState]]]] = {}
        self._custom_item_executor = item_executor

    def _get_job_api_key(self, job_id: str) -> Optional[str]:
        with self._lock:
            return self._job_secrets.get(job_id)

    def _clear_job_api_key(self, job_id: str) -> None:
        with self._lock:
            self._job_secrets.pop(job_id, None)

    def create_job(self, req: CreateJobRequest) -> JobState:
        now = _utc_now_iso()
        job_id = uuid.uuid4().hex[:12]
        output_dir = str(Path(req.output_dir).expanduser().resolve())
        register_allowed_dir(output_dir)

        items = [
            JobItemState(
                id=item.id,
                title=item.title,
                url=item.url,
                thumbnail=item.thumbnail or f"https://i.ytimg.com/vi/{item.id}/hqdefault.jpg",
                status="pending",
                percent=0.0,
                speed="",
                eta="",
                current_stage="inspect",
                stages=default_stages(),
            )
            for item in req.items
        ]

        # SECURITY: Strip ai_api_key — never store it in JobState.options or logs!
        job = JobState(
            id=job_id,
            source_title=req.source_title,
            source_url=req.source_url,
            status="queued",
            created_at=now,
            updated_at=now,
            output_dir=output_dir,
            options={
                "job_type": "download",
                "quality": req.quality,
                "subtitle_lang": req.subtitle_lang,
                "subtitle_mode": req.subtitle_mode,
                "embed_subtitles": req.embed_subtitles,
                "cookies_browser": req.cookies_browser,
                "use_archive": req.use_archive,
                "whisper_model": req.whisper_model,
                "ai_provider": req.ai_provider,
                "ai_model": req.ai_model,
            },
            progress=JobProgress(total=len(items)),
            items=items,
            logs=[
                LogEntry(
                    ts=now,
                    level="info",
                    message=f"Job queued with {len(items)} item(s) -> {output_dir}",
                )
            ],
        )

        secret_key = (req.ai_api_key or "").strip() or None
        with self._lock:
            self._jobs[job_id] = job
            if secret_key:
                self._job_secrets[job_id] = secret_key
            self._cancel_events[job_id] = threading.Event()
            self._active_procs[job_id] = set()
            self._subscribers[job_id] = []
            snapshot = job.model_copy(deep=True)

        worker = threading.Thread(
            target=self._run_job,
            args=(job_id,),
            name=f"tubevault-job-{job_id}",
            daemon=True,
        )
        worker.start()
        return snapshot

    def create_local_subtitle_job(self, req: GenerateSubtitlesRequest) -> JobState:
        """Create a background job to generate AI Myanmar/English subtitles for existing local videos."""
        now = _utc_now_iso()
        job_id = uuid.uuid4().hex[:12]

        resolved_files = [Path(fp).expanduser().resolve() for fp in req.file_paths]
        if req.output_dir:
            output_dir = str(Path(req.output_dir).expanduser().resolve())
        else:
            output_dir = str(resolved_files[0].parent)
        register_allowed_dir(output_dir)

        items: list[JobItemState] = []
        for idx, media_path in enumerate(resolved_files):
            stages = default_stages()
            stages["inspect"] = "done"
            stages["download"] = "skipped"
            stages["merge"] = "skipped"
            items.append(
                JobItemState(
                    id=f"local-{idx + 1}-{uuid.uuid4().hex[:6]}",
                    title=media_path.stem,
                    url=str(media_path),
                    thumbnail="",
                    status="pending",
                    percent=0.0,
                    speed="",
                    eta="",
                    current_stage="subtitles",
                    stages=stages,
                    output_file=str(media_path),
                )
            )

        folder_name = Path(output_dir).name or output_dir
        source_title = (
            f"AI MMSub · {resolved_files[0].stem}"
            if len(resolved_files) == 1
            else f"AI MMSub Batch · {folder_name} ({len(resolved_files)} videos)"
        )

        # SECURITY: Strip ai_api_key — never store it in JobState.options or logs!
        job = JobState(
            id=job_id,
            source_title=source_title,
            source_url=output_dir,
            status="queued",
            created_at=now,
            updated_at=now,
            output_dir=output_dir,
            options={
                "job_type": "local_subtitles",
                "subtitle_lang": req.subtitle_lang,
                "subtitle_mode": "ai_whisper_translate",
                "embed_subtitles": req.embed_subtitles,
                "whisper_model": req.whisper_model,
                "ai_provider": req.ai_provider,
                "ai_model": req.ai_model,
            },
            progress=JobProgress(total=len(items)),
            items=items,
            logs=[
                LogEntry(
                    ts=now,
                    level="info",
                    message=(
                        f"AI MMSub job queued for {len(items)} local video(s) "
                        f"(whisper={req.whisper_model}, translator={req.ai_provider})"
                    ),
                )
            ],
        )

        secret_key = (req.ai_api_key or "").strip() or None
        with self._lock:
            self._jobs[job_id] = job
            if secret_key:
                self._job_secrets[job_id] = secret_key
            self._cancel_events[job_id] = threading.Event()
            self._active_procs[job_id] = set()
            self._subscribers[job_id] = []
            snapshot = job.model_copy(deep=True)

        worker = threading.Thread(
            target=self._run_job,
            args=(job_id,),
            name=f"tubevault-aisub-{job_id}",
            daemon=True,
        )
        worker.start()
        return snapshot

    def list_jobs(self) -> list[JobState]:
        with self._lock:
            jobs = [j.model_copy(deep=True) for j in self._jobs.values()]
        jobs.sort(key=lambda j: j.created_at, reverse=True)
        return jobs

    def get_job(self, job_id: str) -> Optional[JobState]:
        with self._lock:
            job = self._jobs.get(job_id)
            return job.model_copy(deep=True) if job else None

    def is_cancelled(self, job_id: str) -> bool:
        ev = self._cancel_events.get(job_id)
        return bool(ev and ev.is_set())

    def cancel_job(self, job_id: str) -> Optional[JobState]:
        procs_to_kill: list[subprocess.Popen[Any]] = []
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return None

            ev = self._cancel_events.get(job_id)
            if ev:
                ev.set()

            procs_to_kill = list(self._active_procs.get(job_id, set()))

            if job.status not in TERMINAL_JOB_STATUSES:
                now = _utc_now_iso()
                for item in job.items:
                    if item.status in ("pending", "running"):
                        item.status = "cancelled"
                        item.speed = ""
                        item.eta = ""
                        for st_name, st_val in list(item.stages.items()):
                            if st_val == "running":
                                item.stages[st_name] = "error"
                job.status = "cancelled"
                job.updated_at = now
                self._append_log_unlocked(job, "warn", "Job cancelled by user.")
                self._recompute_progress_unlocked(job)
                snapshot = job.model_copy(deep=True)
                self._broadcast_unlocked(job_id, snapshot)
            else:
                snapshot = job.model_copy(deep=True)

        for proc in procs_to_kill:
            _terminate_process_tree(proc)

        return snapshot

    def subscribe(
        self, job_id: str, loop: asyncio.AbstractEventLoop
    ) -> tuple[Optional[JobState], Optional[asyncio.Queue[JobState]]]:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return None, None
            queue: asyncio.Queue[JobState] = asyncio.Queue(maxsize=128)
            self._subscribers.setdefault(job_id, []).append((loop, queue))
            return job.model_copy(deep=True), queue

    def unsubscribe(self, job_id: str, queue: asyncio.Queue[JobState]) -> None:
        with self._lock:
            subs = self._subscribers.get(job_id)
            if not subs:
                return
            self._subscribers[job_id] = [(lp, q) for lp, q in subs if q is not queue]

    def _register_proc(self, job_id: str, proc: subprocess.Popen[Any]) -> None:
        with self._lock:
            self._active_procs.setdefault(job_id, set()).add(proc)
        if self.is_cancelled(job_id):
            _terminate_process_tree(proc)

    def _unregister_proc(self, job_id: str, proc: subprocess.Popen[Any]) -> None:
        with self._lock:
            procs = self._active_procs.get(job_id)
            if procs is not None:
                procs.discard(proc)

    def _append_log_unlocked(self, job: JobState, level: LogLevel, message: str) -> None:
        job.logs.append(LogEntry(ts=_utc_now_iso(), level=level, message=message))
        if len(job.logs) > MAX_LOG_ENTRIES:
            job.logs = job.logs[-MAX_LOG_ENTRIES:]

    def _recompute_progress_unlocked(self, job: JobState) -> None:
        total = len(job.items)
        completed = sum(1 for i in job.items if i.status == "completed")
        failed = sum(1 for i in job.items if i.status == "failed")
        skipped = sum(1 for i in job.items if i.status == "skipped")

        if total == 0:
            pct = 100.0
        else:
            acc = 0.0
            for item in job.items:
                if item.status in ("completed", "skipped", "failed", "cancelled"):
                    acc += 100.0
                elif item.status == "running":
                    acc += max(0.0, min(100.0, item.percent))
            pct = round(acc / total, 1)

        job.progress = JobProgress(
            completed=completed,
            failed=failed,
            skipped=skipped,
            total=total,
            percent=pct,
        )

    def _broadcast_unlocked(self, job_id: str, snapshot: JobState) -> None:
        subs = list(self._subscribers.get(job_id, []))
        for loop, queue in subs:
            if loop.is_closed():
                continue

            def _push(q: asyncio.Queue[JobState] = queue, snap: JobState = snapshot) -> None:
                if q.full():
                    try:
                        q.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                try:
                    q.put_nowait(snap)
                except asyncio.QueueFull:
                    pass

            try:
                loop.call_soon_threadsafe(_push)
            except RuntimeError:
                pass

    def _mutate(self, job_id: str, fn: Callable[[JobState], None]) -> Optional[JobState]:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return None
            fn(job)
            job.updated_at = _utc_now_iso()
            self._recompute_progress_unlocked(job)
            snapshot = job.model_copy(deep=True)
            self._broadcast_unlocked(job_id, snapshot)
            return snapshot

    def add_log(self, job_id: str, level: LogLevel, message: str) -> None:
        def _upd(job: JobState) -> None:
            self._append_log_unlocked(job, level, message)

        self._mutate(job_id, _upd)

    def _set_stage(
        self,
        job_id: str,
        item_idx: int,
        stage: StageName,
        status: StageStatus,
        *,
        set_current: bool = True,
    ) -> None:
        def _upd(job: JobState) -> None:
            item = job.items[item_idx]
            item.stages[stage] = status
            if set_current:
                item.current_stage = stage

        self._mutate(job_id, _upd)

    def _run_job(self, job_id: str) -> None:
        try:
            def _start(job: JobState) -> None:
                if job.status == "queued":
                    job.status = "running"
                    self._append_log_unlocked(job, "info", f"Starting job: {job.source_title}")

            initial = self._mutate(job_id, _start)
            if not initial:
                return

            job_type = str(initial.options.get("job_type", "download"))
            total_items = len(initial.items)
            for idx in range(total_items):
                if self.is_cancelled(job_id):
                    break
                try:
                    if self._custom_item_executor is not None:
                        self._custom_item_executor(self, job_id, idx)
                    elif job_type == "local_subtitles":
                        self._process_local_subtitle_item(job_id, idx)
                    else:
                        self._process_item(job_id, idx)
                except InterruptedError:
                    break
                except Exception as exc:
                    self._mark_item_failed(job_id, idx, str(exc))

            def _finalize(job: JobState) -> None:
                if self.is_cancelled(job_id) or job.status == "cancelled":
                    for item in job.items:
                        if item.status in ("pending", "running"):
                            item.status = "cancelled"
                            item.speed = ""
                            item.eta = ""
                    job.status = "cancelled"
                    return

                failed_count = sum(1 for i in job.items if i.status == "failed")
                ok_count = sum(1 for i in job.items if i.status in ("completed", "skipped"))
                if failed_count == 0:
                    job.status = "completed"
                    self._append_log_unlocked(job, "info", "Job completed successfully.")
                elif ok_count > 0:
                    job.status = "completed_with_errors"
                    self._append_log_unlocked(
                        job,
                        "warn",
                        f"Job completed with errors ({ok_count} succeeded/skipped, {failed_count} failed).",
                    )
                else:
                    job.status = "failed"
                    self._append_log_unlocked(job, "error", "Job failed: all items encountered errors.")

            self._mutate(job_id, _finalize)
        finally:
            # Always clear transient API key from memory once the job finishes
            self._clear_job_api_key(job_id)

    def _mark_item_failed(self, job_id: str, item_idx: int, error_msg: str) -> None:
        secret = self._get_job_api_key(job_id)
        safe_err = error_msg.replace(secret, "[REDACTED]") if secret else error_msg

        def _upd(job: JobState) -> None:
            item = job.items[item_idx]
            if item.status == "cancelled":
                return
            item.status = "failed"
            item.error = safe_err
            item.speed = ""
            item.eta = ""
            item.stages[item.current_stage] = "error"
            self._append_log_unlocked(job, "error", f"[{item.title}] Failed: {safe_err}")

        self._mutate(job_id, _upd)

    def _locate_downloaded_file(self, output_dir: Path, video_id: str, reported_path: Optional[str]) -> Optional[Path]:
        if reported_path:
            p = Path(reported_path.strip())
            if p.is_file():
                return p
        marker = f"[{video_id}]"
        candidates = [
            f
            for f in output_dir.iterdir()
            if f.is_file() and marker in f.name and f.suffix.lower() in MEDIA_EXTENSIONS
        ]
        if candidates:
            candidates.sort(key=lambda f: f.stat().st_mtime, reverse=True)
            return candidates[0]
        return None

    def _process_local_subtitle_item(self, job_id: str, item_idx: int) -> None:
        """Run AI Whisper + AI Burmese translation + optional FFmpeg mux on an existing local video."""
        job_snap = self.get_job(job_id)
        if not job_snap:
            return
        item_snap = job_snap.items[item_idx]
        media_path = Path(item_snap.output_file or item_snap.url).expanduser().resolve()
        options = job_snap.options
        subtitle_lang = str(options.get("subtitle_lang", "my"))
        embed_subtitles = bool(options.get("embed_subtitles", True))
        whisper_model = str(options.get("whisper_model", "base"))
        ai_provider = str(options.get("ai_provider", "auto"))
        ai_model = options.get("ai_model")
        ai_api_key = self._get_job_api_key(job_id)
        ffmpeg_path = detect_ffmpeg()

        def _begin(job: JobState) -> None:
            it = job.items[item_idx]
            it.status = "running"
            it.stages["inspect"] = "done"
            it.stages["download"] = "skipped"
            it.stages["merge"] = "skipped"
            it.stages["subtitles"] = "running"
            it.current_stage = "subtitles"
            it.percent = 5.0
            self._append_log_unlocked(
                job,
                "info",
                f"[{it.title}] Generating AI subtitles ({subtitle_lang}, whisper={whisper_model})...",
            )

        self._mutate(job_id, _begin)

        if self.is_cancelled(job_id):
            raise InterruptedError("Cancelled")

        if not media_path.is_file():
            raise RuntimeError(f"Local media file not found: {media_path.name}")

        def _sub_log(level: str, message: str) -> None:
            lvl: LogLevel = "warn" if level == "warn" else ("error" if level == "error" else "info")
            self.add_log(job_id, lvl, f"[{item_snap.title}] {message}")

        last_pct_emit = 0.0

        def _on_progress(raw_pct: float) -> None:
            nonlocal last_pct_emit
            now_ts = datetime.now(timezone.utc).timestamp()
            scaled = round(5.0 + max(0.0, min(100.0, raw_pct)) * 0.88, 1)
            if now_ts - last_pct_emit >= 0.3 or raw_pct >= 100.0:
                last_pct_emit = now_ts

                def _upd(job: JobState, p: float = scaled) -> None:
                    it = job.items[item_idx]
                    it.percent = max(it.percent, p)

                self._mutate(job_id, _upd)

        sub_res = process_subtitles(
            video_url="",
            video_path=media_path,
            subtitle_lang=subtitle_lang,
            subtitle_mode="ai_whisper_translate",
            embed_subtitles=embed_subtitles,
            cookies_browser="none",
            ffmpeg_path=ffmpeg_path,
            log_fn=_sub_log,
            register_proc=lambda p: self._register_proc(job_id, p),
            unregister_proc=lambda p: self._unregister_proc(job_id, p),
            is_cancelled=lambda: self.is_cancelled(job_id),
            whisper_model=whisper_model,
            ai_provider=ai_provider,
            ai_api_key=ai_api_key,
            ai_model=str(ai_model) if ai_model else None,
            progress_cb=_on_progress,
        )

        if self.is_cancelled(job_id):
            raise InterruptedError("Cancelled")

        if not sub_res.subtitle_files:
            err_detail = "; ".join(sub_res.warnings) if sub_res.warnings else "No subtitle files were generated."
            raise RuntimeError(err_detail)

        def _finish_subs(job: JobState) -> None:
            it = job.items[item_idx]
            it.subtitle_files = list(sub_res.subtitle_files)
            it.subtitle_info = sub_res.subtitle_info
            it.stages["subtitles"] = "done"
            it.percent = max(it.percent, 95.0)

        self._mutate(job_id, _finish_subs)

        # Verify stage
        self._set_stage(job_id, item_idx, "verify", "running")
        for sub_file in sub_res.subtitle_files:
            sf_path = Path(sub_file)
            if not sf_path.is_file() or sf_path.stat().st_size <= 0:
                raise RuntimeError(f"Generated subtitle file is missing or empty: {sf_path.name}")

        def _finish_item(job: JobState) -> None:
            it = job.items[item_idx]
            it.stages["verify"] = "done"
            it.current_stage = "verify"
            it.status = "completed"
            it.percent = 100.0
            it.speed = ""
            it.eta = ""
            self._append_log_unlocked(
                job,
                "info",
                f"[{it.title}] Completed AI subtitles: {it.subtitle_info or 'done'}",
            )

        self._mutate(job_id, _finish_item)

    def _process_item(self, job_id: str, item_idx: int) -> None:
        job_snap = self.get_job(job_id)
        if not job_snap:
            return
        item_snap = job_snap.items[item_idx]
        output_dir = Path(job_snap.output_dir)
        options = job_snap.options
        quality = str(options.get("quality", "1080p"))
        subtitle_lang = str(options.get("subtitle_lang", "my"))
        subtitle_mode = str(options.get("subtitle_mode", "auto_with_ai_fallback"))
        embed_subtitles = bool(options.get("embed_subtitles", True))
        cookies_browser = str(options.get("cookies_browser", "none"))
        use_archive = bool(options.get("use_archive", True))
        whisper_model = str(options.get("whisper_model", "base"))
        ai_provider = str(options.get("ai_provider", "auto"))
        ai_model = options.get("ai_model")
        ai_api_key = self._get_job_api_key(job_id)
        ffmpeg_path = detect_ffmpeg()

        # ---------------- STAGE 1: INSPECT ----------------
        def _begin_inspect(job: JobState) -> None:
            it = job.items[item_idx]
            it.status = "running"
            it.current_stage = "inspect"
            it.stages["inspect"] = "running"
            self._append_log_unlocked(job, "info", f"[{it.title}] Inspecting item...")

        self._mutate(job_id, _begin_inspect)

        if self.is_cancelled(job_id):
            raise InterruptedError("Cancelled")

        output_dir.mkdir(parents=True, exist_ok=True)

        if use_archive:
            archived_ids = load_archive_ids(str(output_dir))
            if item_snap.id in archived_ids:
                def _mark_skipped(job: JobState) -> None:
                    it = job.items[item_idx]
                    it.stages["inspect"] = "done"
                    it.stages["download"] = "skipped"
                    it.stages["merge"] = "skipped"
                    it.stages["subtitles"] = "skipped"
                    it.stages["verify"] = "skipped"
                    it.status = "skipped"
                    it.percent = 100.0
                    it.speed = ""
                    it.eta = ""
                    self._append_log_unlocked(
                        job,
                        "info",
                        f"[{it.title}] Skipped (already recorded in archive.txt).",
                    )

                self._mutate(job_id, _mark_skipped)
                return

        self._set_stage(job_id, item_idx, "inspect", "done")

        # ---------------- STAGE 2 & 3: DOWNLOAD & MERGE ----------------
        self._set_stage(job_id, item_idx, "download", "running")
        self.add_log(job_id, "info", f"[{item_snap.title}] Downloading ({quality})...")

        cmd = build_yt_dlp_download_command(
            item_url=item_snap.url,
            output_dir=output_dir,
            quality=quality,
            cookies_browser=cookies_browser,
            use_archive=use_archive,
            ffmpeg_path=ffmpeg_path,
        )

        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
        )
        self._register_proc(job_id, proc)

        reported_filepath: Optional[str] = None
        archive_skipped = False
        merge_triggered = False
        last_error_line = ""
        last_progress_emit = 0.0

        try:
            assert proc.stdout is not None
            for raw_line in proc.stdout:
                if self.is_cancelled(job_id):
                    _terminate_process_tree(proc)
                    raise InterruptedError("Cancelled")

                line = raw_line.strip()
                if not line:
                    continue

                if line.startswith("TVFILE|"):
                    reported_filepath = line.split("|", 1)[1].strip()
                    continue

                if line.startswith("TVPROG|"):
                    parts = line.split("|")
                    if len(parts) >= 4:
                        pct = _parse_percent(parts[1])
                        speed = _clean_metric(parts[2])
                        eta = _clean_metric(parts[3])
                        now_ts = datetime.now(timezone.utc).timestamp()
                        if pct is not None and (now_ts - last_progress_emit >= 0.25 or pct >= 100.0):
                            last_progress_emit = now_ts
                            scaled = round(pct * 0.85, 1)

                            def _prog(job: JobState, p: float = scaled, sp: str = speed, et: str = eta) -> None:
                                it = job.items[item_idx]
                                it.percent = max(it.percent, p)
                                it.speed = sp
                                it.eta = et

                            self._mutate(job_id, _prog)
                    continue

                std_match = STD_DL_RE.search(line)
                if std_match:
                    pct = _parse_percent(std_match.group(1) + "%")
                    speed = _clean_metric(std_match.group(2))
                    eta = _clean_metric(std_match.group(3))
                    now_ts = datetime.now(timezone.utc).timestamp()
                    if pct is not None and (now_ts - last_progress_emit >= 0.25 or pct >= 100.0):
                        last_progress_emit = now_ts
                        scaled = round(pct * 0.85, 1)

                        def _prog2(job: JobState, p: float = scaled, sp: str = speed, et: str = eta) -> None:
                            it = job.items[item_idx]
                            it.percent = max(it.percent, p)
                            it.speed = sp
                            it.eta = et

                        self._mutate(job_id, _prog2)
                    continue

                if "has already been recorded in the archive" in line:
                    archive_skipped = True
                    continue

                if line.startswith(("[Merger]", "[ExtractAudio]", "[Fixup")):
                    if not merge_triggered:
                        merge_triggered = True

                        def _start_merge(job: JobState) -> None:
                            it = job.items[item_idx]
                            it.stages["download"] = "done"
                            it.current_stage = "merge"
                            it.stages["merge"] = "running"
                            it.percent = max(it.percent, 88.0)
                            it.speed = ""
                            it.eta = ""
                            self._append_log_unlocked(job, "info", f"[{it.title}] Merging media streams...")

                        self._mutate(job_id, _start_merge)
                    continue

                if line.startswith("ERROR:"):
                    last_error_line = line

            returncode = proc.wait()
        finally:
            self._unregister_proc(job_id, proc)

        if self.is_cancelled(job_id):
            raise InterruptedError("Cancelled")

        if archive_skipped:
            def _mark_arch_skip(job: JobState) -> None:
                it = job.items[item_idx]
                it.stages["download"] = "skipped"
                it.stages["merge"] = "skipped"
                it.stages["subtitles"] = "skipped"
                it.stages["verify"] = "skipped"
                it.status = "skipped"
                it.percent = 100.0
                it.speed = ""
                it.eta = ""
                self._append_log_unlocked(job, "info", f"[{it.title}] Skipped (already in archive).")

            self._mutate(job_id, _mark_arch_skip)
            return

        if returncode != 0:
            raise RuntimeError(last_error_line or f"yt-dlp exited with code {returncode}")

        downloaded_path = self._locate_downloaded_file(output_dir, item_snap.id, reported_filepath)
        if not downloaded_path or not downloaded_path.is_file():
            raise RuntimeError("Download finished but output media file could not be located.")

        def _finish_dl_merge(job: JobState) -> None:
            it = job.items[item_idx]
            it.stages["download"] = "done"
            it.stages["merge"] = "done" if merge_triggered else "skipped"
            it.output_file = str(downloaded_path.resolve())
            it.percent = max(it.percent, 90.0)
            it.speed = ""
            it.eta = ""

        self._mutate(job_id, _finish_dl_merge)

        # ---------------- STAGE 4: SUBTITLES ----------------
        if subtitle_lang == "none" or quality == "audio":
            self._set_stage(job_id, item_idx, "subtitles", "skipped")
        else:
            self._set_stage(job_id, item_idx, "subtitles", "running")

            def _sub_log(level: str, message: str) -> None:
                lvl: LogLevel = "warn" if level == "warn" else ("error" if level == "error" else "info")
                self.add_log(job_id, lvl, f"[{item_snap.title}] {message}")

            sub_res = process_subtitles(
                video_url=item_snap.url,
                video_path=downloaded_path,
                subtitle_lang=subtitle_lang,
                subtitle_mode=subtitle_mode,
                embed_subtitles=embed_subtitles,
                cookies_browser=cookies_browser,
                ffmpeg_path=ffmpeg_path,
                log_fn=_sub_log,
                register_proc=lambda p: self._register_proc(job_id, p),
                unregister_proc=lambda p: self._unregister_proc(job_id, p),
                is_cancelled=lambda: self.is_cancelled(job_id),
                whisper_model=whisper_model,
                ai_provider=ai_provider,
                ai_api_key=ai_api_key,
                ai_model=str(ai_model) if ai_model else None,
            )

            def _finish_subs(job: JobState) -> None:
                it = job.items[item_idx]
                it.subtitle_files = list(sub_res.subtitle_files)
                it.subtitle_info = sub_res.subtitle_info
                it.stages["subtitles"] = "done" if sub_res.subtitle_files else "skipped"
                it.percent = max(it.percent, 96.0)

            self._mutate(job_id, _finish_subs)

        if self.is_cancelled(job_id):
            raise InterruptedError("Cancelled")

        # ---------------- STAGE 5: VERIFY ----------------
        self._set_stage(job_id, item_idx, "verify", "running")
        if not downloaded_path.is_file() or downloaded_path.stat().st_size <= 0:
            raise RuntimeError(f"Verification failed: {downloaded_path.name} is missing or empty.")

        def _finish_item(job: JobState) -> None:
            it = job.items[item_idx]
            it.stages["verify"] = "done"
            it.current_stage = "verify"
            it.status = "completed"
            it.percent = 100.0
            it.speed = ""
            it.eta = ""
            self._append_log_unlocked(
                job,
                "info",
                f"[{it.title}] Verified and completed: {downloaded_path.name}",
            )

        self._mutate(job_id, _finish_item)


job_manager = JobManager()

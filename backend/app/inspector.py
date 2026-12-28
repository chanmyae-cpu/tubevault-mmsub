"""YouTube URL normalization, channel/playlist/video inspection, and archive checking."""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlparse, urlunparse

from .config import get_default_output_dir, get_yt_dlp_cmd
from .models import AvailabilityType, InspectItem, InspectResponse, SourceType

YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
}

CHANNEL_TABS = {
    "videos",
    "shorts",
    "streams",
    "live",
    "playlists",
    "releases",
    "podcasts",
    "courses",
    "featured",
    "community",
    "posts",
    "about",
    "store",
    "channels",
    "search",
}

HANDLE_RE = re.compile(r"^@[A-Za-z0-9._-]+(?:/.*)?$")


class InspectError(Exception):
    """Raised when URL validation or yt-dlp inspection fails."""

    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


def normalize_youtube_url(raw_url: str) -> tuple[str, bool]:
    """Normalize a YouTube URL or bare @Handle and detect if it targets a channel.

    Returns (normalized_url, is_channel_url).
    """
    cleaned = raw_url.strip()
    if not cleaned:
        raise InspectError("URL must not be empty.", status_code=400)

    # Support bare @Handle (e.g. "@MrBeast" or "@Handle/videos")
    if HANDLE_RE.match(cleaned):
        cleaned = f"https://www.youtube.com/{cleaned}"
    elif not re.match(r"^https?://", cleaned, flags=re.IGNORECASE):
        if cleaned.lower().startswith(
            ("youtube.com/", "www.youtube.com/", "m.youtube.com/", "youtu.be/")
        ):
            cleaned = f"https://{cleaned}"
        else:
            raise InspectError(
                "Please enter a valid YouTube URL or channel @Handle.",
                status_code=400,
            )

    parsed = urlparse(cleaned)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
        raise InspectError("Invalid URL format.", status_code=400)

    host = parsed.netloc.lower().split(":")[0]
    path = parsed.path or ""
    segments = [seg for seg in path.split("/") if seg]
    is_channel = False

    if host in YOUTUBE_HOSTS and host != "youtu.be":
        # Patterns:
        #   /@Handle[/tab]
        #   /channel/UC...[/tab]
        #   /c/CustomName[/tab]
        #   /user/UserName[/tab]
        if segments and segments[0].startswith("@"):
            is_channel = True
            if len(segments) == 1:
                segments.append("videos")
            elif len(segments) == 2 and segments[1].lower() == "featured":
                segments[1] = "videos"
        elif len(segments) >= 2 and segments[0].lower() in ("channel", "c", "user"):
            is_channel = True
            if len(segments) == 2:
                segments.append("videos")
            elif len(segments) == 3 and segments[2].lower() == "featured":
                segments[2] = "videos"

        if is_channel:
            new_path = "/" + "/".join(segments)
            parsed = parsed._replace(path=new_path)

    return urlunparse(parsed), is_channel


def load_archive_ids(output_dir: Optional[str] = None) -> set[str]:
    """Read yt-dlp archive.txt from output_dir and return the set of downloaded video IDs."""
    base = Path(output_dir).expanduser() if output_dir else get_default_output_dir()
    archive_file = base / "archive.txt"
    if not archive_file.is_file():
        return set()

    ids: set[str] = set()
    try:
        with archive_file.open("r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                parts = line.strip().split()
                if len(parts) >= 2:
                    ids.add(parts[1])
                elif len(parts) == 1:
                    ids.add(parts[0])
    except OSError:
        return set()
    return ids


def format_duration(seconds: Optional[int]) -> str:
    """Format duration in seconds to MM:SS or H:MM:SS."""
    if seconds is None or seconds < 0:
        return ""
    total = int(seconds)
    hours, rem = divmod(total, 3600)
    minutes, secs = divmod(rem, 60)
    if hours > 0:
        return f"{hours}:{minutes:02d}:{secs:02d}"
    return f"{minutes}:{secs:02d}"


def _normalize_availability(entry: dict[str, Any]) -> AvailabilityType:
    raw = str(entry.get("availability") or "").lower().strip()
    if raw in ("subscriber_only", "premium_only", "needs_auth"):
        return "members_only"
    if raw in ("public", "unlisted"):
        return "public"
    return "unknown"


def _pick_thumbnail(entry: dict[str, Any], video_id: str) -> str:
    thumb = entry.get("thumbnail")
    if isinstance(thumb, str) and thumb.strip():
        return thumb.strip()
    thumbs = entry.get("thumbnails")
    if isinstance(thumbs, list) and thumbs:
        for item in reversed(thumbs):
            if isinstance(item, dict) and item.get("url"):
                return str(item["url"])
    if video_id:
        return f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"
    return ""


def _flatten_entries(data: dict[str, Any]) -> list[dict[str, Any]]:
    """Extract actual video entries, flattening nested channel tabs if present."""
    if "entries" not in data or data.get("entries") is None:
        return [data]

    raw_entries = [e for e in (data.get("entries") or []) if isinstance(e, dict)]
    if not raw_entries:
        return []

    # Check if yt-dlp returned channel tabs (nested playlists like Videos / Shorts / Live)
    nested_playlists = [
        e for e in raw_entries if isinstance(e.get("entries"), list) or e.get("_type") == "playlist"
    ]
    if nested_playlists and len(nested_playlists) == len(raw_entries):
        # Prefer the "Videos" tab if it has entries; otherwise flatten all tabs
        ordered = sorted(
            nested_playlists,
            key=lambda tab: 0
            if "video" in str(tab.get("title") or "").lower()
            or str(tab.get("webpage_url") or tab.get("url") or "").rstrip("/").endswith("/videos")
            else 1,
        )
        videos: list[dict[str, Any]] = []
        seen_ids: set[str] = set()
        for tab in ordered:
            for child in tab.get("entries") or []:
                if not isinstance(child, dict):
                    continue
                vid = str(child.get("id") or "").strip()
                if vid and vid not in seen_ids:
                    seen_ids.add(vid)
                    videos.append(child)
        if videos:
            return videos

    # Normal flat playlist/channel list
    results: list[dict[str, Any]] = []
    seen: set[str] = set()
    for entry in raw_entries:
        if isinstance(entry.get("entries"), list):
            for child in entry["entries"]:
                if isinstance(child, dict):
                    vid = str(child.get("id") or "").strip()
                    if vid and vid not in seen:
                        seen.add(vid)
                        results.append(child)
        else:
            vid = str(entry.get("id") or "").strip()
            if vid and vid not in seen:
                seen.add(vid)
                results.append(entry)
    return results


def _entry_to_inspect_item(entry: dict[str, Any], archived_ids: set[str]) -> Optional[InspectItem]:
    video_id = str(entry.get("id") or "").strip()
    if not video_id:
        return None

    title = str(entry.get("title") or f"Video {video_id}").strip()
    # Skip unrecoverable YouTube deleted/private placeholders if title says so and no duration
    raw_url = str(entry.get("webpage_url") or entry.get("url") or "").strip()
    if not raw_url or not raw_url.startswith(("http://", "https://")):
        item_url = f"https://www.youtube.com/watch?v={video_id}"
    else:
        item_url = raw_url

    raw_dur = entry.get("duration")
    duration: Optional[int] = None
    if isinstance(raw_dur, (int, float)) and raw_dur >= 0:
        duration = int(round(raw_dur))

    dur_str = str(entry.get("duration_string") or "").strip() or format_duration(duration)
    upload_date = entry.get("upload_date")
    upload_date_str = str(upload_date).strip() if upload_date else None

    return InspectItem(
        id=video_id,
        title=title,
        url=item_url,
        duration=duration,
        duration_string=dur_str,
        thumbnail=_pick_thumbnail(entry, video_id),
        upload_date=upload_date_str,
        availability=_normalize_availability(entry),
        already_downloaded=video_id in archived_ids,
    )


def parse_yt_dlp_inspect_json(
    data: dict[str, Any],
    normalized_url: str,
    is_channel_url: bool,
    archived_ids: set[str],
) -> InspectResponse:
    """Convert raw yt-dlp --dump-single-json payload into InspectResponse."""
    entries = _flatten_entries(data)
    items: list[InspectItem] = []
    for entry in entries:
        item = _entry_to_inspect_item(entry, archived_ids)
        if item is not None:
            items.append(item)

    raw_type = str(data.get("_type") or "").lower()
    extractor_key = str(data.get("extractor_key") or "").lower()

    source_type: SourceType
    if is_channel_url or (extractor_key == "youtubetab" and "playlist" not in normalized_url.lower()):
        source_type = "channel"
    elif raw_type == "playlist" or "entries" in data:
        source_type = "playlist"
    else:
        source_type = "video"

    channel_name = str(
        data.get("channel")
        or data.get("uploader")
        or data.get("playlist_uploader")
        or (entries[0].get("channel") if entries else "")
        or (entries[0].get("uploader") if entries else "")
        or ""
    ).strip()

    title = str(
        data.get("title")
        or data.get("playlist_title")
        or channel_name
        or (items[0].title if items else "Untitled")
    ).strip()

    if not channel_name:
        channel_name = title

    canonical_url = str(data.get("webpage_url") or normalized_url).strip()

    return InspectResponse(
        source_type=source_type,
        title=title,
        channel=channel_name,
        url=canonical_url,
        total_count=len(items),
        items=items,
    )


def _extract_error_from_stderr(stderr: str, returncode: int) -> str:
    """Extract the most informative error line from yt-dlp stderr, adding a cookies hint when relevant."""
    lines = [ln.strip() for ln in (stderr or "").splitlines() if ln.strip()]
    error_lines = [ln for ln in lines if ln.upper().startswith("ERROR:")]
    if error_lines:
        msg = error_lines[-1]
    elif lines:
        msg = lines[-1]
    else:
        msg = f"yt-dlp exited with code {returncode}"

    lower_all = (stderr or "").lower()
    if any(
        token in lower_all
        for token in (
            "sign in to confirm",
            "not a bot",
            "use --cookies",
            "cookies-from-browser",
            "members-only",
            "members only",
            "join this channel",
            "private video",
            "login required",
        )
    ):
        msg = (
            f"{msg} — Tip: Choose Chrome, Edge, Firefox, or Brave in the Cookies dropdown "
            f"to authenticate with your browser session."
        )
    return msg


def inspect_url(
    url: str,
    cookies_browser: str = "none",
    output_dir: Optional[str] = None,
) -> InspectResponse:
    """Run yt-dlp --flat-playlist --dump-single-json and return structured metadata."""
    normalized_url, is_channel_url = normalize_youtube_url(url)
    archived_ids = load_archive_ids(output_dir)

    cmd = [
        *get_yt_dlp_cmd(),
        "--flat-playlist",
        "--dump-single-json",
        "--no-warnings",
        "--ignore-errors",
    ]
    if cookies_browser and cookies_browser != "none":
        cmd.extend(["--cookies-from-browser", cookies_browser])
    cmd.append(normalized_url)

    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=90,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise InspectError("Inspection timed out while contacting YouTube.", status_code=504) from exc
    except OSError as exc:
        raise InspectError(f"Failed to execute yt-dlp: {exc}", status_code=500) from exc

    stdout = (proc.stdout or "").strip()
    stderr = (proc.stderr or "").strip()

    if not stdout or stdout == "null":
        err_msg = _extract_error_from_stderr(stderr, proc.returncode)
        raise InspectError(f"Could not inspect URL: {err_msg}", status_code=400)

    # yt-dlp with --ignore-errors occasionally prints warnings before JSON; locate JSON object
    json_payload = stdout
    if not json_payload.startswith("{"):
        idx = json_payload.find("{")
        if idx != -1:
            json_payload = json_payload[idx:]

    try:
        data = json.loads(json_payload)
    except json.JSONDecodeError as exc:
        if stderr:
            err_msg = _extract_error_from_stderr(stderr, proc.returncode)
            raise InspectError(f"Could not inspect URL: {err_msg}", status_code=400) from exc
        raise InspectError(
            f"Failed to parse yt-dlp metadata JSON: {exc}",
            status_code=502,
        ) from exc

    if not isinstance(data, dict):
        err_msg = _extract_error_from_stderr(stderr, proc.returncode)
        raise InspectError(f"Could not inspect URL: {err_msg}", status_code=400)

    return parse_yt_dlp_inspect_json(
        data=data,
        normalized_url=normalized_url,
        is_channel_url=is_channel_url,
        archived_ids=archived_ids,
    )

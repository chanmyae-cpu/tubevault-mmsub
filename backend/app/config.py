"""Configuration, tool auto-detection (ffmpeg / yt-dlp), and safe path validation."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import threading
from pathlib import Path
from typing import Optional

PROJECT_ROOT = Path(__file__).resolve().parents[2]
FRONTEND_DIST_DIR = PROJECT_ROOT / "frontend" / "dist"


def get_default_output_dir() -> Path:
    """Return the default TubeVault downloads directory."""
    env_dir = os.environ.get("TUBEVAULT_OUTPUT_DIR", "").strip()
    if env_dir:
        return Path(env_dir).expanduser()
    return Path.home() / "Videos" / "TubeVault"


DEFAULT_OUTPUT_DIR = get_default_output_dir()

_allowed_dirs_lock = threading.RLock()
_registered_output_dirs: set[Path] = set()


def _normalize_for_compare(path: Path) -> Path:
    """Normalize a resolved path for case-consistent containment checks (especially on Windows)."""
    return Path(os.path.normcase(str(path.resolve())))


def register_allowed_dir(directory: str | Path) -> Path:
    """Register an output directory as allowed for file downloads.

    Ignores root filesystem paths (e.g. 'C:\\' or '/') for safety.
    """
    resolved = Path(directory).expanduser().resolve()
    # Guard against registering filesystem root (e.g., C:\ or /)
    if len(resolved.parts) <= 1:
        return resolved
    with _allowed_dirs_lock:
        _registered_output_dirs.add(resolved)
    return resolved


def get_videos_root() -> Path:
    """Return the user's Videos directory (e.g. C:\\Users\\<user>\\Videos)."""
    return (Path.home() / "Videos").resolve()


def get_allowed_dirs() -> list[Path]:
    """Return all resolved directories permitted for file downloads and local streaming."""
    dirs: list[Path] = [
        get_default_output_dir().resolve(),
        get_videos_root(),
    ]
    extra_env = os.environ.get("TUBEVAULT_ALLOWED_DIRS", "").strip()
    if extra_env:
        for entry in extra_env.split(os.pathsep):
            entry = entry.strip()
            if entry:
                p = Path(entry).expanduser().resolve()
                if len(p.parts) > 1:
                    dirs.append(p)
    with _allowed_dirs_lock:
        dirs.extend(sorted(_registered_output_dirs))

    # Deduplicate preserving order
    seen: set[Path] = set()
    unique: list[Path] = []
    for d in dirs:
        norm = _normalize_for_compare(d)
        if norm not in seen:
            seen.add(norm)
            unique.append(d)
    return unique


def is_path_allowed(target_path: str | Path) -> bool:
    """Return True strictly if target_path resolves inside one of the allowed directories."""
    if not target_path:
        return False
    try:
        raw = str(target_path).strip()
        if "\x00" in raw:
            return False
        resolved_target = Path(raw).expanduser().resolve()
        norm_target = _normalize_for_compare(resolved_target)
    except (OSError, ValueError):
        return False

    for allowed_root in get_allowed_dirs():
        try:
            norm_root = _normalize_for_compare(allowed_root)
            if norm_target.is_relative_to(norm_root):
                return True
        except (OSError, ValueError):
            continue
    return False


def detect_ffmpeg() -> Optional[str]:
    """Auto-detect ffmpeg executable path.

    Priority:
    1. FFMPEG_LOCATION environment variable (file or directory containing ffmpeg)
    2. shutil.which("ffmpeg")
    3. Windows WinGet Gyan.FFmpeg package installation path
    """
    # 1. Optional FFMPEG_LOCATION env var
    env_loc = os.environ.get("FFMPEG_LOCATION", "").strip()
    if env_loc:
        candidate = Path(env_loc).expanduser()
        if candidate.is_file():
            return str(candidate.resolve())
        if candidate.is_dir():
            for exe_name in ("ffmpeg.exe", "ffmpeg"):
                exe = candidate / exe_name
                if exe.is_file():
                    return str(exe.resolve())

    # 2. PATH lookup
    which_ffmpeg = shutil.which("ffmpeg")
    if which_ffmpeg:
        return str(Path(which_ffmpeg).resolve())

    # 3. Windows WinGet Gyan.FFmpeg package lookup
    local_app_data = os.environ.get("LOCALAPPDATA")
    if local_app_data:
        winget_packages = Path(local_app_data) / "Microsoft" / "WinGet" / "Packages"
        if winget_packages.is_dir():
            matches = sorted(
                winget_packages.glob("Gyan.FFmpeg*/**/ffmpeg.exe"),
                reverse=True,
            )
            for match in matches:
                if match.is_file():
                    return str(match.resolve())

    return None


def get_yt_dlp_cmd() -> list[str]:
    """Return the command prefix used to invoke yt-dlp."""
    exe = shutil.which("yt-dlp")
    if exe:
        return [exe]
    return [sys.executable, "-m", "yt_dlp"]


def get_yt_dlp_version() -> str:
    """Return the installed yt-dlp version string."""
    try:
        import yt_dlp.version  # type: ignore

        ver = getattr(yt_dlp.version, "__version__", None)
        if ver:
            return str(ver)
    except Exception:
        pass

    try:
        proc = subprocess.run(
            [*get_yt_dlp_cmd(), "--version"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            return proc.stdout.strip().splitlines()[0]
    except Exception:
        pass

    return "unknown"

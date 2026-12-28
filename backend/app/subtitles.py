"""Myanmar (MMSub) & English subtitle pipeline: Local AI Whisper, AI translation (Gemini/OpenAI/Free), SRT/VTT conversion, and FFmpeg muxing."""

from __future__ import annotations

import ctypes
import html
import importlib.util
import os
import re
import subprocess
import tempfile
import threading
import time
import wave
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Optional

import httpx

from .config import detect_ffmpeg, get_yt_dlp_cmd

TRANSLATE_ENDPOINT = "https://translate.googleapis.com/translate_a/single"
TRANSLATE_CLIENTS5_ENDPOINT = "https://clients5.google.com/translate_a/t"
GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
OPENAI_API_ENDPOINT = "https://api.openai.com/v1/chat/completions"

DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"
DEFAULT_OPENAI_MODEL = "gpt-4o-mini"
AI_TRANSLATE_PROVIDERS: tuple[str, ...] = ("gemini", "openai", "google_free")

SRT_TIME_RE = re.compile(
    r"(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})"
)
INLINE_TAG_RE = re.compile(r"<[^>]+>")
MULTI_SPACE_RE = re.compile(r"[ \t]+")
NUMBERED_LINE_RE = re.compile(r"^\s*(?:\[(\d+)\]|(\d+)[\.\):\-])\s*(.*)$")

_whisper_lock = threading.RLock()
_whisper_capability_cache: Optional[tuple[bool, str, str]] = None
_whisper_models: dict[tuple[str, str, str], Any] = {}


@dataclass
class SrtCue:
    index: int
    start_ms: int
    end_ms: int
    text: str


@dataclass
class SubtitleResult:
    subtitle_files: list[str] = field(default_factory=list)
    subtitle_info: Optional[str] = None
    warnings: list[str] = field(default_factory=list)
    embedded: bool = False


def _redact_secret(message: str, secret: Optional[str]) -> str:
    """Remove any accidental occurrence of an API key from error/log messages."""
    if not secret:
        return message
    cleaned = secret.strip()
    if not cleaned:
        return message
    return message.replace(cleaned, "[REDACTED]")


def has_gemini_key() -> bool:
    return bool(os.environ.get("GEMINI_API_KEY", "").strip())


def has_openai_key() -> bool:
    return bool(os.environ.get("OPENAI_API_KEY", "").strip())


def provider_display_name(provider: str) -> str:
    """Human-readable label for a translation provider."""
    if provider == "gemini":
        return "Gemini AI"
    if provider == "openai":
        return "OpenAI"
    return "AI Translate"


def _can_use_cuda_safely() -> bool:
    """Verify CUDA and required cuBLAS/cuDNN DLLs are usable before enabling GPU mode."""
    try:
        import ctranslate2  # type: ignore

        if ctranslate2.get_cuda_device_count() <= 0:
            return False
    except Exception:
        return False

    if os.name == "nt":
        # On Windows, ctranslate2 may report a CUDA GPU even when cuBLAS/cuDNN DLLs are absent,
        # which causes hard runtime crashes during inference. Probe DLLs safely first.
        cublas_loaded = False
        for dll_name in ("cublas64_12.dll", "cublas64_11.dll"):
            try:
                ctypes.WinDLL(dll_name)
                cublas_loaded = True
                break
            except OSError:
                continue
        if not cublas_loaded:
            return False

        cudnn_loaded = False
        for dll_name in ("cudnn_ops64_9.dll", "cudnn_ops_infer64_8.dll", "cudnn64_9.dll", "cudnn64_8.dll"):
            try:
                ctypes.WinDLL(dll_name)
                cudnn_loaded = True
                break
            except OSError:
                continue
        if not cudnn_loaded:
            return False

    return True


def detect_whisper_capability(force_refresh: bool = False) -> tuple[bool, str, str]:
    """Safely auto-detect faster-whisper availability and hardware device.

    Returns (available, device, compute_type):
    - (False, "unavailable", "none") if faster_whisper is not importable
    - (True, "cpu", "int8") by default for rock-solid Windows compatibility
    - (True, "cuda", "float16") only if CUDA & cuBLAS/cuDNN initialize cleanly
    """
    global _whisper_capability_cache
    with _whisper_lock:
        if _whisper_capability_cache is not None and not force_refresh:
            return _whisper_capability_cache

        if importlib.util.find_spec("faster_whisper") is None:
            _whisper_capability_cache = (False, "unavailable", "none")
            return _whisper_capability_cache

        try:
            import faster_whisper  # noqa: F401
        except Exception:
            _whisper_capability_cache = (False, "unavailable", "none")
            return _whisper_capability_cache

        forced_device = os.environ.get("TUBEVAULT_WHISPER_DEVICE", "").strip().lower()
        if forced_device == "cpu":
            _whisper_capability_cache = (True, "cpu", "int8")
            return _whisper_capability_cache

        if forced_device == "cuda" or _can_use_cuda_safely():
            _whisper_capability_cache = (True, "cuda", "float16")
            return _whisper_capability_cache

        _whisper_capability_cache = (True, "cpu", "int8")
        return _whisper_capability_cache


def get_whisper_status() -> tuple[bool, str]:
    """Return (whisper_available, whisper_device) for health checks."""
    available, device, _ = detect_whisper_capability()
    return available, device


def reset_whisper_cache() -> None:
    """Clear cached Whisper capability and model instances (useful in tests)."""
    global _whisper_capability_cache
    with _whisper_lock:
        _whisper_capability_cache = None
        _whisper_models.clear()


def _create_whisper_model(model_size: str, device: str, compute_type: str) -> Any:
    """Instantiate or retrieve a cached faster-whisper WhisperModel."""
    key = (model_size, device, compute_type)
    with _whisper_lock:
        cached = _whisper_models.get(key)
        if cached is not None:
            return cached

    from faster_whisper import WhisperModel  # type: ignore

    model = WhisperModel(model_size, device=device, compute_type=compute_type)
    with _whisper_lock:
        _whisper_models[key] = model
    return model


def _extract_audio_wav(
    media_path: Path,
    ffmpeg_path: str,
    register_proc: Optional[Callable[[subprocess.Popen[str]], None]] = None,
    unregister_proc: Optional[Callable[[subprocess.Popen[str]], None]] = None,
) -> Optional[Path]:
    """Extract 16kHz mono PCM WAV audio via ffmpeg for clean Whisper transcription."""
    fd, tmp_name = tempfile.mkstemp(prefix="tubevault_whisper_", suffix=".wav")
    os.close(fd)
    wav_path = Path(tmp_name)

    cmd = [
        ffmpeg_path,
        "-y",
        "-i",
        str(media_path),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-acodec",
        "pcm_s16le",
        str(wav_path),
    ]
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if register_proc:
        register_proc(proc)
    try:
        proc.communicate(timeout=300)
        if proc.returncode == 0 and wav_path.is_file() and wav_path.stat().st_size > 44:
            return wav_path
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass
    finally:
        if unregister_proc:
            unregister_proc(proc)

    try:
        if wav_path.exists():
            wav_path.unlink()
    except OSError:
        pass
    return None


def _load_wav_as_float32(wav_path: Path) -> Any:
    """Load a PCM S16LE WAV file into a 1D float32 numpy array normalized to [-1.0, 1.0].

    Passing a 16kHz mono float32 ndarray directly to faster-whisper's WhisperModel.transcribe()
    bypasses faster_whisper.audio.decode_audio() / av.open(..., metadata_errors="ignore"),
    avoiding PyAV 19+ incompatibility on Windows and Linux.
    """
    import numpy as np  # type: ignore

    with wave.open(str(wav_path), "rb") as wf:
        sample_width = wf.getsampwidth()
        channels = wf.getnchannels()
        n_frames = wf.getnframes()
        raw_frames = wf.readframes(n_frames)

    if not raw_frames:
        return np.zeros(0, dtype=np.float32)

    if sample_width == 2:
        audio = np.frombuffer(raw_frames, dtype=np.int16).astype(np.float32) / 32768.0
    elif sample_width == 4:
        audio = np.frombuffer(raw_frames, dtype=np.int32).astype(np.float32) / 2147483648.0
    elif sample_width == 1:
        audio = (np.frombuffer(raw_frames, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    else:
        raise ValueError(f"Unsupported WAV sample width: {sample_width} bytes")

    if channels > 1:
        audio = audio.reshape(-1, channels).mean(axis=1, dtype=np.float32)

    return np.ascontiguousarray(audio, dtype=np.float32)


def transcribe_video_to_srt(
    media_path: Path | str,
    output_srt_path: Path | str,
    model_size: str = "base",
    progress_cb: Optional[Callable[[float], None]] = None,
    *,
    ffmpeg_path: Optional[str] = None,
    language: Optional[str] = None,
    register_proc: Optional[Callable[[subprocess.Popen[str]], None]] = None,
    unregister_proc: Optional[Callable[[subprocess.Popen[str]], None]] = None,
    is_cancelled: Optional[Callable[[], bool]] = None,
) -> int:
    """Transcribe speech from a local media file to a UTF-8 SRT file using faster-whisper.

    Automatically falls back from CUDA to CPU/int8 if any runtime or DLL error occurs.
    Returns the number of subtitle cues written.
    """
    global _whisper_capability_cache

    src_path = Path(media_path)
    out_path = Path(output_srt_path)
    if not src_path.is_file():
        raise FileNotFoundError(f"Media file not found: {src_path}")

    available, device, compute_type = detect_whisper_capability()
    if not available:
        raise RuntimeError(
            "faster-whisper is not installed. Run `pip install faster-whisper` to enable Local AI Whisper."
        )

    temp_wav: Optional[Path] = None
    audio_input: Any = str(src_path)

    effective_ffmpeg = ffmpeg_path if ffmpeg_path is not None else detect_ffmpeg()
    if src_path.suffix.lower() == ".wav":
        try:
            audio_input = _load_wav_as_float32(src_path)
        except Exception:
            audio_input = str(src_path)
    elif effective_ffmpeg:
        temp_wav = _extract_audio_wav(
            media_path=src_path,
            ffmpeg_path=effective_ffmpeg,
            register_proc=register_proc,
            unregister_proc=unregister_proc,
        )
        if temp_wav is not None:
            audio_input = _load_wav_as_float32(temp_wav)

    def _run_with_device(dev: str, ctype: str) -> list[SrtCue]:
        model = _create_whisper_model(model_size=model_size, device=dev, compute_type=ctype)
        transcribe_kwargs: dict[str, Any] = {
            "beam_size": 5,
            "vad_filter": True,
        }
        if language:
            transcribe_kwargs["language"] = language

        try:
            segments_iter, info = model.transcribe(audio_input, **transcribe_kwargs)
        except Exception:
            # Retry without VAD filter if onnxruntime/silero VAD fails on this host
            transcribe_kwargs["vad_filter"] = False
            segments_iter, info = model.transcribe(audio_input, **transcribe_kwargs)

        duration = float(getattr(info, "duration", 0.0) or 0.0)
        cues_out: list[SrtCue] = []
        for seg in segments_iter:
            if is_cancelled and is_cancelled():
                raise InterruptedError("Whisper transcription cancelled.")
            text = _clean_caption_line(str(getattr(seg, "text", "") or ""))
            if not text:
                continue
            start_s = float(getattr(seg, "start", 0.0) or 0.0)
            end_s = float(getattr(seg, "end", start_s + 0.5) or (start_s + 0.5))
            start_ms = max(0, int(round(start_s * 1000)))
            end_ms = max(start_ms + 100, int(round(end_s * 1000)))
            cues_out.append(
                SrtCue(
                    index=len(cues_out) + 1,
                    start_ms=start_ms,
                    end_ms=end_ms,
                    text=text,
                )
            )
            if progress_cb and duration > 0:
                pct = max(0.0, min(100.0, (end_s / duration) * 100.0))
                progress_cb(pct)
        return cues_out

    try:
        try:
            cues = _run_with_device(device, compute_type)
        except InterruptedError:
            raise
        except Exception:
            if device == "cuda":
                # Permanently switch capability cache to CPU/int8 so Windows never crashes on missing CUDA DLLs
                with _whisper_lock:
                    _whisper_capability_cache = (True, "cpu", "int8")
                cues = _run_with_device("cpu", "int8")
            else:
                raise
    finally:
        if temp_wav is not None and temp_wav.exists():
            try:
                temp_wav.unlink()
            except OSError:
                pass

    if not cues:
        raise ValueError(f"No speech segments detected in {src_path.name}")

    cleaned = deduplicate_cues(cues)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(format_srt(cleaned), encoding="utf-8")
    if progress_cb:
        progress_cb(100.0)
    return len(cleaned)


def srt_time_to_ms(hours: str, minutes: str, seconds: str, millis: str) -> int:
    ms = int(millis.ljust(3, "0")[:3])
    return ((int(hours) * 3600) + (int(minutes) * 60) + int(seconds)) * 1000 + ms


def ms_to_srt_time(total_ms: int) -> str:
    clamped = max(0, int(total_ms))
    hours, rem = divmod(clamped, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    seconds, millis = divmod(rem, 1_000)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d},{millis:03d}"


def srt_to_vtt(srt_content: str) -> str:
    """Convert UTF-8 SRT text to valid WebVTT for HTML5 <track> subtitles."""
    normalized = srt_content.lstrip("\ufeff").replace("\r\n", "\n").replace("\r", "\n").strip()
    if not normalized:
        return "WEBVTT\n\n"
    if normalized.startswith("WEBVTT"):
        return normalized + "\n"

    def _fix_timestamp(match: re.Match[str]) -> str:
        h1, m1, s1, ms1, h2, m2, s2, ms2 = match.groups()
        t1 = f"{int(h1):02d}:{m1}:{s1}.{ms1.ljust(3, '0')[:3]}"
        t2 = f"{int(h2):02d}:{m2}:{s2}.{ms2.ljust(3, '0')[:3]}"
        return f"{t1} --> {t2}"

    converted = SRT_TIME_RE.sub(_fix_timestamp, normalized)
    return f"WEBVTT\n\n{converted}\n"


def _clean_caption_line(line: str) -> str:
    cleaned = INLINE_TAG_RE.sub("", line)
    cleaned = html.unescape(cleaned)
    cleaned = cleaned.replace("\u200b", "").replace("\ufeff", "")
    cleaned = MULTI_SPACE_RE.sub(" ", cleaned).strip()
    return cleaned


def _norm_compare(text: str) -> str:
    return MULTI_SPACE_RE.sub(" ", text).strip().lower()


def parse_srt(content: str) -> list[SrtCue]:
    """Parse SRT subtitle text into a list of SrtCue objects."""
    if not content:
        return []

    normalized = content.lstrip("\ufeff").replace("\r\n", "\n").replace("\r", "\n")
    blocks = re.split(r"\n{2,}", normalized.strip())
    cues: list[SrtCue] = []

    for block in blocks:
        lines = [ln for ln in block.split("\n") if ln.strip() != ""]
        if not lines:
            continue

        time_line_idx: Optional[int] = None
        match: Optional[re.Match[str]] = None
        for idx, line in enumerate(lines[:3]):
            m = SRT_TIME_RE.search(line)
            if m:
                time_line_idx = idx
                match = m
                break

        if time_line_idx is None or match is None:
            continue

        start_ms = srt_time_to_ms(match.group(1), match.group(2), match.group(3), match.group(4))
        end_ms = srt_time_to_ms(match.group(5), match.group(6), match.group(7), match.group(8))
        if end_ms < start_ms:
            end_ms = start_ms

        raw_text_lines = lines[time_line_idx + 1 :]
        cleaned_lines: list[str] = []
        for raw_ln in raw_text_lines:
            cleaned = _clean_caption_line(raw_ln)
            if cleaned and (not cleaned_lines or _norm_compare(cleaned) != _norm_compare(cleaned_lines[-1])):
                cleaned_lines.append(cleaned)

        text = "\n".join(cleaned_lines).strip()
        if not text:
            continue

        cues.append(SrtCue(index=len(cues) + 1, start_ms=start_ms, end_ms=end_ms, text=text))

    return cues


def deduplicate_cues(cues: list[SrtCue]) -> list[SrtCue]:
    """Clean and deduplicate rolling YouTube auto-caption overlaps."""
    if not cues:
        return []

    deduped: list[SrtCue] = []

    for cue in cues:
        lines = [_clean_caption_line(ln) for ln in cue.text.split("\n")]
        lines = [ln for ln in lines if ln]
        if not lines:
            continue

        if not deduped:
            deduped.append(
                SrtCue(
                    index=1,
                    start_ms=cue.start_ms,
                    end_ms=max(cue.end_ms, cue.start_ms + 1),
                    text="\n".join(lines),
                )
            )
            continue

        prev = deduped[-1]
        prev_lines = [ln for ln in prev.text.split("\n") if ln]
        prev_full_norm = _norm_compare(" ".join(prev_lines))
        curr_full_norm = _norm_compare(" ".join(lines))

        # 1. Exact duplicate text -> extend previous cue's end timestamp
        if curr_full_norm == prev_full_norm:
            prev.end_ms = max(prev.end_ms, cue.end_ms)
            continue

        # 2. Ultra-short freeze frame (<= 60ms) whose text matches previous last line
        duration_ms = cue.end_ms - cue.start_ms
        if duration_ms <= 60 and prev_lines and curr_full_norm == _norm_compare(prev_lines[-1]):
            prev.end_ms = max(prev.end_ms, cue.end_ms)
            continue

        # 3. Rolling overlap: strip leading lines that repeat trailing lines of prev cue
        trimmed_lines = list(lines)
        while trimmed_lines and prev_lines:
            first_norm = _norm_compare(trimmed_lines[0])
            if first_norm == _norm_compare(prev_lines[-1]) or first_norm == prev_full_norm:
                trimmed_lines.pop(0)
            else:
                break

        if not trimmed_lines:
            prev.end_ms = max(prev.end_ms, cue.end_ms)
            continue

        new_text = "\n".join(trimmed_lines)
        new_norm = _norm_compare(" ".join(trimmed_lines))

        # 4. Single-line progressive rolling caption: curr starts with prev text
        if (
            len(trimmed_lines) == 1
            and new_norm.startswith(prev_full_norm + " ")
            and (cue.start_ms - prev.end_ms) <= 200
        ):
            suffix = trimmed_lines[0][len(" ".join(prev_lines)) :].strip()
            if (prev.end_ms - prev.start_ms) <= 150:
                prev.text = trimmed_lines[0]
                prev.end_ms = max(prev.end_ms, cue.end_ms)
                continue
            elif suffix:
                new_text = suffix
                new_norm = _norm_compare(new_text)

        if new_norm == prev_full_norm:
            prev.end_ms = max(prev.end_ms, cue.end_ms)
            continue

        start_ms = cue.start_ms
        if start_ms < prev.end_ms and prev.end_ms - start_ms <= 50:
            prev.end_ms = max(prev.start_ms + 1, start_ms)

        end_ms = max(cue.end_ms, start_ms + 1)
        deduped.append(
            SrtCue(
                index=len(deduped) + 1,
                start_ms=start_ms,
                end_ms=end_ms,
                text=new_text,
            )
        )

    for idx, cue in enumerate(deduped, start=1):
        cue.index = idx

    return deduped


def format_srt(cues: list[SrtCue]) -> str:
    """Serialize SrtCue objects into UTF-8 SRT text."""
    parts: list[str] = []
    for idx, cue in enumerate(cues, start=1):
        start_str = ms_to_srt_time(cue.start_ms)
        end_str = ms_to_srt_time(max(cue.end_ms, cue.start_ms + 1))
        parts.append(f"{idx}\n{start_str} --> {end_str}\n{cue.text.strip()}")
    return "\n\n".join(parts) + ("\n" if parts else "")


# ---------------------------------------------------------------------------
# AI Burmese Translation Engine (Gemini / OpenAI / Free Google Translate)
# ---------------------------------------------------------------------------

def resolve_ai_provider(
    ai_provider: str = "auto",
    ai_api_key: Optional[str] = None,
) -> tuple[str, Optional[str]]:
    """Determine effective translation provider and API key.

    Returns (provider_name, api_key_or_none).
    """
    req_key = (ai_api_key or "").strip() or None
    env_gemini = os.environ.get("GEMINI_API_KEY", "").strip() or None
    env_openai = os.environ.get("OPENAI_API_KEY", "").strip() or None

    mode = (ai_provider or "auto").strip().lower()
    if mode == "google_free":
        return "google_free", None
    if mode == "gemini":
        key = req_key or env_gemini
        return ("gemini", key) if key else ("google_free", None)
    if mode == "openai":
        key = req_key or env_openai
        return ("openai", key) if key else ("google_free", None)

    # mode == "auto"
    if req_key:
        if req_key.startswith("sk-"):
            return "openai", req_key
        return "gemini", req_key
    if env_gemini:
        return "gemini", env_gemini
    if env_openai:
        return "openai", env_openai
    return "google_free", None


def _build_llm_translation_prompts(lines: list[str], target_lang: str = "my") -> tuple[str, str]:
    """Build system and user prompts for strict 1-to-1 numbered subtitle translation."""
    target_name = "Myanmar (Burmese Unicode)" if target_lang == "my" else target_lang
    count = len(lines)
    system_prompt = (
        f"You are an expert subtitle translator specializing in natural, accurate {target_name} subtitles.\n"
        f"Translate EVERY numbered subtitle line below into natural, idiomatic {target_name}.\n"
        "Strict rules:\n"
        f"- Output EXACTLY {count} lines, numbered [1] through [{count}].\n"
        "- Each line MUST begin with `[i] ` matching the input line number.\n"
        "- NEVER merge, skip, add, or reorder lines.\n"
        "- Preserve technical terms, tool names, and commands naturally "
        "(e.g., Kali Linux, Burp Suite, SQL injection, Linux commands, Python, API, GitHub, AI, etc.).\n"
        "- Output ONLY the translated numbered lines with no markdown fences, notes, or explanations."
    )
    numbered_input = "\n".join(f"[{idx}] {line}" for idx, line in enumerate(lines, start=1))
    return system_prompt, numbered_input


def _parse_numbered_translation(raw_text: str, expected_count: int) -> list[str]:
    """Parse strict numbered LLM output back into a list of exactly expected_count strings."""
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```[a-zA-Z0-9_-]*\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned).strip()

    raw_lines = [ln.strip() for ln in cleaned.replace("\r\n", "\n").split("\n") if ln.strip()]
    indexed: dict[int, str] = {}
    for ln in raw_lines:
        m = NUMBERED_LINE_RE.match(ln)
        if m:
            num_str = m.group(1) or m.group(2)
            idx = int(num_str)
            body = m.group(3).strip()
            if 1 <= idx <= expected_count and idx not in indexed and body:
                indexed[idx] = body

    if len(indexed) == expected_count:
        return [indexed[i] for i in range(1, expected_count + 1)]

    # Fallback: if LLM returned exact line count without numbers
    if len(raw_lines) == expected_count and not indexed:
        return raw_lines

    raise ValueError(
        f"AI translator returned mismatched line count (expected {expected_count}, parsed {len(indexed) or len(raw_lines)})."
    )


def translate_batch_gemini(
    texts: list[str],
    api_key: str,
    client: httpx.Client,
    model: Optional[str] = None,
    target_lang: str = "my",
    max_retries: int = 2,
    retry_delay: float = 0.6,
) -> list[str]:
    """Batch-translate subtitle lines into Burmese using the Google Gemini REST API."""
    if not texts:
        return []

    sanitized = [MULTI_SPACE_RE.sub(" ", t.replace("\n", " ")).strip() for t in texts]
    system_prompt, user_prompt = _build_llm_translation_prompts(sanitized, target_lang=target_lang)
    full_prompt = f"{system_prompt}\n\n{user_prompt}"

    effective_model = (model or DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL
    url = f"{GEMINI_API_BASE}/{effective_model}:generateContent"
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }
    payload = {
        "contents": [{"parts": [{"text": full_prompt}]}],
        "generationConfig": {"temperature": 0.2},
    }

    last_exc: Optional[Exception] = None
    for attempt in range(max_retries):
        try:
            resp = client.post(url, headers=headers, json=payload, timeout=45.0)
            if resp.status_code in (429, 500, 502, 503, 504):
                raise httpx.HTTPStatusError(
                    f"Gemini API HTTP {resp.status_code}",
                    request=resp.request,
                    response=resp,
                )
            resp.raise_for_status()
            data = resp.json()
            candidates = data.get("candidates") or []
            if not candidates:
                raise ValueError("Gemini API returned no candidates.")
            parts = candidates[0].get("content", {}).get("parts") or []
            raw_out = "".join(str(p.get("text") or "") for p in parts if isinstance(p, dict)).strip()
            if not raw_out:
                raise ValueError("Gemini API returned empty translation text.")
            try:
                parsed = _parse_numbered_translation(raw_out, len(sanitized))
                return [tr if tr else orig for tr, orig in zip(parsed, sanitized)]
            except ValueError:
                if len(sanitized) > 1:
                    mid = len(sanitized) // 2
                    left = translate_batch_gemini(
                        sanitized[:mid],
                        api_key=api_key,
                        client=client,
                        model=effective_model,
                        target_lang=target_lang,
                        max_retries=max_retries,
                        retry_delay=retry_delay,
                    )
                    right = translate_batch_gemini(
                        sanitized[mid:],
                        api_key=api_key,
                        client=client,
                        model=effective_model,
                        target_lang=target_lang,
                        max_retries=max_retries,
                        retry_delay=retry_delay,
                    )
                    return left + right
                raise
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            last_exc = exc
            if attempt + 1 < max_retries:
                time.sleep(retry_delay * (2**attempt))
            else:
                break
    safe_msg = _redact_secret(str(last_exc), api_key)
    raise RuntimeError(f"Gemini translation failed: {safe_msg}")


def translate_batch_openai(
    texts: list[str],
    api_key: str,
    client: httpx.Client,
    model: Optional[str] = None,
    target_lang: str = "my",
    max_retries: int = 2,
    retry_delay: float = 0.6,
) -> list[str]:
    """Batch-translate subtitle lines into Burmese using the OpenAI Chat Completions API."""
    if not texts:
        return []

    sanitized = [MULTI_SPACE_RE.sub(" ", t.replace("\n", " ")).strip() for t in texts]
    system_prompt, user_prompt = _build_llm_translation_prompts(sanitized, target_lang=target_lang)

    effective_model = (model or DEFAULT_OPENAI_MODEL).strip() or DEFAULT_OPENAI_MODEL
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {api_key}",
    }
    payload = {
        "model": effective_model,
        "temperature": 0.2,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }

    last_exc: Optional[Exception] = None
    for attempt in range(max_retries):
        try:
            resp = client.post(OPENAI_API_ENDPOINT, headers=headers, json=payload, timeout=45.0)
            if resp.status_code in (429, 500, 502, 503, 504):
                raise httpx.HTTPStatusError(
                    f"OpenAI API HTTP {resp.status_code}",
                    request=resp.request,
                    response=resp,
                )
            resp.raise_for_status()
            data = resp.json()
            choices = data.get("choices") or []
            if not choices:
                raise ValueError("OpenAI API returned no choices.")
            raw_out = str(choices[0].get("message", {}).get("content") or "").strip()
            if not raw_out:
                raise ValueError("OpenAI API returned empty translation text.")
            try:
                parsed = _parse_numbered_translation(raw_out, len(sanitized))
                return [tr if tr else orig for tr, orig in zip(parsed, sanitized)]
            except ValueError:
                if len(sanitized) > 1:
                    mid = len(sanitized) // 2
                    left = translate_batch_openai(
                        sanitized[:mid],
                        api_key=api_key,
                        client=client,
                        model=effective_model,
                        target_lang=target_lang,
                        max_retries=max_retries,
                        retry_delay=retry_delay,
                    )
                    right = translate_batch_openai(
                        sanitized[mid:],
                        api_key=api_key,
                        client=client,
                        model=effective_model,
                        target_lang=target_lang,
                        max_retries=max_retries,
                        retry_delay=retry_delay,
                    )
                    return left + right
                raise
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            last_exc = exc
            if attempt + 1 < max_retries:
                time.sleep(retry_delay * (2**attempt))
            else:
                break
    safe_msg = _redact_secret(str(last_exc), api_key)
    raise RuntimeError(f"OpenAI translation failed: {safe_msg}")


def _extract_translated_text(payload: object) -> str:
    """Extract concatenated translated text from Google Translate translate_a/single JSON."""
    if not isinstance(payload, list) or not payload or not isinstance(payload[0], list):
        raise ValueError("Unexpected Google Translate response structure.")
    segments: list[str] = []
    for item in payload[0]:
        if isinstance(item, list) and item and isinstance(item[0], str):
            segments.append(item[0])
    return "".join(segments)


def _extract_clients5_translated_text(payload: object) -> str:
    """Extract translated text from clients5.google.com/translate_a/t JSON response.

    Supports both:
    - ["translated text"] (when sl is explicit, e.g. sl="en")
    - [["translated text", "en"]] (when sl="auto")
    """
    if isinstance(payload, str):
        return payload
    if isinstance(payload, list) and payload:
        if all(isinstance(item, str) for item in payload):
            return "".join(payload)
        segments: list[str] = []
        for item in payload:
            if isinstance(item, list) and item and isinstance(item[0], str):
                segments.append(item[0])
            elif isinstance(item, str):
                segments.append(item)
        if segments:
            return "".join(segments)
    raise ValueError("Unexpected clients5 Google Translate response structure.")


def _request_google_translate_clients5(
    text: str,
    client: httpx.Client,
    source_lang: str = "en",
    target_lang: str = "my",
    max_retries: int = 2,
    retry_delay: float = 0.5,
) -> str:
    """Fallback Google Translate endpoint (clients5 dict-chrome-ex) when gtx returns 429/403."""
    params = {
        "client": "dict-chrome-ex",
        "sl": source_lang,
        "tl": target_lang,
    }
    last_exc: Optional[Exception] = None
    for attempt in range(max_retries):
        try:
            resp = client.post(
                TRANSLATE_CLIENTS5_ENDPOINT,
                params=params,
                data={"q": text},
                headers={"User-Agent": "Mozilla/5.0"},
                timeout=20.0,
            )
            if resp.status_code == 429 or resp.status_code >= 500:
                raise httpx.HTTPStatusError(
                    f"HTTP {resp.status_code} from clients5 translate endpoint",
                    request=resp.request,
                    response=resp,
                )
            resp.raise_for_status()
            return _extract_clients5_translated_text(resp.json())
        except (httpx.HTTPError, ValueError) as exc:
            last_exc = exc
            if attempt + 1 < max_retries:
                time.sleep(retry_delay * (2**attempt))
            else:
                break
    raise RuntimeError(f"clients5 Google Translate request failed after {max_retries} attempts: {last_exc}")


def _request_google_translate(
    text: str,
    client: httpx.Client,
    source_lang: str = "en",
    target_lang: str = "my",
    max_retries: int = 3,
    retry_delay: float = 0.6,
    *,
    prefer_clients5: bool = False,
) -> str:
    """Call Google Translate web endpoint with retry and automatic clients5 fallback on 429/403."""
    if prefer_clients5:
        return _request_google_translate_clients5(
            text=text,
            client=client,
            source_lang=source_lang,
            target_lang=target_lang,
            max_retries=max(2, max_retries),
            retry_delay=retry_delay,
        )

    params = {
        "client": "gtx",
        "sl": source_lang,
        "tl": target_lang,
        "dt": "t",
        "q": text,
    }
    last_exc: Optional[Exception] = None
    for attempt in range(max_retries):
        try:
            resp = client.get(TRANSLATE_ENDPOINT, params=params, timeout=20.0)
            if resp.status_code in (403, 429) or resp.status_code >= 500:
                raise httpx.HTTPStatusError(
                    f"HTTP {resp.status_code} from translate endpoint",
                    request=resp.request,
                    response=resp,
                )
            resp.raise_for_status()
            return _extract_translated_text(resp.json())
        except (httpx.HTTPError, ValueError) as exc:
            last_exc = exc
            if attempt + 1 < max_retries:
                time.sleep(retry_delay * (2**attempt))
            else:
                break

    # Automatic fallback to clients5.google.com/translate_a/t?client=dict-chrome-ex
    try:
        return _request_google_translate_clients5(
            text=text,
            client=client,
            source_lang=source_lang,
            target_lang=target_lang,
            max_retries=2,
            retry_delay=retry_delay,
        )
    except Exception as fallback_exc:
        raise RuntimeError(
            f"Google Translate request failed after {max_retries} attempts ({last_exc}); "
            f"clients5 fallback also failed: {fallback_exc}"
        ) from fallback_exc


def translate_batch_google(
    texts: list[str],
    client: httpx.Client,
    source_lang: str = "en",
    target_lang: str = "my",
    max_retries: int = 3,
    retry_delay: float = 0.6,
    *,
    prefer_clients5: bool = False,
) -> list[str]:
    """Translate a batch of single-line cue texts, bisecting cleanly if line counts ever diverge."""
    if not texts:
        return []

    sanitized = [MULTI_SPACE_RE.sub(" ", t.replace("\n", " ")).strip() for t in texts]
    joined = "\n".join(sanitized)
    translated_raw = _request_google_translate(
        joined,
        client=client,
        source_lang=source_lang,
        target_lang=target_lang,
        max_retries=max_retries,
        retry_delay=retry_delay,
        prefer_clients5=prefer_clients5,
    )

    lines = [ln.strip() for ln in translated_raw.replace("\r\n", "\n").split("\n")]
    while len(lines) > len(sanitized) and lines and lines[-1] == "":
        lines.pop()

    if len(lines) == len(sanitized):
        return [tr if tr else orig for tr, orig in zip(lines, sanitized)]

    if len(sanitized) == 1:
        merged = " ".join(ln for ln in lines if ln).strip()
        return [merged if merged else sanitized[0]]

    mid = len(sanitized) // 2
    left = translate_batch_google(
        sanitized[:mid],
        client=client,
        source_lang=source_lang,
        target_lang=target_lang,
        max_retries=max_retries,
        retry_delay=retry_delay,
        prefer_clients5=prefer_clients5,
    )
    right = translate_batch_google(
        sanitized[mid:],
        client=client,
        source_lang=source_lang,
        target_lang=target_lang,
        max_retries=max_retries,
        retry_delay=retry_delay,
        prefer_clients5=prefer_clients5,
    )
    return left + right


def translate_cues_with_provider(
    cues: list[SrtCue],
    client: Optional[httpx.Client] = None,
    source_lang: str = "en",
    target_lang: str = "my",
    max_batch_chars: int = 1400,
    max_batch_cues: int = 25,
    max_retries: int = 3,
    retry_delay: float = 0.6,
    is_cancelled: Optional[Callable[[], bool]] = None,
    *,
    ai_provider: str = "auto",
    ai_api_key: Optional[str] = None,
    ai_model: Optional[str] = None,
    log_fn: Optional[Callable[[str, str], None]] = None,
) -> tuple[list[SrtCue], str]:
    """Translate cues into Myanmar using Gemini, OpenAI, or Free Google Translate with automatic fallback.

    Returns (translated_cues, effective_provider_used).
    """
    if not cues:
        return [], "google_free"

    requested = (ai_provider or "auto").strip().lower()
    active_provider, resolved_key = resolve_ai_provider(requested, ai_api_key)
    if requested in ("gemini", "openai") and active_provider == "google_free" and log_fn:
        log_fn(
            "warn",
            f"No API key configured for {provider_display_name(requested)}; falling back to Free AI Translator.",
        )

    own_client = client is None
    http_client = client or httpx.Client(
        headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) TubeVault-MMSub/2.0"}
    )

    translated_cues: list[SrtCue] = []
    used_provider = active_provider
    try:
        batch_cues: list[SrtCue] = []
        batch_chars = 0

        def flush_batch() -> None:
            nonlocal batch_cues, batch_chars, active_provider, used_provider
            if not batch_cues:
                return
            if is_cancelled and is_cancelled():
                raise InterruptedError("Translation cancelled.")
            source_texts = [c.text for c in batch_cues]

            translated_texts: Optional[list[str]] = None
            if active_provider == "gemini" and resolved_key:
                try:
                    translated_texts = translate_batch_gemini(
                        source_texts,
                        api_key=resolved_key,
                        client=http_client,
                        model=ai_model,
                        target_lang=target_lang,
                        max_retries=min(max_retries, 2),
                        retry_delay=retry_delay,
                    )
                except Exception as exc:
                    safe_err = _redact_secret(str(exc), resolved_key)
                    if log_fn:
                        log_fn(
                            "warn",
                            f"Gemini AI translation error ({safe_err}); falling back to Free AI Translator.",
                        )
                    active_provider = "google_free"
                    used_provider = "google_free"
            elif active_provider == "openai" and resolved_key:
                try:
                    translated_texts = translate_batch_openai(
                        source_texts,
                        api_key=resolved_key,
                        client=http_client,
                        model=ai_model,
                        target_lang=target_lang,
                        max_retries=min(max_retries, 2),
                        retry_delay=retry_delay,
                    )
                except Exception as exc:
                    safe_err = _redact_secret(str(exc), resolved_key)
                    if log_fn:
                        log_fn(
                            "warn",
                            f"OpenAI translation error ({safe_err}); falling back to Free AI Translator.",
                        )
                    active_provider = "google_free"
                    used_provider = "google_free"

            if translated_texts is None:
                translated_texts = translate_batch_google(
                    source_texts,
                    client=http_client,
                    source_lang=source_lang,
                    target_lang=target_lang,
                    max_retries=max_retries,
                    retry_delay=retry_delay,
                )

            for cue, tr_text in zip(batch_cues, translated_texts):
                translated_cues.append(
                    SrtCue(
                        index=len(translated_cues) + 1,
                        start_ms=cue.start_ms,
                        end_ms=cue.end_ms,
                        text=tr_text,
                    )
                )
            batch_cues = []
            batch_chars = 0

        for cue in cues:
            cue_len = len(cue.text) + 1
            if batch_cues and (
                len(batch_cues) >= max_batch_cues or batch_chars + cue_len > max_batch_chars
            ):
                flush_batch()
            batch_cues.append(cue)
            batch_chars += cue_len

        flush_batch()
    finally:
        if own_client:
            http_client.close()

    return translated_cues, used_provider


def translate_cues_to_myanmar(
    cues: list[SrtCue],
    client: Optional[httpx.Client] = None,
    source_lang: str = "en",
    target_lang: str = "my",
    max_batch_chars: int = 1400,
    max_batch_cues: int = 25,
    max_retries: int = 3,
    retry_delay: float = 0.6,
    is_cancelled: Optional[Callable[[], bool]] = None,
    *,
    ai_provider: str = "google_free",
    ai_api_key: Optional[str] = None,
    ai_model: Optional[str] = None,
    log_fn: Optional[Callable[[str, str], None]] = None,
) -> list[SrtCue]:
    """Translate a list of SrtCues into Myanmar (Burmese) in safe batches."""
    translated, _ = translate_cues_with_provider(
        cues=cues,
        client=client,
        source_lang=source_lang,
        target_lang=target_lang,
        max_batch_chars=max_batch_chars,
        max_batch_cues=max_batch_cues,
        max_retries=max_retries,
        retry_delay=retry_delay,
        is_cancelled=is_cancelled,
        ai_provider=ai_provider,
        ai_api_key=ai_api_key,
        ai_model=ai_model,
        log_fn=log_fn,
    )
    return translated


def translate_srt_file_with_provider(
    source_srt: Path,
    target_srt: Path,
    client: Optional[httpx.Client] = None,
    source_lang: str = "en",
    target_lang: str = "my",
    is_cancelled: Optional[Callable[[], bool]] = None,
    *,
    ai_provider: str = "auto",
    ai_api_key: Optional[str] = None,
    ai_model: Optional[str] = None,
    log_fn: Optional[Callable[[str, str], None]] = None,
) -> tuple[int, str]:
    """Parse, deduplicate, translate an SRT file to Myanmar, and save UTF-8 SRT.

    Returns (cue_count, effective_provider_used).
    """
    raw = source_srt.read_text(encoding="utf-8", errors="replace")
    parsed = parse_srt(raw)
    cleaned = deduplicate_cues(parsed)
    if not cleaned:
        raise ValueError(f"No subtitle cues found in {source_srt.name}")

    translated, used_provider = translate_cues_with_provider(
        cleaned,
        client=client,
        source_lang=source_lang,
        target_lang=target_lang,
        is_cancelled=is_cancelled,
        ai_provider=ai_provider,
        ai_api_key=ai_api_key,
        ai_model=ai_model,
        log_fn=log_fn,
    )
    srt_output = format_srt(translated)
    target_srt.write_text(srt_output, encoding="utf-8")
    return len(translated), used_provider


def translate_srt_file(
    source_srt: Path,
    target_srt: Path,
    client: Optional[httpx.Client] = None,
    source_lang: str = "en",
    target_lang: str = "my",
    is_cancelled: Optional[Callable[[], bool]] = None,
    *,
    ai_provider: str = "google_free",
    ai_api_key: Optional[str] = None,
    ai_model: Optional[str] = None,
    log_fn: Optional[Callable[[str, str], None]] = None,
) -> int:
    """Parse, deduplicate, translate an English SRT file to Myanmar, and save UTF-8 SRT."""
    count, _ = translate_srt_file_with_provider(
        source_srt=source_srt,
        target_srt=target_srt,
        client=client,
        source_lang=source_lang,
        target_lang=target_lang,
        is_cancelled=is_cancelled,
        ai_provider=ai_provider,
        ai_api_key=ai_api_key,
        ai_model=ai_model,
        log_fn=log_fn,
    )
    return count


def _find_matching_srt(video_path: Path, lang_prefixes: tuple[str, ...]) -> Optional[Path]:
    """Locate an SRT file next to video_path matching any of the given language tags."""
    parent = video_path.parent
    stem = video_path.stem

    for lang in lang_prefixes:
        exact = parent / f"{stem}.{lang}.srt"
        if exact.is_file() and exact.stat().st_size > 0:
            return exact

    prefix = f"{stem}."
    for candidate in sorted(parent.glob("*.srt")):
        if not candidate.name.startswith(prefix) or candidate.stat().st_size == 0:
            continue
        remainder = candidate.name[len(prefix) : -4].lower()
        for lang in lang_prefixes:
            if remainder == lang or remainder.startswith(f"{lang}-") or remainder.startswith(f"{lang}_"):
                return candidate
    return None


def _run_yt_dlp_subtitles(
    video_url: str,
    video_path: Path,
    sub_langs: str,
    cookies_browser: str,
    ffmpeg_path: Optional[str],
    register_proc: Optional[Callable[[subprocess.Popen[str]], None]] = None,
    unregister_proc: Optional[Callable[[subprocess.Popen[str]], None]] = None,
) -> tuple[int, str]:
    """Run yt-dlp to download and convert subtitles to SRT next to video_path."""
    escaped_stem = str(video_path.with_suffix("")).replace("%", "%%")
    cmd = [
        *get_yt_dlp_cmd(),
        "--skip-download",
        "--no-playlist",
        "--write-subs",
        "--write-auto-subs",
        "--sub-langs",
        sub_langs,
        "--convert-subs",
        "srt",
        "-o",
        f"{escaped_stem}.%(ext)s",
    ]
    if ffmpeg_path:
        cmd.extend(["--ffmpeg-location", ffmpeg_path])
    if cookies_browser and cookies_browser != "none":
        cmd.extend(["--cookies-from-browser", cookies_browser])
    cmd.append(video_url)

    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if register_proc:
        register_proc(proc)
    try:
        output, _ = proc.communicate(timeout=120)
        return proc.returncode, output or ""
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.communicate()
        return -1, "Subtitle fetch timed out."
    finally:
        if unregister_proc:
            unregister_proc(proc)


def mux_subtitles_ffmpeg(
    video_path: Path,
    subtitle_tracks: list[tuple[Path, str]],
    ffmpeg_path: str,
    register_proc: Optional[Callable[[subprocess.Popen[str]], None]] = None,
    unregister_proc: Optional[Callable[[subprocess.Popen[str]], None]] = None,
) -> tuple[bool, Optional[str]]:
    """Soft-mux SRT subtitles into an MP4 file using mov_text and atomically replace it.

    External SRT files are always preserved untouched.
    """
    if video_path.suffix.lower() != ".mp4":
        return False, f"Soft subtitle muxing is only applied to .mp4 files (got {video_path.suffix})."

    valid_tracks = [(p, lang) for p, lang in subtitle_tracks if p.is_file() and p.stat().st_size > 0]
    if not valid_tracks:
        return False, "No non-empty SRT files to mux."

    temp_output = video_path.with_name(f"{video_path.stem}.muxing.mp4")
    if temp_output.exists():
        try:
            temp_output.unlink()
        except OSError:
            pass

    lang_meta = {
        "my": ("mya", "Myanmar (MMSub)"),
        "en": ("eng", "English"),
    }

    cmd: list[str] = [ffmpeg_path, "-y", "-i", str(video_path)]
    for sub_path, _ in valid_tracks:
        cmd.extend(["-i", str(sub_path)])

    cmd.extend(["-map", "0:v", "-map", "0:a?"])
    for idx in range(len(valid_tracks)):
        cmd.extend(["-map", f"{idx + 1}:0"])

    cmd.extend(["-c", "copy", "-c:s", "mov_text"])
    for idx, (_, lang) in enumerate(valid_tracks):
        iso_lang, title = lang_meta.get(lang, ("und", lang.upper()))
        cmd.extend([f"-metadata:s:s:{idx}", f"language={iso_lang}"])
        cmd.extend([f"-metadata:s:s:{idx}", f"title={title}"])

    cmd.extend(["-movflags", "+faststart", str(temp_output)])

    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if register_proc:
        register_proc(proc)
    try:
        out, _ = proc.communicate(timeout=180)
        if proc.returncode == 0 and temp_output.is_file() and temp_output.stat().st_size > 0:
            os.replace(temp_output, video_path)
            return True, None
        tail = (out or "").strip().splitlines()[-3:] if out else []
        err = " | ".join(tail) or f"ffmpeg exited with code {proc.returncode}"
        return False, err
    except Exception as exc:
        try:
            proc.kill()
        except Exception:
            pass
        return False, str(exc)
    finally:
        if unregister_proc:
            unregister_proc(proc)
        if temp_output.exists():
            try:
                temp_output.unlink()
            except OSError:
                pass


def process_subtitles(
    video_url: str,
    video_path: Path,
    subtitle_lang: str,
    subtitle_mode: str,
    embed_subtitles: bool,
    cookies_browser: str,
    ffmpeg_path: Optional[str],
    log_fn: Callable[[str, str], None],
    register_proc: Optional[Callable[[subprocess.Popen[str]], None]] = None,
    unregister_proc: Optional[Callable[[subprocess.Popen[str]], None]] = None,
    is_cancelled: Optional[Callable[[], bool]] = None,
    *,
    whisper_model: str = "base",
    ai_provider: str = "auto",
    ai_api_key: Optional[str] = None,
    ai_model: Optional[str] = None,
    progress_cb: Optional[Callable[[float], None]] = None,
) -> SubtitleResult:
    """3-Tier subtitle pipeline: YouTube captions -> AI translation -> Local AI Whisper -> FFmpeg soft-mux."""
    result = SubtitleResult()
    if subtitle_lang == "none":
        return result

    want_my = subtitle_lang in ("my", "my+en")
    want_en = subtitle_lang in ("en", "my+en")

    canonical_my = video_path.with_name(f"{video_path.stem}.my.srt")
    canonical_en = video_path.with_name(f"{video_path.stem}.en.srt")

    my_srt: Optional[Path] = None
    en_srt: Optional[Path] = None
    my_source_note: Optional[str] = None
    en_source_note: Optional[str] = None
    temp_en_for_translation = False

    def _run_whisper_stage() -> Optional[Path]:
        nonlocal temp_en_for_translation
        target_en = canonical_en
        if not want_en:
            target_en = video_path.with_name(f"{video_path.stem}.whisper_tmp.srt")
            temp_en_for_translation = True

        log_fn(
            "info",
            f"Running Local AI Whisper ({whisper_model}) on {video_path.name}...",
        )
        try:
            cue_count = transcribe_video_to_srt(
                media_path=video_path,
                output_srt_path=target_en,
                model_size=whisper_model,
                progress_cb=(lambda pct: progress_cb(pct * 0.7)) if progress_cb else None,
                ffmpeg_path=ffmpeg_path,
                register_proc=register_proc,
                unregister_proc=unregister_proc,
                is_cancelled=is_cancelled,
            )
            log_fn(
                "info",
                f"AI Whisper transcribed {cue_count} cue(s) -> {target_en.name}",
            )
            return target_en
        except InterruptedError:
            raise
        except Exception as exc:
            warn = f"Local AI Whisper transcription failed: {_redact_secret(str(exc), ai_api_key)}"
            result.warnings.append(warn)
            log_fn("warn", warn)
            return None

    def _translate_to_my(src_srt: Path, origin_label: str) -> Optional[Path]:
        nonlocal my_source_note
        effective_provider, _ = resolve_ai_provider(ai_provider, ai_api_key)
        log_fn(
            "info",
            f"Translating {src_srt.name} -> {canonical_my.name} using {provider_display_name(effective_provider)}...",
        )
        try:
            cue_count, used_provider = translate_srt_file_with_provider(
                source_srt=src_srt,
                target_srt=canonical_my,
                is_cancelled=is_cancelled,
                ai_provider=ai_provider,
                ai_api_key=ai_api_key,
                ai_model=ai_model,
                log_fn=log_fn,
            )
            if progress_cb:
                progress_cb(92.0)
            my_source_note = f"MMSub ({origin_label} + {provider_display_name(used_provider)})"
            log_fn(
                "info",
                f"Saved Myanmar subtitle ({cue_count} cues, {provider_display_name(used_provider)}): {canonical_my.name}",
            )
            return canonical_my
        except InterruptedError:
            raise
        except Exception as exc:
            warn = f"Myanmar subtitle translation failed: {_redact_secret(str(exc), ai_api_key)}"
            result.warnings.append(warn)
            log_fn("warn", warn)
            return None

    # ---------------- MODE A: DIRECT AI WHISPER + AI TRANSLATE ----------------
    if subtitle_mode == "ai_whisper_translate":
        if is_cancelled and is_cancelled():
            raise InterruptedError("Subtitle stage cancelled.")
        whisper_srt = _run_whisper_stage()
        if is_cancelled and is_cancelled():
            raise InterruptedError("Subtitle stage cancelled.")
        if whisper_srt and whisper_srt.is_file():
            if want_en:
                en_srt = whisper_srt
                en_source_note = "EN (AI Whisper)"
            if want_my:
                my_srt = _translate_to_my(whisper_srt, "AI Whisper")
            if temp_en_for_translation and not want_en and whisper_srt.exists():
                try:
                    whisper_srt.unlink()
                except OSError:
                    pass
    else:
        # ---------------- MODE B: YOUTUBE CAPTIONS FIRST (+ AI TRANSLATE + WHISPER FALLBACK) ----------------
        req_langs: list[str] = []
        if want_my:
            req_langs.append("my")
        if want_en:
            req_langs.extend(["en", "en-orig"])

        if req_langs and video_url:
            log_fn("info", f"Fetching YouTube subtitles ({','.join(req_langs)}) for {video_path.name}")
            _run_yt_dlp_subtitles(
                video_url=video_url,
                video_path=video_path,
                sub_langs=",".join(req_langs),
                cookies_browser=cookies_browser,
                ffmpeg_path=ffmpeg_path,
                register_proc=register_proc,
                unregister_proc=unregister_proc,
            )

        if is_cancelled and is_cancelled():
            raise InterruptedError("Subtitle stage cancelled.")

        my_srt = _find_matching_srt(video_path, ("my",))
        en_srt = _find_matching_srt(video_path, ("en", "en-orig"))

        if en_srt and en_srt != canonical_en and not canonical_en.exists():
            try:
                en_srt.rename(canonical_en)
                en_srt = canonical_en
            except OSError:
                pass

        if my_srt and my_srt != canonical_my and not canonical_my.exists():
            try:
                my_srt.rename(canonical_my)
                my_srt = canonical_my
            except OSError:
                pass

        allow_ai_fallback = subtitle_mode in (
            "auto_with_ai_fallback",
            "auto_with_translate_fallback",
        )

        if want_my:
            if my_srt and my_srt.is_file():
                try:
                    raw_my = my_srt.read_text(encoding="utf-8", errors="replace")
                    cleaned_my = deduplicate_cues(parse_srt(raw_my))
                    if cleaned_my:
                        my_srt.write_text(format_srt(cleaned_my), encoding="utf-8")
                except OSError:
                    pass
                my_source_note = "MMSub (YouTube Auto)"
                log_fn("info", f"Found YouTube Myanmar subtitle: {my_srt.name}")
            elif allow_ai_fallback:
                if (not en_srt or not en_srt.is_file()) and video_url:
                    log_fn(
                        "info",
                        "Myanmar subtitle not found on YouTube; fetching English subtitles for AI translation...",
                    )
                    _run_yt_dlp_subtitles(
                        video_url=video_url,
                        video_path=video_path,
                        sub_langs="en,en-orig,en.*",
                        cookies_browser=cookies_browser,
                        ffmpeg_path=ffmpeg_path,
                        register_proc=register_proc,
                        unregister_proc=unregister_proc,
                    )
                    en_srt = _find_matching_srt(video_path, ("en", "en-orig"))
                    if en_srt and not want_en:
                        temp_en_for_translation = True

                if is_cancelled and is_cancelled():
                    raise InterruptedError("Subtitle translation cancelled.")

                if en_srt and en_srt.is_file():
                    my_srt = _translate_to_my(en_srt, "YouTube")
                else:
                    # Tier 3: YouTube captions missing or blocked -> Local AI Whisper fallback!
                    log_fn(
                        "info",
                        "YouTube captions unavailable or blocked; falling back to Local AI Whisper...",
                    )
                    whisper_srt = _run_whisper_stage()
                    if whisper_srt and whisper_srt.is_file():
                        if want_en:
                            en_srt = whisper_srt
                            en_source_note = "EN (AI Whisper)"
                        my_srt = _translate_to_my(whisper_srt, "AI Whisper")
                        if temp_en_for_translation and not want_en and whisper_srt.exists():
                            try:
                                whisper_srt.unlink()
                            except OSError:
                                pass
                    else:
                        warn = "No YouTube captions available and AI Whisper fallback produced no cues."
                        result.warnings.append(warn)
                        log_fn("warn", warn)
            else:
                warn = "Myanmar subtitles not available on YouTube (youtube_only mode)."
                result.warnings.append(warn)
                log_fn("warn", warn)

        # If user requested EN (only or my+en), YouTube EN was missing, and AI fallback is enabled
        if want_en and (not en_srt or not en_srt.is_file()) and allow_ai_fallback:
            log_fn(
                "info",
                "English YouTube captions unavailable; falling back to Local AI Whisper...",
            )
            whisper_srt = _run_whisper_stage()
            if whisper_srt and whisper_srt.is_file():
                en_srt = whisper_srt
                en_source_note = "EN (AI Whisper)"

        if temp_en_for_translation and not want_en and en_srt and en_srt.exists():
            try:
                en_srt.unlink()
            except OSError:
                pass
            en_srt = None

        if want_en and en_srt and en_srt.is_file():
            try:
                raw_en = en_srt.read_text(encoding="utf-8", errors="replace")
                cleaned_en = deduplicate_cues(parse_srt(raw_en))
                if cleaned_en:
                    en_srt.write_text(format_srt(cleaned_en), encoding="utf-8")
            except OSError:
                pass

    tracks_to_mux: list[tuple[Path, str]] = []
    info_parts: list[str] = []

    if want_my and my_srt and my_srt.is_file():
        result.subtitle_files.append(str(my_srt.resolve()))
        tracks_to_mux.append((my_srt, "my"))
        info_parts.append(my_source_note or "MMSub")

    if want_en and en_srt and en_srt.is_file():
        result.subtitle_files.append(str(en_srt.resolve()))
        tracks_to_mux.append((en_srt, "en"))
        info_parts.append(en_source_note or "EN")

    # Optional FFmpeg soft-muxing into MP4 (always preserving external .srt files)
    if embed_subtitles and tracks_to_mux and video_path.suffix.lower() == ".mp4":
        if ffmpeg_path:
            log_fn("info", f"Soft-muxing {len(tracks_to_mux)} subtitle track(s) into {video_path.name}")
            ok, err = mux_subtitles_ffmpeg(
                video_path=video_path,
                subtitle_tracks=tracks_to_mux,
                ffmpeg_path=ffmpeg_path,
                register_proc=register_proc,
                unregister_proc=unregister_proc,
            )
            if ok:
                result.embedded = True
                info_parts.append("embedded")
                log_fn("info", f"Embedded soft subtitles into {video_path.name} (external .srt kept).")
            else:
                warn = f"Subtitle muxing failed (keeping video + external .srt): {err}"
                result.warnings.append(warn)
                log_fn("warn", warn)
        else:
            warn = "ffmpeg not found; skipping soft subtitle embedding (external .srt kept)."
            result.warnings.append(warn)
            log_fn("warn", warn)

    if progress_cb:
        progress_cb(100.0)

    result.subtitle_info = " · ".join(info_parts) if info_parts else None
    return result

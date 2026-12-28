"""Myanmar (MMSub) & English subtitle fetching, SRT deduplication, translation, and FFmpeg muxing."""

from __future__ import annotations

import html
import os
import re
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Optional

import httpx

from .config import get_yt_dlp_cmd

TRANSLATE_ENDPOINT = "https://translate.googleapis.com/translate_a/single"
TRANSLATE_FALLBACK_ENDPOINT = "https://clients5.google.com/translate_a/t"
FALLBACK_USER_AGENT = "Mozilla/5.0"

SRT_TIME_RE = re.compile(
    r"(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})"
)
INLINE_TAG_RE = re.compile(r"<[^>]+>")
MULTI_SPACE_RE = re.compile(r"[ \t]+")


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


def srt_time_to_ms(hours: str, minutes: str, seconds: str, millis: str) -> int:
    ms = int(millis.ljust(3, "0")[:3])
    return ((int(hours) * 3600) + (int(minutes) * 60) + int(seconds)) * 1000 + ms


def ms_to_srt_time(total_ms: int) -> str:
    clamped = max(0, int(total_ms))
    hours, rem = divmod(clamped, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    seconds, millis = divmod(rem, 1_000)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d},{millis:03d}"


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
        # Prevent slight overlap with previous cue end if timestamps collided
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

    # Final pass: re-index sequentially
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
    """Extract translated text from Google Translate clients5/translate_a/t JSON.

    Supports both ``["text"]`` and ``[["text", "lang"]]`` payload shapes.
    """
    if not isinstance(payload, list) or not payload:
        raise ValueError("Unexpected clients5 Google Translate response structure.")

    segments: list[str] = []
    for item in payload:
        if isinstance(item, str):
            segments.append(item)
        elif isinstance(item, list) and item and isinstance(item[0], str):
            segments.append(item[0])

    if not segments:
        raise ValueError("Unexpected clients5 Google Translate response structure.")
    return "".join(segments)


def _request_clients5_translate(
    text: str,
    client: httpx.Client,
    source_lang: str = "en",
    target_lang: str = "my",
    max_retries: int = 2,
    retry_delay: float = 0.6,
) -> str:
    """Fallback translation call via clients5.google.com/translate_a/t."""
    params = {
        "client": "dict-chrome-ex",
        "sl": source_lang,
        "tl": target_lang,
    }
    headers = {"User-Agent": FALLBACK_USER_AGENT}
    attempts = max(1, max_retries)
    last_exc: Optional[Exception] = None

    for attempt in range(attempts):
        try:
            resp = client.post(
                TRANSLATE_FALLBACK_ENDPOINT,
                params=params,
                data={"q": text},
                headers=headers,
                timeout=20.0,
            )
            if resp.status_code in (403, 429) or resp.status_code >= 500:
                raise httpx.HTTPStatusError(
                    f"HTTP {resp.status_code} from clients5 translate endpoint",
                    request=resp.request,
                    response=resp,
                )
            resp.raise_for_status()
            return _extract_clients5_translated_text(resp.json())
        except (httpx.HTTPError, ValueError) as exc:
            last_exc = exc
            if attempt + 1 < attempts:
                time.sleep(retry_delay * (2**attempt))
            else:
                break

    raise RuntimeError(f"clients5 fallback failed after {attempts} attempts: {last_exc}")


def _request_google_translate(
    text: str,
    client: httpx.Client,
    source_lang: str = "en",
    target_lang: str = "my",
    max_retries: int = 3,
    retry_delay: float = 0.6,
) -> str:
    """Call Google Translate gtx endpoint with automatic retry and clients5 fallback."""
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
            if resp.status_code == 403:
                last_exc = httpx.HTTPStatusError(
                    "HTTP 403 from translate endpoint",
                    request=resp.request,
                    response=resp,
                )
                break
            if resp.status_code == 429 or resp.status_code >= 500:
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

    try:
        return _request_clients5_translate(
            text=text,
            client=client,
            source_lang=source_lang,
            target_lang=target_lang,
            max_retries=max(1, min(max_retries, 2)),
            retry_delay=retry_delay,
        )
    except RuntimeError as fallback_exc:
        raise RuntimeError(
            f"Google Translate request failed after {max_retries} attempts "
            f"(primary: {last_exc}; {fallback_exc})"
        ) from fallback_exc


def translate_batch_google(
    texts: list[str],
    client: httpx.Client,
    source_lang: str = "en",
    target_lang: str = "my",
    max_retries: int = 3,
    retry_delay: float = 0.6,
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
    )

    lines = [ln.strip() for ln in translated_raw.replace("\r\n", "\n").split("\n")]
    # Drop trailing empty line caused by trailing newline
    while len(lines) > len(sanitized) and lines and lines[-1] == "":
        lines.pop()

    if len(lines) == len(sanitized):
        return [tr if tr else orig for tr, orig in zip(lines, sanitized)]

    if len(sanitized) == 1:
        merged = " ".join(ln for ln in lines if ln).strip()
        return [merged if merged else sanitized[0]]

    # Bisect batch to guarantee exact 1-to-1 cue alignment
    mid = len(sanitized) // 2
    left = translate_batch_google(
        sanitized[:mid],
        client=client,
        source_lang=source_lang,
        target_lang=target_lang,
        max_retries=max_retries,
        retry_delay=retry_delay,
    )
    right = translate_batch_google(
        sanitized[mid:],
        client=client,
        source_lang=source_lang,
        target_lang=target_lang,
        max_retries=max_retries,
        retry_delay=retry_delay,
    )
    return left + right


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
) -> list[SrtCue]:
    """Translate a list of SrtCues into Myanmar (Burmese) in safe batches."""
    if not cues:
        return []

    own_client = client is None
    http_client = client or httpx.Client(
        headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) TubeVault-MMSub/1.0"}
    )

    translated_cues: list[SrtCue] = []
    try:
        batch_cues: list[SrtCue] = []
        batch_chars = 0

        def flush_batch() -> None:
            nonlocal batch_cues, batch_chars
            if not batch_cues:
                return
            if is_cancelled and is_cancelled():
                raise InterruptedError("Translation cancelled.")
            source_texts = [c.text for c in batch_cues]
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

    return translated_cues


def translate_srt_file(
    source_srt: Path,
    target_srt: Path,
    client: Optional[httpx.Client] = None,
    source_lang: str = "en",
    target_lang: str = "my",
    is_cancelled: Optional[Callable[[], bool]] = None,
) -> int:
    """Parse, deduplicate, translate an English SRT file to Myanmar, and save UTF-8 SRT."""
    raw = source_srt.read_text(encoding="utf-8", errors="replace")
    parsed = parse_srt(raw)
    cleaned = deduplicate_cues(parsed)
    if not cleaned:
        raise ValueError(f"No subtitle cues found in {source_srt.name}")

    translated = translate_cues_to_myanmar(
        cleaned,
        client=client,
        source_lang=source_lang,
        target_lang=target_lang,
        is_cancelled=is_cancelled,
    )
    srt_output = format_srt(translated)
    target_srt.write_text(srt_output, encoding="utf-8")
    return len(translated)


def _find_matching_srt(video_path: Path, lang_prefixes: tuple[str, ...]) -> Optional[Path]:
    """Locate an SRT file next to video_path matching any of the given language tags."""
    parent = video_path.parent
    stem = video_path.stem

    for lang in lang_prefixes:
        exact = parent / f"{stem}.{lang}.srt"
        if exact.is_file() and exact.stat().st_size > 0:
            return exact

    # Fallback: check stem.<lang>-*.srt (e.g. en-US, en-orig, my-MM)
    prefix = f"{stem}."
    for candidate in sorted(parent.glob("*.srt")):
        if not candidate.name.startswith(prefix) or candidate.stat().st_size == 0:
            continue
        remainder = candidate.name[len(prefix) : -4].lower()  # strip stem. and .srt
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
) -> SubtitleResult:
    """Fetch, optionally translate (EN->MY), and optionally soft-mux subtitles for a downloaded video."""
    result = SubtitleResult()
    if subtitle_lang == "none":
        return result

    want_my = subtitle_lang in ("my", "my+en")
    want_en = subtitle_lang in ("en", "my+en")

    # Step 1: Fetch requested subtitles via yt-dlp
    req_langs: list[str] = []
    if want_my:
        req_langs.append("my")
    if want_en:
        req_langs.extend(["en", "en-orig"])

    if req_langs:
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

    # Normalize en-orig.srt -> en.srt if en was requested and clean .en.srt doesn't exist
    canonical_en = video_path.with_name(f"{video_path.stem}.en.srt")
    if en_srt and en_srt != canonical_en and not canonical_en.exists():
        try:
            en_srt.rename(canonical_en)
            en_srt = canonical_en
        except OSError:
            pass

    canonical_my = video_path.with_name(f"{video_path.stem}.my.srt")
    if my_srt and my_srt != canonical_my and not canonical_my.exists():
        try:
            my_srt.rename(canonical_my)
            my_srt = canonical_my
        except OSError:
            pass

    my_source_note: Optional[str] = None
    temp_en_fetched_for_translation = False

    if want_my:
        if my_srt and my_srt.is_file():
            # Clean rolling duplicates in YouTube auto-generated MY srt as well
            try:
                raw_my = my_srt.read_text(encoding="utf-8", errors="replace")
                cleaned_my = deduplicate_cues(parse_srt(raw_my))
                if cleaned_my:
                    my_srt.write_text(format_srt(cleaned_my), encoding="utf-8")
            except OSError:
                pass
            my_source_note = "MMSub (YouTube)"
            log_fn("info", f"Found YouTube Myanmar subtitle: {my_srt.name}")
        elif subtitle_mode == "auto_with_translate_fallback":
            # Ensure we have English SRT to translate from
            if not en_srt or not en_srt.is_file():
                log_fn("info", "Myanmar subtitle not found on YouTube; fetching English subtitles for translation...")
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
                    temp_en_fetched_for_translation = True

            if is_cancelled and is_cancelled():
                raise InterruptedError("Subtitle translation cancelled.")

            if en_srt and en_srt.is_file():
                try:
                    log_fn("info", f"Translating {en_srt.name} -> {canonical_my.name} (EN -> MY)...")
                    cue_count = translate_srt_file(
                        source_srt=en_srt,
                        target_srt=canonical_my,
                        is_cancelled=is_cancelled,
                    )
                    my_srt = canonical_my
                    my_source_note = f"MMSub (translated, {cue_count} cues)"
                    log_fn("info", f"Saved Myanmar subtitle ({cue_count} cues): {canonical_my.name}")
                except InterruptedError:
                    raise
                except Exception as exc:
                    warn = f"Myanmar subtitle translation failed: {exc}"
                    result.warnings.append(warn)
                    log_fn("warn", warn)
            else:
                warn = "No Myanmar or English subtitles available on YouTube for translation."
                result.warnings.append(warn)
                log_fn("warn", warn)
        else:
            warn = "Myanmar subtitles not available on YouTube (youtube_only mode)."
            result.warnings.append(warn)
            log_fn("warn", warn)

    # Clean up temporary EN subtitle if user only requested MY
    if temp_en_fetched_for_translation and not want_en and en_srt and en_srt.exists():
        try:
            en_srt.unlink()
        except OSError:
            pass
        en_srt = None

    # Clean EN srt formatting if kept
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
        info_parts.append("EN")

    # Step 2: Optional FFmpeg soft-muxing into MP4 (preserving external .srt files)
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

    result.subtitle_info = " · ".join(info_parts) if info_parts else None
    return result

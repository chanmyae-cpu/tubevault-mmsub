"""Unit tests for SRT parsing, rolling caption deduplication, translation, and FFmpeg muxing."""

from __future__ import annotations

from pathlib import Path
from urllib.parse import parse_qs
from unittest.mock import MagicMock

import httpx
import pytest

from app import subtitles as sub_mod
from app.subtitles import (
    SrtCue,
    deduplicate_cues,
    format_srt,
    mux_subtitles_ffmpeg,
    parse_srt,
    process_subtitles,
    translate_batch_google,
    translate_cues_to_myanmar,
    translate_srt_file,
)


def test_parse_srt_basic_and_tags() -> None:
    raw = (
        "\ufeff1\r\n"
        "00:00:01,000 --> 00:00:03,500\r\n"
        "<i>Hello &amp; welcome</i>\r\n"
        "<00:00:02.000><c>to TubeVault&#39;s demo</c>\r\n\r\n"
        "2\r\n"
        "00:00:04.000 --> 00:00:06.250\r\n"
        "Second line here\r\n"
    )
    cues = parse_srt(raw)
    assert len(cues) == 2
    assert cues[0].start_ms == 1000
    assert cues[0].end_ms == 3500
    assert cues[0].text == "Hello & welcome\nto TubeVault's demo"
    assert cues[1].start_ms == 4000
    assert cues[1].end_ms == 6250
    assert cues[1].text == "Second line here"


def test_deduplicate_rolling_youtube_captions() -> None:
    raw = """1
00:00:01,000 --> 00:00:03,000
Hello everyone welcome

2
00:00:03,000 --> 00:00:03,020
Hello everyone welcome

3
00:00:03,020 --> 00:00:05,500
Hello everyone welcome
to today's video

4
00:00:05,500 --> 00:00:05,510
to today's video

5
00:00:05,510 --> 00:00:08,000
to today's video
about Myanmar subtitles
"""
    parsed = parse_srt(raw)
    cleaned = deduplicate_cues(parsed)

    assert len(cleaned) == 3
    assert [c.text for c in cleaned] == [
        "Hello everyone welcome",
        "to today's video",
        "about Myanmar subtitles",
    ]
    assert [c.index for c in cleaned] == [1, 2, 3]
    assert cleaned[0].start_ms == 1000
    assert cleaned[0].end_ms == 3020
    assert cleaned[2].end_ms == 8000


def test_deduplicate_identical_consecutive_cues() -> None:
    cues = [
        SrtCue(1, 0, 1000, "Same phrase"),
        SrtCue(2, 1000, 2000, "same  phrase"),
        SrtCue(3, 2100, 3500, "Next phrase"),
    ]
    cleaned = deduplicate_cues(cues)
    assert len(cleaned) == 2
    assert cleaned[0].text == "Same phrase"
    assert cleaned[0].end_ms == 2000
    assert cleaned[1].text == "Next phrase"


def test_format_srt_roundtrip_utf8() -> None:
    cues = [
        SrtCue(1, 1500, 4250, "မင်္ဂလာပါ"),
        SrtCue(2, 5000, 8100, "မြန်မာစာတန်းထိုး"),
    ]
    srt_text = format_srt(cues)
    assert "00:00:01,500 --> 00:00:04,250" in srt_text
    assert "မင်္ဂလာပါ" in srt_text

    reparsed = parse_srt(srt_text)
    assert len(reparsed) == 2
    assert reparsed[0].text == "မင်္ဂလာပါ"
    assert reparsed[1].text == "မြန်မာစာတန်းထိုး"


def test_translate_cues_to_myanmar_batched_mock() -> None:
    requests_seen: list[httpx.Request] = []

    translations = {
        "Hello world": "မင်္ဂလာပါ ကမ္ဘာ",
        "How are you?": "နေကောင်းလား",
        "Thank you": "ကျေးဇူးတင်ပါတယ်",
    }

    def handler(request: httpx.Request) -> httpx.Response:
        requests_seen.append(request)
        assert request.url.host == "translate.googleapis.com"
        assert request.url.params["client"] == "gtx"
        assert request.url.params["sl"] == "en"
        assert request.url.params["tl"] == "my"
        assert request.url.params["dt"] == "t"

        q = request.url.params["q"]
        lines = q.split("\n")
        translated_joined = "\n".join(translations.get(ln, f"MY:{ln}") for ln in lines)
        payload = [[[translated_joined, q, None, None, 10]], None, "en"]
        return httpx.Response(200, json=payload)

    transport = httpx.MockTransport(handler)
    cues = [
        SrtCue(1, 0, 1000, "Hello world"),
        SrtCue(2, 1000, 2000, "How are you?"),
        SrtCue(3, 2000, 3000, "Thank you"),
    ]

    with httpx.Client(transport=transport) as client:
        # Force 2 batches via max_batch_cues=2
        result = translate_cues_to_myanmar(cues, client=client, max_batch_cues=2)

    assert len(requests_seen) == 2
    assert [c.text for c in result] == [
        "မင်္ဂလာပါ ကမ္ဘာ",
        "နေကောင်းလား",
        "ကျေးဇူးတင်ပါတယ်",
    ]
    assert [c.start_ms for c in result] == [0, 1000, 2000]
    assert [c.end_ms for c in result] == [1000, 2000, 3000]


def test_translate_batch_bisect_on_line_count_mismatch() -> None:
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        q = request.url.params["q"]
        if "\n" in q:
            # Simulate Google Translate collapsing a newline
            merged = q.replace("\n", " ")
            return httpx.Response(200, json=[[[f"MY({merged})", q]]])
        return httpx.Response(200, json=[[[f"MY:{q}", q]]])

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        out = translate_batch_google(["Line one", "Line two"], client=client)

    assert calls == 3  # 1 combined + 2 bisected
    assert out == ["MY:Line one", "MY:Line two"]


def test_translate_retry_on_429_then_succeeds() -> None:
    attempts = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            return httpx.Response(429, text="Too Many Requests")
        q = request.url.params["q"]
        return httpx.Response(200, json=[[["မင်္ဂလာပါ", q]]])

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        out = translate_batch_google(["Hello"], client=client, max_retries=3, retry_delay=0.01)

    assert attempts == 2
    assert out == ["မင်္ဂလာပါ"]


def test_translate_429_fallback_to_clients5_string_list() -> None:
    seen: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.method, request.url.host))
        if request.url.host == "translate.googleapis.com":
            return httpx.Response(429, text="Too Many Requests")

        assert request.method == "POST"
        assert request.url.host == "clients5.google.com"
        assert request.url.path == "/translate_a/t"
        assert request.url.params["client"] == "dict-chrome-ex"
        assert request.url.params["sl"] == "en"
        assert request.url.params["tl"] == "my"
        assert request.headers.get("user-agent") == "Mozilla/5.0"

        form = parse_qs(request.content.decode("utf-8"))
        assert form["q"] == ["Hello world\nHow are you?"]
        return httpx.Response(200, json=["မင်္ဂလာပါ ကမ္ဘာ\nနေကောင်းလား"])

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        out = translate_batch_google(
            ["Hello world", "How are you?"],
            client=client,
            max_retries=2,
            retry_delay=0.001,
        )

    assert seen == [
        ("GET", "translate.googleapis.com"),
        ("GET", "translate.googleapis.com"),
        ("POST", "clients5.google.com"),
    ]
    assert out == ["မင်္ဂလာပါ ကမ္ဘာ", "နေကောင်းလား"]


def test_translate_429_fallback_to_clients5_nested_lang_list() -> None:
    fallback_called = False

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal fallback_called
        if request.url.host == "translate.googleapis.com":
            return httpx.Response(429, text="Rate limited")

        fallback_called = True
        assert request.method == "POST"
        assert request.url.host == "clients5.google.com"
        assert request.url.params["client"] == "dict-chrome-ex"
        assert request.headers.get("user-agent") == "Mozilla/5.0"
        return httpx.Response(200, json=[["မင်္ဂလာပါ\nကျေးဇူးတင်ပါတယ်", "en"]])

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        out = translate_batch_google(
            ["Hello", "Thank you"],
            client=client,
            max_retries=2,
            retry_delay=0.001,
        )

    assert fallback_called is True
    assert out == ["မင်္ဂလာပါ", "ကျေးဇူးတင်ပါတယ်"]


def test_translate_403_immediate_fallback_to_clients5() -> None:
    hosts_called: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        hosts_called.append(request.url.host)
        if request.url.host == "translate.googleapis.com":
            return httpx.Response(403, text="Forbidden")
        return httpx.Response(200, json=[["ကြိုဆိုပါတယ်", "en"]])

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        out = translate_batch_google(
            ["Welcome"],
            client=client,
            max_retries=3,
            retry_delay=0.001,
        )

    assert hosts_called == ["translate.googleapis.com", "clients5.google.com"]
    assert out == ["ကြိုဆိုပါတယ်"]


def test_translate_primary_and_fallback_both_fail_raises() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "translate.googleapis.com":
            return httpx.Response(429, text="Too Many Requests")
        return httpx.Response(503, text="Service Unavailable")

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(RuntimeError, match="clients5 fallback failed"):
            translate_batch_google(
                ["Hello"],
                client=client,
                max_retries=2,
                retry_delay=0.001,
            )


def test_translate_srt_file_utf8(tmp_path: Path) -> None:
    en_srt = tmp_path / "demo [abc123].en.srt"
    my_srt = tmp_path / "demo [abc123].my.srt"
    en_srt.write_text(
        "1\n00:00:00,500 --> 00:00:02,000\nWelcome friends\n\n"
        "2\n00:00:02,000 --> 00:00:02,010\nWelcome friends\n\n"
        "3\n00:00:02,010 --> 00:00:04,000\nWelcome friends\nLet's begin\n",
        encoding="utf-8",
    )

    def handler(request: httpx.Request) -> httpx.Response:
        q = request.url.params["q"]
        mapping = {"Welcome friends": "ကြိုဆိုပါတယ်", "Let's begin": "စတင်ကြရအောင်"}
        tr = "\n".join(mapping[line] for line in q.split("\n"))
        return httpx.Response(200, json=[[[tr, q]]])

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        count = translate_srt_file(en_srt, my_srt, client=client)

    assert count == 2
    saved = my_srt.read_text(encoding="utf-8")
    assert "ကြိုဆိုပါတယ်" in saved
    assert "စတင်ကြရအောင်" in saved
    assert len(parse_srt(saved)) == 2


def test_mux_subtitles_ffmpeg_success_and_preserves_external_srt(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    video = tmp_path / "clip [id1].mp4"
    my_srt = tmp_path / "clip [id1].my.srt"
    video.write_bytes(b"ORIGINAL_MP4")
    my_srt.write_text("1\n00:00:00,000 --> 00:00:02,000\nမင်္ဂလာပါ\n", encoding="utf-8")

    captured_cmd: list[str] = []

    def fake_popen(cmd, **kwargs):
        captured_cmd.extend(cmd)
        # Write output temp mp4
        Path(cmd[-1]).write_bytes(b"MUXED_MP4_WITH_SUBS")
        proc = MagicMock()
        proc.returncode = 0
        proc.communicate.return_value = ("", None)
        return proc

    monkeypatch.setattr(sub_mod.subprocess, "Popen", fake_popen)

    ok, err = mux_subtitles_ffmpeg(video, [(my_srt, "my")], ffmpeg_path="ffmpeg.exe")
    assert ok is True
    assert err is None
    assert video.read_bytes() == b"MUXED_MP4_WITH_SUBS"
    assert my_srt.is_file()  # External SRT preserved!
    assert "-c:s" in captured_cmd
    assert "mov_text" in captured_cmd
    assert "language=mya" in captured_cmd


def test_mux_subtitles_ffmpeg_failure_keeps_original_and_srt(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    video = tmp_path / "clip [id2].mp4"
    my_srt = tmp_path / "clip [id2].my.srt"
    video.write_bytes(b"ORIGINAL_MP4")
    my_srt.write_text("1\n00:00:00,000 --> 00:00:02,000\nမင်္ဂလာပါ\n", encoding="utf-8")

    def fake_popen(cmd, **kwargs):
        Path(cmd[-1]).write_bytes(b"CORRUPT_PARTIAL")
        proc = MagicMock()
        proc.returncode = 1
        proc.communicate.return_value = ("ffmpeg error: invalid codec", None)
        return proc

    monkeypatch.setattr(sub_mod.subprocess, "Popen", fake_popen)

    ok, err = mux_subtitles_ffmpeg(video, [(my_srt, "my")], ffmpeg_path="ffmpeg.exe")
    assert ok is False
    assert err and "ffmpeg error" in err
    assert video.read_bytes() == b"ORIGINAL_MP4"
    assert my_srt.is_file()
    assert not video.with_name(f"{video.stem}.muxing.mp4").exists()


def test_process_subtitles_fallback_translation_and_embed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    video = tmp_path / "sample [vid1].mp4"
    video.write_bytes(b"VIDEO_BYTES")
    logs: list[tuple[str, str]] = []

    def fake_run_subs(video_url, video_path, sub_langs, **kwargs):
        if "en" in sub_langs:
            en_path = video_path.with_name(f"{video_path.stem}.en.srt")
            en_path.write_text("1\n00:00:00,000 --> 00:00:02,000\nHello\n", encoding="utf-8")
        return 0, ""

    def fake_translate_file(source_srt, target_srt, **kwargs):
        target_srt.write_text("1\n00:00:00,000 --> 00:00:02,000\nမင်္ဂလာပါ\n", encoding="utf-8")
        return 1

    def fake_mux(video_path, subtitle_tracks, ffmpeg_path, **kwargs):
        assert len(subtitle_tracks) == 1
        assert subtitle_tracks[0][1] == "my"
        return True, None

    monkeypatch.setattr(sub_mod, "_run_yt_dlp_subtitles", fake_run_subs)
    monkeypatch.setattr(sub_mod, "translate_srt_file", fake_translate_file)
    monkeypatch.setattr(sub_mod, "mux_subtitles_ffmpeg", fake_mux)

    res = process_subtitles(
        video_url="https://www.youtube.com/watch?v=vid1",
        video_path=video,
        subtitle_lang="my",
        subtitle_mode="auto_with_translate_fallback",
        embed_subtitles=True,
        cookies_browser="none",
        ffmpeg_path="ffmpeg.exe",
        log_fn=lambda lvl, msg: logs.append((lvl, msg)),
    )

    assert res.embedded is True
    assert len(res.subtitle_files) == 1
    assert res.subtitle_files[0].endswith(".my.srt")
    assert Path(res.subtitle_files[0]).is_file()
    assert res.subtitle_info and "translated" in res.subtitle_info
    # Temporary EN file should be cleaned up when only 'my' was requested
    assert not video.with_name(f"{video.stem}.en.srt").exists()


def test_process_subtitles_youtube_only_skips_translation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    video = tmp_path / "sample [vid2].mp4"
    video.write_bytes(b"VIDEO_BYTES")
    logs: list[tuple[str, str]] = []

    monkeypatch.setattr(sub_mod, "_run_yt_dlp_subtitles", lambda *a, **kw: (0, ""))

    def fail_if_called(*args, **kwargs):
        raise AssertionError("translate_srt_file must not be called in youtube_only mode")

    monkeypatch.setattr(sub_mod, "translate_srt_file", fail_if_called)

    res = process_subtitles(
        video_url="https://www.youtube.com/watch?v=vid2",
        video_path=video,
        subtitle_lang="my",
        subtitle_mode="youtube_only",
        embed_subtitles=False,
        cookies_browser="none",
        ffmpeg_path=None,
        log_fn=lambda lvl, msg: logs.append((lvl, msg)),
    )

    assert res.subtitle_files == []
    assert res.warnings
    assert any("youtube_only" in w for w in res.warnings)

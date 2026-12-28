"""Unit tests for SRT/VTT conversion, rolling deduplication, Local AI Whisper, AI Burmese translation (Gemini/OpenAI/Free), and FFmpeg muxing."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import httpx
import pytest

from app import subtitles as sub_mod
from app.subtitles import (
    SrtCue,
    deduplicate_cues,
    detect_whisper_capability,
    format_srt,
    mux_subtitles_ffmpeg,
    parse_srt,
    process_subtitles,
    resolve_ai_provider,
    srt_to_vtt,
    transcribe_video_to_srt,
    translate_batch_gemini,
    translate_batch_google,
    translate_batch_openai,
    translate_cues_to_myanmar,
    translate_cues_with_provider,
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


def test_srt_to_vtt_burmese_unicode() -> None:
    srt = (
        "\ufeff1\r\n"
        "00:00:01,250 --> 00:00:04,500\r\n"
        "မင်္ဂလာပါ Kali Linux သင်ခန်းစာ\r\n\r\n"
        "2\r\n"
        "00:00:05,000 --> 00:00:08,100\r\n"
        "Burp Suite နဲ့ SQL injection စမ်းကြည့်မယ်\r\n"
    )
    vtt = srt_to_vtt(srt)
    assert vtt.startswith("WEBVTT\n\n")
    assert "00:00:01.250 --> 00:00:04.500" in vtt
    assert "00:00:05.000 --> 00:00:08.100" in vtt
    assert "မင်္ဂလာပါ Kali Linux သင်ခန်းစာ" in vtt
    assert "Burp Suite" in vtt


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


def test_resolve_ai_provider_priority(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    assert resolve_ai_provider("auto") == ("google_free", None)

    monkeypatch.setenv("OPENAI_API_KEY", "sk-env-openai")
    assert resolve_ai_provider("auto") == ("openai", "sk-env-openai")

    monkeypatch.setenv("GEMINI_API_KEY", "AIza-env-gemini")
    assert resolve_ai_provider("auto") == ("gemini", "AIza-env-gemini")
    assert resolve_ai_provider("openai") == ("openai", "sk-env-openai")
    assert resolve_ai_provider("google_free") == ("google_free", None)
    assert resolve_ai_provider("auto", ai_api_key="sk-req-key") == ("openai", "sk-req-key")
    assert resolve_ai_provider("auto", ai_api_key="AIza-req-key") == ("gemini", "AIza-req-key")


def test_translate_batch_gemini_numbered_mock() -> None:
    seen_headers: dict[str, str] = {}
    seen_url = ""

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal seen_url
        seen_url = str(request.url)
        seen_headers.update(dict(request.headers))
        assert request.url.host == "generativelanguage.googleapis.com"
        assert "gemini-2.5-flash:generateContent" in str(request.url)
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": (
                                        "[1] Kali Linux နဲ့ Burp Suite ကို ဖွင့်လိုက်ပါ\n"
                                        "[2] SQL injection စမ်းသပ်မှု စတင်ပါမယ်"
                                    )
                                }
                            ]
                        }
                    }
                ]
            },
        )

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        out = translate_batch_gemini(
            ["Open Kali Linux and Burp Suite", "Let's start testing SQL injection"],
            api_key="SECRET_GEMINI_KEY_123",
            client=client,
        )

    assert out == [
        "Kali Linux နဲ့ Burp Suite ကို ဖွင့်လိုက်ပါ",
        "SQL injection စမ်းသပ်မှု စတင်ပါမယ်",
    ]
    assert seen_headers.get("x-goog-api-key") == "SECRET_GEMINI_KEY_123"
    assert "SECRET_GEMINI_KEY_123" not in seen_url


def test_translate_batch_openai_numbered_mock() -> None:
    seen_auth = ""

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal seen_auth
        seen_auth = request.headers.get("authorization", "")
        assert request.url.host == "api.openai.com"
        assert request.url.path == "/v1/chat/completions"
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": "[1] မင်္ဂလာပါ\n[2] Linux command တွေ လေ့လာကြမယ်"
                        }
                    }
                ]
            },
        )

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        out = translate_batch_openai(
            ["Hello", "Let's learn Linux commands"],
            api_key="sk-secret-openai-999",
            client=client,
        )

    assert out == ["မင်္ဂလာပါ", "Linux command တွေ လေ့လာကြမယ်"]
    assert seen_auth == "Bearer sk-secret-openai-999"


def test_translate_gemini_failure_falls_back_to_google_free_and_redacts_key() -> None:
    secret_key = "AIzaSUPERSECRETKEY987654"
    logs: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "generativelanguage.googleapis.com":
            return httpx.Response(429, text=f"Quota exceeded for key {secret_key}")
        assert request.url.host == "translate.googleapis.com"
        q = request.url.params["q"]
        return httpx.Response(200, json=[[["မင်္ဂလာပါ ကမ္ဘာ", q]]])

    cues = [SrtCue(1, 0, 2000, "Hello world")]
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        translated, used_provider = translate_cues_with_provider(
            cues,
            client=client,
            ai_provider="gemini",
            ai_api_key=secret_key,
            retry_delay=0.01,
            log_fn=lambda lvl, msg: logs.append((lvl, msg)),
        )

    assert used_provider == "google_free"
    assert [c.text for c in translated] == ["မင်္ဂလာပါ ကမ္ဘာ"]
    assert any(lvl == "warn" for lvl, _ in logs)
    assert all(secret_key not in msg for _, msg in logs)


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
            merged = q.replace("\n", " ")
            return httpx.Response(200, json=[[[f"MY({merged})", q]]])
        return httpx.Response(200, json=[[[f"MY:{q}", q]]])

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        out = translate_batch_google(["Line one", "Line two"], client=client)

    assert calls == 3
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


def test_translate_429_falls_back_to_clients5_both_payload_formats() -> None:
    hosts_seen: list[str] = []

    def handler_list_str(request: httpx.Request) -> httpx.Response:
        hosts_seen.append(request.url.host)
        if request.url.host == "translate.googleapis.com":
            return httpx.Response(429, text="Too Many Requests")
        assert request.url.host == "clients5.google.com"
        assert request.method == "POST"
        assert request.url.params["client"] == "dict-chrome-ex"
        assert request.url.params["tl"] == "my"
        return httpx.Response(200, json=["မင်္ဂလာပါ\nကမ္ဘာ"])

    with httpx.Client(transport=httpx.MockTransport(handler_list_str)) as client:
        out = translate_batch_google(
            ["Hello", "World"],
            client=client,
            max_retries=2,
            retry_delay=0.01,
        )

    assert out == ["မင်္ဂလာပါ", "ကမ္ဘာ"]
    assert "translate.googleapis.com" in hosts_seen
    assert "clients5.google.com" in hosts_seen

    # Also verify sl="auto" nested [["translated", "en"]] response format
    def handler_nested(request: httpx.Request) -> httpx.Response:
        if request.url.host == "translate.googleapis.com":
            return httpx.Response(403, text="Forbidden")
        return httpx.Response(200, json=[["လုံခြုံရေး\nစနစ်", "en"]])

    with httpx.Client(transport=httpx.MockTransport(handler_nested)) as client:
        out2 = translate_batch_google(
            ["Security", "System"],
            client=client,
            source_lang="auto",
            max_retries=1,
            retry_delay=0.01,
        )

    assert out2 == ["လုံခြုံရေး", "စနစ်"]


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


def test_transcribe_video_to_srt_mocked_and_cuda_fallback(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    media = tmp_path / "lesson.mp4"
    media.write_bytes(b"FAKE_MP4")
    out_srt = tmp_path / "lesson.en.srt"

    devices_tried: list[tuple[str, str]] = []
    progress_values: list[float] = []

    class FakeModel:
        def __init__(self, device: str) -> None:
            self.device = device

        def transcribe(self, audio_path: str, **kwargs):
            if self.device == "cuda":
                raise RuntimeError("Library cublas64_12.dll is not found")
            segs = [
                SimpleNamespace(start=0.5, end=2.5, text=" Welcome to AI security "),
                SimpleNamespace(start=2.6, end=5.0, text="Let's test Kali Linux."),
            ]
            info = SimpleNamespace(duration=5.0, language="en")
            return iter(segs), info

    def fake_create_model(model_size: str, device: str, compute_type: str):
        devices_tried.append((device, compute_type))
        return FakeModel(device)

    monkeypatch.setattr(sub_mod, "detect_whisper_capability", lambda force_refresh=False: (True, "cuda", "float16"))
    monkeypatch.setattr(sub_mod, "_create_whisper_model", fake_create_model)

    count = transcribe_video_to_srt(
        media_path=media,
        output_srt_path=out_srt,
        model_size="tiny",
        progress_cb=lambda pct: progress_values.append(pct),
        ffmpeg_path="",
    )

    assert count == 2
    assert devices_tried == [("cuda", "float16"), ("cpu", "int8")]
    assert progress_values and progress_values[-1] == 100.0
    content = out_srt.read_text(encoding="utf-8")
    assert "00:00:00,500 --> 00:00:02,500" in content
    assert "Welcome to AI security" in content
    assert "Let's test Kali Linux." in content


def test_detect_whisper_capability_installed() -> None:
    sub_mod.reset_whisper_cache()
    available, device, compute_type = detect_whisper_capability(force_refresh=True)
    assert available is True
    assert device in ("cpu", "cuda")
    assert compute_type in ("int8", "float16")


def test_load_wav_as_float32_and_transcribe_passes_ndarray(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import struct
    import wave

    import numpy as np

    # Create a real 16kHz mono PCM S16LE WAV file
    wav_file = tmp_path / "sample.wav"
    samples = [0, 16384, -16384, 32767, -32768]
    with wave.open(str(wav_file), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(struct.pack("<" + "h" * len(samples), *samples))

    arr = sub_mod._load_wav_as_float32(wav_file)
    assert isinstance(arr, np.ndarray)
    assert arr.dtype == np.float32
    assert arr.shape == (5,)
    assert pytest.approx(arr[1], abs=1e-4) == 0.5
    assert pytest.approx(arr[2], abs=1e-4) == -0.5

    # Verify transcribe_video_to_srt passes float32 ndarray (bypassing av.open!)
    video = tmp_path / "clip.mp4"
    video.write_bytes(b"FAKE_MP4")
    out_srt = tmp_path / "clip.en.srt"

    received_audio: list[object] = []

    class FakeModel:
        def transcribe(self, audio, **kwargs):
            received_audio.append(audio)
            segs = [SimpleNamespace(start=0.0, end=1.5, text="Hello from ndarray")]
            info = SimpleNamespace(duration=1.5, language="en")
            return iter(segs), info

    monkeypatch.setattr(sub_mod, "detect_whisper_capability", lambda force_refresh=False: (True, "cpu", "int8"))
    monkeypatch.setattr(sub_mod, "_extract_audio_wav", lambda **kwargs: wav_file)
    monkeypatch.setattr(sub_mod, "_create_whisper_model", lambda *a, **kw: FakeModel())

    count = transcribe_video_to_srt(
        media_path=video,
        output_srt_path=out_srt,
        model_size="tiny",
        ffmpeg_path="ffmpeg.exe",
    )
    assert count == 1
    assert len(received_audio) == 1
    assert isinstance(received_audio[0], np.ndarray)
    assert received_audio[0].dtype == np.float32
    assert "Hello from ndarray" in out_srt.read_text(encoding="utf-8")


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
    assert my_srt.is_file()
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
        return 1, "gemini"

    def fake_mux(video_path, subtitle_tracks, ffmpeg_path, **kwargs):
        assert len(subtitle_tracks) == 1
        assert subtitle_tracks[0][1] == "my"
        return True, None

    monkeypatch.setattr(sub_mod, "_run_yt_dlp_subtitles", fake_run_subs)
    monkeypatch.setattr(sub_mod, "translate_srt_file_with_provider", fake_translate_file)
    monkeypatch.setattr(sub_mod, "mux_subtitles_ffmpeg", fake_mux)

    res = process_subtitles(
        video_url="https://www.youtube.com/watch?v=vid1",
        video_path=video,
        subtitle_lang="my",
        subtitle_mode="auto_with_ai_fallback",
        embed_subtitles=True,
        cookies_browser="none",
        ffmpeg_path="ffmpeg.exe",
        log_fn=lambda lvl, msg: logs.append((lvl, msg)),
    )

    assert res.embedded is True
    assert len(res.subtitle_files) == 1
    assert res.subtitle_files[0].endswith(".my.srt")
    assert Path(res.subtitle_files[0]).is_file()
    assert res.subtitle_info == "MMSub (YouTube + Gemini AI) · embedded"
    assert not video.with_name(f"{video.stem}.en.srt").exists()


def test_process_subtitles_auto_falls_back_to_local_whisper_when_youtube_blocked(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    video = tmp_path / "blocked [vid3].mp4"
    video.write_bytes(b"VIDEO_BYTES")
    logs: list[tuple[str, str]] = []

    # Simulate YouTube bot block (no srt created)
    monkeypatch.setattr(sub_mod, "_run_yt_dlp_subtitles", lambda *a, **kw: (1, "Sign in to confirm"))

    def fake_transcribe(media_path, output_srt_path, model_size="base", **kwargs):
        Path(output_srt_path).write_text("1\n00:00:00,000 --> 00:00:02,000\nHello from Whisper\n", encoding="utf-8")
        return 1

    def fake_translate(source_srt, target_srt, **kwargs):
        target_srt.write_text("1\n00:00:00,000 --> 00:00:02,000\nWhisper မှ မင်္ဂလာပါ\n", encoding="utf-8")
        return 1, "google_free"

    monkeypatch.setattr(sub_mod, "transcribe_video_to_srt", fake_transcribe)
    monkeypatch.setattr(sub_mod, "translate_srt_file_with_provider", fake_translate)

    res = process_subtitles(
        video_url="https://www.youtube.com/watch?v=vid3",
        video_path=video,
        subtitle_lang="my+en",
        subtitle_mode="auto_with_ai_fallback",
        embed_subtitles=False,
        cookies_browser="none",
        ffmpeg_path=None,
        log_fn=lambda lvl, msg: logs.append((lvl, msg)),
        whisper_model="tiny",
        ai_provider="auto",
    )

    assert len(res.subtitle_files) == 2
    assert any(p.endswith(".my.srt") for p in res.subtitle_files)
    assert any(p.endswith(".en.srt") for p in res.subtitle_files)
    assert res.subtitle_info == "MMSub (AI Whisper + AI Translate) · EN (AI Whisper)"


def test_process_subtitles_ai_whisper_translate_skips_youtube(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    video = tmp_path / "direct [vid4].mp4"
    video.write_bytes(b"VIDEO_BYTES")

    def fail_yt_dlp(*args, **kwargs):
        raise AssertionError("_run_yt_dlp_subtitles must not be called in ai_whisper_translate mode")

    def fake_transcribe(media_path, output_srt_path, model_size="base", **kwargs):
        assert model_size == "small"
        Path(output_srt_path).write_text("1\n00:00:00,000 --> 00:00:02,000\nTest\n", encoding="utf-8")
        return 1

    def fake_translate(source_srt, target_srt, **kwargs):
        target_srt.write_text("1\n00:00:00,000 --> 00:00:02,000\nစမ်းသပ်မှု\n", encoding="utf-8")
        return 1, "gemini"

    monkeypatch.setattr(sub_mod, "_run_yt_dlp_subtitles", fail_yt_dlp)
    monkeypatch.setattr(sub_mod, "transcribe_video_to_srt", fake_transcribe)
    monkeypatch.setattr(sub_mod, "translate_srt_file_with_provider", fake_translate)

    res = process_subtitles(
        video_url="https://www.youtube.com/watch?v=vid4",
        video_path=video,
        subtitle_lang="my",
        subtitle_mode="ai_whisper_translate",
        embed_subtitles=False,
        cookies_browser="none",
        ffmpeg_path=None,
        log_fn=lambda lvl, msg: None,
        whisper_model="small",
        ai_provider="gemini",
    )

    assert len(res.subtitle_files) == 1
    assert res.subtitle_files[0].endswith(".my.srt")
    assert res.subtitle_info == "MMSub (AI Whisper + Gemini AI)"
    # Temp whisper file must be cleaned up when only 'my' requested
    assert not video.with_name(f"{video.stem}.whisper_tmp.srt").exists()


def test_process_subtitles_youtube_only_skips_translation_and_whisper(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    video = tmp_path / "sample [vid2].mp4"
    video.write_bytes(b"VIDEO_BYTES")
    logs: list[tuple[str, str]] = []

    monkeypatch.setattr(sub_mod, "_run_yt_dlp_subtitles", lambda *a, **kw: (0, ""))

    def fail_if_called(*args, **kwargs):
        raise AssertionError("AI translation / Whisper must not be called in youtube_only mode")

    monkeypatch.setattr(sub_mod, "translate_srt_file_with_provider", fail_if_called)
    monkeypatch.setattr(sub_mod, "transcribe_video_to_srt", fail_if_called)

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

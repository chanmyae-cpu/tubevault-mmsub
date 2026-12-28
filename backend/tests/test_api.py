"""API, URL normalization, job lifecycle, local AI MMSub generation, streaming, WebVTT, CORS, and security tests."""

from __future__ import annotations

import json
import threading
import time
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from app import config as config_mod
from app import inspector as inspector_mod
from app import jobs as jobs_mod
from app import main as main_mod
from app import subtitles as sub_mod
from app.inspector import InspectError, normalize_youtube_url
from app.jobs import JobManager
from app.models import JobState


@pytest.fixture()
def client() -> TestClient:
    return TestClient(main_mod.app)


def test_health_endpoint_includes_ai_capabilities(client: TestClient) -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert isinstance(data["yt_dlp"], str) and len(data["yt_dlp"]) > 0
    assert data["ffmpeg"] is None or isinstance(data["ffmpeg"], str)
    assert "TubeVault" in data["default_output_dir"]
    assert data["whisper_available"] is True
    assert data["whisper_device"] in ("cpu", "cuda")
    assert data["ai_translate_providers"] == ["gemini", "openai", "google_free"]
    assert isinstance(data["gemini_key_configured"], bool)
    assert isinstance(data["openai_key_configured"], bool)


@pytest.mark.parametrize(
    ("raw", "expected_url", "expected_channel"),
    [
        ("@MrBeast", "https://www.youtube.com/@MrBeast/videos", True),
        ("youtube.com/@SomeCreator", "https://youtube.com/@SomeCreator/videos", True),
        ("https://www.youtube.com/@SomeCreator/", "https://www.youtube.com/@SomeCreator/videos", True),
        (
            "https://www.youtube.com/@SomeCreator/featured",
            "https://www.youtube.com/@SomeCreator/videos",
            True,
        ),
        (
            "https://www.youtube.com/@SomeCreator/shorts",
            "https://www.youtube.com/@SomeCreator/shorts",
            True,
        ),
        (
            "https://www.youtube.com/channel/UC1234567890",
            "https://www.youtube.com/channel/UC1234567890/videos",
            True,
        ),
        (
            "https://www.youtube.com/playlist?list=PLabc123",
            "https://www.youtube.com/playlist?list=PLabc123",
            False,
        ),
        (
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            False,
        ),
    ],
)
def test_url_normalization_variants(
    raw: str, expected_url: str, expected_channel: bool
) -> None:
    url, is_channel = normalize_youtube_url(raw)
    assert url == expected_url
    assert is_channel is expected_channel


def test_url_normalization_rejects_invalid() -> None:
    with pytest.raises(InspectError):
        normalize_youtube_url("   ")
    with pytest.raises(InspectError):
        normalize_youtube_url("not a url at all")


def test_inspect_endpoint_channel_with_archive(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / "archive.txt").write_text("youtube vid001\n", encoding="utf-8")

    fake_json = {
        "_type": "playlist",
        "extractor_key": "YoutubeTab",
        "title": "Myanmar Tech - Videos",
        "channel": "Myanmar Tech",
        "webpage_url": "https://www.youtube.com/@MyanmarTech/videos",
        "entries": [
            {
                "_type": "playlist",
                "title": "Myanmar Tech - Videos",
                "entries": [
                    {
                        "id": "vid001",
                        "title": "FastAPI Tutorial",
                        "duration": 125,
                        "availability": "public",
                        "upload_date": "20260115",
                    },
                    {
                        "id": "vid002",
                        "title": "Members Exclusive Live",
                        "duration": 3665,
                        "availability": "subscriber_only",
                        "thumbnails": [{"url": "https://i.ytimg.com/vi/vid002/maxres.jpg"}],
                    },
                ],
            }
        ],
    }

    fake_proc = MagicMock()
    fake_proc.returncode = 0
    fake_proc.stdout = json.dumps(fake_json)
    fake_proc.stderr = ""

    captured_cmd: list[str] = []

    def fake_run(cmd, **kwargs):
        captured_cmd.extend(cmd)
        return fake_proc

    monkeypatch.setattr(inspector_mod.subprocess, "run", fake_run)

    resp = client.post(
        "/api/inspect",
        json={
            "url": "@MyanmarTech",
            "cookies_browser": "chrome",
            "output_dir": str(tmp_path),
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["source_type"] == "channel"
    assert body["channel"] == "Myanmar Tech"
    assert body["total_count"] == 2
    assert len(body["items"]) == 2
    assert "--cookies-from-browser" in captured_cmd
    assert "https://www.youtube.com/@MyanmarTech/videos" in captured_cmd

    first, second = body["items"]
    assert first["id"] == "vid001"
    assert first["duration_string"] == "2:05"
    assert first["already_downloaded"] is True
    assert first["availability"] == "public"

    assert second["id"] == "vid002"
    assert second["duration_string"] == "1:01:05"
    assert second["already_downloaded"] is False
    assert second["availability"] == "members_only"
    assert second["thumbnail"] == "https://i.ytimg.com/vi/vid002/maxres.jpg"


def test_inspect_endpoint_single_video(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_json = {
        "id": "dQw4w9WgXcQ",
        "title": "Single Video Test",
        "uploader": "Test Channel",
        "webpage_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "duration": 212,
        "availability": "public",
    }
    fake_proc = MagicMock(returncode=0, stdout=json.dumps(fake_json), stderr="")
    monkeypatch.setattr(inspector_mod.subprocess, "run", lambda *a, **kw: fake_proc)

    resp = client.post(
        "/api/inspect",
        json={"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "cookies_browser": "none"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["source_type"] == "video"
    assert body["total_count"] == 1
    assert body["items"][0]["id"] == "dQw4w9WgXcQ"
    assert body["items"][0]["duration_string"] == "3:32"


def test_inspect_endpoint_invalid_url_400(client: TestClient) -> None:
    resp = client.post("/api/inspect", json={"url": "not-valid-url", "cookies_browser": "none"})
    assert resp.status_code == 400


def test_inspect_endpoint_null_stdout_surfaces_stderr_and_cookies_tip(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_proc = MagicMock(
        returncode=1,
        stdout="null\n",
        stderr="WARNING: something\nERROR: [youtube] k9W3HVe3PiI: Sign in to confirm you’re not a bot.\n",
    )
    monkeypatch.setattr(inspector_mod.subprocess, "run", lambda *a, **kw: fake_proc)

    resp = client.post(
        "/api/inspect",
        json={"url": "https://www.youtube.com/watch?v=k9W3HVe3PiI", "cookies_browser": "none"},
    )
    assert resp.status_code == 400
    detail = resp.json()["detail"]
    assert "Sign in to confirm" in detail
    assert "Cookies dropdown" in detail


def test_inspect_endpoint_null_stdout_unavailable_video(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_proc = MagicMock(
        returncode=1,
        stdout="null",
        stderr="ERROR: [youtube] xyz123: Video unavailable\n",
    )
    monkeypatch.setattr(inspector_mod.subprocess, "run", lambda *a, **kw: fake_proc)

    resp = client.post(
        "/api/inspect",
        json={"url": "https://www.youtube.com/watch?v=xyz123", "cookies_browser": "none"},
    )
    assert resp.status_code == 400
    detail = resp.json()["detail"]
    assert "Video unavailable" in detail


def test_job_lifecycle_complete_sse_and_api_key_redaction(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    secret_key = "AIzaTOPSECRETKEY_NEVER_LEAK_42"

    def fast_executor(mgr: JobManager, job_id: str, idx: int) -> None:
        out_file = tmp_path / f"video_{idx}.mp4"
        sub_file = tmp_path / f"video_{idx}.my.srt"
        out_file.write_bytes(b"MP4DATA")
        sub_file.write_text("1\n00:00:00,000 --> 00:00:01,000\nမင်္ဂလာပါ\n", encoding="utf-8")

        for st in ("inspect", "download", "merge", "subtitles", "verify"):
            mgr._set_stage(job_id, idx, st, "running")
            mgr._set_stage(job_id, idx, st, "done")

        def _done(job: JobState) -> None:
            it = job.items[idx]
            it.status = "completed"
            it.percent = 100.0
            it.output_file = str(out_file)
            it.subtitle_files = [str(sub_file)]
            it.subtitle_info = "MMSub (AI Whisper + Gemini AI)"

        mgr._mutate(job_id, _done)

    test_mgr = JobManager(item_executor=fast_executor)
    monkeypatch.setattr(main_mod, "job_manager", test_mgr)

    with TestClient(main_mod.app) as c:
        create_resp = c.post(
            "/api/jobs",
            json={
                "source_title": "Demo Channel",
                "source_url": "https://www.youtube.com/@Demo/videos",
                "items": [
                    {
                        "id": "abc1",
                        "title": "Episode 1",
                        "url": "https://www.youtube.com/watch?v=abc1",
                    }
                ],
                "quality": "1080p",
                "subtitle_lang": "my",
                "subtitle_mode": "auto_with_ai_fallback",
                "whisper_model": "base",
                "ai_provider": "gemini",
                "ai_api_key": secret_key,
                "ai_model": "gemini-2.5-flash",
                "embed_subtitles": True,
                "cookies_browser": "none",
                "output_dir": str(tmp_path),
                "use_archive": True,
            },
        )
        assert create_resp.status_code == 201
        assert secret_key not in create_resp.text
        created = create_resp.json()
        assert "ai_api_key" not in created["options"]
        job_id = created["id"]

        deadline = time.time() + 5.0
        final_state = None
        while time.time() < deadline:
            r = c.get(f"/api/jobs/{job_id}")
            assert r.status_code == 200
            assert secret_key not in r.text
            final_state = r.json()
            if final_state["status"] == "completed":
                break
            time.sleep(0.05)

        assert final_state is not None
        assert final_state["status"] == "completed"
        assert "ai_api_key" not in final_state["options"]
        assert final_state["options"]["whisper_model"] == "base"
        assert final_state["options"]["ai_provider"] == "gemini"
        assert final_state["progress"]["completed"] == 1
        assert final_state["progress"]["percent"] == 100.0
        item = final_state["items"][0]
        assert item["status"] == "completed"
        assert item["stages"] == {
            "inspect": "done",
            "download": "done",
            "merge": "done",
            "subtitles": "done",
            "verify": "done",
        }
        assert item["subtitle_info"] == "MMSub (AI Whisper + Gemini AI)"

        # Secret key is cleared from JobManager memory after completion
        assert test_mgr._get_job_api_key(job_id) is None

        list_resp = c.get("/api/jobs")
        assert list_resp.status_code == 200
        assert secret_key not in list_resp.text
        assert list_resp.json()[0]["id"] == job_id

        with c.stream("GET", f"/api/jobs/{job_id}/events") as sse_resp:
            assert sse_resp.status_code == 200
            assert "text/event-stream" in sse_resp.headers["content-type"]
            body = "".join(sse_resp.iter_text())
        assert "event: update" in body
        assert secret_key not in body
        assert f'"id":"{job_id}"' in body or f'"id": "{job_id}"' in body


def test_generate_local_subtitles_endpoint_e2e_mocked_whisper(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    media_dir = tmp_path / "TechSkyEH"
    media_dir.mkdir()
    video = media_dir / "AI Security [k9W3HVe3PiI].mp4"
    video.write_bytes(b"FAKE_LOCAL_MP4")
    config_mod.register_allowed_dir(media_dir)

    secret_key = "sk-secret-local-sub-key"
    captured_api_key: list[str | None] = []

    def fake_transcribe(media_path, output_srt_path, model_size="base", progress_cb=None, **kwargs):
        assert model_size == "tiny"
        Path(output_srt_path).write_text(
            "1\n00:00:00,000 --> 00:00:03,000\nWelcome to AI security\n",
            encoding="utf-8",
        )
        if progress_cb:
            progress_cb(100.0)
        return 1

    def fake_translate(source_srt, target_srt, **kwargs):
        captured_api_key.append(kwargs.get("ai_api_key"))
        target_srt.write_text(
            "1\n00:00:00,000 --> 00:00:03,000\nAI လုံခြုံရေးမှ ကြိုဆိုပါတယ်\n",
            encoding="utf-8",
        )
        return 1, "openai"

    def fake_mux(video_path, subtitle_tracks, ffmpeg_path, **kwargs):
        assert any(lang == "my" for _, lang in subtitle_tracks)
        return True, None

    monkeypatch.setattr(sub_mod, "transcribe_video_to_srt", fake_transcribe)
    monkeypatch.setattr(sub_mod, "translate_srt_file_with_provider", fake_translate)
    monkeypatch.setattr(sub_mod, "mux_subtitles_ffmpeg", fake_mux)
    monkeypatch.setattr(jobs_mod, "detect_ffmpeg", lambda: "ffmpeg.exe")

    real_mgr = JobManager()
    monkeypatch.setattr(main_mod, "job_manager", real_mgr)

    with TestClient(main_mod.app) as c:
        resp = c.post(
            "/api/subtitles/generate",
            json={
                "file_paths": [str(video)],
                "subtitle_lang": "my+en",
                "whisper_model": "tiny",
                "ai_provider": "openai",
                "ai_api_key": secret_key,
                "embed_subtitles": True,
            },
        )
        assert resp.status_code == 201
        assert secret_key not in resp.text
        job = resp.json()
        assert "ai_api_key" not in job["options"]
        job_id = job["id"]

        deadline = time.time() + 5.0
        final_state = None
        while time.time() < deadline:
            r = c.get(f"/api/jobs/{job_id}")
            assert r.status_code == 200
            assert secret_key not in r.text
            final_state = r.json()
            if final_state["status"] in ("completed", "failed"):
                break
            time.sleep(0.05)

        assert final_state is not None
        assert final_state["status"] == "completed"
        assert captured_api_key == [secret_key]
        assert real_mgr._get_job_api_key(job_id) is None

        item = final_state["items"][0]
        assert item["stages"] == {
            "inspect": "done",
            "download": "skipped",
            "merge": "skipped",
            "subtitles": "done",
            "verify": "done",
        }
        assert len(item["subtitle_files"]) == 2
        assert any(p.endswith(".my.srt") for p in item["subtitle_files"])
        assert any(p.endswith(".en.srt") for p in item["subtitle_files"])
        assert item["subtitle_info"] == "MMSub (AI Whisper + OpenAI) · EN (AI Whisper) · embedded"


def test_generate_local_subtitles_rejects_disallowed_and_missing_paths(
    client: TestClient, tmp_path: Path
) -> None:
    # Disallowed system path -> 403
    resp_403 = client.post(
        "/api/subtitles/generate",
        json={
            "file_paths": [r"C:\Windows\win.ini"],
            "subtitle_lang": "my",
            "whisper_model": "tiny",
            "ai_provider": "auto",
            "embed_subtitles": False,
        },
    )
    assert resp_403.status_code == 403

    # Missing file inside allowed dir -> 404
    allowed = tmp_path / "allowed_local"
    allowed.mkdir()
    config_mod.register_allowed_dir(allowed)
    resp_404 = client.post(
        "/api/subtitles/generate",
        json={
            "file_paths": [str(allowed / "nonexistent.mp4")],
            "subtitle_lang": "my",
            "whisper_model": "tiny",
            "ai_provider": "auto",
            "embed_subtitles": False,
        },
    )
    assert resp_404.status_code == 404


def test_job_cancel_marks_remaining_items_cancelled(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    started = threading.Event()

    def blocking_executor(mgr: JobManager, job_id: str, idx: int) -> None:
        mgr._mutate(
            job_id,
            lambda j: setattr(j.items[idx], "status", "running"),
        )
        mgr._set_stage(job_id, idx, "download", "running")
        started.set()
        for _ in range(100):
            if mgr.is_cancelled(job_id):
                raise InterruptedError("Cancelled")
            time.sleep(0.02)

    test_mgr = JobManager(item_executor=blocking_executor)
    monkeypatch.setattr(main_mod, "job_manager", test_mgr)

    with TestClient(main_mod.app) as c:
        resp = c.post(
            "/api/jobs",
            json={
                "source_title": "Cancel Test",
                "source_url": "https://www.youtube.com/@Test",
                "items": [
                    {"id": "v1", "title": "V1", "url": "https://www.youtube.com/watch?v=v1"},
                    {"id": "v2", "title": "V2", "url": "https://www.youtube.com/watch?v=v2"},
                ],
                "quality": "720p",
                "subtitle_lang": "my",
                "subtitle_mode": "auto_with_ai_fallback",
                "embed_subtitles": False,
                "cookies_browser": "none",
                "output_dir": str(tmp_path),
                "use_archive": True,
            },
        )
        assert resp.status_code == 201
        job_id = resp.json()["id"]
        assert started.wait(timeout=3.0)

        cancel_resp = c.post(f"/api/jobs/{job_id}/cancel")
        assert cancel_resp.status_code == 200
        cancelled = cancel_resp.json()
        assert cancelled["status"] == "cancelled"
        assert all(item["status"] == "cancelled" for item in cancelled["items"])


def test_job_not_found_404(client: TestClient) -> None:
    assert client.get("/api/jobs/does-not-exist").status_code == 404
    assert client.post("/api/jobs/does-not-exist/cancel").status_code == 404
    assert client.get("/api/jobs/does-not-exist/events").status_code == 404


def test_downloads_listing_with_paired_subtitles(
    client: TestClient, tmp_path: Path
) -> None:
    video = tmp_path / "Lesson 1 [abc].mp4"
    my_sub = tmp_path / "Lesson 1 [abc].my.srt"
    en_sub = tmp_path / "Lesson 1 [abc].en.srt"
    audio = tmp_path / "Podcast [def].mp3"
    ignored = tmp_path / "notes.txt"

    video.write_bytes(b"1234567890")
    my_sub.write_text("1\n00:00:00,000 --> 00:00:01,000\nမင်္ဂလာပါ\n", encoding="utf-8")
    en_sub.write_text("1\n00:00:00,000 --> 00:00:01,000\nHello\n", encoding="utf-8")
    audio.write_bytes(b"12345")
    ignored.write_text("ignore me", encoding="utf-8")

    resp = client.get("/api/downloads", params={"output_dir": str(tmp_path)})
    assert resp.status_code == 200
    data = resp.json()
    assert data["total_size_bytes"] == 15
    assert len(data["files"]) == 2

    by_name = {f["name"]: f for f in data["files"]}
    assert "Lesson 1 [abc].mp4" in by_name
    assert "Podcast [def].mp3" in by_name
    subs = by_name["Lesson 1 [abc].mp4"]["subtitles"]
    assert [s["lang"] for s in subs] == ["my", "en"]


def test_downloads_folders_discovery(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    videos_root = tmp_path / "Videos"
    tubevault_dir = videos_root / "TubeVault"
    techsky_dir = videos_root / "TechSkyEH"
    empty_dir = videos_root / "EmptyFolder"
    tubevault_dir.mkdir(parents=True)
    techsky_dir.mkdir(parents=True)
    empty_dir.mkdir(parents=True)

    # TubeVault has 1 video with MMSub
    (tubevault_dir / "v1.mp4").write_bytes(b"1234")
    (tubevault_dir / "v1.my.srt").write_text("1\n00:00:00,000 --> 00:00:01,000\nမင်္ဂလာပါ\n", encoding="utf-8")

    # TechSkyEH has 2 videos, 1 missing MMSub
    (techsky_dir / "ep1.mp4").write_bytes(b"1234")
    (techsky_dir / "ep1.my.srt").write_text("1\n00:00:00,000 --> 00:00:01,000\nမင်္ဂလာပါ\n", encoding="utf-8")
    (techsky_dir / "ep2.mp4").write_bytes(b"1234")

    monkeypatch.setattr(main_mod, "get_default_output_dir", lambda: tubevault_dir)
    monkeypatch.setattr(main_mod, "get_videos_root", lambda: videos_root)

    resp = client.get("/api/downloads/folders")
    assert resp.status_code == 200
    folders = resp.json()["folders"]
    names = [f["name"] for f in folders]
    assert names == ["TubeVault", "TechSkyEH"]
    assert "EmptyFolder" not in names

    by_name = {f["name"]: f for f in folders}
    assert by_name["TubeVault"]["video_count"] == 1
    assert by_name["TubeVault"]["missing_mmsub_count"] == 0
    assert by_name["TechSkyEH"]["video_count"] == 2
    assert by_name["TechSkyEH"]["missing_mmsub_count"] == 1


def test_file_stream_and_vtt_endpoints_and_security(
    client: TestClient, tmp_path: Path
) -> None:
    allowed_dir = tmp_path / "vault_stream"
    allowed_dir.mkdir()
    outside_dir = tmp_path / "secret_stream"
    outside_dir.mkdir()

    mp4_file = allowed_dir / "clip.mp4"
    mp4_file.write_bytes(b"\x00\x00\x00\x18ftypmp42FAKEVIDEO")

    srt_file = allowed_dir / "clip.my.srt"
    srt_file.write_text(
        "1\n00:00:00,500 --> 00:00:02,250\nမင်္ဂလာပါ TubeVault\n",
        encoding="utf-8",
    )

    secret_file = outside_dir / "secret.srt"
    secret_file.write_text("1\n00:00:00,000 --> 00:00:01,000\nSECRET\n", encoding="utf-8")

    config_mod.register_allowed_dir(allowed_dir)

    # Stream video inline (NO forced attachment)
    stream_resp = client.get("/api/files/stream", params={"path": str(mp4_file)})
    assert stream_resp.status_code == 200
    assert stream_resp.headers["content-type"].startswith("video/mp4")
    assert "attachment" not in stream_resp.headers.get("content-disposition", "").lower()
    assert stream_resp.content == b"\x00\x00\x00\x18ftypmp42FAKEVIDEO"

    # WebVTT conversion with Myanmar Unicode
    vtt_resp = client.get("/api/files/vtt", params={"path": str(srt_file)})
    assert vtt_resp.status_code == 200
    assert "text/vtt" in vtt_resp.headers["content-type"]
    vtt_text = vtt_resp.content.decode("utf-8")
    assert vtt_text.startswith("WEBVTT\n\n")
    assert "00:00:00.500 --> 00:00:02.250" in vtt_text
    assert "မင်္ဂလာပါ TubeVault" in vtt_text

    # Disallowed paths strictly blocked with 403
    assert client.get("/api/files/stream", params={"path": str(secret_file)}).status_code == 403
    assert client.get("/api/files/vtt", params={"path": str(secret_file)}).status_code == 403
    assert client.get("/api/files/stream", params={"path": r"C:\Windows\win.ini"}).status_code == 403
    assert client.get("/api/files/vtt", params={"path": r"C:\Windows\win.ini"}).status_code == 403


def test_file_download_allowed_and_path_traversal_blocked(
    client: TestClient, tmp_path: Path
) -> None:
    allowed_dir = tmp_path / "vault"
    allowed_dir.mkdir()
    outside_dir = tmp_path / "secret"
    outside_dir.mkdir()

    allowed_file = allowed_dir / "demo.my.srt"
    allowed_file.write_text("မင်္ဂလာပါ", encoding="utf-8")

    secret_file = outside_dir / "secret.txt"
    secret_file.write_text("TOP_SECRET", encoding="utf-8")

    config_mod.register_allowed_dir(allowed_dir)

    ok_resp = client.get("/api/files/download", params={"path": str(allowed_file)})
    assert ok_resp.status_code == 200
    assert ok_resp.content.decode("utf-8") == "မင်္ဂလာပါ"

    missing_resp = client.get("/api/files/download", params={"path": str(allowed_dir / "missing.mp4")})
    assert missing_resp.status_code == 404

    outside_resp = client.get("/api/files/download", params={"path": str(secret_file)})
    assert outside_resp.status_code == 403

    traversal_path = f"{allowed_dir}\\..\\secret\\secret.txt"
    trav_resp = client.get("/api/files/download", params={"path": traversal_path})
    assert trav_resp.status_code == 403

    sys_resp = client.get(
        "/api/files/download",
        params={"path": r"C:\Windows\win.ini"},
    )
    assert sys_resp.status_code == 403


def test_real_pipeline_skips_archived_item(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / "archive.txt").write_text("youtube skip01\n", encoding="utf-8")
    real_mgr = JobManager()
    monkeypatch.setattr(main_mod, "job_manager", real_mgr)

    with TestClient(main_mod.app) as c:
        resp = c.post(
            "/api/jobs",
            json={
                "source_title": "Archive Skip Test",
                "source_url": "https://www.youtube.com/watch?v=skip01",
                "items": [
                    {
                        "id": "skip01",
                        "title": "Already Downloaded Video",
                        "url": "https://www.youtube.com/watch?v=skip01",
                    }
                ],
                "quality": "1080p",
                "subtitle_lang": "my",
                "subtitle_mode": "auto_with_ai_fallback",
                "embed_subtitles": True,
                "cookies_browser": "none",
                "output_dir": str(tmp_path),
                "use_archive": True,
            },
        )
        assert resp.status_code == 201
        job_id = resp.json()["id"]

        deadline = time.time() + 5.0
        state = None
        while time.time() < deadline:
            state = c.get(f"/api/jobs/{job_id}").json()
            if state["status"] == "completed":
                break
            time.sleep(0.05)

        assert state is not None
        assert state["status"] == "completed"
        assert state["progress"]["skipped"] == 1
        item = state["items"][0]
        assert item["status"] == "skipped"
        assert item["stages"] == {
            "inspect": "done",
            "download": "skipped",
            "merge": "skipped",
            "subtitles": "skipped",
            "verify": "skipped",
        }


def test_build_yt_dlp_download_command_options(tmp_path: Path) -> None:
    cmd_1080 = jobs_mod.build_yt_dlp_download_command(
        item_url="https://www.youtube.com/watch?v=abc",
        output_dir=tmp_path,
        quality="1080p",
        cookies_browser="edge",
        use_archive=True,
        ffmpeg_path="C:\\ffmpeg\\bin\\ffmpeg.exe",
    )
    assert "--ffmpeg-location" in cmd_1080
    assert "--cookies-from-browser" in cmd_1080
    assert "edge" in cmd_1080
    assert "--download-archive" in cmd_1080
    assert "--merge-output-format" in cmd_1080

    cmd_audio = jobs_mod.build_yt_dlp_download_command(
        item_url="https://www.youtube.com/watch?v=abc",
        output_dir=tmp_path,
        quality="audio",
        cookies_browser="none",
        use_archive=False,
        ffmpeg_path="C:\\ffmpeg\\bin\\ffmpeg.exe",
    )
    assert "-x" in cmd_audio
    assert "m4a" in cmd_audio
    assert "--download-archive" not in cmd_audio
    assert "--cookies-from-browser" not in cmd_audio


def test_cors_headers_for_vite_dev_and_github_pages(client: TestClient) -> None:
    resp_vite = client.get("/api/health", headers={"Origin": "http://localhost:5173"})
    assert resp_vite.status_code == 200
    assert resp_vite.headers.get("access-control-allow-origin") == "http://localhost:5173"

    # GitHub Pages live site preflight OPTIONS
    preflight = client.options(
        "/api/subtitles/generate",
        headers={
            "Origin": "https://chanmyae-cpu.github.io",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert preflight.status_code == 200
    assert preflight.headers.get("access-control-allow-origin") == "https://chanmyae-cpu.github.io"

    # Regex match for any *.github.io origin
    resp_other_gh = client.get("/api/health", headers={"Origin": "https://demo-user.github.io"})
    assert resp_other_gh.status_code == 200
    assert resp_other_gh.headers.get("access-control-allow-origin") == "https://demo-user.github.io"

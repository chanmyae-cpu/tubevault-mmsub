"""API, URL normalization, job lifecycle, cancellation, SSE, and path safety tests."""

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
from app.inspector import InspectError, normalize_youtube_url
from app.jobs import JobManager
from app.models import JobState


@pytest.fixture()
def client() -> TestClient:
    return TestClient(main_mod.app)


def test_health_endpoint(client: TestClient) -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["version"] == "1.1.0"
    assert data["repo_url"] == "https://github.com/chanmyae-cpu/tubevault-mmsub"
    assert data["pages_url"] == "https://chanmyae-cpu.github.io/tubevault-mmsub/"
    assert isinstance(data["yt_dlp"], str) and len(data["yt_dlp"]) > 0
    assert data["ffmpeg"] is None or isinstance(data["ffmpeg"], str)
    assert "TubeVault" in data["default_output_dir"]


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


def test_job_lifecycle_complete_and_sse(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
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
            it.subtitle_info = "MMSub (translated, 1 cues)"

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
                "subtitle_mode": "auto_with_translate_fallback",
                "embed_subtitles": True,
                "cookies_browser": "none",
                "output_dir": str(tmp_path),
                "use_archive": True,
            },
        )
        assert create_resp.status_code == 201
        created = create_resp.json()
        job_id = created["id"]

        # Wait briefly for daemon worker to complete
        deadline = time.time() + 5.0
        final_state = None
        while time.time() < deadline:
            r = c.get(f"/api/jobs/{job_id}")
            assert r.status_code == 200
            final_state = r.json()
            if final_state["status"] == "completed":
                break
            time.sleep(0.05)

        assert final_state is not None
        assert final_state["status"] == "completed"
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
        assert item["subtitle_info"] == "MMSub (translated, 1 cues)"

        # List jobs returns newest first
        list_resp = c.get("/api/jobs")
        assert list_resp.status_code == 200
        assert list_resp.json()[0]["id"] == job_id

        # SSE endpoint emits initial update event and closes on terminal status
        with c.stream("GET", f"/api/jobs/{job_id}/events") as sse_resp:
            assert sse_resp.status_code == 200
            assert "text/event-stream" in sse_resp.headers["content-type"]
            body = "".join(sse_resp.iter_text())
        assert "event: update" in body
        assert f'"id":"{job_id}"' in body or f'"id": "{job_id}"' in body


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
                "subtitle_mode": "auto_with_translate_fallback",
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

    # Allowed file download succeeds
    ok_resp = client.get("/api/files/download", params={"path": str(allowed_file)})
    assert ok_resp.status_code == 200
    assert ok_resp.content.decode("utf-8") == "မင်္ဂလာပါ"

    # Missing file inside allowed dir returns 404
    missing_resp = client.get("/api/files/download", params={"path": str(allowed_dir / "missing.mp4")})
    assert missing_resp.status_code == 404

    # Direct outside path blocked with 403
    outside_resp = client.get("/api/files/download", params={"path": str(secret_file)})
    assert outside_resp.status_code == 403

    # Relative path traversal escaping allowed_dir blocked with 403
    traversal_path = f"{allowed_dir}\\..\\secret\\secret.txt"
    trav_resp = client.get("/api/files/download", params={"path": traversal_path})
    assert trav_resp.status_code == 403

    # System file blocked with 403
    sys_resp = client.get(
        "/api/files/download",
        params={"path": r"C:\Windows\System32\drivers\etc\hosts"},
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
                "subtitle_mode": "auto_with_translate_fallback",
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


def test_cors_headers_for_vite_dev(client: TestClient) -> None:
    resp = client.get("/api/health", headers={"Origin": "http://localhost:5173"})
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "http://localhost:5173"


def test_cors_headers_for_github_pages(client: TestClient) -> None:
    origin = "https://chanmyae-cpu.github.io"
    resp = client.get("/api/health", headers={"Origin": origin})
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == origin
    assert resp.headers.get("access-control-allow-credentials") == "true"

    # Wildcard GitHub Pages subdomain regex also allowed
    other_pages = "https://demo-user.github.io"
    preflight = client.options(
        "/api/inspect",
        headers={
            "Origin": other_pages,
            "Access-Control-Request-Method": "POST",
        },
    )
    assert preflight.status_code == 200
    assert preflight.headers.get("access-control-allow-origin") == other_pages

    # Unrelated external origin is not granted CORS access
    denied = client.get("/api/health", headers={"Origin": "https://untrusted.example.com"})
    assert denied.status_code == 200
    assert denied.headers.get("access-control-allow-origin") is None


def test_openapi_metadata_and_tags(client: TestClient) -> None:
    resp = client.get("/openapi.json")
    assert resp.status_code == 200
    spec = resp.json()

    assert spec["info"]["title"] == "TubeVault MMSub API"
    assert spec["info"]["version"] == "1.1.0"
    assert spec["info"].get("summary")
    assert spec["info"].get("description")

    tag_names = [t["name"] for t in spec.get("tags", [])]
    assert tag_names == ["System", "Inspect", "Workflow Jobs", "Library"]

    paths = spec["paths"]
    assert paths["/api/health"]["get"]["tags"] == ["System"]
    assert paths["/api/inspect"]["post"]["tags"] == ["Inspect"]
    assert paths["/api/jobs"]["post"]["tags"] == ["Workflow Jobs"]
    assert paths["/api/downloads"]["get"]["tags"] == ["Library"]



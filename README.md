# TubeVault MMSub

**A modern YouTube channel, playlist, and video downloader & AI Myanmar Subtitle (`MMSub` / `.my.srt`) studio with local AI Whisper speech-to-text, Gemini / OpenAI / Free Burmese AI translation, an in-browser MMSub Cinema Player, and live GitHub Pages + GitHub Actions Cloud Mode.**

### Live Website: **[https://chanmyae-cpu.github.io/tubevault-mmsub/](https://chanmyae-cpu.github.io/tubevault-mmsub/)**

[![Live Website](https://img.shields.io/badge/Live%20Website-GitHub%20Pages-10b981?logo=githubpages&logoColor=white)](https://chanmyae-cpu.github.io/tubevault-mmsub/)
[![CI](https://github.com/chanmyae-cpu/tubevault-mmsub/actions/workflows/ci.yml/badge.svg)](https://github.com/chanmyae-cpu/tubevault-mmsub/actions/workflows/ci.yml)
[![Deploy GitHub Pages](https://github.com/chanmyae-cpu/tubevault-mmsub/actions/workflows/pages.yml/badge.svg)](https://github.com/chanmyae-cpu/tubevault-mmsub/actions/workflows/pages.yml)
![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![Node 20](https://img.shields.io/badge/Node-20-339933?logo=node.js&logoColor=white)
![AI Whisper](https://img.shields.io/badge/AI%20Whisper-faster--whisper-8b5cf6)
![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)

---

## Key Features

- **AI Whisper + Gemini / OpenAI / Free Burmese Translation (`MMSub`)** — Guaranteed Myanmar subtitles even when YouTube has no captions or blocks caption downloads:
  - **3-Tier Subtitle Strategies**:
    1. **`Auto + AI Whisper Fallback`** *(Recommended)* — Pulls YouTube Myanmar captions first; if unavailable, translates YouTube English captions into Burmese; if YouTube captions are missing or blocked, automatically runs local **`faster-whisper`** speech-to-text on the video audio and translates into UTF-8 Burmese `.my.srt`.
    2. **`AI Whisper + AI Translate`** — 100% offline speech-to-text (`tiny` / `base` / `small`, safe CPU `int8` or CUDA auto-detection) + AI Burmese translation for any video.
    3. **`YouTube Captions Only`** — Uses YouTube's native/auto captions directly.
  - **Flexible AI Burmese Translators (`auto` / `gemini` / `openai` / `google_free`)**:
    - **Gemini AI** (`gemini-2.5-flash` via `GEMINI_API_KEY` or per-job UI key) — natural Burmese subtitles that preserve technical terms, commands, and exact cue timing.
    - **OpenAI** (`gpt-4o-mini` via `OPENAI_API_KEY` or per-job UI key).
    - **Free AI Translator (`google_free`)** — works out of the box with **zero API key required**, and acts as an automatic fallback if a cloud API hits quota or network errors.
    - **Key Privacy**: API keys entered in the UI are never logged, persisted to job state, or returned by any API/SSE endpoint.
  - **FFmpeg Soft-Subtitle Embedding** — Optionally muxes `mov_text` soft subtitle tracks (`language=mya` / `eng`) into `.mp4` while keeping standalone `.my.srt` / `.en.srt` files for universal player compatibility (VLC, MPV, IINA, PotPlayer).
- **Generate AI MMSub on Existing Video Libraries (e.g., `TechSkyEH`)** — Already have downloaded `.mp4` folders under `~/Videos` (such as `TechSkyEH` or `TubeVault`)? TubeVault auto-discovers your local video folders, highlights how many videos are missing `.my.srt`, and lets you click **Generate AI MMSub** on a single video or batch-generate subtitles for all missing videos with live progress tracking.
- **Built-in MMSub Cinema Video Player** — Click **Watch with MMSub** on any library video to open an in-browser dark Cinema Player streaming the local video (`GET /api/files/stream`) with live Burmese (`Noto Sans Myanmar`) and English WebVTT subtitles (`GET /api/files/vtt`).
- **Live GitHub Pages Dual Mode (Local Engine + GitHub Actions Cloud Mode)** — Open **[https://chanmyae-cpu.github.io/tubevault-mmsub/](https://chanmyae-cpu.github.io/tubevault-mmsub/)** anywhere:
  - **Local AI Engine Mode**: Connect automatically to your local engine at `http://127.0.0.1:8000` (CORS-enabled for `https://chanmyae-cpu.github.io`) or point the **Engine URL** setting at any custom host/tunnel.
  - **GitHub Actions Cloud Mode**: No local setup required — browse recent cloud runs live, open the one-click GitHub Actions runner, or dispatch `yt-download.yml` directly from the **Cloud / Repo** tab with AI Whisper enabled.
- **Channel, Playlist & Video Post Browser** — Paste any YouTube `@Handle`, channel, playlist, or video URL to inspect posts before downloading (`1080p MP4`, `720p MP4`, `Best up to 4K`, or `Audio Only M4A`), with search, availability badges, resume archive (`archive.txt`), optional local browser cookies, and a live 5-stage SSE workflow pipeline (`Inspect` → `Download` → `Merge` → `Myanmar Subs` → `Verify`).

---

## Connecting the Live Website (Dual Mode)

The live web interface at **[https://chanmyae-cpu.github.io/tubevault-mmsub/](https://chanmyae-cpu.github.io/tubevault-mmsub/)** works in two modes — switch anytime from the **Cloud / Repo** tab:

### Mode A: Local AI Engine (Fastest, Unlimited, Local Library & Cinema Player)
1. Start the local backend once on your machine using `start.bat` (Windows), `./start.sh` (macOS/Linux), `python run.py`, or `docker compose up --build`.
2. Open either `http://127.0.0.1:8000` **or** the live website at `https://chanmyae-cpu.github.io/tubevault-mmsub/`.
3. The live site automatically connects to `http://127.0.0.1:8000` (you can also set a custom local/LAN/tunnel Engine URL in **Cloud / Repo** → **Engine URL** and click **Test Connection / Reconnect**).
4. Inspect channels, download videos, generate AI Whisper MMSub on existing folders like `TechSkyEH`, and watch videos with Burmese subtitles directly in the browser.

### Mode B: GitHub Actions Cloud Mode (Zero Local Setup)
1. Open **[https://chanmyae-cpu.github.io/tubevault-mmsub/](https://chanmyae-cpu.github.io/tubevault-mmsub/)** and switch to the **Cloud / Repo** tab.
2. View recent public cloud runs immediately (no token needed), click **Open GitHub Actions Runner** to run in GitHub's UI, or enter an optional browser-only GitHub Personal Access Token (`actions:write`) to dispatch **`yt-download.yml`** directly from the page.
3. GitHub Actions downloads the video(s), runs local `faster-whisper` AI speech-to-text if captions are missing, translates into Burmese `.my.srt` (using your optional `GEMINI_API_KEY` repository secret or free fallback), embeds soft subtitles, and packages everything as a downloadable artifact.

---

## Generating AI MMSub for Existing Video Libraries (e.g., `TechSkyEH`)

1. Start TubeVault locally and open the **Library** tab.
2. Click any auto-discovered folder chip from `~/Videos` (for example **`TechSkyEH`** or **`TubeVault`**) — each chip shows total videos and how many are missing `.my.srt`.
3. Choose your **Whisper Model** (`tiny` for speed, `base` for balanced accuracy, `small` for highest accuracy), **AI Translator** (`Auto`, `Gemini AI`, `OpenAI`, or `Free Translator`), and whether to **Embed in MP4**.
4. Click **Generate AI MMSub** on an individual video card — or **Generate AI MMSub for Missing (N)** to batch-process the folder.
5. Watch live transcription, Burmese translation, and FFmpeg soft-sub muxing in **Workflow Queue**, then return to **Library** and click **Watch with MMSub** to preview your video in the Cinema Player!

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Backend & AI** | Python 3.12, FastAPI, Uvicorn, `faster-whisper` (CTranslate2), `yt-dlp`, FFmpeg, Deno, `httpx`, SSE |
| **AI Translators** | Google Gemini API (`gemini-2.5-flash`), OpenAI API (`gpt-4o-mini`), Free Burmese Fallback |
| **Frontend** | React 18, TypeScript, Vite, Tailwind CSS (`Plus Jakarta Sans`, `Noto Sans Myanmar`, `JetBrains Mono`) |
| **Container** | Multi-stage Docker (`node:20-alpine` → `python:3.12-slim` + `ffmpeg` + `libgomp1` + `deno` + `faster-whisper`) |
| **CI / Hosting** | GitHub Pages (`pages.yml`), GitHub Actions CI (`ci.yml`), Cloud AI Downloader (`yt-download.yml`) |

---

## Quick Start (Local Installation)

### Prerequisites

- **Python 3.12+**
- **Node.js 20+** (only needed when rebuilding `frontend/dist`)
- **FFmpeg** (for merging video/audio, Whisper audio extraction, and soft-subtitle muxing; on Windows, TubeVault auto-detects `winget`-installed `Gyan.FFmpeg`)
- **Deno** (recommended by modern `yt-dlp` for YouTube signature/JS extraction)

### Option 1: One-Click Launch (Recommended)

**Windows:**
```bat
start.bat
```

**macOS / Linux:**
```bash
chmod +x start.sh
./start.sh
```

The launcher checks Python dependencies (including `faster-whisper`), builds `frontend/dist` if missing, starts FastAPI at **`http://127.0.0.1:8000`**, and opens your browser.

### Option 2: Manual Development Mode

Run the backend and Vite dev server in two terminals (Vite proxies `/api/*` to `http://127.0.0.1:8000`):

```bash
# Terminal 1 — Backend API
pip install -r backend/requirements.txt
python run.py

# Terminal 2 — Frontend Dev Server (http://localhost:5173)
cd frontend
npm install
npm run dev
```

To build production bundles:

```bash
cd frontend
npm ci
npx tsc --noEmit
npm run build                               # Local FastAPI bundle (./)
VITE_BASE_PATH=/tubevault-mmsub/ npm run build  # GitHub Pages bundle
```

---

## Docker Usage

Build and start the full stack (including `faster-whisper`, FFmpeg, `libgomp1`, and Deno) with Docker Compose:

```bash
docker compose up --build
```

Then open **`http://localhost:8000`** (or connect from `https://chanmyae-cpu.github.io/tubevault-mmsub/`).

- Downloaded videos, `.my.srt` subtitles, and `archive.txt` persist to `./downloads` (mounted at `/downloads`).
- Whisper models downloaded by `faster-whisper` are cached in `/cache/huggingface` (you can mount a host volume to avoid re-downloading models across container rebuilds).

Or run directly with Docker:

```bash
docker build -t tubevault-mmsub .
docker run --rm -p 8000:8000 \
  -e GEMINI_API_KEY="$GEMINI_API_KEY" \
  -v "$(pwd)/downloads:/downloads" \
  -v "tubevault-hf-cache:/cache/huggingface" \
  tubevault-mmsub
```

---

## GitHub Actions Workflows

This repository ships with three workflows in `.github/workflows/`:

### 1. Deploy GitHub Pages ([`pages.yml`](.github/workflows/pages.yml))

Automatically builds the React + Vite frontend with `VITE_BASE_PATH=/tubevault-mmsub/` and deploys it to **[https://chanmyae-cpu.github.io/tubevault-mmsub/](https://chanmyae-cpu.github.io/tubevault-mmsub/)** on every push to `main` (and via manual `workflow_dispatch`).

### 2. Continuous Integration ([`ci.yml`](.github/workflows/ci.yml))

Runs automatically on every push and pull request to `main` / `master`:
- **Backend job (Python 3.12):** installs FFmpeg, `libgomp1`, and `backend/requirements.txt`, then runs the full `pytest` suite.
- **Frontend job (Node 20):** runs `npm ci`, `npx tsc --noEmit`, the default `npm run build`, AND verifies the GitHub Pages build (`VITE_BASE_PATH=/tubevault-mmsub/ npm run build`).

### 3. Cloud YouTube AI MMSub Downloader ([`yt-download.yml`](.github/workflows/yt-download.yml))

Run YouTube downloads + AI Whisper Myanmar subtitles directly on GitHub-hosted runners and retrieve the video(s) + `.my.srt` files as a downloadable artifact:

1. Open **Actions** → **YouTube MMSub Downloader** → **Run workflow** (or dispatch from the live site's **Cloud / Repo** tab).
2. Configure inputs:
   - **`url`** — YouTube video, playlist, or channel URL (or `@Handle`).
   - **`quality`** — `1080p`, `720p`, or `audio`.
   - **`subtitle_lang`** — `my` (Myanmar MMSub), `en`, `my+en`, or `none`.
   - **`max_items`** — `1` to `10` (caps channel/playlist batch size).
   - **`embed_subtitles`** — Embed soft subtitles into `.mp4` while keeping standalone `.srt` files (`true` by default).
   - **`use_ai_whisper`** — Run local `faster-whisper` speech-to-text when YouTube captions are missing or blocked (`true` by default).
   - **`whisper_model`** — `tiny` (fastest) or `base` (balanced accuracy, default).
3. *(Optional)* Add a **`GEMINI_API_KEY`** secret in **Repository Settings → Secrets and variables → Actions** for Gemini AI Burmese translation (otherwise falls back automatically to free Google Translate).
4. Download the **`tubevault-download-<run_number>`** artifact from the workflow summary page (retained for 7 days).

---

## API Overview

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Returns service status, `yt-dlp` version, `ffmpeg`, `whisper_available`, `whisper_device`, and configured AI translators |
| `POST` | `/api/inspect` | Inspects a channel, playlist, or video URL and marks items present in `archive.txt` |
| `POST` | `/api/jobs` | Creates and starts a background download + AI Whisper / Myanmar subtitle job |
| `POST` | `/api/subtitles/generate` | Generates AI Whisper + Burmese `.my.srt` subtitles (and optional MP4 soft-sub mux) for existing local video files |
| `GET` | `/api/jobs` | Lists all jobs (newest first) |
| `GET` | `/api/jobs/{job_id}` | Returns current `JobState`, per-item 5-stage progress, and logs |
| `POST` | `/api/jobs/{job_id}/cancel` | Cancels a running job and terminates active subprocesses cleanly |
| `GET` | `/api/jobs/{job_id}/events` | Server-Sent Events (`text/event-stream`) live updates for a job |
| `GET` | `/api/downloads` | Lists downloaded media files and paired `.my.srt` / `.en.srt` subtitle files |
| `GET` | `/api/downloads/folders` | Discovers local video folders (e.g., `TubeVault`, `TechSkyEH`) with video and missing-MMSub counts |
| `GET` | `/api/files/stream` | Streams an allowed video inline for the in-browser MMSub Cinema Player |
| `GET` | `/api/files/vtt` | Converts an allowed UTF-8 `.srt` subtitle file to WebVTT (`text/vtt`) for live HTML5 `<track>` playback |
| `GET` | `/api/files/download` | Downloads a validated media or subtitle file from an allowed directory |

---

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `127.0.0.1` (`0.0.0.0` in Docker) | Bind address for Uvicorn |
| `PORT` | `8000` | HTTP port for the web app and API |
| `FFMPEG_LOCATION` | *(auto-detected)* | Explicit path to `ffmpeg` executable or directory |
| `TUBEVAULT_OUTPUT_DIR` | `~/Videos/TubeVault` (`/downloads` in Docker) | Default download destination folder |
| `GEMINI_API_KEY` | *(optional)* | Google Gemini API key for AI Burmese subtitle translation |
| `OPENAI_API_KEY` | *(optional)* | OpenAI API key for AI Burmese subtitle translation |
| `HF_HOME` | *(HuggingFace default / `/cache/huggingface` in Docker)* | Cache directory for downloaded `faster-whisper` models |

---

## Running Tests

```bash
# Backend unit & API tests
cd backend
pytest -v

# Frontend type-check & production builds
cd frontend
npx tsc --noEmit
npm run build
VITE_BASE_PATH=/tubevault-mmsub/ npm run build
```

---

## Responsible Use Notice

TubeVault MMSub is intended for personal offline viewing, accessibility (Burmese subtitles), and archiving content you own or have permission to download. Please respect content creators' copyrights, licensing terms, and YouTube's Terms of Service. Browser cookie integration and local AI Whisper transcription run strictly on your local machine; API keys are never persisted or logged.

---

## License

Released under the [MIT License](LICENSE).

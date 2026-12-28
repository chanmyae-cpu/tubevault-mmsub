# TubeVault MMSub

**A modern YouTube channel, playlist, and video downloader web application with first-class Myanmar (`mmsub` / `.my.srt`) subtitle support and a live 5-stage visual workflow pipeline.**

[![CI](https://github.com/chanmyae-cpu/tubevault-mmsub/actions/workflows/ci.yml/badge.svg)](https://github.com/chanmyae-cpu/tubevault-mmsub/actions/workflows/ci.yml)
![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![Node 20](https://img.shields.io/badge/Node-20-339933?logo=node.js&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)

---

## Key Features

- **Channel, Playlist & Video Post Browser** — Paste any YouTube channel (`@Handle`, `youtube.com/@handle`), playlist, or single video URL to inspect all posts before downloading. View thumbnails, durations, upload dates, and availability badges (`Public`, `Members Only`, `Downloaded`), with instant search and filtering.
- **Selective or Whole-Channel Downloads** — Pick individual posts with checkboxes or launch a one-click **Whole Channel / Playlist** download in `1080p MP4`, `720p MP4`, `Best up to 4K`, or `Audio Only (M4A)`.
- **Myanmar Subtitles (`MMSub` / `.my.srt`)** — Built specifically for Burmese viewers:
  - Pulls native or auto-generated YouTube Myanmar captions when available.
  - **Automatic English-to-Burmese Translation Fallback**: when YouTube has no Myanmar captions, TubeVault fetches English captions, deduplicates rolling auto-caption lines, translates cue text cleanly into UTF-8 Burmese (`.my.srt`), and saves standalone `.srt` files.
  - **Soft-Subtitle Embedding**: optionally muxes `mov_text` soft subtitle tracks (`language=mya` / `eng`) into the `.mp4` via FFmpeg while keeping external `.my.srt` files alongside for universal player compatibility (VLC, MPV, IINA, PotPlayer).
- **Live 5-Stage Visual Workflow Pipeline** — Streamed in real time via Server-Sent Events (SSE) for every queued item:
  1. `Inspect` — Validate stream metadata & archive status
  2. `Download` — Live progress percentage, speed, and ETA via `yt-dlp`
  3. `Merge (FFmpeg)` — Mux crisp video + audio streams into `.mp4`
  4. `Myanmar Subs` — Fetch YouTube captions or run auto-translate fallback + embed
  5. `Verify` — Confirm playable output & register in resume archive
- **Resume Archive (`archive.txt`)** — Tracks completed video IDs inside your output folder so re-running a channel download skips everything you already saved.
- **Built-in Library** — Browse downloaded media, inspect paired `.my.srt` / `.en.srt` subtitle pills, and download files directly from the browser.
- **Local Browser Cookies Support** — Optional `--cookies-from-browser` selector (`Chrome`, `Edge`, `Firefox`, `Brave`) for age-restricted or member-accessible videos you are signed into locally.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Backend** | Python 3.12, FastAPI, Uvicorn, `yt-dlp`, FFmpeg, Deno (JS challenge solver), SSE |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS (`Plus Jakarta Sans`, `Noto Sans Myanmar`, `JetBrains Mono`) |
| **Container** | Multi-stage Docker (`node:20-alpine` → `python:3.12-slim` + `ffmpeg` + `deno`) |
| **CI / Cloud** | GitHub Actions (`ci.yml` test/build pipeline & `yt-download.yml` manual cloud downloader) |

---

## Quick Start

### Prerequisites

- **Python 3.12+**
- **Node.js 20+** (only needed the first time to build `frontend/dist`)
- **FFmpeg** (for merging video/audio and embedding soft subtitles; on Windows, TubeVault also auto-detects `winget`-installed `Gyan.FFmpeg`)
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

The launcher automatically checks Python dependencies, builds `frontend/dist` if it does not exist yet, starts the FastAPI server at **`http://127.0.0.1:8000`**, and opens your browser.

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

To build the production UI bundle served directly by `python run.py`:

```bash
cd frontend
npm ci
npx tsc --noEmit
npm run build
```

---

## Docker Usage

Build and start the full stack with Docker Compose:

```bash
docker compose up --build
```

Then open **`http://localhost:8000`**.

- Downloaded videos, `.my.srt` subtitles, and `archive.txt` are persisted to `./downloads` on your host (mounted at `/downloads` inside the container).
- Override the exposed port with `PORT=8080 docker compose up --build`.

Or build/run directly with Docker:

```bash
docker build -t tubevault-mmsub .
docker run --rm -p 8000:8000 -v "$(pwd)/downloads:/downloads" tubevault-mmsub
```

---

## GitHub Actions Workflows

This repository ships with two ready-to-use workflows in `.github/workflows/`:

### 1. Continuous Integration ([`ci.yml`](.github/workflows/ci.yml))

Runs automatically on every push and pull request to `main` / `master`:
- **Backend job (Python 3.12):** installs FFmpeg and `backend/requirements.txt`, then runs the full `pytest` suite.
- **Frontend job (Node 20):** runs `npm ci`, `npx tsc --noEmit`, and `npm run build`, verifying `frontend/dist/index.html`.

### 2. Cloud YouTube MMSub Downloader ([`yt-download.yml`](.github/workflows/yt-download.yml))

Run YouTube downloads directly on GitHub-hosted runners and retrieve the video(s) + Myanmar `.my.srt` subtitles as a downloadable GitHub Actions Artifact — no local installation required!

1. Open your repository on GitHub → **Actions** → **YouTube MMSub Downloader**.
2. Click **Run workflow** and configure:
   - **`url`** — YouTube video, playlist, or channel URL (or `@Handle`).
   - **`quality`** — `1080p`, `720p`, or `audio`.
   - **`subtitle_lang`** — `my` (Myanmar MMSub), `en`, `my+en`, or `none`.
   - **`max_items`** — `1` to `10` (caps channel/playlist batch size).
   - **`embed_subtitles`** — Embed soft subtitles into `.mp4` while keeping standalone `.srt` files (`true` by default).
3. Once complete, download the **`tubevault-download-<run_number>`** artifact from the workflow summary page (retained for 7 days).

---

## API Overview

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Returns service status, `yt-dlp` version, detected `ffmpeg` path, and default output directory |
| `POST` | `/api/inspect` | Inspects a channel, playlist, or video URL and marks items present in `archive.txt` |
| `POST` | `/api/jobs` | Creates and starts a background download + Myanmar subtitle job |
| `GET` | `/api/jobs` | Lists all jobs (newest first) |
| `GET` | `/api/jobs/{job_id}` | Returns current `JobState`, per-item 5-stage progress, and logs |
| `POST` | `/api/jobs/{job_id}/cancel` | Cancels a running job and terminates active subprocesses cleanly |
| `GET` | `/api/jobs/{job_id}/events` | Server-Sent Events (`text/event-stream`) live updates for a job |
| `GET` | `/api/downloads` | Lists downloaded media files and paired `.srt` subtitle files |
| `GET` | `/api/files/download` | Streams a validated file from an allowed download directory |

---

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `127.0.0.1` (`0.0.0.0` in Docker) | Bind address for Uvicorn |
| `PORT` | `8000` | HTTP port for the web app and API |
| `FFMPEG_LOCATION` | *(auto-detected)* | Explicit path to `ffmpeg` executable or directory |
| `TUBEVAULT_OUTPUT_DIR` | `~/Videos/TubeVault` (`/downloads` in Docker) | Default download destination folder |

---

## Running Tests

```bash
# Backend unit & API tests
cd backend
pytest -v

# Frontend type-check & production build
cd frontend
npx tsc --noEmit
npm run build
```

---

## Responsible Use Notice

TubeVault MMSub is intended for personal offline viewing, accessibility (Burmese subtitles), and archiving content you own or have permission to download. Please respect content creators' copyrights, licensing terms, and YouTube's Terms of Service. Browser cookie integration runs strictly on your local machine and is never transmitted to third parties.

---

## License

Released under the [MIT License](LICENSE).

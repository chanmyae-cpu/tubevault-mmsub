<div align="center">

# TubeVault MMSub

**A modern YouTube channel, playlist, and video downloader with first-class Myanmar (`မြန်မာစာတန်းထိုး` / `.my.srt`) subtitle support, a live 5-stage visual workflow pipeline, and an Antigravity Spatial Web Studio.**

[![CI](https://github.com/chanmyae-cpu/tubevault-mmsub/actions/workflows/ci.yml/badge.svg)](https://github.com/chanmyae-cpu/tubevault-mmsub/actions/workflows/ci.yml)
[![Deploy GitHub Pages](https://github.com/chanmyae-cpu/tubevault-mmsub/actions/workflows/pages.yml/badge.svg)](https://github.com/chanmyae-cpu/tubevault-mmsub/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981.svg)](LICENSE)
[![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![React 18 + Vite](https://img.shields.io/badge/React%2018-Vite%206-61DAFB?logo=react&logoColor=0b1120)](https://vitejs.dev/)
[![FFmpeg](https://img.shields.io/badge/FFmpeg-Soft%20Mux-007808?logo=ffmpeg&logoColor=white)](https://ffmpeg.org/)

[**Live Web App**](https://chanmyae-cpu.github.io/tubevault-mmsub/) &nbsp;·&nbsp; [**GitHub Repo**](https://github.com/chanmyae-cpu/tubevault-mmsub) &nbsp;·&nbsp; [**Cloud Actions Runner**](https://github.com/chanmyae-cpu/tubevault-mmsub/actions/workflows/yt-download.yml)

</div>

---

## Visual Showcase

<table>
  <tr>
    <td align="center" width="100%">
      <img src="docs/screenshots/explore.png" alt="TubeVault MMSub — Explore & Select Channel Post Browser" width="100%" />
      <br />
      <sub><strong>Explore &amp; Select</strong> — Inspect any YouTube <code>@Handle</code>, playlist, or video URL in the spatial glass grid, filter posts, configure Myanmar (<code>MMSub</code>) options, and queue selective or whole-channel downloads.</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="100%">
      <img src="docs/screenshots/workflow.png" alt="TubeVault MMSub — Live 5-Stage Visual Workflow Pipeline" width="100%" />
      <br />
      <sub><strong>Live 5-Stage Workflow Queue</strong> — Real-time Server-Sent Events (SSE) tracking <code>Inspect → Download → Merge → MMSub → Verify</code> with speed, ETA, subtitle provenance badges, and collapsible terminal logs.</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="100%">
      <img src="docs/screenshots/library.png" alt="TubeVault MMSub — Media & Myanmar Subtitle Library" width="100%" />
      <br />
      <sub><strong>Media &amp; MMSub Library</strong> — Browse downloaded videos, check storage metrics, and grab paired <code>.my.srt</code> (<code>မြန်မာ</code>) / <code>.en.srt</code> subtitle tracks or media files directly from the browser.</sub>
    </td>
  </tr>
</table>

---

## System Architecture

```mermaid
flowchart LR
    UI["Browser<br/>(Antigravity Spatial UI)<br/>React 18 · Framer Motion · Tailwind"]
    API["FastAPI + SSE Server<br/>(REST API · CORS · Path Guard)<br/>uvicorn @ :8000"]
    PIPE["Media &amp; MMSub Pipeline<br/>yt-dlp + Deno · FFmpeg<br/>YouTube MY / EN→MY Fallback"]
    STORE["Local Storage &amp; Archive<br/>MP4 / M4A · .my.srt / .en.srt<br/>archive.txt (Resume Index)"]

    UI <-->|"REST JSON + Live SSE<br/>(/api/inspect, /api/jobs, /events)"| API
    API <-->|"Subprocess Tree Control<br/>&amp; Progress Stream"| PIPE
    PIPE -->|"Atomic Mux + UTF-8 SRT<br/>&amp; Archive Update"| STORE
    STORE -->|"Validated File Stream<br/>(/api/downloads, /api/files/download)"| API
```

> Deep dive into component boundaries, the 5-stage state machine, SSE backpressure, Myanmar subtitle deduplication/fallback, and path-traversal security in [ARCHITECTURE.md](ARCHITECTURE.md).

---

## Feature Highlights

- **Antigravity Spatial Web Studio** — Deep obsidian-space layered glassmorphism (`backdrop-filter`), subtle pointer-reactive 3D perspective tilt cards, spring-animated navigation, crisp Burmese typography (`Noto Sans Myanmar` + `Plus Jakarta Sans` + `JetBrains Mono`), and full `prefers-reduced-motion` support.
- **Channel, Playlist & Video Post Browser** — Paste any `@Handle`, channel URL, playlist URL, or single video URL to inspect posts before downloading. View thumbnails, durations, upload dates, and availability badges (`Public`, `Members Only`, `Downloaded`) with instant search and filtering.
- **Selective or Whole-Channel Downloads** — Pick individual videos or download an entire channel/playlist in **`1080p MP4`**, **`720p MP4`**, **`Best up to 4K`**, or **`Audio Only (M4A)`**.
- **First-Class Myanmar Subtitles (`MMSub` / `.my.srt`)** — Native YouTube Burmese captions when available, automatic English-to-Burmese translation fallback when missing, rolling auto-caption overlap deduplication, and optional FFmpeg soft-subtitle embedding while preserving standalone `.my.srt` files.
- **Live 5-Stage Visual Workflow Pipeline** — Real-time SSE updates per item across **`Inspect → Download → Merge → MMSub → Verify`** with live speed/ETA, per-job cancellation (terminating active subprocess trees cleanly), and a `JetBrains Mono` activity log.
- **Resume Archive (`archive.txt`)** — Records completed video IDs inside your destination folder so re-running a channel skips previously downloaded episodes automatically.
- **Local Browser Cookies Support** — Optional `--cookies-from-browser` selector (`Chrome`, `Edge`, `Firefox`, `Brave`) executed strictly on your local machine for age-restricted, bot-checked, or member-accessible videos.
- **Zero-Dead-End GitHub Pages App** — Visit the [Live Web App](https://chanmyae-cpu.github.io/tubevault-mmsub/) to try the Interactive Demo in-browser, connect seamlessly to your local `127.0.0.1:8000` engine, or trigger the cloud GitHub Actions downloader.

---

## How Myanmar Subtitles (`MMSub`) Work

TubeVault MMSub is engineered specifically for reliable, readable Burmese subtitles without heavy GPU/Whisper dependencies:

1. **YouTube Native / Auto Myanmar First** — Requests `my` captions via `yt-dlp`, converts them to UTF-8 `.my.srt`, and cleans rolling auto-caption duplicates.
2. **Automatic English → Burmese Fallback** — When a video has no Myanmar captions on YouTube (and strategy is set to `YouTube + Auto-Translate Fallback`), TubeVault fetches English captions (`en` / `en-orig`), strips HTML tags and YouTube's rolling 2-line caption overlap, and translates cues into clean UTF-8 Burmese (`.my.srt`).
3. **Resilient Dual-Endpoint Translation (`429/403` Proof)** — Batches cues through `translate.googleapis.com/translate_a/single?client=gtx` with recursive bisection to guarantee 1-to-1 timestamp alignment. If Google rate-limits (`HTTP 429` / `403`) or retries are exhausted, TubeVault automatically fails over to `clients5.google.com/translate_a/t?client=dict-chrome-ex` so Burmese subtitle generation stays reliable both locally and on GitHub Actions runners.
4. **Soft-Subtitle Embedding + External `.my.srt`** — When enabled for `.mp4` files, FFmpeg muxes `mov_text` soft subtitle tracks (`language=mya`, title `Myanmar (MMSub)`) via atomic file replacement while **always preserving the external `.my.srt` file** alongside the video for maximum compatibility with VLC, MPV, IINA, and PotPlayer.

---

## Quick Start

### Prerequisites

- **Python 3.12+**
- **Node.js 20+** (only required once to build `frontend/dist`)
- **FFmpeg** (required for merging video+audio streams and embedding soft subtitles; on Windows, TubeVault auto-detects `winget`-installed `Gyan.FFmpeg`)
- **Deno** (recommended by modern `yt-dlp` for YouTube JavaScript challenge solving)

### Option 1: Windows One-Click Launch (`start.bat`)

```bat
git clone https://github.com/chanmyae-cpu/tubevault-mmsub.git
cd tubevault-mmsub
start.bat
```

### Option 2: macOS / Linux One-Click Launch (`start.sh`)

```bash
git clone https://github.com/chanmyae-cpu/tubevault-mmsub.git
cd tubevault-mmsub
chmod +x start.sh
./start.sh
```

Both launchers install missing Python packages, build `frontend/dist` on first run, start FastAPI on **`http://127.0.0.1:8000`**, and open your browser automatically.

### Option 3: Developer Mode (Hot Reload)

Run the backend and Vite dev server in two terminals (Vite proxies `/api/*` to `http://127.0.0.1:8000`):

```bash
# Terminal 1 — FastAPI Backend
pip install -r backend/requirements.txt
python run.py

# Terminal 2 — Vite Dev Server (http://127.0.0.1:5173)
cd frontend
npm ci
npm run dev
```

### Option 4: Docker Compose

```bash
docker compose up --build
```

Open **`http://localhost:8000`**. Downloaded media, `.my.srt` files, and `archive.txt` are persisted to `./downloads` (mounted at `/downloads` inside the container). Override the host port with `PORT=8080 docker compose up --build`.

---

## Using the Live GitHub Pages App

The hosted web studio at **[https://chanmyae-cpu.github.io/tubevault-mmsub/](https://chanmyae-cpu.github.io/tubevault-mmsub/)** works in three seamless modes:

1. **Local Engine Connector** — Start your local TubeVault backend (`start.bat` or `./start.sh`), then click the **Engine Status Pill** in the top header (defaults to `http://127.0.0.1:8000`, or enter a custom LAN/tunnel URL). FastAPI's built-in CORS allowlist for `https://chanmyae-cpu.github.io` lets the hosted UI drive your local engine securely.
2. **Interactive Browser Demo** — Visiting without a local engine running? Click **Try Interactive Demo** to explore a curated `@TechSkyEH` channel dataset, test 3D card selection and Myanmar subtitle controls, and watch the live 5-stage workflow pipeline animate end to end.
3. **GitHub Actions Cloud Runner** — Download YouTube videos + Myanmar `.my.srt` subtitles with zero local setup using [**YouTube MMSub Downloader**](https://github.com/chanmyae-cpu/tubevault-mmsub/actions/workflows/yt-download.yml):
   - Open **Actions → YouTube MMSub Downloader → Run workflow**.
   - Provide `url` (video, playlist, channel URL, or `@Handle`), `quality` (`1080p`, `720p`, `audio`), `subtitle_lang` (`my`, `en`, `my+en`, `none`), `max_items` (`1–10`), and `embed_subtitles`.
   - Download the resulting `tubevault-download-<run_number>` artifact (retained for 7 days) containing media, `.my.srt` subtitles, and `MANIFEST.txt`.

---

## REST & SSE API Reference

Interactive OpenAPI docs are available locally at **`http://127.0.0.1:8000/docs`**.

| Method | Endpoint | Tag | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | System | Service status, API version (`1.1.0`), `yt-dlp` version, detected `ffmpeg` path, `default_output_dir`, `repo_url`, and `pages_url` |
| `POST` | `/api/inspect` | Inspect | Inspects a YouTube channel (`@Handle`), playlist, or video URL via `yt-dlp --flat-playlist` and flags items already in `archive.txt` |
| `POST` | `/api/jobs` | Workflow Jobs | Queues and starts a background download + Myanmar subtitle job (`201 Created`) |
| `GET` | `/api/jobs` | Workflow Jobs | Lists all jobs in reverse chronological order |
| `GET` | `/api/jobs/{job_id}` | Workflow Jobs | Returns full `JobState`, per-item 5-stage progress, subtitle metadata, and log entries |
| `POST` | `/api/jobs/{job_id}/cancel` | Workflow Jobs | Cancels a running/queued job and terminates active `yt-dlp`/`ffmpeg` subprocess trees cleanly |
| `GET` | `/api/jobs/{job_id}/events` | Workflow Jobs | Server-Sent Events (`text/event-stream`) streaming live `event: update` JSON snapshots + 15s keepalive heartbeats |
| `GET` | `/api/downloads` | Library | Scans `output_dir` for downloaded media (`.mp4`, `.m4a`, `.mp3`, `.mkv`) paired with `.my.srt` / `.en.srt` files |
| `GET` | `/api/files/download` | Library | Streams a path-validated file (`?path=...`) strictly within allowed download directories (`403` on traversal) |

### Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `127.0.0.1` (`0.0.0.0` in Docker) | Bind interface for Uvicorn |
| `PORT` | `8000` | HTTP port for API and bundled SPA |
| `FFMPEG_LOCATION` | *(auto-detected)* | Explicit path to `ffmpeg` binary or directory |
| `TUBEVAULT_OUTPUT_DIR` | `~/Videos/TubeVault` (`/downloads` in Docker) | Default output folder for downloads & `archive.txt` |
| `TUBEVAULT_ALLOWED_DIRS` | *(optional)* | OS-path-separated (`;` on Windows, `:` on Unix) extra directories allowed for `/api/files/download` |

---

## Project Directory Tree

```text
tubevault-mmsub/
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.md           # Structured bug report template
│   │   └── feature_request.md      # Feature proposal template
│   ├── PULL_REQUEST_TEMPLATE.md    # PR checklist & verification summary
│   └── workflows/
│       ├── ci.yml                  # Python 3.12 pytest + Node 20 tsc & dual Vite builds
│       ├── pages.yml               # Automated GitHub Pages build & deployment
│       └── yt-download.yml         # Manual cloud YouTube + MMSub artifact runner
├── backend/
│   ├── app/
│   │   ├── config.py               # FFmpeg/yt-dlp auto-detection & path security guard
│   │   ├── inspector.py            # URL/@Handle normalization & channel/playlist parser
│   │   ├── jobs.py                 # Background job worker, 5-stage pipeline & SSE fanout
│   │   ├── main.py                 # FastAPI routes, CORS, OpenAPI metadata & SPA serving
│   │   ├── models.py               # Pydantic v2 request/response & state schemas
│   │   └── subtitles.py            # SRT dedup, EN→MY dual-endpoint translator & FFmpeg mux
│   ├── tests/                      # Unit & API tests (pytest)
│   └── requirements.txt            # Lean Python dependencies (no ML/Whisper bloat)
├── docs/
│   └── screenshots/                # Product UI screenshots (explore, workflow, library)
├── frontend/
│   ├── src/
│   │   ├── components/             # SpatialBackdrop, TiltCard, Header, EnginePopover, Tabs
│   │   ├── lib/                    # Dynamic API client, formatters, interactive demo data
│   │   └── types/                  # TypeScript API contracts
│   ├── package.json
│   └── vite.config.ts              # Supports ./ (local) & VITE_BASE_PATH (GitHub Pages)
├── .editorconfig                   # Cross-editor formatting rules
├── ARCHITECTURE.md                 # System architecture & security reference
├── CHANGELOG.md                    # Release history (Keep a Changelog)
├── CONTRIBUTING.md                 # Local setup, testing & PR guidelines
├── Dockerfile                      # Multi-stage Node 20 → Python 3.12 + FFmpeg + Deno
├── docker-compose.yml              # One-command containerized deployment
├── LICENSE                         # MIT License
├── run.py                          # Uvicorn entrypoint
├── start.bat                       # Windows one-click launcher
└── start.sh                        # macOS/Linux one-click launcher
```

---

## Troubleshooting

- **YouTube says *"Sign in to confirm you're not a bot"* or *"Members-only content"*:**
  Select your signed-in browser (`Chrome`, `Edge`, `Firefox`, or `Brave`) in the **Cookies** dropdown on the **Explore & Select** tab. On Windows, close Chromium-based browsers briefly if Chromium's cookie DB is locked, or use Firefox cookies.
- **Videos download without merged audio or skip soft-subtitle embedding:**
  Verify `ffmpeg` is detected in `/api/health` (or in the Header Engine Status Pill). Install FFmpeg (`winget install Gyan.FFmpeg` on Windows, `brew install ffmpeg` on macOS, `sudo apt install ffmpeg` on Ubuntu) or set `FFMPEG_LOCATION`.
- **`yt-dlp` YouTube extraction warnings or slow formats:**
  Install [Deno](https://deno.com/) (`winget install DenoLand.Deno` or `curl -fsSL https://deno.land/install.sh | sh`) and update `yt-dlp` (`pip install -U yt-dlp`).
- **Live GitHub Pages site cannot reach `http://127.0.0.1:8000`:**
  Ensure `start.bat` / `./start.sh` is running locally. Some privacy browsers (e.g., Brave Shields) block HTTPS-to-loopback requests — allow loopback/localhost access for `chanmyae-cpu.github.io`, or open `http://127.0.0.1:8000` directly.

---

## Contributing & License

Contributions, bug reports, and Myanmar subtitle quality improvements are warmly welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, test suites, and pull request checklists, and check [CHANGELOG.md](CHANGELOG.md) for release history.

Released under the [MIT License](LICENSE).

---

## Responsible Use Notice

TubeVault MMSub is built for personal offline viewing, Burmese-language accessibility (`MMSub`), and archiving media you own or have permission to save. Please respect content creators' copyrights, applicable licenses, and YouTube's Terms of Service. Browser cookie authentication runs strictly on your local machine and is never transmitted to third parties.

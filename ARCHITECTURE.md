# TubeVault MMSub — System Architecture

This document describes the architecture, module boundaries, workflow state machine, Myanmar subtitle (`MMSub`) fallback pipeline, and security invariants of **TubeVault MMSub** (`v1.1.0`).

---

## 1. High-Level Topology

TubeVault MMSub is intentionally lean: a stateless-friendly React 18 SPA talking over REST + Server-Sent Events (SSE) to a local FastAPI backend that orchestrates `yt-dlp`, `FFmpeg`, and a resilient dual-endpoint English-to-Burmese subtitle translator — with zero heavy ML/Whisper runtime dependencies.

```mermaid
flowchart LR
    subgraph Client["Frontend (Antigravity Spatial Studio)"]
        EX["Explore &amp; Select<br/>(3D Tilt Cards &amp; Studio Controls)"]
        WQ["Workflow Queue<br/>(SSE + Polling Fallback)"]
        LB["Library<br/>(Media &amp; .my.srt Browser)"]
        EC["Engine Connector &amp; Demo Mode<br/>(localStorage API Base)"]
    end

    subgraph Server["FastAPI Backend (backend/app/)"]
        MAIN["main.py<br/>REST + SSE + CORS + SPA"]
        INSP["inspector.py<br/>URL/@Handle Normalizer"]
        JM["jobs.py<br/>JobManager + Worker Threads"]
        SUB["subtitles.py<br/>SRT Dedup + EN→MY + Mux"]
        CFG["config.py<br/>Tool Detection + Path Guard"]
    end

    subgraph External["Local Tools &amp; Upstream Services"]
        YTDLP["yt-dlp + Deno"]
        FFMPEG["FFmpeg (mov_text mux)"]
        TR1["translate.googleapis.com<br/>(client=gtx)"]
        TR2["clients5.google.com<br/>(client=dict-chrome-ex)"]
    end

    subgraph Disk["Local Filesystem"]
        MEDIA["MP4 / M4A + .my.srt / .en.srt"]
        ARCH["archive.txt"]
    end

    EX & WQ & LB --> EC
    EC <-->|"HTTPS/HTTP JSON &amp; SSE"| MAIN
    MAIN --> INSP & JM & CFG
    JM --> SUB
    INSP --> YTDLP
    JM --> YTDLP
    SUB --> YTDLP & FFMPEG & TR1
    TR1 -.->|"HTTP 429 / 403 / Failure"| TR2
    JM & SUB --> MEDIA & ARCH
    INSP --> ARCH
```

---

## 2. Component Boundaries

### Frontend (`frontend/src/`)

| Layer | Modules | Responsibilities |
| --- | --- | --- |
| **Spatial UI Chrome** | `SpatialBackdrop.tsx`, `TiltCard.tsx`, `Header.tsx`, `EnginePopover.tsx` | Layered obsidian-space backdrop, subtle pointer-reactive 3D tilt (`prefers-reduced-motion` aware), floating glass header with GitHub repo link, and runtime Engine URL selector. |
| **Feature Views** | `ExploreTab.tsx`, `WorkflowQueueTab.tsx`, `LibraryTab.tsx` | Channel/playlist/video post inspection, sticky Myanmar Subtitle Studio sidebar, 5-stage live job dashboard with activity log, and downloaded media/subtitle browser. |
| **Transport & Offline Demo** | `lib/api.ts`, `lib/demoData.ts`, `lib/format.ts`, `types/api.ts` | Dynamic API base URL (`""` on localhost, `http://127.0.0.1:8000` by default on `github.io`, persisted under `tubevault_api_base`), SSE client with polling fallback, and an interactive in-browser demo simulator when no local backend is reachable. |

### Backend (`backend/app/`)

| Module | Responsibilities |
| --- | --- |
| `main.py` | FastAPI application (`v1.1.0`), CORS middleware (localhost + `*.github.io`), tagged OpenAPI routes (`System`, `Inspect`, `Workflow Jobs`, `Library`), SSE response generator, and static SPA fallback serving `frontend/dist/`. |
| `models.py` | Pydantic v2 schemas for `HealthResponse`, `InspectRequest/Response`, `CreateJobRequest`, `JobState`, `JobItemState`, `StageName/StageStatus`, and `DownloadsResponse`. |
| `inspector.py` | Normalizes bare `@Handle` strings, channel tabs, playlists, and video URLs; executes `yt-dlp --flat-playlist --dump-single-json`; flattens nested channel tabs; marks `already_downloaded` items against `archive.txt`; enriches bot/auth errors with actionable cookie tips. |
| `jobs.py` | Thread-safe in-memory `JobManager`, per-job daemon worker threads, subprocess tracking & tree termination, 5-stage pipeline execution, bounded log buffer (`MAX_LOG_ENTRIES = 500`), and thread-to-asyncio SSE fanout. |
| `subtitles.py` | SRT parser, rolling YouTube auto-caption deduplicator, batched English-to-Burmese translator with `gtx → clients5` failover and recursive bisection, plus FFmpeg `mov_text` soft-muxing. |
| `config.py` | Auto-detection for `ffmpeg` (`FFMPEG_LOCATION` → `PATH` → Windows WinGet `Gyan.FFmpeg`) and `yt-dlp`, default output directory resolution, and strict path-containment validation (`is_path_allowed`). |

---

## 3. Five-Stage Workflow State Machine

Every queued item in a `JobState` progresses sequentially through five explicit stages (`STAGE_ORDER`):

```mermaid
stateDiagram-v2
    [*] --> inspect: Job item starts (status=running)

    inspect --> skipped: ID found in archive.txt\n(download/merge/subtitles/verify=skipped)
    inspect --> download: inspect=done

    download --> skipped: yt-dlp archive skip
    download --> merge: [Merger]/[ExtractAudio]/[Fixup] detected
    download --> subtitles: Single-stream file (merge=skipped)

    merge --> subtitles: merge=done

    subtitles --> verify: subtitles=done or skipped\n(none / audio / unavailable)

    verify --> completed: File exists & size > 0\n(verify=done, percent=100)

    inspect --> failed: Error
    download --> failed: Non-zero exit / missing file
    merge --> failed: Error
    subtitles --> failed: Unhandled error
    verify --> failed: Missing or 0-byte output

    inspect --> cancelled: User cancels
    download --> cancelled: User cancels (kill proc tree)
    merge --> cancelled: User cancels (kill proc tree)
    subtitles --> cancelled: User cancels (kill proc tree)
    verify --> cancelled: User cancels

    completed --> [*]
    skipped --> [*]
    failed --> [*]
    cancelled --> [*]
```

### Progress Weighting & Terminal Job Statuses

- **Per-Item Progress:** `yt-dlp` download progress (`0–100%`) is scaled into `0–85%` (throttled to at most once every `0.25s` to avoid SSE flooding), entering `merge` bumps to `88%`, post-download completion sets `90%`, subtitle completion sets `96%`, and `verify` finishes at `100%`.
- **Job-Level Terminal Statuses:**
  - `completed` — all items `completed` or `skipped` (`failed == 0`).
  - `completed_with_errors` — mix of succeeded/skipped and failed items.
  - `failed` — every item failed.
  - `cancelled` — user invoked `POST /api/jobs/{job_id}/cancel`.

### SSE Fanout & Backpressure

- Each `GET /api/jobs/{job_id}/events` client subscribes with its own bounded `asyncio.Queue(maxsize=128)` paired with the FastAPI event loop.
- Worker threads mutate `JobState` under an `RLock`, deep-copy an immutable snapshot, and schedule delivery via `loop.call_soon_threadsafe`.
- If a slow client fills its queue, the oldest snapshot is evicted so the newest state is never dropped.
- Every `15.0s` without updates, the stream emits a `: keepalive\n\n` SSE comment to keep proxies and browsers alive until a terminal status closes the stream cleanly.

### Process-Tree Cancellation

- Active `yt-dlp` and `ffmpeg` `Popen` handles are registered per `job_id`.
- Cancelling sets a `threading.Event` and terminates every active process tree immediately:
  - **Windows:** `taskkill /F /T /PID <pid>` (ensuring child `ffmpeg`/`deno` processes are reaped).
  - **POSIX:** `proc.terminate()`, escalating to `proc.kill()` after a 3-second grace period.

---

## 4. Myanmar Subtitle (`MMSub`) Fallback Pipeline

```mermaid
flowchart TD
    START(["Subtitle Stage Starts<br/>(subtitle_lang != none &amp; quality != audio)"])
    YT_FETCH["yt-dlp --skip-download --write-subs --write-auto-subs<br/>--convert-subs srt"]
    HAS_MY{"Native or Auto<br/>Myanmar .my.srt<br/>found?"}
    CLEAN_MY["Parse &amp; Deduplicate rolling cues<br/>Save UTF-8 .my.srt"]
    CHECK_MODE{"subtitle_mode ==<br/>auto_with_translate_fallback?"}
    HAS_EN{"English .en.srt<br/>available?"}
    FETCH_EN["Fetch English captions<br/>(en, en-orig, en.*)"]
    DEDUP["parse_srt() → deduplicate_cues()<br/>Strip tags, freeze frames &amp; rolling overlap"]
    BATCH["Batch cues (≤1400 chars / ≤25 cues)<br/>Translate via translate.googleapis.com (gtx)"]
    RATE{"HTTP 429 / 403<br/>or retries exhausted?"}
    FALLBACK["Automatic Failover:<br/>POST clients5.google.com/translate_a/t<br/>(client=dict-chrome-ex)"]
    ALIGN{"Line count matches<br/>input cue count?"}
    BISECT["Recursively bisect batch<br/>for strict 1-to-1 cue alignment"]
    SAVE_MY["Write UTF-8 .my.srt"]
    EMBED{"embed_subtitles &amp;&amp;<br/>.mp4 &amp;&amp; ffmpeg?"}
    MUX["FFmpeg mov_text soft-mux<br/>language=mya / eng + atomic os.replace<br/>(External .srt files preserved)"]
    WARN["Record non-fatal warning<br/>Keep video + any available .srt"]
    DONE(["Stage Complete"])

    START --> YT_FETCH --> HAS_MY
    HAS_MY -- Yes --> CLEAN_MY --> EMBED
    HAS_MY -- No --> CHECK_MODE
    CHECK_MODE -- No --> WARN --> DONE
    CHECK_MODE -- Yes --> HAS_EN
    HAS_EN -- No --> FETCH_EN --> DEDUP
    HAS_EN -- Yes --> DEDUP
    DEDUP --> BATCH --> RATE
    RATE -- No --> ALIGN
    RATE -- Yes --> FALLBACK --> ALIGN
    ALIGN -- No --> BISECT --> SAVE_MY
    ALIGN -- Yes --> SAVE_MY
    SAVE_MY --> EMBED
    EMBED -- Yes --> MUX --> DONE
    EMBED -- No --> DONE
```

### Key Design Guarantees

1. **Rolling Auto-Caption Deduplication (`deduplicate_cues`):** YouTube's auto-generated captions repeat the previous line on the top row of the next cue and emit ultra-short (`<= 60ms`) freeze frames. Deduplicating before translation cuts translated token volume roughly in half and eliminates stuttering Burmese subtitles.
2. **Dual-Endpoint Resilience:** `translate.googleapis.com/translate_a/single?client=gtx` is fast for single-shot GET batches, while `clients5.google.com/translate_a/t?client=dict-chrome-ex` (POST form payload) reliably handles both `["translated"]` and `[["translated", "en"]]` JSON shapes whenever `gtx` returns `HTTP 429` or `403`. The same dual-endpoint fallback is mirrored in `.github/workflows/yt-download.yml` so cloud runner downloads remain resilient on shared GitHub-hosted IPs.
3. **Non-Destructive Embedding:** Soft-subtitle muxing writes to `<stem>.muxing.mp4` and swaps it into place via `os.replace()` only if FFmpeg exits `0` with a non-empty output. External `.my.srt` and `.en.srt` files are never deleted on mux success or failure.

---

## 5. Security & Path-Traversal Design

TubeVault runs locally (or in a user's container) and exposes file-serving endpoints for the Library UI, so strict filesystem containment is enforced in `backend/app/config.py` and `backend/app/main.py`:

| Control | Implementation | Threat Mitigated |
| --- | --- | --- |
| **Directory Allowlist** | `get_allowed_dirs()` permits only `TUBEVAULT_OUTPUT_DIR`, `~/Videos`, optional `TUBEVAULT_ALLOWED_DIRS`, and job output directories registered via `register_allowed_dir()`. | Arbitrary file read via `/api/files/download?path=...`. |
| **Filesystem Root Guard** | `register_allowed_dir()` ignores paths with `len(resolved.parts) <= 1` (e.g., `/` or `C:\`). | Accidentally exposing an entire drive/root filesystem. |
| **Canonical Containment Check** | `is_path_allowed()` rejects null bytes (`\x00`), resolves symlinks and `..` segments via `Path.resolve()`, normalizes case with `os.path.normcase()` (critical on Windows), and verifies `norm_target.is_relative_to(norm_root)`. | Path traversal (`../../Windows/win.ini`), symlink escape, and Windows case-sensitivity bypasses. |
| **SPA Asset Boundary** | `serve_frontend_spa()` resolves candidate files under `FRONTEND_DIST_DIR` and checks `candidate.is_relative_to(dist_root)` before returning `FileResponse`, falling back to `index.html` otherwise. | Static route directory escape. |
| **Scoped CORS** | Allows explicit localhost origins (`5173`, `8000`), `https://chanmyae-cpu.github.io`, and `^https://[a-zA-Z0-9-]+\.github\.io$` so the hosted GitHub Pages studio can connect to a user's local engine without opening `*` wildcard credentialed origins. | Cross-origin abuse from arbitrary malicious websites. |
| **Local-Only Cookies** | `--cookies-from-browser` is passed directly to the local `yt-dlp` subprocess and never persisted, logged, or sent to any third-party service. | Credential leakage. |

---

## 6. Build & Deployment Modes

| Mode | Frontend Base Path | Backend Origin | Entrypoint |
| --- | --- | --- | --- |
| **Local Bundled App** | `./` (default `npm run build`) | Same-origin (`http://127.0.0.1:8000`) | `python run.py` / `start.bat` / `start.sh` |
| **Local Dev Mode** | `/` (Vite dev server) | Proxied `/api` → `http://127.0.0.1:8000` | `python run.py` + `npm run dev` |
| **Docker Compose** | `./` (multi-stage build) | Same-origin (`http://0.0.0.0:8000`) | `docker compose up --build` |
| **GitHub Pages** | `/tubevault-mmsub/` (`VITE_BASE_PATH`) | Dynamic (`http://127.0.0.1:8000` or custom) + Demo Mode | `.github/workflows/pages.yml` |
| **GitHub Actions Cloud** | N/A (headless runner) | Self-contained `yt-dlp` + `ffmpeg` + translator | `.github/workflows/yt-download.yml` |

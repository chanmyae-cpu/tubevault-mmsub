# Changelog

All notable changes to **TubeVault MMSub** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.1.0] - 2026-12-29

### Added
- **Antigravity Spatial Web Studio UI**: Redesigned frontend with layered obsidian-space glassmorphism, ambient parallax backdrop, subtle pointer-reactive 3D perspective tilt cards, spring-animated navigation, and `prefers-reduced-motion` support.
- **Zero-Dead-End Live GitHub Pages Experience**:
  - Added `.github/workflows/pages.yml` to build and deploy `https://chanmyae-cpu.github.io/tubevault-mmsub/` with `VITE_BASE_PATH=/tubevault-mmsub/`, `.nojekyll`, and SPA `404.html` fallback.
  - Added **Local Engine Connector** (`EnginePopover` + `localStorage` API base URL) so visitors on GitHub Pages can seamlessly drive their local `127.0.0.1:8000` backend.
  - Added **Interactive Demo Mode** with a curated `@TechSkyEH` dataset and simulated 5-stage workflow animation when offline.
  - Added prominent **GitHub Repository** links (`chanmyae-cpu/tubevault-mmsub`) in both the floating header and studio footer.
- **Resilient Myanmar (`MMSub`) Translation Failover**: Added automatic `HTTP 429/403` failover from `translate.googleapis.com/translate_a/single?client=gtx` to `POST clients5.google.com/translate_a/t?client=dict-chrome-ex` (supporting both `["text"]` and `[["text", "lang"]]` payload shapes) in both `backend/app/subtitles.py` and `.github/workflows/yt-download.yml`.
- **Health & OpenAPI Enhancements**: Extended `GET /api/health` with `version` (`1.1.0`), `repo_url`, and `pages_url`; organized FastAPI OpenAPI tags (`System`, `Inspect`, `Workflow Jobs`, `Library`); enabled CORS for `https://chanmyae-cpu.github.io` and `*.github.io` origins.
- **Open-Source Documentation & Governance**: Added `ARCHITECTURE.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `.editorconfig`, GitHub issue templates (`bug_report.md`, `feature_request.md`), `PULL_REQUEST_TEMPLATE.md`, and product UI screenshots in `README.md`.

### Changed
- Upgraded `.github/workflows/ci.yml` to verify both default (`./`) and GitHub Pages (`VITE_BASE_PATH=/tubevault-mmsub/`) frontend production builds alongside `tsc --noEmit` and backend `pytest`.
- Polished `README.md` into a comprehensive project handbook with visual showcase screenshots, Mermaid system diagram, Myanmar subtitle architecture, GitHub Pages usage guide, full REST/SSE API reference, and troubleshooting tips.

---

## [1.0.0] - 2026-12-28

### Added
- **Core FastAPI Backend**: YouTube channel (`@Handle`), playlist, and single-video metadata inspection via `yt-dlp`, background job queue with subprocess-tree cancellation, real-time Server-Sent Events (`/api/jobs/{id}/events`), resume archive (`archive.txt`), and path-validated Library downloads.
- **Myanmar Subtitles (`MMSub` / `.my.srt`) Pipeline**: Native/auto YouTube Myanmar caption retrieval, rolling auto-caption overlap deduplication, batched English-to-Burmese translation fallback, and FFmpeg `mov_text` soft-subtitle muxing preserving standalone `.srt` files.
- **Web Application & Launchers**: React + TypeScript + Tailwind CSS frontend with Explore & Select, 5-Stage Visual Workflow Queue, and Library tabs, plus Windows (`start.bat`), macOS/Linux (`start.sh`), and multi-stage Docker / Docker Compose setups.
- **GitHub Actions Workflows**: Continuous Integration (`ci.yml`) and manual Cloud YouTube MMSub Downloader (`yt-download.yml`).

[1.1.0]: https://github.com/chanmyae-cpu/tubevault-mmsub/compare/b4fcb77...HEAD
[1.0.0]: https://github.com/chanmyae-cpu/tubevault-mmsub/commit/b4fcb77

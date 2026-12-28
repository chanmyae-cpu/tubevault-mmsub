# Contributing to TubeVault MMSub

Thank you for your interest in contributing to **TubeVault MMSub**! Whether you are fixing a bug, improving Myanmar (`MMSub`) subtitle fidelity, refining the Antigravity Spatial UI, or enhancing documentation, we appreciate your help.

---

## Prerequisites

- **Git**
- **Python 3.12+**
- **Node.js 20+** and `npm`
- **FFmpeg** (available on `PATH` or configured via `FFMPEG_LOCATION`)
- **Deno** (recommended for `yt-dlp` YouTube JS extraction)

---

## Local Development Setup

### 1. Fork & Clone

```bash
git clone https://github.com/chanmyae-cpu/tubevault-mmsub.git
cd tubevault-mmsub
```

### 2. Backend Setup (FastAPI)

```bash
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
source .venv/bin/activate

pip install --upgrade pip
pip install -r backend/requirements.txt
```

Start the API server on `http://127.0.0.1:8000`:

```bash
python run.py
```

### 3. Frontend Setup (React 18 + TypeScript + Vite)

In a second terminal:

```bash
cd frontend
npm ci
npm run dev
```

Vite runs at `http://127.0.0.1:5173` and automatically proxies `/api/*` requests to `http://127.0.0.1:8000`.

---

## Coding Standards & Project Principles

- **Keep the core lean:** Avoid adding heavy ML/GPU dependencies (e.g., Whisper/PyTorch) to the core runtime. TubeVault MMSub prioritizes fast startup, small Docker images, and clean YouTube caption + resilient EN→MY translation pipelines.
- **Formatting:** Follow [`.editorconfig`](.editorconfig):
  - Python: 4 spaces, UTF-8, clean type hints and docstrings.
  - TypeScript / TSX / JSON / YAML / CSS / HTML: 2 spaces, UTF-8.
  - Shell scripts (`*.sh`): LF line endings; Windows batch (`*.bat`): CRLF.
- **Accessibility & Motion:** Any UI animation must respect `prefers-reduced-motion: reduce`, maintain readable contrast, and render Burmese Unicode cleanly using `Noto Sans Myanmar`.
- **Security:** Never weaken `is_path_allowed()` path-traversal checks or log/transmit user browser cookies.

---

## Testing & Verification Commands

Run all checks locally before opening a pull request — these mirror `.github/workflows/ci.yml`:

```bash
# 1. Backend unit & API tests
cd backend
python -m pytest -v
cd ..

# 2. Frontend TypeScript check
cd frontend
npx tsc --noEmit

# 3. Frontend default production build (for local python run.py & Docker)
npm run build

# 4. Frontend GitHub Pages base-path build verification
# macOS / Linux:
VITE_BASE_PATH=/tubevault-mmsub/ npm run build
# Windows PowerShell:
$env:VITE_BASE_PATH='/tubevault-mmsub/'; npm run build; Remove-Item Env:VITE_BASE_PATH

# Restore default build if needed before committing/running locally
npm run build
cd ..
```

---

## Pull Request Workflow

1. Create a descriptive branch from `main` (e.g., `fix/mmsub-rate-limit-fallback` or `feat/library-sort-options`).
2. Keep commits focused and clear.
3. Update `README.md`, `ARCHITECTURE.md`, or `CHANGELOG.md` if your change alters API endpoints, environment variables, or user-visible behavior.
4. Open a Pull Request using the repository's [PR template](.github/PULL_REQUEST_TEMPLATE.md) and ensure all CI checks pass green.

### PR Checklist

- [ ] Backend tests pass (`python -m pytest -v` in `backend/`)
- [ ] Frontend type-checks cleanly (`npx tsc --noEmit`)
- [ ] Both default (`./`) and GitHub Pages (`/tubevault-mmsub/`) Vite builds succeed
- [ ] No unintended changes to unrelated files or local download folders
- [ ] Security boundaries (`is_path_allowed`, CORS allowlist) remain intact
- [ ] Documentation updated where applicable

---

## Reporting Issues

- Use the [Bug Report template](.github/ISSUE_TEMPLATE/bug_report.md) with OS, Python/Node versions, `yt-dlp` version, and reproduction steps.
- Use the [Feature Request template](.github/ISSUE_TEMPLATE/feature_request.md) for enhancements.
- Never paste private browser cookies or sensitive tokens into public GitHub issues.

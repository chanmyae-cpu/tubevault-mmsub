# Stage 1: Build the React + Vite frontend bundle
FROM node:20-alpine AS frontend-builder

WORKDIR /app/frontend

COPY frontend/package.json frontend/package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

COPY frontend/ ./
RUN npm run build

# Stage 2: Python 3.12 runtime with FFmpeg, OpenMP runtime libs, Deno, and faster-whisper
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOST=0.0.0.0 \
    PORT=8000 \
    TUBEVAULT_OUTPUT_DIR=/downloads \
    HF_HOME=/cache/huggingface \
    HF_HUB_DISABLE_TELEMETRY=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Copy Deno binary (used by yt-dlp for YouTube JS challenge solving)
COPY --from=denoland/deno:bin /deno /usr/local/bin/deno

WORKDIR /app

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r backend/requirements.txt "faster-whisper>=1.1.0" \
    && python -c "import faster_whisper, numpy, fastapi, yt_dlp; print('faster-whisper ready:', faster_whisper.__version__)"

COPY backend/ ./backend/
COPY run.py ./run.py
COPY --from=frontend-builder /app/frontend/dist ./frontend/dist

RUN mkdir -p /downloads /cache/huggingface
VOLUME ["/downloads", "/cache/huggingface"]

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3)" || exit 1

CMD ["python", "run.py"]

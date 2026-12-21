# Railway builds this remotely; Docker Desktop is not needed on Windows.
FROM node:24-bookworm-slim AS web
WORKDIR /build/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim-bookworm AS runtime
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    FLOWTRACK_MAX_DURATION_SECONDS=300 FLOWTRACK_MAX_UPLOAD_MB=150 \
    FLOWTRACK_MAX_FRAMES=9000 FLOWTRACK_MAX_RECOUNT_MB=64 \
    FLOWTRACK_INFERENCE_THREADS=2 FLOWTRACK_HARD_TIMEOUT_SECONDS=840 \
    OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 MPLBACKEND=Agg
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 libglib2.0-0 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt requirements-tracking.txt ./
RUN pip install --no-cache-dir -r requirements.txt && pip install --no-cache-dir --no-deps -r requirements-tracking.txt
COPY backend/ ./backend/
COPY models/ ./models/
COPY --from=web /build/frontend/dist/ ./frontend/dist/
# Fail clearly during build if the required model was not committed.
RUN test -f models/yolo26n_960/yolo26n.xml && test -f models/yolo26n_960/yolo26n.bin
RUN useradd --create-home --uid 10001 flowtrack && chown -R flowtrack:flowtrack /app
USER flowtrack
EXPOSE 8080
CMD ["sh","-c","exec python -m uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8080} --workers 1"]

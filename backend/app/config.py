"""Konfigurasi backend ringan & aman untuk tier gratis (Render Free / Railway Free)."""

from __future__ import annotations

import os
from pathlib import Path


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except ValueError:
        return default


TMP_JOBS_DIR = Path(os.getenv("TMP_JOBS_DIR", "/tmp/clipforge_jobs"))
TMP_JOBS_DIR.mkdir(parents=True, exist_ok=True)

# Batas aman untuk RAM 512 MB & disk sementara (ephemeral)
MAX_SOURCE_MB = _env_int("MAX_SOURCE_MB", 60)
MAX_REF_MB = _env_int("MAX_REF_MB", 20)
MAX_SOURCE_BYTES = MAX_SOURCE_MB * 1024 * 1024
MAX_REF_BYTES = MAX_REF_MB * 1024 * 1024
MAX_QUEUE_SIZE = _env_int("MAX_QUEUE_SIZE", 5)
JOB_TTL_SECONDS = _env_int("JOB_TTL_MINUTES", 30) * 60
CLEANUP_INTERVAL_SECONDS = _env_int("CLEANUP_INTERVAL_SECONDS", 300)
FFMPEG_THREADS = max(1, _env_int("FFMPEG_THREADS", 1))
MIN_FREE_DISK_MB = _env_int("MIN_FREE_DISK_MB", 150)

_raw_origins = os.getenv(
    "ALLOWED_ORIGINS",
    "https://sandymaulan664.github.io,http://localhost:4173,http://127.0.0.1:4173,http://localhost:5173",
)
ALLOWED_ORIGINS = [o.strip() for o in _raw_origins.split(",") if o.strip()]

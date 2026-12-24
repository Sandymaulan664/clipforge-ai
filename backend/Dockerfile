FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    TMP_JOBS_DIR=/tmp/clipforge_jobs \
    FFMPEG_THREADS=1 \
    MAX_SOURCE_MB=75 \
    MAX_REF_MB=20 \
    JOB_TTL_MINUTES=30

RUN apt-get update && \
    apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

RUN useradd -m -u 1000 clipforge && \
    mkdir -p /tmp/clipforge_jobs && \
    chown -R clipforge:clipforge /app /tmp/clipforge_jobs
USER clipforge

EXPOSE 8000

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1"]

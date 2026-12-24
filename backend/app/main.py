"""CLIPFORGE AI FastAPI Backend — API analisis, referensi gaya, antrean render FFmpeg, & auto-cleanup."""

from __future__ import annotations

import json
import shutil
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from .analyzer import run_analysis
from .config import (
    ALLOWED_ORIGINS,
    JOB_TTL_SECONDS,
    MAX_REF_BYTES,
    MAX_REF_MB,
    MAX_SOURCE_BYTES,
    MAX_SOURCE_MB,
    MIN_FREE_DISK_MB,
    TMP_JOBS_DIR,
)
from .jobs import job_manager
from .models import AnalyzeRequest, AnalyzeResponse, EditPlan, HealthResponse, JobStatusResponse, ReferenceProfile
from .renderer import analyze_reference_with_ffmpeg, get_ffmpeg_info


@asynccontextmanager
async def lifespan(_app: FastAPI):
    job_manager.start()
    yield


app = FastAPI(
    title="CLIPFORGE AI Backend",
    version="1.0.0",
    description="API terpisah ringan untuk analisis konten, analisis gaya referensi, antrean & rendering FFmpeg (tanpa yt-dlp).",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


def _disk_free_mb() -> int:
    try:
        usage = shutil.disk_usage(TMP_JOBS_DIR)
        return int(usage.free / (1024 * 1024))
    except Exception:
        return 0


async def _save_upload_limited(upload: UploadFile, dest: Path, max_bytes: int, label: str) -> int:
    written = 0
    with dest.open("wb") as out:
        while True:
            chunk = await upload.read(1024 * 1024)
            if not chunk:
                break
            written += len(chunk)
            if written > max_bytes:
                out.close()
                dest.unlink(missing_ok=True)
                raise HTTPException(
                    status_code=413,
                    detail=f"Ukuran {label} melebihi batas server gratis ({max_bytes // (1024 * 1024)} MB).",
                )
            out.write(chunk)
    return written


@app.get("/api/health", response_model=HealthResponse)
def health_check() -> HealthResponse:
    ok_ff, ver_ff = get_ffmpeg_info()
    return HealthResponse(
        ok=True,
        ffmpeg_available=ok_ff,
        ffmpeg_version=ver_ff,
        disk_free_mb=_disk_free_mb(),
        queue_length=job_manager.queue_length(),
        active_job_id=job_manager.active_job_id(),
        max_source_mb=MAX_SOURCE_MB,
        max_ref_mb=MAX_REF_MB,
        job_ttl_minutes=max(1, JOB_TTL_SECONDS // 60),
    )


@app.post("/api/analyze", response_model=AnalyzeResponse)
def analyze_endpoint(req: AnalyzeRequest) -> AnalyzeResponse:
    return run_analysis(req)


@app.post("/api/references/analyze", response_model=ReferenceProfile)
async def analyze_reference_endpoint(file: UploadFile = File(...)) -> ReferenceProfile:
    if _disk_free_mb() < MIN_FREE_DISK_MB:
        raise HTTPException(status_code=507, detail="Ruang disk sementara server sedang penuh.")

    tmp_dir = TMP_JOBS_DIR / f"ref_{uuid.uuid4().hex[:10]}"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    suffix = Path(file.filename or "ref.mp4").suffix or ".mp4"
    dest = tmp_dir / f"ref{suffix}"
    try:
        await _save_upload_limited(file, dest, MAX_REF_BYTES, "video referensi")
        return analyze_reference_with_ffmpeg(dest, file.filename or "referensi.mp4")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


@app.post("/api/jobs", response_model=JobStatusResponse, status_code=202)
async def create_render_job(
    file: UploadFile = File(...),
    edit_plan: str = Form(...),
) -> JobStatusResponse:
    ok_ff, _ = get_ffmpeg_info()
    if not ok_ff:
        raise HTTPException(status_code=503, detail="FFmpeg belum tersedia di server ini.")

    if _disk_free_mb() < MIN_FREE_DISK_MB:
        job_manager.cleanup_expired()
        if _disk_free_mb() < MIN_FREE_DISK_MB:
            raise HTTPException(status_code=507, detail="Ruang penyimpanan sementara server penuh. Coba lagi nanti.")

    try:
        plan = EditPlan.model_validate(json.loads(edit_plan))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Format edit_plan tidak valid: {exc}") from exc

    if not plan.rights_confirmed:
        raise HTTPException(
            status_code=400,
            detail="Konfirmasi kepemilikan/izin hak pakai video sumber wajib dicentang sebelum rendering.",
        )

    work_dir = TMP_JOBS_DIR / f"job_{uuid.uuid4().hex[:12]}"
    work_dir.mkdir(parents=True, exist_ok=True)
    suffix = Path(file.filename or "source.mp4").suffix or ".mp4"
    input_path = work_dir / f"input{suffix}"

    try:
        size = await _save_upload_limited(file, input_path, MAX_SOURCE_BYTES, "video sumber")
        if size == 0:
            raise HTTPException(status_code=400, detail="File video sumber kosong.")
        rec = job_manager.create_job(input_path=input_path, plan=plan)
        return rec.to_response(queue_position=max(1, job_manager.queue_length()), include_token=True)
    except HTTPException:
        shutil.rmtree(work_dir, ignore_errors=True)
        raise
    except RuntimeError as exc:
        shutil.rmtree(work_dir, ignore_errors=True)
        raise HTTPException(status_code=429, detail=str(exc)) from exc


@app.get("/api/jobs/{job_id}", response_model=JobStatusResponse)
def get_job_status(job_id: str) -> JobStatusResponse:
    st = job_manager.get_status(job_id)
    if not st:
        raise HTTPException(status_code=404, detail="Pekerjaan tidak ditemukan atau sudah dibersihkan otomatis.")
    return st


@app.get("/api/jobs/{job_id}/download")
def download_job_output(job_id: str, token: str = Query(...)):
    rec = job_manager.get_job(job_id)
    if not rec:
        raise HTTPException(status_code=404, detail="Hasil sudah kedaluwarsa atau dihapus otomatis.")
    if rec.token != token:
        raise HTTPException(status_code=403, detail="Token unduhan tidak valid.")
    if rec.status != "completed" or not rec.output_path or not rec.output_path.exists():
        raise HTTPException(status_code=409, detail="File MP4 belum siap diunduh.")
    return FileResponse(
        path=rec.output_path,
        media_type="video/mp4",
        filename=rec.output_filename or "clipforge-short.mp4",
    )


@app.delete("/api/jobs/{job_id}")
def delete_job(job_id: str, token: str = Query(default="")) -> dict[str, bool]:
    try:
        ok = job_manager.cancel_and_delete(job_id, token=token or None)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    if not ok:
        raise HTTPException(status_code=404, detail="Pekerjaan tidak ditemukan.")
    return {"deleted": True}

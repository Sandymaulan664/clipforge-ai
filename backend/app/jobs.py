"""Antrean pekerjaan 1-worker berurutan + auto-cleanup TTL (aman untuk server 512 MB)."""

from __future__ import annotations

import queue
import secrets
import shutil
import threading
import time
import uuid
from pathlib import Path

from .config import CLEANUP_INTERVAL_SECONDS, JOB_TTL_SECONDS, MAX_QUEUE_SIZE, TMP_JOBS_DIR
from .models import EditPlan, JobStatusResponse
from .renderer import render_mp4_job


class JobRecord:
    def __init__(self, job_id: str, token: str, work_dir: Path, input_path: Path, plan: EditPlan) -> None:
        now = time.time()
        self.job_id = job_id
        self.token = token
        self.work_dir = work_dir
        self.input_path = input_path
        self.plan = plan
        self.status: str = "queued"
        self.stage: str = "Menunggu antrean..."
        self.percent: int = 0
        self.eta_sec: int | None = None
        self.output_path: Path | None = None
        self.output_size_bytes: int | None = None
        self.output_filename: str | None = None
        self.width: int | None = None
        self.height: int | None = None
        self.duration_sec: float | None = None
        self.codec_info: str | None = None
        self.expires_at: float | None = None
        self.error: str | None = None
        self.cancelled: bool = False
        self.created_at = now
        self.updated_at = now

    def to_response(self, queue_position: int = 0, include_token: bool = False) -> JobStatusResponse:
        return JobStatusResponse(
            job_id=self.job_id,
            token=self.token if include_token else None,
            status=self.status,  # type: ignore[arg-type]
            stage=self.stage,
            percent=self.percent,
            queue_position=queue_position,
            eta_sec=self.eta_sec,
            output_size_bytes=self.output_size_bytes,
            output_filename=self.output_filename,
            width=self.width,
            height=self.height,
            duration_sec=self.duration_sec,
            codec_info=self.codec_info,
            expires_at=self.expires_at,
            error=self.error,
            created_at=self.created_at,
            updated_at=self.updated_at,
        )


class JobManager:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._jobs: dict[str, JobRecord] = {}
        self._queue: queue.Queue[str] = queue.Queue()
        self._active_job_id: str | None = None
        self._started = False

    def start(self) -> None:
        with self._lock:
            if self._started:
                return
            self._started = True
        threading.Thread(target=self._worker_loop, daemon=True, name="clipforge-worker").start()
        threading.Thread(target=self._cleanup_loop, daemon=True, name="clipforge-cleanup").start()

    def queue_length(self) -> int:
        return self._queue.qsize()

    def active_job_id(self) -> str | None:
        with self._lock:
            return self._active_job_id

    def create_job(self, input_path: Path, plan: EditPlan) -> JobRecord:
        pending = sum(1 for j in self._jobs.values() if j.status in ("queued", "processing"))
        if pending >= MAX_QUEUE_SIZE:
            raise RuntimeError(f"Antrean penuh (maks {MAX_QUEUE_SIZE} pekerjaan). Coba lagi setelah job selesai.")

        job_id = uuid.uuid4().hex[:12]
        token = secrets.token_urlsafe(16)
        work_dir = input_path.parent
        rec = JobRecord(job_id, token, work_dir, input_path, plan)
        with self._lock:
            self._jobs[job_id] = rec
        self._queue.put(job_id)
        return rec

    def get_job(self, job_id: str) -> JobRecord | None:
        with self._lock:
            return self._jobs.get(job_id)

    def get_status(self, job_id: str) -> JobStatusResponse | None:
        with self._lock:
            rec = self._jobs.get(job_id)
            if not rec:
                return None
            pos = 0
            if rec.status == "queued":
                queued_ids = [j.job_id for j in self._jobs.values() if j.status == "queued"]
                pos = queued_ids.index(job_id) + 1 if job_id in queued_ids else 1
            return rec.to_response(queue_position=pos)

    def cancel_and_delete(self, job_id: str, token: str | None = None) -> bool:
        with self._lock:
            rec = self._jobs.get(job_id)
            if not rec:
                return False
            if token and rec.token != token:
                raise PermissionError("Token job tidak valid.")
            rec.cancelled = True
            rec.status = "cancelled"
            rec.stage = "Dibatalkan & file sementara dihapus."
            rec.updated_at = time.time()
            work_dir = rec.work_dir
        shutil.rmtree(work_dir, ignore_errors=True)
        return True

    def _worker_loop(self) -> None:
        while True:
            job_id = self._queue.get()
            with self._lock:
                rec = self._jobs.get(job_id)
                if not rec or rec.cancelled:
                    continue
                self._active_job_id = job_id
                rec.status = "processing"
                rec.stage = "Memulai pemrosesan bertahap..."
                rec.percent = 3
                rec.updated_at = time.time()

            def _progress(stage: str, pct: int, eta: int | None) -> None:
                with self._lock:
                    if rec.cancelled:
                        return
                    rec.stage = stage
                    rec.percent = max(0, min(99, pct))
                    rec.eta_sec = eta
                    rec.updated_at = time.time()

            try:
                result = render_mp4_job(
                    input_path=rec.input_path,
                    work_dir=rec.work_dir,
                    plan=rec.plan,
                    on_progress=_progress,
                    is_cancelled=lambda: rec.cancelled,
                )
                slug = "".join(ch if ch.isalnum() else "-" for ch in rec.plan.title.lower()).strip("-")[:28] or "short"
                with self._lock:
                    if rec.cancelled:
                        shutil.rmtree(rec.work_dir, ignore_errors=True)
                    else:
                        rec.status = "completed"
                        rec.stage = "Selesai! Siap diunduh."
                        rec.percent = 100
                        rec.eta_sec = 0
                        rec.output_path = result["output_path"]  # type: ignore[assignment]
                        rec.output_size_bytes = int(result["output_size_bytes"])  # type: ignore[arg-type]
                        rec.output_filename = f"clipforge-{slug}-{rec.plan.resolution}.mp4"
                        rec.width = int(result["width"])  # type: ignore[arg-type]
                        rec.height = int(result["height"])  # type: ignore[arg-type]
                        rec.duration_sec = float(result["duration_sec"])  # type: ignore[arg-type]
                        rec.codec_info = str(result["codec_info"])
                        rec.expires_at = time.time() + JOB_TTL_SECONDS
                        rec.updated_at = time.time()
            except Exception as exc:
                with self._lock:
                    if not rec.cancelled:
                        rec.status = "failed"
                        rec.stage = "Gagal merender."
                        rec.error = str(exc)
                        rec.updated_at = time.time()
                shutil.rmtree(rec.work_dir, ignore_errors=True)
            finally:
                with self._lock:
                    self._active_job_id = None
                self._queue.task_done()

    def cleanup_expired(self) -> int:
        now = time.time()
        removed = 0
        with self._lock:
            expired_ids = [
                jid for jid, rec in self._jobs.items()
                if (rec.expires_at and now > rec.expires_at)
                or (rec.status in ("failed", "cancelled") and now - rec.updated_at > 600)
            ]
            for jid in expired_ids:
                rec = self._jobs[jid]
                shutil.rmtree(rec.work_dir, ignore_errors=True)
                rec.status = "expired"
                rec.output_path = None
                rec.stage = "File sementara telah dibersihkan otomatis."
                del self._jobs[jid]
                removed += 1

        # Bersihkan folder yatim di TMP_JOBS_DIR
        for child in TMP_JOBS_DIR.iterdir():
            if child.is_dir():
                try:
                    age = now - child.stat().st_mtime
                    if age > JOB_TTL_SECONDS + 300:
                        shutil.rmtree(child, ignore_errors=True)
                        removed += 1
                except Exception:
                    pass
        return removed

    def _cleanup_loop(self) -> None:
        while True:
            time.sleep(CLEANUP_INTERVAL_SECONDS)
            self.cleanup_expired()


job_manager = JobManager()

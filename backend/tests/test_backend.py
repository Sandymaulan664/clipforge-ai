"""Unit & integration tests for CLIPFORGE AI FastAPI backend.

Jalankan dari /home/antigravity/clipforge-ai/backend:
    python3 tests/test_backend.py
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import uvicorn  # noqa: E402

from app.analyzer import parse_transcript, run_analysis  # noqa: E402
from app.config import TMP_JOBS_DIR  # noqa: E402
from app.jobs import JobManager  # noqa: E402
from app.main import app  # noqa: E402
from app.models import AnalyzeRequest, EditPlan, EditSegment, ReferenceProfile, SubtitleCueInput  # noqa: E402
from app.renderer import analyze_reference_with_ffmpeg, get_ffmpeg_info, probe_video_metadata, render_mp4_job  # noqa: E402


SAMPLE_SRT = """1
00:00:00,000 --> 00:00:08,000
Mengapa langit terlihat biru di siang hari? Ini adalah fakta sains cahaya yang menarik.

2
00:00:08,000 --> 00:00:38,000
Prinsip hamburan Rayleigh menjelaskan bagaimana gelombang pendek dipantulkan atmosfer bumi.

3
00:00:38,000 --> 00:01:15,000
Intinya, panjang gelombang biru lebih pendek daripada merah sehingga tampak dominan di mata kita.

4
00:01:15,000 --> 00:02:05,000
Kesimpulannya, saat matahari terbenam jalur cahaya lebih panjang sehingga langit berubah jingga.
"""


def _http_json(url: str, method: str = "GET", payload: dict | None = None) -> tuple[int, dict]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        body = err.read().decode("utf-8")
        try:
            return err.code, json.loads(body)
        except Exception:
            return err.code, {"raw": body}


def _http_multipart(
    url: str,
    fields: dict[str, str],
    file_field: str,
    filename: str,
    file_bytes: bytes,
    content_type: str = "video/mp4",
) -> tuple[int, dict]:
    boundary = "----ClipForgeTestBoundary7MA4YWxkTrZu0gW"
    parts: list[bytes] = []
    for k, v in fields.items():
        parts.append(
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{k}"\r\n\r\n'
            f"{v}\r\n".encode("utf-8")
        )
    parts.append(
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="{file_field}"; filename="{filename}"\r\n'
        f"Content-Type: {content_type}\r\n\r\n".encode("utf-8")
        + file_bytes
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    body = b"".join(parts)
    req = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8")
        try:
            return err.code, json.loads(raw)
        except Exception:
            return err.code, {"raw": raw}


class TestAnalyzer(unittest.TestCase):
    def test_parse_srt_and_vtt_and_plain(self) -> None:
        mode, cues, plain = parse_transcript(SAMPLE_SRT)
        self.assertEqual(mode, "timed")
        self.assertEqual(len(cues), 4)
        self.assertIn("Rayleigh", plain)

        vtt = "WEBVTT\n\n00:00.000 --> 00:05.500 align:start\n<b>Halo</b> dunia sains.\n"
        v_mode, v_cues, _ = parse_transcript(vtt)
        self.assertEqual(v_mode, "timed")
        self.assertEqual(v_cues[0]["text"], "Halo dunia sains.")

        p_mode, p_cues, p_text = parse_transcript("Teks biasa tanpa timestamp.")
        self.assertEqual(p_mode, "plain")
        self.assertEqual(p_cues, [])
        self.assertEqual(p_text, "Teks biasa tanpa timestamp.")

        n_mode, n_cues, _ = parse_transcript("   ")
        self.assertEqual(n_mode, "none")
        self.assertEqual(n_cues, [])

    def test_analysis_timed_with_refs(self) -> None:
        req = AnalyzeRequest(
            youtube_id="M7lc1UVf-VE",
            title="Mengapa Langit Terlihat Biru?",
            description="Penjelasan fisika dan sains cahaya.",
            duration_sec=125.0,
            target_duration=75,
            transcript_raw=SAMPLE_SRT,
            references=[
                ReferenceProfile(name="ref1.mp4", cutsPerMinute=21.0, paceLabel="Cepat"),
            ],
        )
        res = run_analysis(req)
        self.assertEqual(res.detected_category, "Sains dan teknologi")
        self.assertEqual(res.moment_source, "transcript-timed")
        self.assertGreaterEqual(len(res.candidates), 2)
        self.assertIn("Mendekati Referensi", str(res.template_a["label"]))
        self.assertEqual(str(res.template_b["label"]), "Gaya B — Alternatif Kreatif")
        self.assertNotEqual(res.template_a["template"]["family"], res.template_b["template"]["family"])

    def test_analysis_structural_without_transcript(self) -> None:
        req = AnalyzeRequest(
            youtube_id="abc123def45",
            title="Sejarah Nusantara",
            duration_sec=300.0,
            target_duration=75,
            transcript_raw="",
        )
        res = run_analysis(req)
        self.assertEqual(res.detected_category, "Sejarah yang terverifikasi")
        self.assertEqual(res.moment_source, "structural")
        self.assertEqual(len(res.candidates), 3)
        self.assertIn("Paling Sesuai Konten", str(res.template_a["label"]))


class TestJobManager(unittest.TestCase):
    def test_queue_token_cancel_and_ttl_cleanup(self) -> None:
        mgr = JobManager()
        with tempfile.TemporaryDirectory() as td:
            work_dir = Path(td) / "job_test_1"
            work_dir.mkdir(parents=True)
            inp = work_dir / "input.mp4"
            inp.write_bytes(b"fake")

            plan = EditPlan(title="Tes Queue", rights_confirmed=True)
            rec = mgr.create_job(input_path=inp, plan=plan)
            self.assertEqual(rec.status, "queued")
            st = mgr.get_status(rec.job_id)
            assert st is not None
            self.assertEqual(st.queue_position, 1)

            with self.assertRaises(PermissionError):
                mgr.cancel_and_delete(rec.job_id, token="wrong-token")

            self.assertTrue(mgr.cancel_and_delete(rec.job_id, token=rec.token))
            self.assertFalse(work_dir.exists())

            # Test TTL cleanup
            work_dir2 = Path(td) / "job_test_2"
            work_dir2.mkdir(parents=True)
            inp2 = work_dir2 / "input.mp4"
            inp2.write_bytes(b"fake2")
            rec2 = mgr.create_job(input_path=inp2, plan=plan)
            rec2.expires_at = time.time() - 5
            removed = mgr.cleanup_expired()
            self.assertGreaterEqual(removed, 1)
            self.assertFalse(work_dir2.exists())
            self.assertIsNone(mgr.get_job(rec2.job_id))


class TestFastApiEndpoints(unittest.TestCase):
    server: uvicorn.Server
    thread: threading.Thread
    base_url: str

    @classmethod
    def setUpClass(cls) -> None:
        port = 18765
        cls.base_url = f"http://127.0.0.1:{port}"
        config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error")
        cls.server = uvicorn.Server(config)
        cls.thread = threading.Thread(target=cls.server.run, daemon=True)
        cls.thread.start()
        for _ in range(40):
            try:
                code, _ = _http_json(f"{cls.base_url}/api/health")
                if code == 200:
                    return
            except Exception:
                time.sleep(0.1)
        raise RuntimeError("Uvicorn test server failed to start.")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.should_exit = True
        cls.thread.join(timeout=5)

    def test_health_and_analyze_and_rights_guard(self) -> None:
        code, health = _http_json(f"{self.base_url}/api/health")
        self.assertEqual(code, 200)
        self.assertTrue(health["ok"])
        self.assertEqual(health["service"], "clipforge-ai-backend")

        code_a, res_a = _http_json(
            f"{self.base_url}/api/analyze",
            method="POST",
            payload={
                "youtube_id": "M7lc1UVf-VE",
                "title": "Fakta Sains Cahaya",
                "duration_sec": 120,
                "target_duration": 75,
                "transcript_raw": SAMPLE_SRT,
            },
        )
        self.assertEqual(code_a, 200)
        self.assertEqual(res_a["moment_source"], "transcript-timed")
        self.assertGreaterEqual(len(res_a["candidates"]), 1)

        # Reject missing rights confirmation (400 if ffmpeg present, 503 if not)
        ok_ff, _ = get_ffmpeg_info()
        code_j, body_j = _http_multipart(
            f"{self.base_url}/api/jobs",
            fields={"edit_plan": json.dumps({"title": "Uji", "rights_confirmed": False})},
            file_field="file",
            filename="clip.mp4",
            file_bytes=b"0000fakevideo",
        )
        if ok_ff:
            self.assertEqual(code_j, 400)
            self.assertIn("izin", str(body_j.get("detail", "")).lower())
        else:
            self.assertEqual(code_j, 503)

        # Bad job id returns 404
        code_404, _ = _http_json(f"{self.base_url}/api/jobs/nonexistent123")
        self.assertEqual(code_404, 404)

    def test_real_ffmpeg_render_and_api_end_to_end(self) -> None:
        ok_ff, ff_ver = get_ffmpeg_info()
        if not ok_ff:
            self.skipTest("FFmpeg belum terpasang di lingkungan VM.")

        with tempfile.TemporaryDirectory() as td:
            src = Path(td) / "synthetic_src.mp4"
            # Generate 4s 640x360 landscape video + sine audio
            cmd = [
                "ffmpeg", "-y",
                "-f", "lavfi", "-i", "testsrc=duration=4:size=640x360:rate=30",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=4",
                "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-shortest",
                str(src),
            ]
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
            self.assertEqual(proc.returncode, 0, f"Gagal membuat video uji: {proc.stderr[-300:]}")

            # 1) Test reference style analysis endpoint
            ref_code, ref_res = _http_multipart(
                f"{self.base_url}/api/references/analyze",
                fields={},
                file_field="file",
                filename="ref.mp4",
                file_bytes=src.read_bytes(),
            )
            self.assertEqual(ref_code, 200)
            self.assertEqual(ref_res["aspectLabel"], "16:9 Horizontal")

            # 2) Direct single-segment fit-blur + subtitle + fade + volume test
            work_dir = Path(td) / "render_single"
            work_dir.mkdir()
            inp_copy = work_dir / "input.mp4"
            shutil.copy2(src, inp_copy)
            plan = EditPlan(
                title="Uji Render Tunggal",
                resolution="720p",
                reframe_mode="fit-blur",
                transition="fade",
                source_volume=0.8,
                segments=[EditSegment(start=0.5, end=3.5)],
                subtitles=[SubtitleCueInput(start=0.2, end=2.5, text="Uji subtitle bahasa Indonesia")],
                rights_confirmed=True,
            )
            progress_events: list[int] = []
            res = render_mp4_job(
                input_path=inp_copy,
                work_dir=work_dir,
                plan=plan,
                on_progress=lambda _s, pct, _e: progress_events.append(pct),
                is_cancelled=lambda: False,
            )
            out_path = Path(res["output_path"])
            self.assertTrue(out_path.exists())
            self.assertGreater(out_path.stat().st_size, 10_000)
            self.assertFalse(inp_copy.exists(), "Input sementara harus langsung dihapus.")
            self.assertFalse((work_dir / "subs.srt").exists(), "File SRT sementara harus dihapus.")
            meta = probe_video_metadata(out_path)
            self.assertEqual(meta["width"], 720)
            self.assertEqual(meta["height"], 1280)
            self.assertAlmostEqual(float(meta["duration"]), 3.0, delta=0.5)
            self.assertTrue(progress_events)

            # 3) Full API job lifecycle: POST -> poll -> download -> DELETE
            plan_json = json.dumps({
                "title": "API Render Multi",
                "resolution": "720p",
                "reframe_mode": "cover",
                "crop_x": 0.5,
                "transition": "cut",
                "source_volume": 1.0,
                "segments": [{"start": 0.0, "end": 1.5}, {"start": 2.0, "end": 3.5}],
                "subtitles": [{"start": 0.1, "end": 2.0, "text": "Multi segmen OK"}],
                "rights_confirmed": True,
            })
            j_code, j_res = _http_multipart(
                f"{self.base_url}/api/jobs",
                fields={"edit_plan": plan_json},
                file_field="file",
                filename="source.mp4",
                file_bytes=src.read_bytes(),
            )
            self.assertEqual(j_code, 202, f"Unexpected response: {j_res}")
            job_id = j_res["job_id"]
            token = j_res["token"]
            self.assertTrue(token)

            final_status = None
            for _ in range(60):
                _, st = _http_json(f"{self.base_url}/api/jobs/{job_id}")
                if st["status"] in ("completed", "failed"):
                    final_status = st
                    break
                time.sleep(0.25)

            assert final_status is not None
            self.assertEqual(final_status["status"], "completed", f"Render gagal: {final_status}")
            self.assertEqual(final_status["width"], 720)
            self.assertEqual(final_status["height"], 1280)

            # Wrong token must fail with 403
            try:
                urllib.request.urlopen(f"{self.base_url}/api/jobs/{job_id}/download?token=bad", timeout=10)
                self.fail("Seharusnya mengembalikan HTTP 403 untuk token salah.")
            except urllib.error.HTTPError as err:
                self.assertEqual(err.code, 403)

            # Real download succeeds and is MP4
            with urllib.request.urlopen(
                f"{self.base_url}/api/jobs/{job_id}/download?token={token}", timeout=15
            ) as dl:
                mp4_bytes = dl.read()
                self.assertEqual(dl.status, 200)
                self.assertIn(b"ftyp", mp4_bytes[:32])
                self.assertGreater(len(mp4_bytes), 10_000)

            # Delete cleans up temp dir
            d_code, d_res = _http_json(f"{self.base_url}/api/jobs/{job_id}?token={token}", method="DELETE")
            self.assertEqual(d_code, 200)
            self.assertTrue(d_res["deleted"])
            print(f"\n[REAL FFMPEG VERIFIED] {ff_ver} · single={out_path.stat().st_size}B · multi_dl={len(mp4_bytes)}B")


if __name__ == "__main__":
    # Bersihkan sisa folder temp sebelum test
    os.makedirs(TMP_JOBS_DIR, exist_ok=True)
    unittest.main(verbosity=2)

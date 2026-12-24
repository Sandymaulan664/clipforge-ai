"""Renderer FFmpeg bertahap & hemat RAM (khusus sumber file berizin — TANPA yt-dlp)."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
from collections.abc import Callable
from pathlib import Path

from .config import FFMPEG_THREADS
from .models import EditPlan, ReferenceProfile, SubtitleCueInput


def get_ffmpeg_info() -> tuple[bool, str | None]:
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        return False, None
    try:
        res = subprocess.run([ffmpeg_bin, "-version"], capture_output=True, text=True, timeout=5)
        first = (res.stdout or "").splitlines()[0] if res.stdout else "ffmpeg"
        return True, first
    except Exception:
        return False, None


def probe_video_metadata(path: Path) -> dict[str, float | int]:
    ffprobe_bin = shutil.which("ffprobe")
    if not ffprobe_bin:
        return {"width": 0, "height": 0, "duration": 0.0}
    try:
        res = subprocess.run(
            [
                ffprobe_bin,
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height:format=duration",
                "-of",
                "json",
                str(path),
            ],
            capture_output=True,
            text=True,
            timeout=15,
        )
        data = json.loads(res.stdout or "{}")
        streams = data.get("streams") or [{}]
        fmt = data.get("format") or {}
        return {
            "width": int(streams[0].get("width") or 0),
            "height": int(streams[0].get("height") or 0),
            "duration": float(fmt.get("duration") or 0.0),
        }
    except Exception:
        return {"width": 0, "height": 0, "duration": 0.0}


def analyze_reference_with_ffmpeg(video_path: Path, filename: str) -> ReferenceProfile:
    """Analisis gaya ringan dari video referensi menggunakan FFmpeg scdet/scene metadata."""
    meta = probe_video_metadata(video_path)
    duration = max(1.0, float(meta.get("duration") or 1.0))
    width = int(meta.get("width") or 0)
    height = int(meta.get("height") or 0)
    ratio = (width / height) if height > 0 else 1.0
    aspect_label = "9:16 Vertikal" if ratio < 0.72 else "16:9 Horizontal" if ratio > 1.3 else "1:1 / Kotak"

    cuts = 0
    ffmpeg_bin = shutil.which("ffmpeg")
    if ffmpeg_bin:
        try:
            proc = subprocess.run(
                [
                    ffmpeg_bin,
                    "-i",
                    str(video_path),
                    "-vf",
                    "select='gt(scene,0.32)',showinfo",
                    "-vsync",
                    "vfr",
                    "-f",
                    "null",
                    "-",
                ],
                capture_output=True,
                text=True,
                timeout=45,
            )
            cuts = len(re.findall(r"pts_time:", proc.stderr or ""))
        except Exception:
            cuts = 0

    cpm = round((cuts / duration) * 60.0, 1)
    pace = "Cepat" if cpm >= 18 else "Sedang" if cpm >= 7 else "Tenang"
    transition = "Cut cepat / jump-cut" if cpm >= 15 else "Fade halus / alur tenang"
    effect = "Zoom dinamis & ritme tinggi" if cpm >= 15 else "Bersih, minimal & fokus ke materi"

    return ReferenceProfile(
        name=filename,
        cutsPerMinute=cpm,
        paceLabel=pace,
        aspectLabel=aspect_label,
        focusZone="Tengah",
        transitionHint=transition,
        subtitleStyleHint="Outline tegas / kontras tinggi" if cpm >= 15 else "Kotak gelap bersih",
        effectHint=effect,
        colorMood="Netral",
        dominantColor="#E85D3F",
    )


def _fmt_srt_ts(sec: float) -> str:
    s = max(0.0, sec)
    h = int(s // 3600)
    m = int((s % 3600) // 60)
    ss = int(s % 60)
    ms = int(round((s - int(s)) * 1000)) % 1000
    return f"{h:02d}:{m:02d}:{ss:02d},{ms:03d}"


def write_srt_file(cues: list[SubtitleCueInput], srt_path: Path) -> None:
    blocks = []
    for idx, c in enumerate(cues, start=1):
        blocks.append(f"{idx}\n{_fmt_srt_ts(c.start)} --> {_fmt_srt_ts(c.end)}\n{c.text.strip()}")
    srt_path.write_text("\n\n".join(blocks), encoding="utf-8")


def _build_scale_filter(width: int, height: int, mode: str, crop_x: float) -> str:
    if mode == "cover":
        cx = max(0.0, min(1.0, crop_x))
        return (
            f"scale={width}:{height}:force_original_aspect_ratio=increase,"
            f"crop={width}:{height}:(iw-ow)*{cx:.3f}:(ih-oh)/2"
        )
    # Default ramah & anti-terpotong: Fit Blur (blur ringan hemat CPU dengan downscale!)
    return (
        f"split[bg][fg];"
        f"[bg]scale=120:213:force_original_aspect_ratio=increase,"
        f"crop=120:213,boxblur=4:1,scale={width}:{height},eq=brightness=-0.12[bgb];"
        f"[fg]scale={width}:{height}:force_original_aspect_ratio=decrease[fgs];"
        f"[bgb][fgs]overlay=(W-w)/2:(H-h)/2"
    )


def render_mp4_job(
    *,
    input_path: Path,
    work_dir: Path,
    plan: EditPlan,
    on_progress: Callable[[str, int, int | None], None],
    is_cancelled: Callable[[], bool],
) -> dict[str, object]:
    """Menjalankan rendering FFmpeg bertahap (trim -> reframe 9:16 -> subtitle -> MP4 H.264 ultrafast)."""
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError("FFmpeg tidak tersedia di lingkungan server.")

    out_w, out_h = (1080, 1920) if plan.resolution == "1080p" else (720, 1280)
    src_meta = probe_video_metadata(input_path)
    src_dur = float(src_meta.get("duration") or 0.0)

    segments = plan.segments or [type("Seg", (), {"start": 0.0, "end": min(src_dur or 60.0, 180.0)})()]
    total_target_dur = 0.0
    srt_path: Path | None = None
    list_file: Path | None = None
    direct_trim_args: list[str] = []

    if len(segments) == 1:
        # Hemat RAM & CPU server gratis: 1 segmen langsung di-render sekali jalan (tanpa double encoding)
        seg = segments[0]
        start = max(0.0, float(seg.start))
        end = float(seg.end)
        if src_dur > 0:
            end = min(src_dur, end)
        seg_dur = max(0.5, end - start)
        total_target_dur = seg_dur
        merged_path = input_path
        direct_trim_args = ["-ss", f"{start:.3f}", "-t", f"{seg_dur:.3f}"]
        on_progress("Menyiapkan render tunggal 9:16 (tanpa double encoding)...", 20, None)
    else:
        # Tahap 1: Trim tiap segmen (hemat RAM: tidak memuat seluruh video sekaligus)
        part_paths: list[Path] = []
        for idx, seg in enumerate(segments):
            if is_cancelled():
                raise RuntimeError("Pekerjaan dibatalkan oleh pengguna.")
            start = max(0.0, float(seg.start))
            end = float(seg.end)
            if src_dur > 0:
                end = min(src_dur, end)
            seg_dur = max(0.5, end - start)
            total_target_dur += seg_dur

            on_progress(f"Memotong segmen {idx + 1}/{len(segments)}...", min(28, 5 + int((idx + 1) / len(segments) * 20)), None)
            part = work_dir / f"part_{idx:02d}.mp4"
            cmd_trim = [
                ffmpeg_bin, "-y",
                "-ss", f"{start:.3f}",
                "-i", str(input_path),
                "-t", f"{seg_dur:.3f}",
                "-c:v", "libx264", "-preset", "ultrafast", "-crf", "24",
                "-threads", str(FFMPEG_THREADS),
                "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2",
                "-avoid_negative_ts", "make_zero",
                str(part),
            ]
            proc = subprocess.run(cmd_trim, capture_output=True, text=True, timeout=300)
            if proc.returncode != 0:
                raise RuntimeError(f"FFmpeg gagal memotong segmen {idx + 1}: {(proc.stderr or '')[-300:]}")
            part_paths.append(part)

        # Tahap 2: Gabungkan segmen terpilih
        on_progress("Menggabungkan segmen terpilih...", 32, None)
        list_file = work_dir / "concat.txt"
        list_file.write_text("\n".join(f"file '{p.name}'" for p in part_paths), encoding="utf-8")
        merged_path = work_dir / "merged.mp4"
        cmd_cat = [
            ffmpeg_bin, "-y", "-f", "concat", "-safe", "0",
            "-i", str(list_file), "-c", "copy", str(merged_path),
        ]
        proc = subprocess.run(cmd_cat, capture_output=True, text=True, timeout=120)
        if proc.returncode != 0:
            raise RuntimeError(f"FFmpeg gagal menggabungkan segmen: {(proc.stderr or '')[-300:]}")
        for p in part_paths:
            p.unlink(missing_ok=True)
        list_file.unlink(missing_ok=True)

    # Tahap 3: Reframe 9:16 + Subtitle (opsional) + H.264 ultrafast + faststart
    on_progress("Merender video vertikal 9:16 (H.264 ultrafast)...", 40, None)
    vf_chain = _build_scale_filter(out_w, out_h, plan.reframe_mode, plan.crop_x)

    if plan.subtitles:
        srt_path = work_dir / "subs.srt"
        write_srt_file(plan.subtitles, srt_path)
        escaped = str(srt_path).replace("\\", "/").replace(":", "\\:").replace("'", "\\'")
        vf_chain += f",subtitles='{escaped}':force_style='FontName=DejaVu Sans,FontSize=16,Alignment=2,MarginV=48,Outline=2'"

    if plan.transition == "fade" and total_target_dur > 1.0:
        fade_out_start = max(0.2, total_target_dur - 0.35)
        vf_chain += f",fade=t=in:st=0:d=0.25,fade=t=out:st={fade_out_start:.2f}:d=0.35"

    audio_filter_args: list[str] = []
    if abs(float(plan.source_volume) - 1.0) > 0.01:
        vol = max(0.0, min(1.5, float(plan.source_volume)))
        audio_filter_args = ["-af", f"volume={vol:.2f}"]

    output_path = work_dir / "output.mp4"
    cmd_render = [
        ffmpeg_bin, "-y",
        *direct_trim_args[:2],
        "-i", str(merged_path),
        *direct_trim_args[2:],
        "-filter_complex" if "split[" in vf_chain else "-vf",
        vf_chain,
        *audio_filter_args,
        "-r", "30",
        "-c:v", "libx264", "-preset", "ultrafast", "-crf", "26",
        "-pix_fmt", "yuv420p",
        "-threads", str(FFMPEG_THREADS),
        "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2",
        "-movflags", "+faststart",
        "-progress", "pipe:1",
        str(output_path),
    ]

    if is_cancelled():
        raise RuntimeError("Pekerjaan dibatalkan oleh pengguna.")

    proc = subprocess.Popen(cmd_render, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    stderr_text = ""
    try:
        assert proc.stdout is not None
        for line in proc.stdout:
            if is_cancelled():
                proc.terminate()
                raise RuntimeError("Pekerjaan dibatalkan oleh pengguna.")
            if line.startswith("out_time_ms="):
                try:
                    out_us = int(line.split("=", 1)[1].strip())
                    ratio = min(0.99, (out_us / 1_000_000.0) / max(1.0, total_target_dur))
                    pct = 40 + int(ratio * 56)
                    on_progress("Merender MP4 9:16...", pct, None)
                except ValueError:
                    pass
        if proc.stderr is not None:
            stderr_text = proc.stderr.read()
        proc.wait(timeout=600)
    finally:
        if proc.stdout is not None:
            proc.stdout.close()
        if proc.stderr is not None:
            proc.stderr.close()
    if proc.returncode != 0:
        err_tail = stderr_text[-350:]
        raise RuntimeError(f"FFmpeg gagal merender MP4: {err_tail}")

    # Hapus file sementara segera agar disk/RAM server gratis tetap lega
    if srt_path:
        srt_path.unlink(missing_ok=True)
    if list_file:
        list_file.unlink(missing_ok=True)
    if merged_path != input_path:
        merged_path.unlink(missing_ok=True)
    input_path.unlink(missing_ok=True)

    out_meta = probe_video_metadata(output_path)
    return {
        "output_path": output_path,
        "output_size_bytes": output_path.stat().st_size,
        "width": int(out_meta.get("width") or out_w),
        "height": int(out_meta.get("height") or out_h),
        "duration_sec": round(float(out_meta.get("duration") or total_target_dur), 1),
        "codec_info": "H.264 (libx264 ultrafast) + AAC",
    }

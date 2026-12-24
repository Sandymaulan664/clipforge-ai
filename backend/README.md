# CLIPFORGE AI Backend (Python FastAPI + FFmpeg)

Backend terpisah ringan untuk **CLIPFORGE AI** — dirancang agar bisa dijalankan pada hosting gratis (**Render Free** / **Railway Free**) dan dikendalikan penuh dari HP Android (GitHub Pages PWA).

> **Penting:** Backend ini **tidak** menggunakan `yt-dlp`, **tidak** mengunduh video YouTube, dan **tidak** melewati pembatasan/DRM YouTube. Rendering MP4 (`POST /api/jobs`) hanya memproses **file sumber yang dimiliki atau diizinkan pengguna**.

## Endpoint Utama

- `GET /api/health` — Cek status server, versi FFmpeg, RAM/disk bebas, dan panjang antrean.
- `POST /api/analyze` — Analisis metadata YouTube, transkrip sah (`.SRT`/`.VTT`/teks), kandidat klip 4 skor, & rekomendasi Gaya A/B.
- `POST /api/references/analyze` — Analisis gaya dari video referensi (maks 20 MB, **bukan** sumber render).
- `POST /api/jobs` — Upload file sumber berizin + `edit_plan` JSON → masuk antrean berurutan (1 worker aktif sekaligus).
- `GET /api/jobs/{job_id}` — Cek tahap, progres %, ETA, dan status pekerjaan.
- `GET /api/jobs/{job_id}/download?token=...` — Unduh MP4 sementara (dihapus otomatis setelah TTL 30 menit).
- `DELETE /api/jobs/{job_id}?token=...` — Batalkan job & hapus file sementara.

## Deploy Gratis Tanpa Kartu Kredit (Dari HP)

### Opsi 1: Render Free (Paling aman Rp0, tanpa kartu kredit)
1. Buka `https://dashboard.render.com` di Chrome HP dan masuk dengan akun **GitHub** (`Sandymaulan664`).
2. Pilih **New** → **Blueprint** → pilih repository `clipforge-ai` (`render.yaml` sudah tersedia otomatis).
3. Tunggu proses *build Docker* selesai (3–5 menit) hingga mendapat URL `https://clipforge-ai-backend.onrender.com`.
4. Tempel URL tersebut di tab **Ekspor → Backend Python + FFmpeg** di aplikasi **CLIPFORGE AI** Anda.
   - *Batas jujur Render Free:* `512 MB RAM`, `0.1 CPU`, tidur setelah 15 menit idle (*cold start* ~1 menit). Render FFmpeg 720p bisa memakan beberapa menit.

### Opsi 2: Railway Free (CPU 1 vCPU lebih cepat, tanpa kartu kredit di kuota awal)
1. Buka `https://railway.com` di Chrome HP → login dengan **GitHub**.
2. **New Project** → **Deploy from GitHub repo** → pilih `clipforge-ai` dan set **Root Directory** ke `backend`.
3. Generate Domain → salin URL `https://...up.railway.app` ke tab **Ekspor** CLIPFORGE AI.
   - *Batas jujur:* kredit bulanan gratis terbatas; pantau penggunaan di dashboard Railway agar tidak terhenti di tengah bulan.

## Menjalankan Lokal (Jika Punya Docker/Python)

```bash
cd backend
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

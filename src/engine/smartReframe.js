/**
 * Smart Reframe 9:16 Sisi-Klien (Adaptasi dari NalarKa smart_reframe.py).
 *
 * PRINSIP JUJUR:
 * - Memakai browser-native `FaceDetector` API (tersedia di sebagian build Chrome Android).
 * - TIDAK membawa OpenCV/ONNX desktop yang berat di RAM 6 GB.
 * - Jika `FaceDetector` tidak tersedia atau gagal mendeteksi wajah, fungsi melaporkan
 *   status `supported: false` / `detected: false` secara jujur dan menyarankan posisi
 *   manual atau mode Smart-Fit Blur agar kepala/objek penting tidak terpotong.
 */

export function isFaceDetectorSupported() {
  return typeof window !== 'undefined' && typeof window.FaceDetector === 'function';
}

/**
 * Mencoba mendeteksi wajah pada elemen `<video>` yang sedang dimuat (single frame)
 * atau beberapa sampel frame bila tersedia.
 */
export async function detectFaceOnVideo(videoEl) {
  if (!isFaceDetectorSupported()) {
    return {
      supported: false,
      tested: false,
      detected: false,
      faceCount: 0,
      centerX: 0.5,
      centerY: 0.42,
      note: 'API deteksi wajah bawaan browser (FaceDetector) tidak tersedia di perangkat/browser ini. Gunakan slider posisi manual atau mode Smart-Fit Blur.',
    };
  }

  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
    return {
      supported: true,
      tested: false,
      detected: false,
      faceCount: 0,
      centerX: 0.5,
      centerY: 0.42,
      note: 'Frame video belum siap untuk dipindai. Putar sebentar atau geser preview lalu coba lagi.',
    };
  }

  try {
    const detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 3 });
    const faces = await detector.detect(videoEl);

    if (!faces || faces.length === 0) {
      return {
        supported: true,
        tested: true,
        detected: false,
        faceCount: 0,
        centerX: 0.5,
        centerY: 0.42,
        note: 'Tidak ada wajah terdeteksi pada frame ini (mungkin slide, layar, atau B-roll). Direkomendasikan mode Smart-Fit Blur atau atur posisi manual.',
      };
    }

    // Pilih wajah terbesar sebagai pembicara utama
    let primary = faces[0];
    let maxArea = primary.boundingBox.width * primary.boundingBox.height;
    for (const f of faces.slice(1)) {
      const area = f.boundingBox.width * f.boundingBox.height;
      if (area > maxArea) {
        primary = f;
        maxArea = area;
      }
    }

    const bb = primary.boundingBox;
    const cx = Math.max(0.1, Math.min(0.9, (bb.x + bb.width / 2) / videoEl.videoWidth));
    const cy = Math.max(0.15, Math.min(0.85, (bb.y + bb.height * 0.45) / videoEl.videoHeight));

    return {
      supported: true,
      tested: true,
      detected: true,
      faceCount: faces.length,
      centerX: Number(cx.toFixed(3)),
      centerY: Number(cy.toFixed(3)),
      note:
        faces.length > 1
          ? `${faces.length} wajah terdeteksi via FaceDetector browser. Posisi difokuskan ke wajah terbesar; periksa preview agar pembicara lain tidak terpotong.`
          : '1 wajah terdeteksi via FaceDetector browser. Posisi crop 9:16 otomatis disesuaikan.',
    };
  } catch (err) {
    return {
      supported: true,
      tested: true,
      detected: false,
      faceCount: 0,
      centerX: 0.5,
      centerY: 0.42,
      note: `Deteksi wajah browser gagal dijalankan (${err?.message || 'fitur eksperimental tidak aktif'}). Gunakan posisi manual atau Smart-Fit Blur.`,
    };
  }
}

/**
 * Daftar kata kunci/angka untuk fitur Smart Subtitle emphasis.
 */
export function isImportantSubtitleWord(word) {
  const clean = (word || '').replace(/[^a-zA-Z0-9%]/g, '').toLowerCase();
  if (!clean) return false;
  if (/\d/.test(clean)) return true; // angka, persentase, tahun
  const keyWords = new Set([
    'penting', 'utama', 'fakta', 'kunci', 'inti', 'rahasia', 'prinsip',
    'alasan', 'mengapa', 'kenapa', 'bagaimana', 'kesimpulan', 'hasil',
    'bukti', 'sains', 'fisika', 'sejarah', 'teknologi', 'rayleigh',
    'gravitasi', 'energi', 'otak', 'cara', 'pertama', 'kedua', 'ketiga',
  ]);
  return keyWords.has(clean);
}

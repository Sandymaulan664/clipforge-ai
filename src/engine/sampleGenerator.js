/**
 * Generator Video Uji Sintetis Lokal (65 detik default) menggunakan Canvas + WebAudio + MediaRecorder.
 * Diberi label jujur sebagai "Video Uji Sintetis" agar pengguna maupun pengujian otomatis
 * dapat menguji seluruh pipeline (analisis visual, audio, momen, subtitle, timeline, & ekspor MP4)
 * langsung dari HP Android tanpa file eksternal.
 */

const SAMPLE_SCENES = [
  {
    title: '01 · PEMBUKA',
    headline: 'Mengapa Langit Terlihat Biru?',
    sub: 'Contoh materi sains edukatif berdurasi 65 detik.',
    bg: ['#122234', '#0b1521'],
    accent: '#38BDF8',
    freq: 261.63,
  },
  {
    title: '02 · SPEKTRUM CAHAYA',
    headline: 'Cahaya Matahari Terdiri dari Banyak Warna',
    sub: 'Setiap warna memiliki panjang gelombang yang berbeda.',
    bg: ['#261e14', '#16110b'],
    accent: '#D99B26',
    freq: 329.63,
  },
  {
    title: '03 · HAMBURAN RAYLEIGH',
    headline: 'Gelombang Biru Lebih Mudah Tersebar',
    sub: 'Molekul gas di atmosfer menghamburkan warna biru ke segala arah.',
    bg: ['#102520', '#091613'],
    accent: '#2FA873',
    freq: 392.0,
  },
  {
    title: '04 · SAAT SENJA',
    headline: 'Mengapa Sore Berubah Oranye?',
    sub: 'Cahaya menempuh lapisan atmosfer lebih panjang sehingga merah tersisa.',
    bg: ['#2b1713', '#170d0b'],
    accent: '#E85D3F',
    freq: 440.0,
  },
  {
    title: '05 · KESIMPULAN',
    headline: 'Fisika Sederhana di Atas Kepala Kita',
    sub: 'Langit biru dan senja oranye berasal dari prinsip hamburan yang sama.',
    bg: ['#1b1c22', '#0f1014'],
    accent: '#F4F2ED',
    freq: 293.66,
  },
];

const SAMPLE_LINES = [
  'Pernah bertanya mengapa langit di siang hari terlihat berwarna biru cerah?',
  'Cahaya matahari tampak putih, padahal tersusun dari berbagai panjang gelombang warna.',
  'Saat masuk ke atmosfer, molekul gas menghamburkan gelombang biru jauh lebih kuat. Fenomena ini disebut hamburan Rayleigh.',
  'Menjelang senja, sinar matahari menempuh jarak atmosfer lebih panjang sehingga warna merah dan oranye lebih dominan.',
  'Jadi warna langit pagi hingga senja sebenarnya dijelaskan oleh prinsip fisika sederhana yang sama.',
];

function formatSrtTime(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = Math.floor(s % 60);
  const ms = Math.round((s - Math.floor(s)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
}

export function buildSampleTranscriptSrt(durationSec = 65) {
  const step = durationSec / SAMPLE_LINES.length;
  return SAMPLE_LINES.map((line, i) => {
    const start = i * step;
    const end = Math.min(durationSec, (i + 1) * step);
    return `${i + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${line}`;
  }).join('\n\n');
}

export const SAMPLE_TRANSCRIPT_SRT = buildSampleTranscriptSrt(65);

export async function generateSyntheticSampleVideo({ durationSec = 65, onProgress } = {}) {
  if (typeof MediaRecorder !== 'function') {
    throw new Error('MediaRecorder tidak didukung di browser ini untuk membuat video uji.');
  }

  const width = 640;
  const height = 360;
  const fps = 15;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // Audio sintetis (ritme nada halus yang mewakili segmen aktif & jeda)
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const audioCtx = AudioCtx ? new AudioCtx() : null;
  const dest = audioCtx ? audioCtx.createMediaStreamDestination() : null;
  let osc = null;
  let gain = null;
  if (audioCtx && dest) {
    if (audioCtx.state === 'suspended') {
      try { await audioCtx.resume(); } catch { /* ignore */ }
    }
    osc = audioCtx.createOscillator();
    gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 261.63;
    gain.gain.value = 0.06;
    osc.connect(gain);
    gain.connect(dest);
    osc.start();
  }

  const canvasStream = canvas.captureStream(fps);
  const combinedTracks = [...canvasStream.getVideoTracks()];
  if (dest) combinedTracks.push(...dest.stream.getAudioTracks());
  const stream = new MediaStream(combinedTracks);

  const mime =
    ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) =>
      MediaRecorder.isTypeSupported(m)
    ) || 'video/webm';

  const chunks = [];
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1_200_000 });
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const sceneLen = durationSec / SAMPLE_SCENES.length;
  const renderFrame = (t) => {
    const idx = Math.min(SAMPLE_SCENES.length - 1, Math.floor(t / sceneLen));
    const sc = SAMPLE_SCENES[idx];
    const local = (t - idx * sceneLen) / sceneLen;
    const subText = idx === 0
      ? `Contoh materi sains edukatif berdurasi ${durationSec} detik.`
      : sc.sub;

    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, sc.bg[0]);
    grad.addColorStop(1, sc.bg[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Animated orbit / wave visual (memberi variasi motion nyata antar frame)
    ctx.strokeStyle = sc.accent;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(width * (0.25 + 0.5 * Math.sin(t * 0.4) * 0.5 + 0.25), height * 0.5, 95 + Math.sin(t * 2) * 14, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    for (let x = 0; x <= width; x += 24) {
      const y = height - 48 + Math.sin(x * 0.02 + t * 2.5) * 14;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Label
    ctx.fillStyle = sc.accent;
    ctx.font = 'bold 13px monospace';
    ctx.fillText(sc.title, 44, 72);

    ctx.fillStyle = '#F4F2ED';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(sc.headline, 44, 152, width - 88);

    ctx.fillStyle = '#B8BDC7';
    ctx.font = '16px sans-serif';
    ctx.fillText(subText, 44, 198, width - 88);

    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '11px monospace';
    ctx.fillText(`VIDEO UJI SINTETIS · ${t.toFixed(1)}s / ${durationSec}s`, 44, height - 24);

    // Progress bar per scene
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(44, height - 66, width - 88, 4);
    ctx.fillStyle = sc.accent;
    ctx.fillRect(44, height - 66, (width - 88) * Math.min(1, local), 4);

    // Modulate audio envelope for realistic peaks
    if (osc && gain && audioCtx) {
      osc.frequency.setTargetAtTime(sc.freq, audioCtx.currentTime, 0.05);
      const pulse = 0.025 + 0.055 * Math.abs(Math.sin(t * 2.4));
      gain.gain.setTargetAtTime(pulse, audioCtx.currentTime, 0.04);
    }
  };

  return new Promise((resolve, reject) => {
    const startMs = performance.now();
    let raf = null;
    let finished = false;

    recorder.onerror = (ev) => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(raf);
      stream.getTracks().forEach((tr) => tr.stop());
      if (audioCtx) audioCtx.close().catch(() => {});
      reject(ev.error || new Error('Gagal merekam video uji sintetis.'));
    };

    recorder.onstop = () => {
      if (finished) return;
      finished = true;
      stream.getTracks().forEach((tr) => tr.stop());
      if (osc) try { osc.stop(); } catch { /* ignore */ }
      if (audioCtx) audioCtx.close().catch(() => {});
      const ext = mime.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunks, { type: mime.split(';')[0] });
      const file = new File([blob], `clipforge-uji-${durationSec}s.${ext}`, { type: blob.type });
      resolve({ file, transcript: buildSampleTranscriptSrt(durationSec), topic: 'Mengapa Langit Terlihat Biru?' });
    };

    recorder.start(250);

    const tick = () => {
      const elapsedSec = (performance.now() - startMs) / 1000;
      if (elapsedSec >= durationSec) {
        onProgress?.(1, 'Menyelesaikan video uji...');
        recorder.stop();
        return;
      }
      renderFrame(elapsedSec);
      onProgress?.(elapsedSec / durationSec, `Membuat video uji (${Math.floor(elapsedSec)}/${durationSec} dtk)`);
      raf = requestAnimationFrame(tick);
    };
    tick();
  });
}

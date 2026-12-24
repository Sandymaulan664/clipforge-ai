/**
 * Analisis video & audio nyata sisi-klien (Client-side Computer Vision + Audio DSP).
 * Dirancang hemat RAM untuk POCO X6 (8 GB RAM):
 * - Frame di-downscale ke 160x90 sebelum analisis piksel
 * - Sampling adaptif agar video panjang tidak menghabiskan memori
 * - Audio waveform diekstrak secara aman; fallback graceful jika file terlalu besar
 */

function seekVideo(video, timeSec) {
  return new Promise((resolve, reject) => {
    const clamped = Math.max(0, Math.min(timeSec, Math.max(0, video.duration - 0.05)));
    let done = false;
    const timeout = setTimeout(() => {
      if (done) return;
      done = true;
      cleanup();
      resolve(); // Jangan gantung proses jika frame terlambat
    }, 2500);

    const onSeeked = () => {
      if (done) return;
      done = true;
      cleanup();
      resolve();
    };
    const onError = () => {
      if (done) return;
      done = true;
      cleanup();
      reject(new Error('Gagal membaca frame video pada posisi ' + clamped.toFixed(1) + ' dtk.'));
    };
    const cleanup = () => {
      clearTimeout(timeout);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
    };

    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    try {
      video.currentTime = clamped;
    } catch (err) {
      cleanup();
      reject(err);
    }
  });
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h /= 6;
  }
  return { h: h * 360, s, l };
}

function rgbToHex(r, g, b) {
  const c = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

export async function readVideoMetadata(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Waktu baca metadata video habis. Format mungkin tidak didukung browser.'));
    }, 8000);

    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener('loadedmetadata', onLoad);
      video.removeEventListener('error', onErr);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    };

    const onLoad = () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const meta = {
        name: file.name,
        size: file.size,
        type: file.type || 'video/mp4',
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
        duration,
        aspectRatio: video.videoHeight > 0 ? video.videoWidth / video.videoHeight : 16 / 9,
      };
      cleanup();
      if (meta.width === 0 || meta.height === 0) {
        reject(new Error('Codec video tidak dapat dibaca oleh browser Android ini.'));
        return;
      }
      resolve(meta);
    };

    const onErr = () => {
      cleanup();
      reject(new Error('File video rusak atau format codec tidak didukung browser.'));
    };

    video.addEventListener('loadedmetadata', onLoad);
    video.addEventListener('error', onErr);
    video.src = url;
  });
}

/**
 * Ekstraksi envelope audio nyata (RMS per 0.5 dtk, silence map, energi puncak).
 * Untuk file > 120 MB, dilewati dengan catatan jujur agar RAM POCO X6 tetap aman.
 */
export async function analyzeAudioTrack(file, duration, onProgress) {
  const MAX_DECODE_BYTES = 120 * 1024 * 1024;
  if (file.size > MAX_DECODE_BYTES) {
    return {
      available: false,
      reason: 'Ukuran file > 120 MB; dekode waveform dilewati untuk menjaga RAM HP tetap aman.',
      bucketSec: 0.5,
      rms: [],
      peakRms: 0,
      avgRms: 0,
      silenceRatio: 0,
      sampleRate: 0,
      channels: 0,
    };
  }

  let audioCtx = null;
  try {
    onProgress?.(0.15, 'Membaca trek audio...');
    const arrayBuffer = await file.arrayBuffer();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      return {
        available: false,
        reason: 'Web Audio API tidak tersedia.',
        bucketSec: 0.5,
        rms: [],
        peakRms: 0,
        avgRms: 0,
        silenceRatio: 0,
        sampleRate: 0,
        channels: 0,
      };
    }

    audioCtx = new AudioCtx();
    const decoded = await audioCtx.decodeAudioData(arrayBuffer);
    const channelData = decoded.getChannelData(0);
    const ch2 = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : null;
    const sr = decoded.sampleRate;
    const bucketSec = 0.5;
    const samplesPerBucket = Math.max(1, Math.floor(sr * bucketSec));
    const bucketCount = Math.max(1, Math.ceil((duration || decoded.duration) / bucketSec));

    const rms = [];
    let peakRms = 0;
    let sumRms = 0;
    let silentCount = 0;
    let activeFluctuations = 0;
    let prev = 0;

    for (let i = 0; i < bucketCount; i++) {
      const start = i * samplesPerBucket;
      const end = Math.min(channelData.length, start + samplesPerBucket);
      if (start >= channelData.length) {
        rms.push(0);
        silentCount++;
        continue;
      }
      // Step sampling every 4 samples for fast mobile CPU performance
      let sqSum = 0;
      let n = 0;
      for (let j = start; j < end; j += 4) {
        const val = ch2 ? (channelData[j] + ch2[j]) * 0.5 : channelData[j];
        sqSum += val * val;
        n++;
      }
      const valRms = n > 0 ? Math.sqrt(sqSum / n) : 0;
      rms.push(valRms);
      sumRms += valRms;
      if (valRms > peakRms) peakRms = valRms;
      if (valRms < 0.015) silentCount++;
      if (Math.abs(valRms - prev) > 0.03) activeFluctuations++;
      prev = valRms;
    }

    const avgRms = rms.length > 0 ? sumRms / rms.length : 0;
    const silenceRatio = rms.length > 0 ? silentCount / rms.length : 1;
    const cadenceScore = Math.min(1, activeFluctuations / Math.max(1, rms.length * 0.45));

    onProgress?.(1, 'Analisis audio selesai');
    return {
      available: true,
      reason: null,
      bucketSec,
      rms,
      peakRms,
      avgRms,
      silenceRatio,
      cadenceScore,
      sampleRate: sr,
      channels: decoded.numberOfChannels,
    };
  } catch (err) {
    return {
      available: false,
      reason: 'Video tidak memiliki trek audio terbaca atau format audio tidak didukung browser (' + (err?.message || 'error') + ').',
      bucketSec: 0.5,
      rms: [],
      peakRms: 0,
      avgRms: 0,
      silenceRatio: 0,
      cadenceScore: 0,
      sampleRate: 0,
      channels: 0,
    };
  } finally {
    if (audioCtx && audioCtx.state !== 'closed') {
      try {
        await audioCtx.close();
      } catch {
        // Ignore close error
      }
    }
  }
}

/**
 * Sampling frame visual hemat RAM (160x90) untuk:
 * - Brightness, contrast, saturation, warm/cool color temperature
 * - Scene cut detection (delta piksel antar frame)
 * - Horizontal focus centroid (membantu crop 9:16 pintar)
 * - Dominant color hex & thumbnail JPEG kecil
 */
export async function analyzeVisualFrames(file, duration, { maxSamples = 90, onProgress } = {}) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  const W = 160;
  const H = 90;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const frames = [];
  const cuts = [];
  let sumBright = 0;
  let sumContrast = 0;
  let sumSat = 0;
  let sumWarmth = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let prevLuma = null;
  let thumbnailDataUrl = null;

  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timeout memuat video untuk analisis frame.')), 10000);
      video.onloadeddata = () => { clearTimeout(timeout); resolve(); };
      video.onerror = () => { clearTimeout(timeout); reject(new Error('Gagal memuat video untuk analisis visual.')); };
      video.src = url;
    });

    const totalDur = Math.max(0.5, duration || video.duration || 1);
    const interval = Math.max(0.5, totalDur / maxSamples);
    const sampleTimes = [];
    for (let t = 0; t < totalDur; t += interval) {
      sampleTimes.push(t);
    }
    if (sampleTimes.length === 0) sampleTimes.push(0);

    const midIndex = Math.floor(sampleTimes.length / 2);

    for (let i = 0; i < sampleTimes.length; i++) {
      const t = sampleTimes[i];
      await seekVideo(video, t);
      ctx.drawImage(video, 0, 0, W, H);
      const img = ctx.getImageData(0, 0, W, H).data;

      if (i === midIndex || (i === 0 && !thumbnailDataUrl)) {
        thumbnailDataUrl = canvas.toDataURL('image/jpeg', 0.68);
      }

      const pixelCount = W * H;
      let bright = 0;
      let satSum = 0;
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let lumaSqSum = 0;
      let diffSum = 0;
      const curLuma = new Uint8Array(pixelCount);

      // Horizontal gradient energy centroid for smart 9:16 crop pan
      let weightXSum = 0;
      let weightTotal = 0;

      for (let y = 0; y < H; y++) {
        let prevRowLuma = 0;
        for (let x = 0; x < W; x++) {
          const p = (y * W + x) * 4;
          const r = img[p];
          const g = img[p + 1];
          const b = img[p + 2];
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          const idx = y * W + x;
          curLuma[idx] = luma;

          bright += luma;
          lumaSqSum += luma * luma;
          rAcc += r;
          gAcc += g;
          bAcc += b;

          if ((x + y) % 3 === 0) {
            satSum += rgbToHsl(r, g, b).s;
          }

          if (prevLuma) {
            diffSum += Math.abs(luma - prevLuma[idx]);
          }

          if (x > 0) {
            const edge = Math.abs(luma - prevRowLuma);
            if (edge > 18) {
              weightXSum += (x / W) * edge;
              weightTotal += edge;
            }
          }
          prevRowLuma = luma;
        }
      }

      const meanBright = bright / pixelCount / 255;
      const meanLumaRaw = bright / pixelCount;
      const variance = Math.max(0, lumaSqSum / pixelCount - meanLumaRaw * meanLumaRaw);
      const contrast = Math.min(1, Math.sqrt(variance) / 80);
      const meanSat = satSum / Math.max(1, Math.ceil(pixelCount / 3));
      const avgR = rAcc / pixelCount;
      const avgG = gAcc / pixelCount;
      const avgB = bAcc / pixelCount;
      const warmth = (avgR - avgB) / 255; // >0 warm, <0 cool
      const motionDelta = prevLuma ? diffSum / pixelCount / 255 : 0;
      const focusX = weightTotal > 100 ? Math.max(0.18, Math.min(0.82, weightXSum / weightTotal)) : 0.5;

      const isCut = motionDelta > 0.16;
      if (isCut) cuts.push(t);

      frames.push({
        t,
        brightness: meanBright,
        contrast,
        saturation: meanSat,
        warmth,
        motion: motionDelta,
        focusX,
        isCut,
      });

      sumBright += meanBright;
      sumContrast += contrast;
      sumSat += meanSat;
      sumWarmth += warmth;
      sumR += avgR;
      sumG += avgG;
      sumB += avgB;
      prevLuma = curLuma;

      onProgress?.((i + 1) / sampleTimes.length, `Memindai frame ${i + 1}/${sampleTimes.length}`);
    }

    const n = Math.max(1, frames.length);
    const cutsPerMinute = (cuts.length / Math.max(1, totalDur)) * 60;
    const avgMotion = frames.reduce((a, f) => a + f.motion, 0) / n;

    // Deteksi frame hampir identik/statis untuk peringatan duplikasi
    const staticCount = frames.slice(1).filter((f) => f.motion < 0.008).length;
    const staticRatio = frames.length > 1 ? staticCount / (frames.length - 1) : 0;

    return {
      frames,
      sampleInterval: interval,
      cuts,
      cutsPerMinute,
      avgBrightness: sumBright / n,
      avgContrast: sumContrast / n,
      avgSaturation: sumSat / n,
      avgWarmth: sumWarmth / n,
      avgMotion,
      staticRatio,
      dominantColor: rgbToHex(sumR / n, sumG / n, sumB / n),
      thumbnailDataUrl,
    };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

export async function analyzeReferenceVideo(file, slotIndex) {
  const meta = await readVideoMetadata(file);
  const visual = await analyzeVisualFrames(file, meta.duration, { maxSamples: 24 });
  const cpm = visual.cutsPerMinute;
  const paceLabel = cpm >= 18 ? 'Cepat' : cpm >= 7 ? 'Sedang' : 'Tenang';
  const colorMood = visual.avgWarmth > 0.04 ? 'Hangat' : visual.avgWarmth < -0.025 ? 'Sejuk' : 'Netral';
  const ratio = meta.height > 0 ? meta.width / meta.height : 1;
  const aspectLabel = ratio < 0.72 ? '9:16 Vertikal' : ratio > 1.3 ? '16:9 Horizontal' : '1:1 / Kotak';
  const meanFocusX = visual.frames.length > 0
    ? visual.frames.reduce((a, f) => a + (f.focusX ?? 0.5), 0) / visual.frames.length
    : 0.5;
  const focusZone = meanFocusX < 0.42 ? 'Kiri' : meanFocusX > 0.58 ? 'Kanan' : 'Tengah';
  const transitionHint = cpm >= 15 ? 'Cut cepat / jump-cut' : visual.avgMotion >= 0.045 ? 'Transisi aktif / whip ringan' : 'Fade halus / alur tenang';
  const subtitleStyleHint =
    visual.avgContrast >= 0.52
      ? 'Outline tegas atau aksen kontras'
      : visual.avgBrightness < 0.42
        ? 'Teks terang di kotak gelap halus'
        : 'Kotak semi-transparan bersih';
  const effectHint =
    cpm >= 15 && visual.avgSaturation >= 0.32
      ? 'Zoom dinamis & aksen kinetik'
      : colorMood === 'Hangat'
        ? 'Nuansa hangat editorial + zoom halus'
        : 'Bersih, minimal & fokus ke informasi';

  return {
    id: `ref-${Date.now()}-${slotIndex}`,
    slotIndex,
    name: file.name,
    duration: meta.duration,
    width: meta.width,
    height: meta.height,
    aspectLabel,
    focusZone,
    thumbnailDataUrl: visual.thumbnailDataUrl,
    dominantColor: visual.dominantColor,
    colorMood,
    avgBrightness: visual.avgBrightness,
    avgContrast: visual.avgContrast,
    avgSaturation: visual.avgSaturation,
    avgWarmth: visual.avgWarmth,
    avgMotion: visual.avgMotion,
    cutsPerMinute: cpm,
    paceLabel,
    transitionHint,
    subtitleStyleHint,
    effectHint,
    addedAt: Date.now(),
  };
}

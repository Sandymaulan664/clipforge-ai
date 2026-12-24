/**
 * Engine Rendering MP4 Nyata — WebCodecs (H.264 + AAC) + mp4-muxer
 * dengan fallback otomatis ke MediaRecorder jika browser/RAM terbatas.
 *
 * Fitur keamanan perangkat POCO X6 (8 GB RAM):
 * - Default 720x1280 @ 30 FPS (opsional 1080x1920 @ 30 FPS)
 * - Backpressure pada VideoEncoder.encodeQueueSize agar RAM tidak melonjak
 * - Frame langsung di-close() setelah encode
 * - Tombol Batal (AbortSignal) membersihkan seluruh resource
 * - Verifikasi byte header `ftyp` nyata sebelum menyatakan MP4 valid
 */

import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { renderShortFrame } from './canvasRenderer';
import { mapOutputTimeToSource } from './contentEngine';
import { getJsHeapInfo } from './deviceCheck';

function seekExact(video, timeSec) {
  return new Promise((resolve) => {
    const clamped = Math.max(0, Math.min(timeSec, Math.max(0, (video.duration || 1) - 0.04)));
    if (Math.abs(video.currentTime - clamped) < 0.015 && video.readyState >= 2) {
      resolve();
      return;
    }
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      cleanup();
      resolve();
    }, 1500);

    const onSeeked = () => {
      if (done) return;
      done = true;
      cleanup();
      resolve();
    };
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
    };
    video.addEventListener('seeked', onSeeked);
    video.currentTime = clamped;
  });
}

function waitForQueueDrain(encoder, maxQueue = 8) {
  return new Promise((resolve) => {
    if (!encoder || encoder.state !== 'configured' || encoder.encodeQueueSize <= maxQueue) {
      resolve();
      return;
    }
    const tick = () => {
      if (!encoder || encoder.state !== 'configured' || encoder.encodeQueueSize <= maxQueue) {
        resolve();
        return;
      }
      setTimeout(tick, 12);
    };
    tick();
  });
}

/**
 * Verifikasi nyata header ISO BMFF MP4 (`ftyp` di offset 4..8).
 */
export async function verifyMp4Header(blob) {
  try {
    const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    const boxType = String.fromCharCode(head[4] || 0, head[5] || 0, head[6] || 0, head[7] || 0);
    const brand = String.fromCharCode(head[8] || 0, head[9] || 0, head[10] || 0, head[11] || 0);
    const isMp4 = boxType === 'ftyp';
    // Cek signature WebM EBML (0x1A 0x45 0xDF 0xA3)
    const isWebm = head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
    return { isMp4, isWebm, boxType, brand: brand.trim() };
  } catch {
    return { isMp4: false, isWebm: false, boxType: '', brand: '' };
  }
}

/**
 * Mencampur audio segmen sumber + optional voiceover ke satu AudioBuffer stereo 48kHz.
 */
async function buildMixedAudioBuffer({ sourceFile, voiceoverBlob, segments, totalDuration, sourceVolume = 1, voiceoverVolume = 1 }) {
  const sampleRate = 48000;
  const totalFrames = Math.max(1, Math.ceil(totalDuration * sampleRate));
  const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OfflineCtx) return null;

  let srcAudio = null;
  let voAudio = null;
  const tempCtx = new (window.AudioContext || window.webkitAudioContext)();

  try {
    if (sourceFile && sourceFile.size <= 120 * 1024 * 1024 && sourceVolume > 0) {
      try {
        const buf = await sourceFile.arrayBuffer();
        srcAudio = await tempCtx.decodeAudioData(buf);
      } catch {
        srcAudio = null;
      }
    }
    if (voiceoverBlob && voiceoverVolume > 0) {
      try {
        const buf = await voiceoverBlob.arrayBuffer();
        voAudio = await tempCtx.decodeAudioData(buf);
      } catch {
        voAudio = null;
      }
    }
  } finally {
    await tempCtx.close().catch(() => {});
  }

  if (!srcAudio && !voAudio) return null;

  const offline = new OfflineCtx(2, totalFrames, sampleRate);
  const included = segments.filter((s) => s.included);

  if (srcAudio) {
    const duckFactor = voAudio ? 0.28 : 1.0;
    const srcGain = offline.createGain();
    srcGain.gain.value = Math.max(0, Math.min(1, sourceVolume * duckFactor));
    srcGain.connect(offline.destination);

    let outCursor = 0;
    for (const seg of included) {
      if (seg.start >= srcAudio.duration) continue;
      const playDur = Math.min(seg.duration, srcAudio.duration - seg.start);
      if (playDur <= 0.05) {
        outCursor += seg.duration;
        continue;
      }
      const node = offline.createBufferSource();
      node.buffer = srcAudio;
      node.connect(srcGain);
      node.start(outCursor, seg.start, playDur);
      outCursor += seg.duration;
    }
  }

  if (voAudio) {
    const voGain = offline.createGain();
    voGain.gain.value = Math.max(0, Math.min(1.5, voiceoverVolume));
    voGain.connect(offline.destination);
    const voNode = offline.createBufferSource();
    voNode.buffer = voAudio;
    voNode.connect(voGain);
    voNode.start(0, 0, Math.min(voAudio.duration, totalDuration));
  }

  return await offline.startRendering();
}

async function selectSupportedH264Codec(width, height, bitrate, fps) {
  const codecs =
    width >= 1080
      ? ['avc1.640028', 'avc1.4d0028', 'avc1.420028']
      : ['avc1.42001f', 'avc1.4d0028', 'avc1.640028'];

  for (const codec of codecs) {
    try {
      const res = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
      });
      if (res.supported) return codec;
    } catch {
      // Next codec
    }
  }
  return null;
}

/**
 * Ekspor utama menggunakan WebCodecs H.264 + AAC + mp4-muxer.
 */
async function exportWithWebCodecs({
  sourceFile,
  segments,
  subtitleCues,
  template,
  hookText,
  title,
  category,
  referenceAccent,
  voiceoverBlob,
  sourceVolume = 1,
  voiceoverVolume = 1,
  width,
  height,
  fps,
  bitrate,
  signal,
  onProgress,
}) {
  const included = segments.filter((s) => s.included);
  const totalDuration = included.reduce((a, s) => a + s.duration, 0);
  if (totalDuration <= 0.5) throw new Error('Tidak ada segmen aktif untuk dirender.');

  const h264Codec = await selectSupportedH264Codec(width, height, bitrate, fps);
  if (!h264Codec) {
    throw new Error('Perangkat/browser belum mendukung WebCodecs H.264 pada resolusi ini.');
  }

  onProgress?.({ phase: 'Menyiapkan audio & frame...', percent: 2, frame: 0, totalFrames: Math.ceil(totalDuration * fps), fpsActual: 0, etaSec: null });

  let canEncodeAac = false;
  let mixedAudio = null;
  if (typeof window.AudioEncoder === 'function' && typeof window.AudioData === 'function') {
    try {
      const ac = await AudioEncoder.isConfigSupported({
        codec: 'mp4a.40.2',
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: 128_000,
      });
      if (ac.supported) {
        mixedAudio = await buildMixedAudioBuffer({
          sourceFile,
          voiceoverBlob,
          segments,
          totalDuration,
          sourceVolume,
          voiceoverVolume,
        });
        canEncodeAac = Boolean(mixedAudio);
      }
    } catch {
      canEncodeAac = false;
      mixedAudio = null;
    }
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
    },
    ...(canEncodeAac
      ? {
          audio: {
            codec: 'aac',
            numberOfChannels: 2,
            sampleRate: 48000,
          },
        }
      : {}),
    fastStart: 'in-memory',
  });

  let encoderError = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => { encoderError = err; },
  });

  videoEncoder.configure({
    codec: h264Codec,
    width,
    height,
    bitrate,
    framerate: fps,
    avc: { format: 'avc' },
  });

  let audioEncoder = null;
  if (canEncodeAac && mixedAudio) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (err) => { encoderError = err; },
    });
    audioEncoder.configure({
      codec: 'mp4a.40.2',
      sampleRate: 48000,
      numberOfChannels: 2,
      bitrate: 128_000,
    });
  }

  // Muat video sumber
  const videoUrl = URL.createObjectURL(sourceFile);
  const videoEl = document.createElement('video');
  videoEl.muted = true;
  videoEl.playsInline = true;
  videoEl.preload = 'auto';

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const totalFrames = Math.max(1, Math.ceil(totalDuration * fps));
  const frameDurationUs = Math.round(1_000_000 / fps);
  const startTimeMs = performance.now();

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Waktu muat video sumber habis.')), 10000);
      videoEl.onloadeddata = () => { clearTimeout(timer); resolve(); };
      videoEl.onerror = () => { clearTimeout(timer); reject(new Error('Video sumber gagal dimuat untuk render.')); };
      videoEl.src = videoUrl;
    });

    // Encode semua frame video berurutan
    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) {
        throw new Error('Render dibatalkan oleh pengguna.');
      }
      if (encoderError) {
        throw new Error('Encoder video gagal: ' + (encoderError.message || String(encoderError)));
      }

      const outputTime = i / fps;
      const mapped = mapOutputTimeToSource(outputTime, segments);
      await seekExact(videoEl, mapped.sourceTime);

      const activeCue = subtitleCues.find((c) => outputTime >= c.start && outputTime < c.end) || null;

      renderShortFrame({
        ctx,
        width,
        height,
        videoEl,
        template,
        outputTime,
        totalDuration,
        segment: mapped.segment,
        activeCue,
        hookText,
        title,
        category,
        referenceAccent,
        showSafeGuides: false,
      });

      const vf = new VideoFrame(canvas, {
        timestamp: i * frameDurationUs,
        duration: frameDurationUs,
      });

      const isKeyFrame = i % (fps * 2) === 0;
      videoEncoder.encode(vf, { keyFrame: isKeyFrame });
      vf.close(); // Wajib langsung tutup untuk menjaga RAM POCO X6 tetap rendah!

      await waitForQueueDrain(videoEncoder, 8);

      if (i % 5 === 0 || i === totalFrames - 1) {
        const elapsedSec = Math.max(0.1, (performance.now() - startTimeMs) / 1000);
        const fpsActual = (i + 1) / elapsedSec;
        const remain = totalFrames - (i + 1);
        const etaSec = fpsActual > 0 ? remain / fpsActual : null;
        const percent = Math.round(((i + 1) / totalFrames) * (canEncodeAac ? 88 : 96));
        const heap = getJsHeapInfo();

        if (heap && heap.ratio > 0.88) {
          throw new Error('Memori browser hampir penuh (>88%). Turunkan resolusi ke 720p atau tutup tab lain.');
        }

        onProgress?.({
          phase: `Merender frame ${i + 1}/${totalFrames}`,
          percent,
          frame: i + 1,
          totalFrames,
          fpsActual: Number(fpsActual.toFixed(1)),
          etaSec: etaSec !== null ? Math.ceil(etaSec) : null,
          heapUsedMb: heap?.usedMb ?? null,
        });
      }
    }

    onProgress?.({ phase: 'Menutup stream video...', percent: 90, frame: totalFrames, totalFrames });
    await videoEncoder.flush();

    // Encode audio AAC secara chunked planar
    if (audioEncoder && mixedAudio) {
      onProgress?.({ phase: 'Mengompresi audio AAC...', percent: 94, frame: totalFrames, totalFrames });
      const ch0 = mixedAudio.getChannelData(0);
      const ch1 = mixedAudio.getChannelData(1);
      const chunkSize = 1024;
      const totalSamples = mixedAudio.length;
      for (let offset = 0; offset < totalSamples; offset += chunkSize) {
        if (signal?.aborted) throw new Error('Render dibatalkan oleh pengguna.');
        const len = Math.min(chunkSize, totalSamples - offset);
        const planar = new Float32Array(len * 2);
        planar.set(ch0.subarray(offset, offset + len), 0);
        planar.set(ch1.subarray(offset, offset + len), len);

        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: 48000,
          numberOfFrames: len,
          numberOfChannels: 2,
          timestamp: Math.round((offset / 48000) * 1_000_000),
          data: planar,
        });
        audioEncoder.encode(audioData);
        audioData.close();
        if (audioEncoder.encodeQueueSize > 20) {
          await waitForQueueDrain(audioEncoder, 10);
        }
      }
      await audioEncoder.flush();
    }

    if (encoderError) throw encoderError;

    onProgress?.({ phase: 'Menyusun file MP4...', percent: 98, frame: totalFrames, totalFrames });
    muxer.finalize();

    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    const header = await verifyMp4Header(blob);
    const elapsedSec = (performance.now() - startTimeMs) / 1000;

    return {
      blob,
      fileName: buildOutputFileName(title, width, height, 'mp4'),
      mimeType: 'video/mp4',
      container: 'MP4',
      codec: canEncodeAac ? `${h264Codec} + AAC` : `${h264Codec} (tanpa audio)`,
      hasAudio: canEncodeAac,
      width,
      height,
      fps,
      duration: Number(totalDuration.toFixed(1)),
      size: blob.size,
      elapsedSec: Number(elapsedSec.toFixed(1)),
      engine: 'WebCodecs + mp4-muxer',
      headerVerified: header.isMp4,
      headerBox: `${header.boxType}/${header.brand}`,
    };
  } finally {
    try { if (videoEncoder.state !== 'closed') videoEncoder.close(); } catch { /* ignore */ }
    try { if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close(); } catch { /* ignore */ }
    videoEl.removeAttribute('src');
    videoEl.load();
    URL.revokeObjectURL(videoUrl);
  }
}

/**
 * Fallback real-time MediaRecorder jika WebCodecs tidak tersedia/gagal.
 */
async function exportWithMediaRecorder({
  sourceFile,
  segments,
  subtitleCues,
  template,
  hookText,
  title,
  category,
  referenceAccent,
  voiceoverBlob,
  sourceVolume = 1,
  voiceoverVolume = 1,
  width,
  height,
  fps,
  bitrate,
  signal,
  onProgress,
}) {
  if (typeof MediaRecorder !== 'function') {
    throw new Error('Browser tidak mendukung WebCodecs maupun MediaRecorder.');
  }

  const included = segments.filter((s) => s.included);
  const totalDuration = included.reduce((a, s) => a + s.duration, 0);
  if (totalDuration <= 0.5) throw new Error('Tidak ada segmen aktif untuk dirender.');

  const mime =
    ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) =>
      MediaRecorder.isTypeSupported(m)
    ) || 'video/webm';

  const isMp4Container = mime.includes('mp4');
  const ext = isMp4Container ? 'mp4' : 'webm';

  const videoUrl = URL.createObjectURL(sourceFile);
  const videoEl = document.createElement('video');
  videoEl.playsInline = true;
  videoEl.preload = 'auto';
  videoEl.volume = Math.max(0, Math.min(1, sourceVolume));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const canvasStream = canvas.captureStream(fps);
  const tracks = [...canvasStream.getVideoTracks()];

  let audioCtx = null;
  let voAudioEl = null;
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const dest = audioCtx.createMediaStreamDestination();
    const srcNode = audioCtx.createMediaElementSource(videoEl);
    const srcGain = audioCtx.createGain();
    srcGain.gain.value = voiceoverBlob ? sourceVolume * 0.3 : sourceVolume;
    srcNode.connect(srcGain);
    srcGain.connect(dest);

    if (voiceoverBlob) {
      voAudioEl = document.createElement('audio');
      voAudioEl.src = URL.createObjectURL(voiceoverBlob);
      const voNode = audioCtx.createMediaElementSource(voAudioEl);
      const voGain = audioCtx.createGain();
      voGain.gain.value = voiceoverVolume;
      voNode.connect(voGain);
      voGain.connect(dest);
    }
    tracks.push(...dest.stream.getAudioTracks());
  } catch {
    // Jika gagal attach audio, tetap rekam video
  }

  const stream = new MediaStream(tracks);
  const chunks = [];
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate });
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const startMs = performance.now();

  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Timeout memuat video sumber.')), 10000);
      videoEl.onloadeddata = () => { clearTimeout(t); resolve(); };
      videoEl.onerror = () => { clearTimeout(t); reject(new Error('Gagal memuat video sumber.')); };
      videoEl.src = videoUrl;
    });

    const firstSeg = included[0];
    await seekExact(videoEl, firstSeg.start);
    recorder.start(250);
    await videoEl.play().catch(() => {});
    if (voAudioEl) voAudioEl.play().catch(() => {});

    let outputTime = 0;
    let lastWall = performance.now();

    await new Promise((resolve, reject) => {
      const abortHandler = () => {
        try { recorder.stop(); } catch { /* ignore */ }
        reject(new Error('Render dibatalkan oleh pengguna.'));
      };
      if (signal) signal.addEventListener('abort', abortHandler, { once: true });

      const finish = () => {
        if (signal) signal.removeEventListener('abort', abortHandler);
        recorder.onstop = () => resolve();
        try { recorder.stop(); } catch { resolve(); }
      };

      const step = async () => {
        if (signal?.aborted) return;
        const now = performance.now();
        outputTime += Math.min(0.1, (now - lastWall) / 1000);
        lastWall = now;

        if (outputTime >= totalDuration) {
          finish();
          return;
        }

        const mapped = mapOutputTimeToSource(outputTime, segments);
        if (Math.abs(videoEl.currentTime - mapped.sourceTime) > 0.35) {
          videoEl.currentTime = mapped.sourceTime;
        }
        const activeCue = subtitleCues.find((c) => outputTime >= c.start && outputTime < c.end) || null;
        renderShortFrame({
          ctx,
          width,
          height,
          videoEl,
          template,
          outputTime,
          totalDuration,
          segment: mapped.segment,
          activeCue,
          hookText,
          title,
          category,
          referenceAccent,
          showSafeGuides: false,
        });

        onProgress?.({
          phase: `Merekam real-time ${outputTime.toFixed(1)}/${totalDuration.toFixed(1)} dtk`,
          percent: Math.min(97, Math.round((outputTime / totalDuration) * 97)),
          frame: Math.floor(outputTime * fps),
          totalFrames: Math.ceil(totalDuration * fps),
          fpsActual: fps,
          etaSec: Math.ceil(totalDuration - outputTime),
        });

        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });

    const blob = new Blob(chunks, { type: mime.split(';')[0] });
    const header = await verifyMp4Header(blob);
    const elapsedSec = (performance.now() - startMs) / 1000;

    return {
      blob,
      fileName: buildOutputFileName(title, width, height, ext),
      mimeType: blob.type,
      container: ext.toUpperCase(),
      codec: mime,
      hasAudio: tracks.length > 1,
      width,
      height,
      fps,
      duration: Number(totalDuration.toFixed(1)),
      size: blob.size,
      elapsedSec: Number(elapsedSec.toFixed(1)),
      engine: 'MediaRecorder (Fallback Real-Time)',
      headerVerified: isMp4Container ? header.isMp4 : header.isWebm,
      headerBox: isMp4Container ? `${header.boxType}/${header.brand}` : 'EBML/WebM',
      fallbackNotice: isMp4Container
        ? null
        : 'Browser ini tidak mendukung WebCodecs H.264 sehingga ekspor fallback ke WebM. Di Android Chrome 16 POCO X6, ekspor otomatis memakai MP4 H.264.',
    };
  } finally {
    videoEl.pause();
    videoEl.removeAttribute('src');
    videoEl.load();
    URL.revokeObjectURL(videoUrl);
    if (voAudioEl) {
      voAudioEl.pause();
      URL.revokeObjectURL(voAudioEl.src);
    }
    if (audioCtx) audioCtx.close().catch(() => {});
    stream.getTracks().forEach((tr) => tr.stop());
  }
}

function buildOutputFileName(title, width, height, ext) {
  const slug = (title || 'clipforge-short')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32) || 'short';
  const resTag = height >= 1920 ? '1080p' : '720p';
  return `clipforge-${slug}-${resTag}.${ext}`;
}

/**
 * Titik masuk publik untuk rendering MP4 dengan fallback aman.
 */
export async function renderAndExportVideo(options) {
  const use1080 = options.resolution === '1080p';
  const width = use1080 ? 1080 : 720;
  const height = use1080 ? 1920 : 1280;
  const fps = 30;
  const bitrate = use1080 ? 6_000_000 : 3_200_000;

  const fullOpts = { ...options, width, height, fps, bitrate };

  if (typeof window.VideoEncoder === 'function' && typeof window.VideoFrame === 'function') {
    try {
      return await exportWithWebCodecs(fullOpts);
    } catch (err) {
      if (options.signal?.aborted || /dibatalkan/i.test(err?.message || '')) {
        throw err;
      }
      // Jika 1080p gagal karena limit RAM/codec, beri pesan jelas agar user bisa pilih 720p
      if (use1080) {
        throw new Error(`Render 1080p gagal di perangkat ini (${err.message}). Coba ulangi dengan 720p (ramah POCO X6).`);
      }
      // Fallback transparan ke MediaRecorder
      options.onProgress?.({
        phase: 'WebCodecs tidak tersedia, beralih ke MediaRecorder...',
        percent: 2,
      });
      return await exportWithMediaRecorder(fullOpts);
    }
  }

  return await exportWithMediaRecorder(fullOpts);
}

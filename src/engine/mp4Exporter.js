/**
 * Engine Rendering MP4 Berkecepatan Tinggi — WebCodecs (H.264 Baseline Ultrafast + AAC) + mp4-muxer
 *
 * Perbaikan arsitektur utama untuk POCO X6 (RAM 6 GB, Android 16 / HyperOS):
 * 1. ELIMINASI seek-per-frame (penyebab utama 2.000 detik!):
 *    Memutar `<video>` secara BERURUTAN (sequential decode, 1x seek per segmen saja)
 *    dengan `requestVideoFrameCallback` + `playbackRate` adaptif (1x atau 2x Turbo).
 *    Jika video 105 dtk memiliki 4 segmen, decoder hanya melakukan 4 seek — bukan 3.150 seek!
 * 2. Offscreen Layer Caching (`createFrameLayerCache`):
 *    Tanpa CSS `blur(22px)`, tanpa `ctx.filter` per frame, tanpa redraw teks statis.
 * 3. H.264 Baseline Profile (`avc1.42001f`) + `hardwareAcceleration: 'prefer-hardware'`
 *    + `latencyMode: 'realtime'` (ekuivalen preset ultrafast, tanpa B-frames).
 * 4. Event-driven backpressure (`ondequeue`) & reuse audio Float32Array agar RAM 6 GB stabil.
 * 5. Sinkronisasi A/V terkunci: video frame timestamp & audio chunk timestamp sama-sama
 *    diturunkan dari koordinat segmen aktif `outputTime` (0 .. totalDuration).
 */

import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { createFrameLayerCache, renderShortFrameFast } from './canvasRenderer';
import { getJsHeapInfo } from './deviceCheck';

function seekOnce(video, timeSec) {
  return new Promise((resolve) => {
    const clamped = Math.max(0, Math.min(timeSec, Math.max(0, (video.duration || 1) - 0.04)));
    if (Math.abs(video.currentTime - clamped) < 0.04 && video.readyState >= 2) {
      resolve();
      return;
    }
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      cleanup();
      resolve();
    }, 2000);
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

function waitQueueSpace(encoder, maxQueue = 12) {
  if (!encoder || encoder.state !== 'configured' || encoder.encodeQueueSize <= maxQueue) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const finish = () => {
      encoder.removeEventListener?.('dequeue', onDequeue);
      clearTimeout(fallbackTimer);
      resolve();
    };
    const onDequeue = () => {
      if (encoder.state !== 'configured' || encoder.encodeQueueSize <= maxQueue) finish();
    };
    const fallbackTimer = setTimeout(finish, 40);
    encoder.addEventListener?.('dequeue', onDequeue);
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
    const isWebm = head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
    return { isMp4, isWebm, boxType, brand: brand.trim() };
  } catch {
    return { isMp4: false, isWebm: false, boxType: '', brand: '' };
  }
}

/**
 * Mencampur audio segmen sumber + optional voiceover ke satu AudioBuffer stereo 48kHz.
 * Dibatasi hemat RAM untuk perangkat 6 GB.
 */
async function buildMixedAudioBuffer({ sourceFile, voiceoverBlob, segments, totalDuration, sourceVolume = 1, voiceoverVolume = 1 }) {
  const sampleRate = 48000;
  const totalFrames = Math.max(1, Math.ceil(totalDuration * sampleRate));
  const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OfflineCtx) return null;

  let srcAudio = null;
  let voAudio = null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  const tempCtx = new AudioCtx();

  try {
    if (sourceFile && sourceFile.size <= 100 * 1024 * 1024 && sourceVolume > 0) {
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
      if (seg.start >= srcAudio.duration) {
        outCursor += seg.duration;
        continue;
      }
      const playDur = Math.min(seg.duration, srcAudio.duration - seg.start);
      if (playDur > 0.05) {
        const node = offline.createBufferSource();
        node.buffer = srcAudio;
        node.connect(srcGain);
        node.start(outCursor, seg.start, playDur);
      }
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

  const mixed = await offline.startRendering();
  // Lepaskan referensi sumber audio segera agar RAM 6 GB cepat kembali lega
  srcAudio = null;
  voAudio = null;
  return mixed;
}

/**
 * Memilih konfigurasi encoder H.264 tercepat (Baseline / Ultrafast / Hardware)
 * yang benar-benar didukung oleh perangkat.
 */
async function selectFastH264Config(width, height, bitrate, fps) {
  // Prioritaskan Baseline Profile (tanpa B-frames / CABAC → encoding paling cepat di Android!)
  const codecs =
    width >= 1080
      ? ['avc1.420028', 'avc1.4d0028', 'avc1.640028']
      : ['avc1.42001f', 'avc1.420028', 'avc1.4d0028', 'avc1.640028'];

  const hwModes = ['prefer-hardware', 'no-preference'];

  for (const hw of hwModes) {
    for (const codec of codecs) {
      const variants = [
        {
          codec,
          width,
          height,
          bitrate,
          framerate: fps,
          hardwareAcceleration: hw,
          latencyMode: 'realtime', // ekuivalen ultrafast (zero-reorder latency)
          bitrateMode: 'variable',
          avc: { format: 'avc' },
        },
        {
          codec,
          width,
          height,
          bitrate,
          framerate: fps,
          hardwareAcceleration: hw,
          latencyMode: 'realtime',
          avc: { format: 'avc' },
        },
        {
          codec,
          width,
          height,
          bitrate,
          framerate: fps,
          hardwareAcceleration: hw,
          avc: { format: 'avc' },
        },
      ];
      for (const cfg of variants) {
        try {
          const res = await VideoEncoder.isConfigSupported(cfg);
          if (res.supported) {
            return {
              config: cfg,
              label: `${codec} · ${hw === 'prefer-hardware' ? 'HW' : 'SW/Auto'}${cfg.latencyMode === 'realtime' ? ' · Ultrafast' : ''}`,
            };
          }
        } catch {
          // Coba varian berikutnya
        }
      }
    }
  }
  return null;
}

/**
 * Ekspor cepat utama: Sequential Playback Decoding (1x seek/segmen, BUKAN seek-per-frame!)
 * + Layer-Cached Canvas + WebCodecs H.264 Baseline Ultrafast + AAC + mp4-muxer.
 */
async function exportSequentialWebCodecs({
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
  playbackRateTarget = 1.0,
  reframeSettings = null,
  subtitleSettings = null,
  transition = 'cut',
  signal,
  onProgress,
}) {
  const included = segments.filter((s) => s.included);
  const totalDuration = included.reduce((a, s) => a + s.duration, 0);
  if (totalDuration <= 0.5) throw new Error('Tidak ada segmen aktif untuk dirender.');

  const encPick = await selectFastH264Config(width, height, bitrate, fps);
  if (!encPick) {
    throw new Error('Perangkat/browser belum mendukung WebCodecs H.264 pada resolusi ini.');
  }

  const totalTargetFrames = Math.max(1, Math.ceil(totalDuration * fps));
  onProgress?.({
    phase: `Menyiapkan encoder (${encPick.label})...`,
    percent: 2,
    frame: 0,
    totalFrames: totalTargetFrames,
    fpsActual: 0,
    etaSec: null,
    encoderLabel: encPick.label,
  });

  // Cek & siapkan audio AAC lebih awal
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
    video: { codec: 'avc', width, height },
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
  videoEncoder.configure(encPick.config);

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

  // Siapkan canvas opaque (tanpa alpha channel!) & cache layer statis sekali saja
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  const cache = createFrameLayerCache({
    width,
    height,
    template,
    title,
    category,
    hookText,
    referenceAccent,
    subtitleSettings,
  });

  const videoUrl = URL.createObjectURL(sourceFile);
  const videoEl = document.createElement('video');
  videoEl.muted = true;
  videoEl.playsInline = true;
  videoEl.preload = 'auto';

  const frameDurationUs = Math.round(1_000_000 / fps);
  const keyFrameInterval = fps * 3; // Lebih jarang = encode jauh lebih cepat & file hemat!
  const startTimeMs = performance.now();
  let nextFrameIndex = 0;
  let cueSearchIdx = 0;

  const findCueFast = (outTime) => {
    while (cueSearchIdx < subtitleCues.length && subtitleCues[cueSearchIdx].end <= outTime) {
      cueSearchIdx++;
    }
    const c = subtitleCues[cueSearchIdx];
    if (c && outTime >= c.start && outTime < c.end) return c;
    return null;
  };

  const encodeCurrentCanvasAtIndex = async (frameIdx, seg, outTime, localSegTime = null) => {
    const activeCue = findCueFast(outTime);
    renderShortFrameFast({
      ctx,
      cache,
      videoEl,
      template,
      outputTime: outTime,
      totalDuration,
      segment: seg,
      activeCue,
      hookText,
      reframeSettings,
      transition,
      localSegTime,
    });

    const vf = new VideoFrame(canvas, {
      timestamp: frameIdx * frameDurationUs,
      duration: frameDurationUs,
    });
    videoEncoder.encode(vf, { keyFrame: frameIdx % keyFrameInterval === 0 });
    vf.close(); // Bebaskan langsung memori GPU/RAM frame!

    if (videoEncoder.encodeQueueSize > 12) {
      await waitQueueSpace(videoEncoder, 6);
    }
  };

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Waktu muat video sumber habis.')), 12000);
      videoEl.onloadeddata = () => { clearTimeout(timer); resolve(); };
      videoEl.onerror = () => { clearTimeout(timer); reject(new Error('Video sumber gagal dimuat untuk render.')); };
      videoEl.src = videoUrl;
    });

    // PROSES SEGMEN BERURUTAN — HANYA 1x SEEK PER SEGMEN!
    let outCursor = 0;
    const useRvfc = typeof videoEl.requestVideoFrameCallback === 'function';

    for (let sIdx = 0; sIdx < included.length; sIdx++) {
      if (signal?.aborted) throw new Error('Render dibatalkan oleh pengguna.');
      if (encoderError) throw new Error('Encoder video gagal: ' + (encoderError.message || String(encoderError)));

      const seg = included[sIdx];
      const segStartOut = outCursor;
      const segEndOut = outCursor + seg.duration;
      const segEndTargetFrame = Math.min(totalTargetFrames, Math.ceil(segEndOut * fps));
      cueSearchIdx = 0;

      await seekOnce(videoEl, seg.start);

      // Sesuaikan kecepatan putar (aman untuk RAM 6 GB)
      try {
        videoEl.playbackRate = Math.max(1, Math.min(2, playbackRateTarget));
      } catch {
        videoEl.playbackRate = 1;
      }

      let activeRate = videoEl.playbackRate || 1;
      await videoEl.play().catch(() => {
        throw new Error('Browser menolak memutar video sumber untuk decoding berurutan.');
      });

      await new Promise((resolve, reject) => {
        let finished = false;
        let lastReportMs = 0;
        let rafId = null;

        const doneSeg = (err) => {
          if (finished) return;
          finished = true;
          if (rafId) cancelAnimationFrame(rafId);
          videoEl.pause();
          if (err) reject(err);
          else resolve();
        };

        const processSample = async (mediaTime) => {
          if (finished) return;
          if (signal?.aborted) {
            doneSeg(new Error('Render dibatalkan oleh pengguna.'));
            return;
          }
          if (encoderError) {
            doneSeg(new Error('Encoder video gagal: ' + (encoderError.message || String(encoderError))));
            return;
          }

          // Hitung posisi outputTime yang terkunci pada mediaTime video asli (A/V sync presisi!)
          const localTime = Math.max(0, Math.min(seg.duration, mediaTime - seg.start));
          const curOutTime = segStartOut + localTime;
          const targetIdxForNow = Math.min(segEndTargetFrame - 1, Math.floor(curOutTime * fps));

          // Jika sumber < 30fps atau playbackRate > 1, isi celah frame hingga targetIdxForNow
          // sehingga durasi & sinkronisasi audio-video tetap 100% akurat!
          let encodedAny = false;
          while (nextFrameIndex <= targetIdxForNow && nextFrameIndex < segEndTargetFrame) {
            await encodeCurrentCanvasAtIndex(nextFrameIndex, seg, nextFrameIndex / fps, localTime);
            nextFrameIndex++;
            encodedAny = true;
            // Cegah stall panjang jika terjadi gap besar
            if (videoEncoder.encodeQueueSize > 16) break;
          }

          // Turunkan otomatis turbo 2x -> 1x jika queue encoder mulai penuh (RAM 6 GB guard!)
          if (activeRate > 1 && videoEncoder.encodeQueueSize > 10) {
            activeRate = 1.0;
            try { videoEl.playbackRate = 1.0; } catch { /* ignore */ }
          }

          const nowMs = performance.now();
          if (encodedAny && nowMs - lastReportMs > 220) {
            lastReportMs = nowMs;
            const elapsedSec = Math.max(0.1, (nowMs - startTimeMs) / 1000);
            const fpsActual = nextFrameIndex / elapsedSec;
            const remain = Math.max(0, totalTargetFrames - nextFrameIndex);
            const etaSec = fpsActual > 0 ? remain / fpsActual : null;
            const percent = Math.round((nextFrameIndex / totalTargetFrames) * (canEncodeAac ? 88 : 96));
            const heap = getJsHeapInfo();

            if (heap && heap.ratio > 0.90) {
              doneSeg(new Error('Memori browser hampir penuh (>90%). Turunkan resolusi ke 720p atau tutup aplikasi lain.'));
              return;
            }

            onProgress?.({
              phase: `Merender cepat ${nextFrameIndex}/${totalTargetFrames} (${activeRate}×)`,
              percent,
              frame: nextFrameIndex,
              totalFrames: totalTargetFrames,
              fpsActual: Number(fpsActual.toFixed(1)),
              etaSec: etaSec !== null ? Math.ceil(etaSec) : null,
              heapUsedMb: heap?.usedMb ?? null,
              encoderLabel: encPick.label,
            });
          }

          // Cek apakah segmen selesai
          if (
            mediaTime >= seg.end - 0.04 ||
            videoEl.ended ||
            nextFrameIndex >= segEndTargetFrame
          ) {
            // Lengkapi sisa frame segmen terakhir (biasanya 0–2 frame) agar A/V sync 100% pas!
            while (nextFrameIndex < segEndTargetFrame) {
              await encodeCurrentCanvasAtIndex(nextFrameIndex, seg, nextFrameIndex / fps);
              nextFrameIndex++;
            }
            doneSeg();
            return;
          }

          scheduleNext();
        };

        const scheduleNext = () => {
          if (finished) return;
          if (useRvfc) {
            videoEl.requestVideoFrameCallback((_now, metadata) => {
              processSample(metadata.mediaTime);
            });
          } else {
            rafId = requestAnimationFrame(() => {
              processSample(videoEl.currentTime);
            });
          }
        };

        // Tangani jika video berakhir lebih cepat dari perkiraan seg.end
        videoEl.onended = () => {
          processSample(seg.end);
        };

        scheduleNext();
      });

      outCursor = segEndOut;
    }

    onProgress?.({ phase: 'Menutup stream video H.264...', percent: 90, frame: nextFrameIndex, totalFrames: totalTargetFrames });
    await videoEncoder.flush();

    // Encode audio AAC hemat alokasi (reuse satu Float32Array planar!)
    if (audioEncoder && mixedAudio) {
      onProgress?.({ phase: 'Mengompresi audio AAC...', percent: 94, frame: nextFrameIndex, totalFrames: totalTargetFrames });
      const ch0 = mixedAudio.getChannelData(0);
      const ch1 = mixedAudio.getChannelData(1);
      const chunkSize = 1024;
      const totalSamples = mixedAudio.length;
      const reusablePlanar = new Float32Array(chunkSize * 2);

      for (let offset = 0; offset < totalSamples; offset += chunkSize) {
        if (signal?.aborted) throw new Error('Render dibatalkan oleh pengguna.');
        const len = Math.min(chunkSize, totalSamples - offset);
        const buf = len === chunkSize ? reusablePlanar : new Float32Array(len * 2);
        buf.set(ch0.subarray(offset, offset + len), 0);
        buf.set(ch1.subarray(offset, offset + len), len);

        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: 48000,
          numberOfFrames: len,
          numberOfChannels: 2,
          timestamp: Math.round((offset / 48000) * 1_000_000),
          data: buf,
        });
        audioEncoder.encode(audioData);
        audioData.close();
        if (audioEncoder.encodeQueueSize > 24) {
          await waitQueueSpace(audioEncoder, 10);
        }
      }
      await audioEncoder.flush();
      mixedAudio = null; // Bebaskan segera RAM audio!
    }

    if (encoderError) throw encoderError;

    onProgress?.({ phase: 'Menyusun file MP4...', percent: 98, frame: nextFrameIndex, totalFrames: totalTargetFrames });
    muxer.finalize();

    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    const header = await verifyMp4Header(blob);
    const elapsedSec = (performance.now() - startTimeMs) / 1000;
    const avgFps = elapsedSec > 0 ? nextFrameIndex / elapsedSec : 0;

    return {
      blob,
      fileName: buildOutputFileName(title, width, height, 'mp4'),
      mimeType: 'video/mp4',
      container: 'MP4',
      codec: canEncodeAac ? `${encPick.config.codec} + AAC` : `${encPick.config.codec} (tanpa audio)`,
      hasAudio: canEncodeAac,
      width,
      height,
      fps,
      duration: Number(totalDuration.toFixed(1)),
      size: blob.size,
      elapsedSec: Number(elapsedSec.toFixed(1)),
      avgFps: Number(avgFps.toFixed(1)),
      engine: `WebCodecs Sequential (${encPick.label})`,
      headerVerified: header.isMp4,
      headerBox: `${header.boxType}/${header.brand}`,
      seeksPerformed: included.length,
    };
  } finally {
    cache.dispose();
    try { if (videoEncoder.state !== 'closed') videoEncoder.close(); } catch { /* ignore */ }
    try { if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close(); } catch { /* ignore */ }
    videoEl.onended = null;
    videoEl.pause();
    videoEl.removeAttribute('src');
    videoEl.load();
    URL.revokeObjectURL(videoUrl);
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Fallback real-time MediaRecorder (juga memakai layer-cached canvas cepat & 1x seek/segmen).
 * Pada Chrome Android 16 (POCO X6), ini memanfaatkan hardware encoder Qualcomm MediaCodec langsung!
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
  reframeSettings = null,
  subtitleSettings = null,
  transition = 'cut',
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
    [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9,opus',
      'video/webm',
    ].find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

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
  const ctx = canvas.getContext('2d', { alpha: false });
  const cache = createFrameLayerCache({
    width,
    height,
    template,
    title,
    category,
    hookText,
    referenceAccent,
    subtitleSettings,
  });

  const canvasStream = canvas.captureStream(fps);
  const tracks = [...canvasStream.getVideoTracks()];

  let audioCtx = null;
  let voAudioEl = null;
  let voUrl = null;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
      const dest = audioCtx.createMediaStreamDestination();
      const srcNode = audioCtx.createMediaElementSource(videoEl);
      const srcGain = audioCtx.createGain();
      srcGain.gain.value = voiceoverBlob ? sourceVolume * 0.3 : sourceVolume;
      srcNode.connect(srcGain);
      srcGain.connect(dest);

      if (voiceoverBlob) {
        voUrl = URL.createObjectURL(voiceoverBlob);
        voAudioEl = document.createElement('audio');
        voAudioEl.src = voUrl;
        const voNode = audioCtx.createMediaElementSource(voAudioEl);
        const voGain = audioCtx.createGain();
        voGain.gain.value = voiceoverVolume;
        voNode.connect(voGain);
        voGain.connect(dest);
      }
      tracks.push(...dest.stream.getAudioTracks());
    }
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
      const t = setTimeout(() => reject(new Error('Timeout memuat video sumber.')), 12000);
      videoEl.onloadeddata = () => { clearTimeout(t); resolve(); };
      videoEl.onerror = () => { clearTimeout(t); reject(new Error('Gagal memuat video sumber.')); };
      videoEl.src = videoUrl;
    });

    let cueIdx = 0;
    const findCue = (t) => {
      while (cueIdx < subtitleCues.length && subtitleCues[cueIdx].end <= t) cueIdx++;
      const c = subtitleCues[cueIdx];
      return c && t >= c.start && t < c.end ? c : null;
    };

    recorder.start(500);
    if (voAudioEl) voAudioEl.play().catch(() => {});

    let outCursor = 0;
    for (let sIdx = 0; sIdx < included.length; sIdx++) {
      if (signal?.aborted) throw new Error('Render dibatalkan oleh pengguna.');
      const seg = included[sIdx];
      const segStartOut = outCursor;
      await seekOnce(videoEl, seg.start);
      await videoEl.play().catch(() => {});

      await new Promise((resolve, reject) => {
        let stopped = false;
        let raf = null;
        let lastUi = 0;

        const finishSeg = (err) => {
          if (stopped) return;
          stopped = true;
          if (raf) cancelAnimationFrame(raf);
          videoEl.pause();
          if (err) reject(err);
          else resolve();
        };

        const tick = () => {
          if (stopped) return;
          if (signal?.aborted) { finishSeg(new Error('Render dibatalkan oleh pengguna.')); return; }

          const local = Math.max(0, videoEl.currentTime - seg.start);
          const outTime = segStartOut + Math.min(seg.duration, local);
          renderShortFrameFast({
            ctx,
            cache,
            videoEl,
            template,
            outputTime: outTime,
            totalDuration,
            segment: seg,
            activeCue: findCue(outTime),
            hookText,
            reframeSettings,
            transition,
            localSegTime: local,
          });

          const now = performance.now();
          if (now - lastUi > 250) {
            lastUi = now;
            onProgress?.({
              phase: `Rekam cepat hardware ${outTime.toFixed(1)}/${totalDuration.toFixed(1)} dtk`,
              percent: Math.min(97, Math.round((outTime / totalDuration) * 97)),
              frame: Math.floor(outTime * fps),
              totalFrames: Math.ceil(totalDuration * fps),
              fpsActual: fps,
              etaSec: Math.ceil(Math.max(0, totalDuration - outTime)),
              encoderLabel: `MediaRecorder (${ext.toUpperCase()})`,
            });
          }

          if (local >= seg.duration - 0.04 || videoEl.ended) {
            finishSeg();
            return;
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      });

      outCursor += seg.duration;
    }

    await new Promise((resolve) => {
      recorder.onstop = resolve;
      try { recorder.stop(); } catch { resolve(); }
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
      avgFps: Number(((totalDuration * fps) / Math.max(0.1, elapsedSec)).toFixed(1)),
      engine: 'MediaRecorder Hardware Real-Time',
      headerVerified: isMp4Container ? header.isMp4 : header.isWebm,
      headerBox: isMp4Container ? `${header.boxType}/${header.brand}` : 'EBML/WebM',
      seeksPerformed: included.length,
      fallbackNotice: isMp4Container
        ? null
        : 'Browser ini tidak mendukung MediaRecorder MP4 sehingga hasil berformat WebM. Gunakan mode WebCodecs untuk file .MP4.',
    };
  } finally {
    cache.dispose();
    videoEl.pause();
    videoEl.removeAttribute('src');
    videoEl.load();
    URL.revokeObjectURL(videoUrl);
    if (voAudioEl) voAudioEl.pause();
    if (voUrl) URL.revokeObjectURL(voUrl);
    if (audioCtx) audioCtx.close().catch(() => {});
    stream.getTracks().forEach((tr) => tr.stop());
    canvas.width = 0;
    canvas.height = 0;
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
 * Titik masuk publik untuk rendering MP4 berkecepatan tinggi.
 * mode: 'fast-1x' (default RAM 6 GB aman) | 'turbo-2x' | 'mediarecorder'
 */
export async function renderAndExportVideo(options) {
  const use1080 = options.resolution === '1080p';
  const width = use1080 ? 1080 : 720;
  const height = use1080 ? 1920 : 1280;
  const fps = 30;
  // Bitrate dioptimalkan: tajam untuk 9:16 edukasi, lebih cepat & hemat RAM/storage
  const bitrate = use1080 ? 5_000_000 : 2_500_000;
  const speedMode = options.speedMode || 'fast-1x';
  const playbackRateTarget = speedMode === 'turbo-2x' ? 2.0 : 1.0;

  const fullOpts = { ...options, width, height, fps, bitrate, playbackRateTarget };

  if (speedMode === 'mediarecorder') {
    return await exportWithMediaRecorder(fullOpts);
  }

  if (typeof window.VideoEncoder === 'function' && typeof window.VideoFrame === 'function') {
    try {
      return await exportSequentialWebCodecs(fullOpts);
    } catch (err) {
      if (options.signal?.aborted || /dibatalkan/i.test(err?.message || '')) {
        throw err;
      }
      if (use1080) {
        throw new Error(`Render 1080p gagal (${err.message}). Turunkan ke 720p (aman untuk RAM 6 GB).`);
      }
      options.onProgress?.({
        phase: 'WebCodecs sequential kendala, beralih ke MediaRecorder cepat...',
        percent: 2,
      });
      return await exportWithMediaRecorder(fullOpts);
    }
  }

  return await exportWithMediaRecorder(fullOpts);
}

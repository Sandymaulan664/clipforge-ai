/**
 * Deteksi kemampuan perangkat & browser nyata (tanpa klaim palsu).
 * Menguji WebCodecs H.264/AAC untuk 720p & 1080p @ 30fps, MediaRecorder,
 * SpeechRecognition, Web Share API, RAM, dan kuota penyimpanan.
 */

export async function probeDeviceCapabilities() {
  const ramGb = typeof navigator.deviceMemory === 'number' ? navigator.deviceMemory : null;
  const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : null;
  const isAndroid = /android/i.test(navigator.userAgent || '');
  const isMobile = /android|iphone|ipad|mobile/i.test(navigator.userAgent || '');
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.navigator.standalone === true;

  const hasWebCodecsVideo = typeof window.VideoEncoder === 'function' && typeof window.VideoFrame === 'function';
  const hasWebCodecsAudio = typeof window.AudioEncoder === 'function' && typeof window.AudioData === 'function';

  let h264_720 = false;
  let h264_1080 = false;
  let h264CodecUsed = null;
  let aacAudio = false;

  const candidateCodecs = ['avc1.42001f', 'avc1.4d0028', 'avc1.640028', 'avc1.4d001f'];

  if (hasWebCodecsVideo) {
    for (const codec of candidateCodecs) {
      try {
        const res = await window.VideoEncoder.isConfigSupported({
          codec,
          width: 720,
          height: 1280,
          bitrate: 3_500_000,
          framerate: 30,
        });
        if (res.supported) {
          h264_720 = true;
          h264CodecUsed = codec;
          break;
        }
      } catch {
        // Coba codec berikutnya
      }
    }

    const codecs1080 = ['avc1.640028', 'avc1.4d0028', 'avc1.420028'];
    for (const codec of codecs1080) {
      try {
        const res = await window.VideoEncoder.isConfigSupported({
          codec,
          width: 1080,
          height: 1920,
          bitrate: 6_000_000,
          framerate: 30,
        });
        if (res.supported) {
          h264_1080 = true;
          break;
        }
      } catch {
        // Coba codec berikutnya
      }
    }
  }

  if (hasWebCodecsAudio) {
    try {
      const res = await window.AudioEncoder.isConfigSupported({
        codec: 'mp4a.40.2',
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: 128_000,
      });
      aacAudio = Boolean(res.supported);
    } catch {
      aacAudio = false;
    }
  }

  // Fallback MediaRecorder MIME support
  const hasMediaRecorder = typeof window.MediaRecorder === 'function';
  const recorderMimes = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const supportedRecorderMime = hasMediaRecorder
    ? recorderMimes.find((m) => MediaRecorder.isTypeSupported(m)) || null
    : null;

  const hasSpeechRecognition =
    typeof window.SpeechRecognition === 'function' ||
    typeof window.webkitSpeechRecognition === 'function';
  const hasSpeechSynthesis = typeof window.speechSynthesis === 'object';
  const hasShareFiles = typeof navigator.canShare === 'function';

  let storageQuotaMb = null;
  let storageUsedMb = null;
  if (navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === 'number') storageQuotaMb = Math.round(est.quota / (1024 * 1024));
      if (typeof est.usage === 'number') storageUsedMb = Math.round((est.usage / (1024 * 1024)) * 10) / 10;
    } catch {
      // Abaikan jika browser membatasi estimasi
    }
  }

  // Rekomendasi aman untuk 1080p: hanya jika didukung hardware & RAM >= 6 GB (atau null pada browser yg menyembunyikan RAM)
  const canRecommend1080 = h264_1080 && (ramGb === null || ramGb >= 6);

  return {
    ramGb,
    cores,
    isAndroid,
    isMobile,
    isStandalone,
    hasWebCodecsVideo,
    hasWebCodecsAudio,
    h264_720,
    h264_1080,
    h264CodecUsed,
    aacAudio,
    canExportMp4WebCodecs: h264_720,
    hasMediaRecorder,
    supportedRecorderMime,
    hasSpeechRecognition,
    hasSpeechSynthesis,
    hasShareFiles,
    storageQuotaMb,
    storageUsedMb,
    canRecommend1080,
    online: navigator.onLine,
  };
}

export function getJsHeapInfo() {
  const mem = window.performance?.memory;
  if (!mem) return null;
  const usedMb = Math.round(mem.usedJSHeapSize / (1024 * 1024));
  const limitMb = Math.round(mem.jsHeapSizeLimit / (1024 * 1024));
  const ratio = limitMb > 0 ? usedMb / limitMb : 0;
  return { usedMb, limitMb, ratio };
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i += 1;
  }
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatTimePrecise(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.0';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}

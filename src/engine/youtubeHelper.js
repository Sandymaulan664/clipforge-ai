/**
 * Integrasi YouTube Resmi & Sah (Tanpa Pengunduhan / Scraping / Ekstraksi Stream).
 *
 * - Validasi & ekstraksi ID video YouTube (watch, youtu.be, shorts, embed, live).
 * - Pengambilan judul & channel resmi melalui YouTube oEmbed (gratis, tanpa API key).
 * - Pemuat singleton YouTube IFrame Player API resmi untuk durasi & kontrol timestamp.
 * - Analisis momen, hook, judul, dan konsep subtitle dari informasi/transkrip yang sah.
 */

import {
  autoDetectContentProfile,
  buildEditorialPackage,
  parseTranscriptInput,
  splitIntoShortCues,
} from './contentEngine.js';

let iframeApiPromise = null;

/**
 * Mengekstrak Video ID 11 karakter dari berbagai format URL YouTube.
 */
export function parseYouTubeId(rawUrl) {
  const input = (rawUrl || '').trim();
  if (!input) return null;

  // ID mentah 11 karakter
  if (/^[a-zA-Z0-9_-]{11}$/.test(input)) return input;

  let url;
  try {
    url = new URL(input.startsWith('http') ? input : `https://${input}`);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\.|^m\./i, '').toLowerCase();
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0];
    return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
  }

  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v = url.searchParams.get('v');
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
      const id = parts[1];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
  }

  return null;
}

/**
 * Mengambil metadata publik resmi (judul, channel, thumbnail) lewat YouTube oEmbed.
 * Catatan jujur: oEmbed TIDAK menyertakan deskripsi panjang atau transkrip.
 */
export async function fetchYouTubeOEmbed(videoId) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
    const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;
    const res = await fetch(endpoint, { signal: controller.signal });
    if (!res.ok) {
      return {
        ok: false,
        title: null,
        author: null,
        thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        error:
          res.status === 401 || res.status === 403
            ? 'Pemilik video membatasi akses embed/oEmbed untuk video ini.'
            : res.status === 404
              ? 'Video tidak ditemukan, privat, atau sudah dihapus dari YouTube.'
              : `Metadata oEmbed belum tersedia (HTTP ${res.status}).`,
      };
    }
    const data = await res.json();
    return {
      ok: true,
      title: data.title || null,
      author: data.author_name || null,
      thumbnailUrl: data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      title: null,
      author: null,
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      error:
        err?.name === 'AbortError'
          ? 'Waktu ambil metadata YouTube habis. Periksa koneksi internet.'
          : 'Metadata oEmbed tidak dapat dimuat (mungkin dibatasi jaringan atau offline).',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Memuat YouTube IFrame Player API resmi sekali saja (hemat RAM HP).
 */
export function loadYouTubeIframeApi() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Window tidak tersedia.'));
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (iframeApiPromise) return iframeApiPromise;

  iframeApiPromise = new Promise((resolve, reject) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    const timeout = setTimeout(() => {
      reject(new Error('Waktu muat YouTube Player API habis.'));
    }, 10000);

    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout);
      if (typeof prevReady === 'function') {
        try { prevReady(); } catch { /* ignore */ }
      }
      resolve(window.YT);
    };

    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        clearTimeout(timeout);
        iframeApiPromise = null;
        reject(new Error('Gagal memuat skrip resmi YouTube Player API.'));
      };
      document.head.appendChild(tag);
    }
  });

  return iframeApiPromise;
}

/**
 * Terjemahan kode error resmi YouTube IFrame Player API ke Bahasa Indonesia yang jelas.
 */
export function describeYouTubeError(code) {
  switch (code) {
    case 2:
      return 'Parameter ID video YouTube tidak valid.';
    case 5:
      return 'Video tidak dapat diputar di pemutar HTML5 browser ini.';
    case 100:
      return 'Video tidak ditemukan (mungkin sudah dihapus atau bersifat privat).';
    case 101:
    case 150:
      return 'Pemilik video tidak mengizinkan video ini ditampilkan (embed) di luar YouTube.';
    default:
      return `Pemutar YouTube melaporkan kendala (kode ${code}).`;
  }
}

/**
 * Menganalisis informasi sah & transkrip YouTube (tanpa mengarang transkrip!)
 * dan menghasilkan rekomendasi momen, judul, hook, dan konsep subtitle Shorts.
 */
export function analyzeYouTubeContent({
  videoId,
  title = '',
  author = '',
  description = '',
  durationSec = 0,
  startSec = 0,
  endSec = 0,
  transcriptRaw = '',
  targetDuration = 75,
}) {
  const safeTarget = Math.max(60, Math.min(180, Number(targetDuration) || 75));
  const safeDur = Math.max(0, Number(durationSec) || 0);
  const parsed = parseTranscriptInput(transcriptRaw);

  const detected = autoDetectContentProfile({
    youtubeTitle: title,
    youtubeDescription: description,
    transcriptText: transcriptRaw,
    parsedTranscript: parsed,
    duration: safeDur,
  });

  // Rekomendasi momen berdasarkan transkrip bertimestamp NYATA jika tersedia
  const moments = [];
  let momentSource = 'structural';

  if (parsed.mode === 'timed' && parsed.cues.length > 0) {
    momentSource = 'transcript-timed';
    const maxTime = safeDur > 0 ? safeDur : Math.max(...parsed.cues.map((c) => c.end));
    const winLen = Math.min(safeTarget, Math.max(60, maxTime));
    const step = Math.max(20, Math.floor(winLen / 2));

    const hookSignals = /\b(mengapa|kenapa|bagaimana|tahukah|fakta|intinya|kesimpulannya|prinsip|penting|contoh|artinya|sebenarnya)\b/gi;

    for (let s = 0; s < maxTime; s += step) {
      const e = Math.min(maxTime, s + winLen);
      if (e - s < Math.min(30, maxTime)) continue;
      const inWin = parsed.cues.filter((c) => c.end > s && c.start < e);
      if (inWin.length === 0) continue;
      const text = inWin.map((c) => c.text).join(' ');
      const wordCount = text.split(/\s+/).filter(Boolean).length;
      const signalHits = (text.match(hookSignals) || []).length;
      const hasQuestion = /\?/.test(inWin[0]?.text || '');

      const densityScore = Math.min(30, Math.round(wordCount / 6));
      const score = Math.min(98, 55 + densityScore + Math.min(12, signalHits * 3) + (hasQuestion ? 5 : 0));
      const previewText = inWin[0].text.length > 90 ? inWin[0].text.slice(0, 87) + '...' : inWin[0].text;

      moments.push({
        id: `yt-m-${moments.length + 1}`,
        start: Math.floor(s),
        end: Math.floor(e),
        duration: Math.floor(e - s),
        score,
        reason: hasQuestion
          ? 'Dibuka kalimat tanya informatif & kepadatan materi baik'
          : signalHits > 0
            ? `Mengandung ${signalHits} penanda penjelasan/fakta utama`
            : `${wordCount} kata transkrip tersedia`,
        excerpt: previewText,
      });
    }

    moments.sort((a, b) => b.score - a.score);
  } else if (safeDur >= 60) {
    // Jujur: tanpa transkrip bertimestamp, hanya saran jendela waktu struktural!
    const win = Math.min(safeTarget, safeDur);
    const positions = [
      { label: 'Pembuka & Konteks Awal', start: 0, reason: 'Saran jendela waktu struktural awal (tanpa transkrip).' },
    ];
    if (safeDur > win + 20) {
      positions.push({
        label: 'Bagian Tengah (Inti)',
        start: Math.floor((safeDur - win) / 2),
        reason: 'Saran jendela waktu struktural tengah (periksa manual di player).',
      });
    }
    if (safeDur > win * 1.6) {
      positions.push({
        label: 'Bagian Akhir (Ringkasan)',
        start: Math.floor(safeDur - win),
        reason: 'Saran jendela waktu struktural akhir (periksa kesimpulan manual).',
      });
    }
    positions.forEach((p, idx) => {
      moments.push({
        id: `yt-s-${idx + 1}`,
        start: p.start,
        end: Math.min(Math.floor(safeDur), p.start + Math.floor(win)),
        duration: Math.min(Math.floor(safeDur), p.start + Math.floor(win)) - p.start,
        score: null,
        label: p.label,
        reason: p.reason,
        excerpt: null,
      });
    });
  } else if (safeDur > 0 && safeDur < 60) {
    moments.push({
      id: 'yt-short',
      start: 0,
      end: Math.floor(safeDur),
      duration: Math.floor(safeDur),
      score: null,
      label: 'Video < 60 detik',
      reason: 'Durasi sumber kurang dari 60 detik; tidak disarankan mengulang adegan.',
      excerpt: null,
    });
  }

  // Rentang aktif pilihan user
  const activeStart = Math.max(0, Number(startSec) || 0);
  const activeEnd = Math.max(activeStart, Number(endSec) || (safeDur > 0 ? Math.min(safeDur, safeTarget) : safeTarget));
  const selectedDur = Math.max(0, activeEnd - activeStart);

  const syntheticSeg = [
    {
      id: 'yt-seg-1',
      index: 1,
      start: activeStart,
      end: activeEnd,
      duration: Math.max(1, selectedDur),
      score: 75,
      label: 'Rentang YouTube Terpilih',
      included: true,
    },
  ];

  const editorial = buildEditorialPackage({
    topic: detected.topic,
    category: detected.category,
    originalAngle: detected.originalAngle,
    transcriptText: [description, transcriptRaw].filter(Boolean).join('\n'),
    parsedTranscript: parsed,
    segments: syntheticSeg,
    selectedDuration: Math.max(1, selectedDur),
    visual: null,
    audio: null,
  });

  // 3 rekomendasi judul Shorts informatif (non-clickbait)
  const cleanTitle = (detected.topic || 'Ringkasan Shorts').replace(/[.?!]+$/g, '').trim();
  const titleSuggestions = [
    cleanTitle,
    `Intisari ${cleanTitle} (${Math.max(1, Math.round(selectedDur))} dtk)`,
    `${detected.category}: ${cleanTitle}`,
  ];

  // Konsep subtitle singkat (jujur: dari transkrip asli jika ada, else kerangka struktur)
  const subtitleConcept =
    parsed.mode === 'timed' && parsed.cues.length > 0
      ? parsed.cues
          .filter((c) => c.end > activeStart && c.start < activeEnd)
          .slice(0, 8)
          .map((c) => ({ start: c.start, end: c.end, text: c.text }))
      : parsed.mode === 'plain' && parsed.plainText
        ? splitIntoShortCues(parsed.plainText, 52).slice(0, 6).map((text, i) => ({
            start: activeStart + i * 5,
            end: activeStart + (i + 1) * 5,
            text,
          }))
        : [];

  return {
    videoId,
    title: title || detected.topic,
    author,
    durationSec: safeDur,
    startSec: activeStart,
    endSec: activeEnd,
    selectedDur,
    detected,
    momentSource,
    moments: moments.slice(0, 4),
    titleSuggestions,
    hooks: editorial.hooks,
    subtitleConcept,
    hasTranscript: parsed.mode !== 'none',
    transcriptMode: parsed.mode,
    integrityScore: editorial.integrityScore,
    auditItems: editorial.auditItems,
    durationWarning:
      selectedDur > 0 && selectedDur < 60
        ? `Rentang terpilih (${Math.round(selectedDur)} dtk) kurang dari minimum 60 detik.`
        : selectedDur > 180
          ? `Rentang terpilih (${Math.round(selectedDur)} dtk) melebihi maksimum 180 detik.`
          : null,
  };
}

function toSrtTimestamp(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = Math.floor(s % 60);
  const ms = Math.round((s - Math.floor(s)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
}

export function buildSrtFromCues(cues = []) {
  return cues
    .map((c, idx) => `${idx + 1}\n${toSrtTimestamp(c.start)} --> ${toSrtTimestamp(c.end)}\n${c.text || ''}`)
    .join('\n\n');
}

export function buildProductionBriefText({
  ytContext,
  title,
  category,
  segments,
  hookText,
  narrationScript,
  templateRecs,
  selectedTemplateId,
  originalityReport,
  subtitleCues,
}) {
  const active = (segments || []).filter((s) => s.included);
  const totalDur = active.reduce((a, s) => a + s.duration, 0);
  const tplA = templateRecs?.primary;
  const tplB = templateRecs?.alternative;

  return [
    'CLIPFORGE AI — RENCANA PRODUKSI SHORTS (9:16)',
    '================================================',
    `Sumber YouTube : ${ytContext?.rawUrl || `https://www.youtube.com/watch?v=${ytContext?.videoId || ''}`}`,
    `Judul Sumber   : ${ytContext?.title || '-'}`,
    `Channel        : ${ytContext?.author || '-'}`,
    `Kategori       : ${category}`,
    `Topik          : ${title}`,
    `Durasi Target  : ${Math.round(totalDur)} detik`,
    '',
    'HOOK PEMBUKA:',
    hookText || '-',
    '',
    'TIMESTAMP SEGMEN TERPILIH:',
    ...active.map((s, i) => `  ${i + 1}. ${s.start.toFixed(1)}s - ${s.end.toFixed(1)}s (${s.duration.toFixed(1)}s) | ${s.role || s.label}`),
    '',
    'REKOMENDASI GAYA EDITING:',
    `  - ${tplA?.label || 'Gaya A'}: ${tplA?.template?.name || '-'} (${tplA?.reason || '-'})`,
    `  - ${tplB?.label || 'Gaya B'}: ${tplB?.template?.name || '-'} (${tplB?.reason || '-'})`,
    `  - Gaya Aktif Dipilih: ${selectedTemplateId}`,
    '',
    'NASKAH NARASI:',
    narrationScript || '-',
    '',
    `SUBTITLE (${subtitleCues.length} baris):`,
    ...subtitleCues.map((c) => `  [${c.start.toFixed(1)}s -> ${c.end.toFixed(1)}s] ${c.text}`),
    '',
    'CATATAN ORIGINALITAS:',
    `  Skor Internal: ${originalityReport?.score ?? '-'}/100`,
    `  ${originalityReport?.disclaimer || ''}`,
    '',
    'CATATAN PENTING:',
    'YouTube Embedded Player tidak menyediakan file video untuk rendering MP4.',
    'Gunakan rencana edit, timestamp, dan file .SRT ini pada video sumber yang sah di editor pilihan Anda.',
  ].join('\n');
}


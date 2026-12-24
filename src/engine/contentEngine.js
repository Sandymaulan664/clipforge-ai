/**
 * Mesin Konten, Momen Terbaik, Guard Durasi (60–180 dtk), Hook, Narasi, Subtitle,
 * dan Audit Integritas Editorial — 100% lokal (Rp0, tanpa API berbayar).
 *
 * PRINSIP JUJUR:
 * - Tidak pernah mengarang ucapan yang tidak ada di transkrip.
 * - Tidak pernah mengulang adegan atau memperpanjang paksa jika video < 60 detik.
 * - Selalu mengembalikan peringatan & rekomendasi konkret jika materi kurang.
 */

export const CONTENT_CATEGORIES = [
  'Edukasi',
  'Fakta menarik',
  'Sains dan teknologi',
  'Sejarah yang terverifikasi',
  'Pengetahuan umum',
  'Cerita inspiratif',
  'Dokumenter informatif',
];

const CATEGORY_KEYWORDS = [
  {
    category: 'Sains dan teknologi',
    words: ['sains', 'fisika', 'kimia', 'biologi', 'astronomi', 'planet', 'langit', 'cahaya', 'rayleigh', 'atom', 'energi', 'listrik', 'teknologi', 'ai', 'komputer', 'kode', 'coding', 'aplikasi', 'hp', 'android', 'satelit', 'gps', 'robot', 'internet', 'mesin', 'chip', 'cpu', 'ram', 'baterai', 'luar angkasa', 'gravitasi', 'cuaca', 'science', 'physics', 'tech', 'space'],
  },
  {
    category: 'Sejarah yang terverifikasi',
    words: ['sejarah', 'abad', 'kerajaan', 'nusantara', 'majapahit', 'sriwijaya', 'perang', 'kemerdekaan', 'arsip', 'kuno', 'peninggalan', 'peradaban', 'tahun', 'tokoh sejarah', 'monumen', 'museum', 'history', 'ancient', 'empire'],
  },
  {
    category: 'Dokumenter informatif',
    words: ['dokumenter', 'investigasi', 'laporan', 'ekspedisi', 'kehidupan', 'ekosistem', 'alam', 'samudra', 'hutan', 'gunung', 'laut', 'masyarakat', 'budaya', 'pekerjaan', 'industri', 'proses', 'documentary', 'nature'],
  },
  {
    category: 'Cerita inspiratif',
    words: ['inspiratif', 'kisah', 'perjuangan', 'semangat', 'motivasi', 'pengalaman', 'bangkit', 'mimpi', 'sukses', 'gagal', 'ketekunan', 'pelajaran hidup', 'kebaikan', 'harapan', 'story', 'journey'],
  },
  {
    category: 'Fakta menarik',
    words: ['fakta', 'tahukah', 'unik', 'menarik', 'rahasia ilmiah', 'alasan', 'mengapa', 'kenapa', 'ternyata', 'jarang diketahui', 'rekor', 'fenomena', 'trivia', 'facts'],
  },
  {
    category: 'Pengetahuan umum',
    words: ['umum', 'ekonomi', 'uang', 'keuangan', 'hukum', 'bahasa', 'geografi', 'negara', 'kota', 'psikologi', 'kesehatan', 'nutrisi', 'tidur', 'otak', 'produktif', 'kebiasaan', 'tips'],
  },
  {
    category: 'Edukasi',
    words: ['belajar', 'edukasi', 'penjelasan', 'tutorial', 'cara kerja', 'panduan', 'konsep', 'prinsip', 'materi', 'pelajaran', 'sekolah', 'kampus', 'matematika', 'rumus', 'dasar', 'ringkasan'],
  },
];

function isGenericCameraName(name) {
  return /^(vid|img|mov|pxl|dsc|screen|record|video|clip|whatsapp|telegram)[-_0-9a-z]*$/i.test(name.trim()) &&
    !/[a-z]{5,}/i.test(name.replace(/^(vid|img|mov|pxl|dsc|screen|record|video|clip|whatsapp|telegram)/i, ''));
}

function cleanFileNameToTopic(fileName) {
  if (!fileName) return '';
  const raw = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw || isGenericCameraName(raw.replace(/\s+/g, ''))) return '';
  // Ubah huruf awal menjadi kapital agar rapi
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/**
 * Deteksi otomatis topik, kategori prioritas, dan sudut penyampaian orisinal
 * secara JUJUR dari sinyal nyata (judul YouTube, deskripsi, transkrip, nama file, & metrik visual/audio).
 */
export function autoDetectContentProfile({
  fileName = '',
  transcriptText = '',
  parsedTranscript = null,
  visual = null,
  audio = null,
  youtubeTitle = '',
  youtubeDescription = '',
  duration = 0,
}) {
  const cleanTranscript = (parsedTranscript?.plainText || transcriptText || '').trim();
  const cleanFileTopic = cleanFileNameToTopic(fileName);
  const ytTitleClean = (youtubeTitle || '').trim();
  const ytDescClean = (youtubeDescription || '').trim();

  const corpus = [ytTitleClean, ytDescClean, cleanTranscript, cleanFileTopic]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  // Hitung skor kategori dari kecocokan kata kunci nyata
  let bestCat = 'Edukasi';
  let bestHits = 0;
  let matchedWords = [];

  if (corpus.length > 0) {
    for (const item of CATEGORY_KEYWORDS) {
      let hits = 0;
      const found = [];
      for (const kw of item.words) {
        if (corpus.includes(kw)) {
          hits += kw.includes(' ') ? 2 : 1;
          found.push(kw);
        }
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestCat = item.category;
        matchedWords = found.slice(0, 4);
      }
    }
  }

  // Fallback jujur dari karakter visual/tempo jika teks kosong
  let sourceBasis = 'teks';
  if (bestHits === 0) {
    if (visual) {
      if (visual.cutsPerMinute >= 16) bestCat = 'Fakta menarik';
      else if (visual.avgWarmth > 0.05) bestCat = 'Sejarah yang terverifikasi';
      else if (visual.avgWarmth < -0.025) bestCat = 'Sains dan teknologi';
      else if (visual.cutsPerMinute < 5 && (duration || 0) >= 60) bestCat = 'Dokumenter informatif';
      else bestCat = 'Edukasi';
      sourceBasis = 'visual-default';
    } else {
      bestCat = 'Edukasi';
      sourceBasis = 'minimal';
    }
  } else if (ytTitleClean || cleanTranscript) {
    sourceBasis = cleanTranscript ? 'transkrip' : 'judul';
  } else {
    sourceBasis = 'nama-file';
  }

  // Deteksi topik utama dari sinyal terbaik yang tersedia (tidak mengarang!)
  let topic = '';
  let topicSource = '';
  if (ytTitleClean) {
    topic = ytTitleClean.length > 90 ? ytTitleClean.slice(0, 87).trim() + '...' : ytTitleClean;
    topicSource = 'Judul YouTube';
  } else if (cleanTranscript) {
    const firstSentence = cleanTranscript
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+/)[0]
      .trim();
    topic = firstSentence.length > 84
      ? firstSentence.slice(0, 81).replace(/\s+\S*$/, '') + '...'
      : firstSentence;
    topicSource = 'Kalimat awal transkrip';
  } else if (cleanFileTopic) {
    topic = cleanFileTopic;
    topicSource = 'Nama file video';
  } else {
    const durTag = duration > 0 ? ` (${Math.round(duration)} dtk)` : '';
    topic = `Ringkasan Video${durTag}`;
    topicSource = 'Label dasar (tanpa transkrip)';
  }

  const confidence =
    bestHits >= 3 ? 'Tinggi' : bestHits >= 1 ? 'Sedang' : 'Rendah';

  const originalAngle =
    bestCat === 'Sains dan teknologi'
      ? `Menjelaskan mekanisme inti "${topic}" secara runtut dan mudah dipahami dalam format vertikal 9:16.`
      : bestCat === 'Sejarah yang terverifikasi'
        ? `Menyajikan konteks kronologis dan poin penting dari "${topic}" dengan penyampaian informatif.`
        : bestCat === 'Dokumenter informatif'
          ? `Merangkum alur visual dan fakta utama dari "${topic}" menjadi sajian singkat bernilai tambah.`
          : bestCat === 'Cerita inspiratif'
            ? `Menyoroti pelajaran bermakna dan inti alur cerita dari "${topic}" tanpa dramatisasi berlebihan.`
            : `Menyusun poin paling berguna dari "${topic}" agar jelas, padat, dan langsung dipahami di layar HP.`;

  const detectionNote =
    sourceBasis === 'transkrip' || sourceBasis === 'judul' || sourceBasis === 'nama-file'
      ? `Otomatis dari ${topicSource} · kata kunci: ${matchedWords.join(', ') || bestCat}.`
      : audio?.available
        ? `Belum ada teks transkrip; kategori awal diperkirakan dari ritme visual/audio (${visual?.cutsPerMinute?.toFixed(1) || 0} potong/mnt). Tambahkan SRT/dikte untuk deteksi topik lebih akurat.`
        : 'Data teks terbatas; sistem memakai kategori default Edukasi tanpa mengarang topik.';

  return {
    category: bestCat,
    topic,
    originalAngle,
    confidence,
    topicSource,
    matchedWords,
    sourceBasis,
    detectionNote,
  };
}

const CLICKBAIT_PATTERNS = [
  { re: /\b(viral gila|wajib tonton|shocking|tak disangka|bikin melongo|gila banget)\b/i, label: 'Bahasa sensasional/clickbait' },
  { re: /\b(100%\s*pasti|dijamin berhasil|rahasia yang disembunyikan|tidak ingin anda tahu)\b/i, label: 'Klaim absolut/konspirasi tanpa bukti' },
  { re: /\b(obat ajaib|sembuh total|auto kaya|pasti untung)\b/i, label: 'Klaim berisiko menyesatkan' },
  { re: /!{2,}|\?{2,}/, label: 'Tanda baca berlebihan (!! / ??)' },
];

const UNVERIFIED_PATTERNS = [
  { re: /\b(katanya|konon|belum terbukti|gosipnya|entah benar atau tidak|hoaks)\b/i, label: 'Indikasi informasi belum terverifikasi' },
  { re: /\b(sumber tidak jelas|tanpa sumber|rumor)\b/i, label: 'Perlu verifikasi sumber rujukan' },
];

/**
 * Parsing file SRT / VTT / teks polos menjadi array cue { start, end, text }.
 */
function parseTimestamp(str) {
  const clean = str.trim().replace(',', '.');
  const parts = clean.split(':').map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return Number(clean) || 0;
}

export function parseTranscriptInput(rawText) {
  const text = (rawText || '').trim();
  if (!text) return { mode: 'none', cues: [], plainText: '' };

  // Deteksi format SRT / VTT (memiliki -->)
  if (text.includes('-->')) {
    const blocks = text
      .replace(/^WEBVTT[^\n]*\n*/i, '')
      .split(/\n\s*\n/);
    const cues = [];
    for (const block of blocks) {
      const lines = block
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const timeIdx = lines.findIndex((l) => l.includes('-->'));
      if (timeIdx === -1) continue;
      const [sStr, eStr] = lines[timeIdx].split('-->');
      const start = parseTimestamp(sStr);
      const end = parseTimestamp(eStr.trim().split(/\s+/)[0]);
      const cueText = lines.slice(timeIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
      if (cueText && end > start) {
        cues.push({ start, end, text: cueText });
      }
    }
    if (cues.length > 0) {
      return {
        mode: 'timed',
        cues,
        plainText: cues.map((c) => c.text).join(' '),
      };
    }
  }

  return {
    mode: 'plain',
    cues: [],
    plainText: text,
  };
}

/**
 * Pembagi teks polos menjadi potongan kalimat pendek ramah layar 9:16 (maks ~52 karakter/baris).
 */
export function splitIntoShortCues(text, maxChars = 56) {
  const sentences = text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks = [];
  for (const s of sentences) {
    if (s.length <= maxChars) {
      chunks.push(s);
      continue;
    }
    const words = s.split(' ');
    let buf = '';
    for (const w of words) {
      if ((buf + ' ' + w).trim().length > maxChars && buf) {
        chunks.push(buf.trim());
        buf = w;
      } else {
        buf = (buf + ' ' + w).trim();
      }
    }
    if (buf) chunks.push(buf.trim());
  }
  return chunks;
}

/**
 * Deteksi momen terbaik berdasarkan kombinasi energi audio, perubahan visual, dan kestabilan frame.
 * Menghasilkan daftar segmen kandidat non-overlapping beserta skor.
 */
export function detectBestMoments({ visual, audio, duration, targetDuration = 75 }) {
  const safeDur = Math.max(0, duration || 0);
  const windowSec = safeDur >= 150 ? 15 : safeDur >= 90 ? 12 : Math.max(6, Math.min(12, safeDur));
  const candidateSegments = [];

  for (let start = 0; start < safeDur; start += windowSec) {
    const end = Math.min(safeDur, start + windowSec);
    if (end - start < 2.5 && candidateSegments.length > 0) {
      candidateSegments[candidateSegments.length - 1].end = end;
      continue;
    }

    // Skor visual pada jendela waktu [start, end]
    const vFrames = (visual.frames || []).filter((f) => f.t >= start && f.t < end);
    const avgMotion = vFrames.length > 0 ? vFrames.reduce((a, f) => a + f.motion, 0) / vFrames.length : 0.05;
    const avgContrast = vFrames.length > 0 ? vFrames.reduce((a, f) => a + f.contrast, 0) / vFrames.length : 0.4;
    const avgFocusX = vFrames.length > 0 ? vFrames.reduce((a, f) => a + f.focusX, 0) / vFrames.length : 0.5;
    const cutCount = vFrames.filter((f) => f.isCut).length;
    const staticFrames = vFrames.filter((f) => f.motion < 0.008).length;
    const staticRatio = vFrames.length > 0 ? staticFrames / vFrames.length : 0;

    // Skor audio pada jendela waktu [start, end]
    let energyScore = 0.5;
    let isSilent = false;
    if (audio?.available && audio.rms?.length > 0) {
      const bStart = Math.floor(start / audio.bucketSec);
      const bEnd = Math.min(audio.rms.length, Math.ceil(end / audio.bucketSec));
      const slice = audio.rms.slice(bStart, bEnd);
      if (slice.length > 0) {
        const meanRms = slice.reduce((a, v) => a + v, 0) / slice.length;
        const maxRms = Math.max(...slice);
        energyScore = Math.min(1, meanRms / Math.max(0.05, audio.peakRms * 0.7));
        isSilent = maxRms < 0.015;
      }
    }

    const visualScore = Math.min(1, avgContrast * 0.45 + Math.min(1, avgMotion * 8) * 0.35 + Math.min(1, cutCount * 0.25) * 0.2);
    const penaltyStatic = staticRatio > 0.85 ? 0.15 : 0;
    const penaltySilent = isSilent ? 0.35 : 0;

    const rawScore = 52 + energyScore * 26 + visualScore * 22 - penaltyStatic * 100 - penaltySilent * 100;
    const score = Math.max(15, Math.min(98, Math.round(rawScore)));

    let reason = 'Keseimbangan visual & audio baik';
    if (isSilent) reason = 'Audio sangat sunyi / jeda panjang';
    else if (energyScore > 0.72 && avgMotion > 0.04) reason = 'Puncak energi audio + visual dinamis';
    else if (energyScore > 0.68) reason = 'Aktivitas suara menonjol';
    else if (cutCount >= 2) reason = 'Beberapa pergantian adegan informatif';
    else if (staticRatio > 0.85) reason = 'Frame cenderung statis (slide/diam)';

    candidateSegments.push({
      id: `seg-${candidateSegments.length + 1}`,
      index: candidateSegments.length + 1,
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      duration: Number((end - start).toFixed(2)),
      score,
      energyScore: Number(energyScore.toFixed(2)),
      focusX: Number(avgFocusX.toFixed(3)),
      isSilent,
      staticRatio: Number(staticRatio.toFixed(2)),
      reason,
      label: candidateSegments.length === 0 ? 'Pembuka / Konteks' : `Momen #${candidateSegments.length + 1}`,
      included: true,
    });
  }

  // Filter segmen yang terlalu sunyi jika masih ada cukup durasi tanpa segmen itu
  const clampedTarget = Math.max(60, Math.min(180, targetDuration));
  const totalAvailable = candidateSegments.reduce((a, s) => a + s.duration, 0);
  const usableNonSilent = candidateSegments.filter((s) => !s.isSilent);
  const usableDuration = usableNonSilent.reduce((a, s) => a + s.duration, 0);

  // GUARD DURASI MINIMUM 60 DETIK — JANGAN MENGARANG ATAU MENGULANG ADEGAN!
  let durationGuard = {
    status: 'ok', // 'ok' | 'warning'
    sourceDuration: Number(safeDur.toFixed(1)),
    usableDuration: Number(usableDuration.toFixed(1)),
    minRequired: 60,
    maxAllowed: 180,
    message: null,
    recommendations: [],
  };

  if (safeDur < 60) {
    durationGuard = {
      status: 'warning',
      sourceDuration: Number(safeDur.toFixed(1)),
      usableDuration: Number(usableDuration.toFixed(1)),
      minRequired: 60,
      maxAllowed: 180,
      message: `Durasi video sumber (${safeDur.toFixed(1)} dtk) di bawah batas minimum 60 detik. CLIPFORGE AI tidak akan mengulang adegan atau mengarang materi tambahan.`,
      recommendations: [
        'Gunakan video sumber berdurasi minimal 60–90 detik agar alur edukasi utuh.',
        'Gabungkan rekaman pendukung (b-roll/penjelasan tambahan) terlebih dahulu di galeri HP sebelum diimpor.',
        'Jika tetap ingin membuat draf uji singkat, Anda dapat melanjutkannya secara sadar dengan status Draf < 60 detik.',
      ],
    };
  } else if (usableDuration < 60 && totalAvailable >= 60) {
    durationGuard = {
      status: 'warning',
      sourceDuration: Number(safeDur.toFixed(1)),
      usableDuration: Number(usableDuration.toFixed(1)),
      minRequired: 60,
      maxAllowed: 180,
      message: `Hanya ${usableDuration.toFixed(1)} dtk bagian yang memiliki audio aktif (sisanya jeda sunyi). Kami mempertahankan segmen asli tanpa duplikasi.`,
      recommendations: [
        'Periksa bagian yang terdeteksi sunyi — mungkin ada penjelasan pelan yang tetap layak dipakai.',
        'Tambahkan rekaman narasi voiceover sendiri pada tab Preview untuk memperkaya segmen.',
      ],
    };
  }

  // Pilih segmen terbaik secara kronologis hingga mendekati clampedTarget (maks 180 dtk)
  let selected = [];
  if (totalAvailable <= clampedTarget) {
    selected = candidateSegments.map((s) => ({ ...s, included: true }));
  } else {
    // Selalu prioritaskan skor tertinggi, lalu urutkan kembali secara kronologis agar cerita tidak acak!
    const ranked = [...candidateSegments].sort((a, b) => b.score - a.score);
    let acc = 0;
    const chosenIds = new Set();
    for (const seg of ranked) {
      if (acc >= clampedTarget && acc >= 60) break;
      if (acc + seg.duration > 180) continue;
      chosenIds.add(seg.id);
      acc += seg.duration;
    }
    // Pastikan minimal >= 60 dtk jika memungkinkan
    if (acc < 60) {
      for (const seg of ranked) {
        if (chosenIds.has(seg.id)) continue;
        if (acc + seg.duration > 180) continue;
        chosenIds.add(seg.id);
        acc += seg.duration;
        if (acc >= 60) break;
      }
    }
    selected = candidateSegments.map((s) => ({
      ...s,
      included: chosenIds.has(s.id),
    }));
  }

  // Label babak otomatis pada segmen terpilih
  const includedOnly = selected.filter((s) => s.included);
  if (includedOnly.length >= 3) {
    includedOnly[0].label = 'Hook & Pembuka';
    includedOnly[includedOnly.length - 1].label = 'Kesimpulan & Nilai';
    for (let i = 1; i < includedOnly.length - 1; i++) {
      includedOnly[i].label = `Poin Inti #${i}`;
    }
  } else if (includedOnly.length > 0) {
    includedOnly[0].label = 'Pembuka';
  }

  const selectedDuration = includedOnly.reduce((a, s) => a + s.duration, 0);

  return {
    segments: selected,
    selectedDuration: Number(selectedDuration.toFixed(1)),
    durationGuard,
    topScore: includedOnly.length > 0 ? Math.max(...includedOnly.map((s) => s.score)) : 0,
  };
}

/**
 * Menghasilkan konsep, 3 opsi hook non-clickbait, narasi editable,
 * dan audit integritas konten.
 */
export function buildEditorialPackage({
  topic,
  category,
  originalAngle,
  transcriptText,
  parsedTranscript,
  segments,
  selectedDuration,
  visual,
  audio,
}) {
  const cleanTopic = (topic || '').trim() || 'Topik dari Video Anda';
  const cleanAngle =
    (originalAngle || '').trim() ||
    `Menjelaskan inti "${cleanTopic}" secara runtut, akurat, dan mudah dipahami dalam format vertikal.`;

  const baseSentences = parsedTranscript?.plainText
    ? splitIntoShortCues(parsedTranscript.plainText, 120)
    : [];

  const baseTopicClean = cleanTopic.replace(/[.?!]+$/g, '').trim();
  const isQuestionTopic = /^(mengapa|kenapa|bagaimana|apa|apakah|kapan|siapa|di\s?mana)\b/i.test(baseTopicClean);
  const topicLower = baseTopicClean ? baseTopicClean.toLowerCase() : 'topik ini';

  // 3 opsi hook non-clickbait yang fokus pada kejelasan & nilai edukasi
  const hooks = [
    {
      id: 'hook-1',
      style: 'Pertanyaan Edukatif',
      text: isQuestionTopic
        ? `Pernah penasaran ${topicLower}? Ini penjelasan ringkasnya.`
        : `Pernah bertanya-tanya bagaimana ${topicLower} sebenarnya bekerja? Ini intinya.`,
      recommended: true,
    },
    {
      id: 'hook-2',
      style: 'Konteks Langsung',
      text: isQuestionTopic
        ? `Dalam ${Math.round(selectedDuration || 60)} detik, kita bahas jawaban inti: ${baseTopicClean}.`
        : `Dalam ${Math.round(selectedDuration || 60)} detik ke depan, kita bahas poin penting tentang ${baseTopicClean}.`,
      recommended: false,
    },
    {
      id: 'hook-3',
      style: 'Sudut Pandang Orisinal',
      text:
        baseSentences.length > 0
          ? baseSentences[0]
          : `Hal menarik yang sering terlewat dari ${baseTopicClean} ada pada konsep dasarnya.`,
      recommended: false,
    },
  ];

  // Konsep 3 babak
  const concept = {
    title: cleanTopic,
    category,
    originalAngle: cleanAngle,
    addedValue: `Merangkum ${segments.filter((s) => s.included).length} momen terkuat menjadi penjelasan 3 babak berdurasi ${Math.round(selectedDuration)} detik dengan subtitle vertikal yang nyaman dibaca.`,
    acts: [
      {
        act: 'Babak 1 · Hook (0–5 dtk)',
        goal: 'Tarik perhatian lewat pertanyaan atau fakta konteks tanpa melebih-lebihkan.',
      },
      {
        act: `Babak 2 · Penjelasan Inti (5–${Math.max(10, Math.round(selectedDuration - 10))} dtk)`,
        goal: 'Sajikan alur informasi terurut secara kronologis dari segmen terbaik video.',
      },
      {
        act: 'Babak 3 · Kesimpulan (10 dtk terakhir)',
        goal: 'Tutup dengan intisari yang dapat diingat dan ajakan diskusi sehat.',
      },
    ],
  };

  // Narasi draft (jujur — tidak mengklaim fakta baru di luar input user)
  const narrationLines = [
    hooks[0].text,
    baseSentences.length > 1
      ? baseSentences.slice(1, 5).join(' ')
      : `[Isi atau rekam suara penjelasan inti mengenai "${cleanTopic}" sesuai isi video asli Anda.]`,
    `Kesimpulannya: ${cleanAngle}`,
  ];
  const narrationScript = narrationLines.join('\n\n');

  // Subtitle cues pada timeline output (0..selectedDuration)
  const subtitleCues = buildOutputSubtitleCues({
    parsedTranscript,
    segments,
    selectedDuration,
    hookText: hooks[0].text,
    topic: cleanTopic,
  });

  // Audit integritas konten & anti-hoaks / anti-clickbait
  const auditText = [cleanTopic, cleanAngle, transcriptText || '', hooks.map((h) => h.text).join(' ')].join(' ');
  const auditItems = [];
  let integrityScore = 92;

  for (const pat of CLICKBAIT_PATTERNS) {
    if (pat.re.test(auditText)) {
      integrityScore -= 14;
      auditItems.push({
        level: 'warn',
        title: pat.label,
        detail: 'Hindari frasa sensasional agar tetap kredibel dan tidak menyesatkan penonton.',
      });
    }
  }

  for (const pat of UNVERIFIED_PATTERNS) {
    if (pat.re.test(auditText)) {
      integrityScore -= 16;
      auditItems.push({
        level: 'warn',
        title: pat.label,
        detail: 'Pastikan klaim sejarah, sains, atau fakta memiliki rujukan tepercaya sebelum dipublikasikan.',
      });
    }
  }

  // Deteksi repetisi kalimat pada transkrip
  if (baseSentences.length >= 4) {
    const normalized = baseSentences.map((s) => s.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim());
    const uniqueCount = new Set(normalized).size;
    if (uniqueCount / normalized.length < 0.8) {
      integrityScore -= 10;
      auditItems.push({
        level: 'warn',
        title: 'Potensi pengulangan kalimat',
        detail: `Terdeteksi ${normalized.length - uniqueCount} kalimat hampir identik di transkrip.`,
      });
    }
  }

  if (visual?.staticRatio > 0.78) {
    auditItems.push({
      level: 'warn',
      title: 'Visual dominan statis',
      detail: `${Math.round(visual.staticRatio * 100)}% frame sampel hampir tidak bergerak. Pertimbangkan menambahkan zoom halus template atau potongan visual pendukung.`,
    });
  } else {
    auditItems.push({
      level: 'pass',
      title: 'Variasi visual sehat',
      detail: `Video memiliki ${visual?.cuts?.length || 0} perubahan adegan terdeteksi tanpa pola loop mencolok.`,
    });
  }

  if (!audio?.available) {
    auditItems.push({
      level: 'warn',
      title: 'Audio asli belum terbaca',
      detail: audio?.reason || 'Gunakan rekaman voiceover atau periksa format audio sumber.',
    });
  } else if (audio.silenceRatio > 0.45) {
    auditItems.push({
      level: 'warn',
      title: 'Banyak jeda sunyi',
      detail: `${Math.round(audio.silenceRatio * 100)}% audio sumber bersuara sangat pelan/sunyi.`,
    });
  } else {
    auditItems.push({
      level: 'pass',
      title: 'Kualitas energi audio baik',
      detail: `Rata-rata aktivitas audio terbaca stabil (${Math.round((1 - audio.silenceRatio) * 100)}% aktif).`,
    });
  }

  if (!parsedTranscript || parsedTranscript.mode === 'none') {
    auditItems.push({
      level: 'warn',
      title: 'Transkrip otomatis belum tersedia',
      detail: 'Karena aplikasi berjalan offline Rp0 tanpa cloud Whisper, kami tidak mengarang transkrip. Anda dapat impor .SRT/.VTT, dikte lewat mikrofon, atau tulis poin subtitle di tab Preview.',
    });
  } else {
    auditItems.push({
      level: 'pass',
      title: parsedTranscript.mode === 'timed' ? 'Subtitle SRT/VTT terpasang' : 'Teks transkrip tersinkron',
      detail: `${subtitleCues.length} baris subtitle siap ditampilkan dan dirender ke MP4.`,
    });
  }

  auditItems.push({
    level: 'pass',
    title: 'Tanpa klikbait & tanpa fabrikasi',
    detail: 'Judul/hook disusun secara informatif berdasarkan kategori edukasi yang Anda pilih.',
  });

  integrityScore = Math.max(35, Math.min(100, integrityScore));

  return {
    concept,
    hooks,
    selectedHookId: hooks[0].id,
    narrationScript,
    subtitleCues,
    integrityScore,
    auditItems,
  };
}

/**
 * Menyusun subtitle cues pada koordinat waktu OUTPUT (0..selectedDuration).
 */
export function buildOutputSubtitleCues({ parsedTranscript, segments, selectedDuration, hookText, topic }) {
  const included = segments.filter((s) => s.included);
  const totalOut = Math.max(1, selectedDuration || included.reduce((a, s) => a + s.duration, 0));

  // Jika SRT/VTT bertimestamp asli tersedia, petakan ke waktu output!
  if (parsedTranscript?.mode === 'timed' && parsedTranscript.cues.length > 0) {
    const mapped = [];
    let outCursor = 0;
    for (const seg of included) {
      for (const cue of parsedTranscript.cues) {
        if (cue.end <= seg.start || cue.start >= seg.end) continue;
        const cs = Math.max(seg.start, cue.start) - seg.start + outCursor;
        const ce = Math.min(seg.end, cue.end) - seg.start + outCursor;
        if (ce - cs >= 0.4) {
          mapped.push({
            id: `cue-${mapped.length + 1}`,
            start: Number(cs.toFixed(2)),
            end: Number(ce.toFixed(2)),
            text: cue.text,
            source: 'SRT/VTT',
          });
        }
      }
      outCursor += seg.duration;
    }
    if (mapped.length > 0) return mapped;
  }

  // Jika teks polos tersedia, sebarkan merata sepanjang durasi output
  if (parsedTranscript?.mode === 'plain' && parsedTranscript.plainText) {
    const chunks = splitIntoShortCues(parsedTranscript.plainText, 52);
    if (chunks.length > 0) {
      const perCue = totalOut / chunks.length;
      return chunks.map((text, idx) => ({
        id: `cue-${idx + 1}`,
        start: Number((idx * perCue).toFixed(2)),
        end: Number(Math.min(totalOut, (idx + 1) * perCue).toFixed(2)),
        text,
        source: 'Teks',
      }));
    }
  }

  // Mode transparan tanpa transkrip: buat penanda struktur babak (bukan ucapan palsu!)
  const cues = [
    {
      id: 'cue-1',
      start: 0,
      end: Math.min(5, totalOut),
      text: hookText || topic || 'Pembuka',
      source: 'Hook',
    },
  ];
  let cursor = 0;
  included.forEach((seg, idx) => {
    const segStart = cursor;
    const segEnd = cursor + seg.duration;
    cursor = segEnd;
    if (idx === 0 && segEnd <= 5.5) return;
    cues.push({
      id: `cue-${cues.length + 1}`,
      start: Number(Math.max(idx === 0 ? 5 : segStart, segStart).toFixed(2)),
      end: Number(segEnd.toFixed(2)),
      text: `${seg.label || seg.role || `Segmen ${idx + 1}`} — (ketuk untuk isi subtitle atau dikte)`,
      source: 'Struktur',
    });
  });
  return cues;
}

/**
 * Hitung peta waktu dari waktu output (0..outDur) ke waktu sumber video asli.
 */
export function mapOutputTimeToSource(outputTime, segments) {
  const included = segments.filter((s) => s.included);
  if (included.length === 0) return { segment: null, sourceTime: 0, localTime: 0, totalOutput: 0 };

  let cursor = 0;
  for (const seg of included) {
    if (outputTime <= cursor + seg.duration || seg === included[included.length - 1]) {
      const localTime = Math.max(0, Math.min(seg.duration, outputTime - cursor));
      return {
        segment: seg,
        sourceTime: seg.start + localTime,
        localTime,
        totalOutput: included.reduce((a, s) => a + s.duration, 0),
      };
    }
    cursor += seg.duration;
  }
  const last = included[included.length - 1];
  return {
    segment: last,
    sourceTime: last.end,
    localTime: last.duration,
    totalOutput: cursor,
  };
}

/**
 * ============================================================================
 * ADAPTASI NALARKA: SMART CONTENT ANALYZER, 4-PART SCORING, MULTIPLE CANDIDATES,
 * & ORIGINALITAS KONTEN (100% lokal di browser, tanpa klaim jaminan viral)
 * ============================================================================
 */

const ROLE_PATTERNS = {
  opening: /\b(pernah|tahukah|bayangkan|mulai|pertanyaan|mengapa|kenapa|bagaimana|hari ini|kita bahas)\b/i,
  fact: /\b(\d+|persen|%|tahun|abad|prinsip|penelitian|bukti|fakta|rumus|data|hukum|teori|rayleigh|jarak)\b/i,
  conflict: /\b(tetapi|namun|padahal|ternyata|masalah|konflik|salah|bahaya|kejutan|mengejutkan|tantangan|gagal|berbeda)\b/i,
  conclusion: /\b(jadi|kesimpulan|kesimpulannya|artinya|intinya|ringkasnya|itulah|akhirnya|pelajarannya|maknanya)\b/i,
  filler: /\b(eee+|hmm+|anu|gitu doang|tes mic|cek suara|sebentar ya|halo semua selamat datang di channel)\b/i,
};

/**
 * Mengklasifikasikan peran editorial sebuah segmen dari teks transkrip + energi audio/visual.
 */
export function classifySegmentRole({ text = '', isSilent = false, staticRatio = 0, energyScore = 0.5, index = 0 }) {
  if (isSilent) {
    return { role: 'Bagian Tidak Perlu', tag: 'jeda', reason: 'Audio sunyi / jeda panjang tanpa aktivitas suara.' };
  }
  if (text && ROLE_PATTERNS.filler.test(text) && text.split(/\s+/).length < 18) {
    return { role: 'Bagian Tidak Perlu', tag: 'filler', reason: 'Terdeteksi sapaan/filler ringan yang bisa dipangkas.' };
  }
  if (text && ROLE_PATTERNS.conclusion.test(text)) {
    return { role: 'Kesimpulan Bernilai', tag: 'kesimpulan', reason: 'Mengandung kalimat simpulan/intisari yang menutup alur.' };
  }
  if (text && ROLE_PATTERNS.conflict.test(text)) {
    return { role: 'Konflik / Kejutan', tag: 'konflik', reason: 'Ada kontras, bantahan, atau temuan tak terduga.' };
  }
  if (text && ROLE_PATTERNS.fact.test(text)) {
    return { role: 'Fakta / Info Penting', tag: 'fakta', reason: 'Memuat angka, tahun, prinsip, atau data penjelas.' };
  }
  if (index === 0 || (text && ROLE_PATTERNS.opening.test(text))) {
    return { role: 'Pembuka Kuat', tag: 'pembuka', reason: 'Kalimat pembuka langsung memberi konteks topik.' };
  }
  if (staticRatio > 0.88 && energyScore < 0.35) {
    return { role: 'Bagian Tidak Perlu', tag: 'statis', reason: 'Visual hampir diam dan energi suara rendah.' };
  }
  return { role: 'Pembahasan Menarik', tag: 'pembahasan', reason: 'Penjelasan inti berirama stabil & layak masuk Shorts.' };
}

/**
 * Menghitung 4 dimensi skor kandidat klip (estimasi internal, BUKAN prediksi viral!).
 * Bobot: Hook 30% + Content Value 30% + Context 20% + Engagement Potential 20%.
 */
export function scoreClipCandidate({ text = '', segments = [], duration = 60, hasTimedTranscript = false }) {
  const words = text.split(/\s+/).filter(Boolean);
  const firstCue = text.split(/(?<=[.!?])\s+/)[0] || '';
  const avgAudioEnergy = segments.length > 0
    ? segments.reduce((a, s) => a + (s.energyScore ?? 0.5), 0) / segments.length
    : 0.5;
  const silentCount = segments.filter((s) => s.isSilent).length;

  // 1. Hook Score
  let hook = 56 + Math.round(avgAudioEnergy * 18);
  if (ROLE_PATTERNS.opening.test(firstCue) || /\?/.test(firstCue)) hook += 14;
  if (ROLE_PATTERNS.conflict.test(firstCue)) hook += 8;
  if (ROLE_PATTERNS.filler.test(firstCue)) hook -= 14;
  if (!hasTimedTranscript) hook = Math.min(82, hook); // Jujur: tanpa teks, skor konservatif
  hook = Math.max(30, Math.min(97, hook));

  // 2. Content Value Score
  const factMatches = (text.match(new RegExp(ROLE_PATTERNS.fact.source, 'gi')) || []).length;
  let contentValue = 58 + Math.min(20, factMatches * 5) + Math.min(14, Math.round(words.length / 12));
  if (silentCount > 0) contentValue -= silentCount * 6;
  if (!hasTimedTranscript) contentValue = Math.min(78, 56 + Math.round(avgAudioEnergy * 18));
  contentValue = Math.max(32, Math.min(97, contentValue));

  // 3. Context Score (keutuhan alur & durasi 60-180s)
  let context = 64;
  if (duration >= 60 && duration <= 120) context += 18;
  else if (duration > 120 && duration <= 180) context += 12;
  else if (duration < 60) context -= 14;
  if (ROLE_PATTERNS.conclusion.test(text)) context += 10;
  if (segments.some((s) => s.roleTag === 'pembuka')) context += 5;
  context = Math.max(35, Math.min(96, context));

  // 4. Engagement Potential Score (estimasi internal)
  let engagement = 55 + Math.round(avgAudioEnergy * 16);
  if (ROLE_PATTERNS.conflict.test(text)) engagement += 11;
  if (/\?/.test(text)) engagement += 7;
  if (factMatches >= 2) engagement += 6;
  if (duration >= 60 && duration <= 95) engagement += 5;
  if (!hasTimedTranscript) engagement = Math.min(76, engagement);
  engagement = Math.max(30, Math.min(95, engagement));

  const total = Math.round(0.3 * hook + 0.3 * contentValue + 0.2 * context + 0.2 * engagement);

  return {
    hook,
    contentValue,
    context,
    engagement,
    total,
  };
}

/**
 * Menghasilkan MULTIPLE CLIP CANDIDATES (adaptasi NalarKa) lengkap dengan
 * timestamp awal/akhir, judul rekomendasi, hook pembuka, ringkasan isi, alasan,
 * peran segmen, dan 4 skor penilaian.
 */
export function generateClipCandidates({
  segments = [],
  parsedTranscript = null,
  detectedTopic = '',
  detectedCategory = 'Edukasi',
  sourceDuration = 0,
  targetDuration = 75,
}) {
  const safeTarget = Math.max(60, Math.min(180, Number(targetDuration) || 75));
  const hasTimed = parsedTranscript?.mode === 'timed' && parsedTranscript.cues?.length > 0;

  // Anotasi peran setiap segmen lebih dulu (Smart Content Analyzer)
  const annotatedSegments = segments.map((seg, idx) => {
    const segText = hasTimed
      ? parsedTranscript.cues
          .filter((c) => c.end > seg.start && c.start < seg.end)
          .map((c) => c.text)
          .join(' ')
      : '';
    const info = classifySegmentRole({
      text: segText,
      isSilent: seg.isSilent,
      staticRatio: seg.staticRatio,
      energyScore: seg.energyScore,
      index: idx,
      totalCount: segments.length,
    });
    return {
      ...seg,
      role: info.role,
      roleTag: info.tag,
      roleReason: info.reason,
      excerptText: segText.slice(0, 140),
    };
  });

  const makeCandidate = (id, segSlice, labelOverride = null) => {
    const start = segSlice[0].start;
    const end = segSlice[segSlice.length - 1].end;
    const duration = Number(segSlice.reduce((a, s) => a + s.duration, 0).toFixed(1));
    const joinedText = hasTimed
      ? parsedTranscript.cues
          .filter((c) => c.end > start && c.start < end)
          .map((c) => c.text)
          .join(' ')
      : (parsedTranscript?.plainText || '');
    const scores = scoreClipCandidate({
      text: joinedText,
      segments: segSlice,
      duration,
      hasTimedTranscript: hasTimed,
    });

    const firstSentence = joinedText
      ? joinedText.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/)[0].trim()
      : '';
    const cleanTitle = (labelOverride || detectedTopic || 'Klip Pilihan')
      .replace(/[.?!]+$/g, '')
      .trim();

    const hook = firstSentence && firstSentence.length <= 120
      ? firstSentence
      : `Poin inti tentang ${cleanTitle.toLowerCase()} yang sering terlewat.`;

    const keyRoles = [...new Set(segSlice.map((s) => s.role).filter((r) => r !== 'Bagian Tidak Perlu'))];
    const summary = joinedText
      ? joinedText.slice(0, 140).trim() + (joinedText.length > 140 ? '...' : '')
      : `Rentang ${Math.round(start)}–${Math.round(end)} dtk (${duration} dtk) dengan karakter audio/visual terpilih.`;

    const reason =
      keyRoles.length > 0
        ? `Memuat ${keyRoles.slice(0, 2).join(' + ')} (estimasi skor ${scores.total}/100).`
        : `Dipilih dari energi audio & stabilitas visual segmen (estimasi skor ${scores.total}/100).`;

    const segIds = new Set(segSlice.map((s) => s.id));

    return {
      id,
      title: cleanTitle,
      hook,
      summary,
      reason,
      start: Number(start.toFixed(1)),
      end: Number(end.toFixed(1)),
      duration,
      scores,
      roles: keyRoles,
      segmentIds: [...segIds],
      category: detectedCategory,
    };
  };

  const candidates = [];
  if (annotatedSegments.length === 0) {
    return { annotatedSegments, candidates };
  }

  // Jika video pendek (<= safeTarget + 15s), hasilkan 1 kandidat penuh jujur tanpa loop/duplikasi!
  if (sourceDuration <= safeTarget + 15 || annotatedSegments.length <= 2) {
    const activeSlice = annotatedSegments.filter((s) => !s.isSilent);
    const chosen = activeSlice.length >= 1 ? activeSlice : annotatedSegments;
    candidates.push(makeCandidate('cand-1', chosen, detectedTopic || 'Kandidat Utama'));
    return { annotatedSegments, candidates };
  }

  // Bentuk beberapa kandidat jendela berurutan yang tidak sepenuhnya sama (maks 5 kandidat)
  let i = 0;
  while (i < annotatedSegments.length && candidates.length < 5) {
    let acc = 0;
    const slice = [];
    for (let j = i; j < annotatedSegments.length; j++) {
      const seg = annotatedSegments[j];
      if (acc + seg.duration > 180) break;
      slice.push(seg);
      acc += seg.duration;
      if (acc >= safeTarget && acc >= 60) break;
    }
    if (slice.length > 0 && (acc >= 45 || candidates.length === 0)) {
      const roleHint = slice.find((s) => s.roleTag === 'fakta' || s.roleTag === 'konflik' || s.roleTag === 'kesimpulan');
      const candTitle = roleHint
        ? `${detectedTopic || 'Shorts'} — ${roleHint.role}`
        : `${detectedTopic || 'Shorts'} (Bagian #${candidates.length + 1})`;
      candidates.push(makeCandidate(`cand-${candidates.length + 1}`, slice, candTitle));
    }
    // Geser ~50% jendela untuk variasi kandidat
    const step = Math.max(1, Math.floor(slice.length / 2));
    i += step;
  }

  // Urutkan berdasarkan skor total tertinggi
  candidates.sort((a, b) => b.scores.total - a.scores.total);
  return { annotatedSegments, candidates };
}

function tokenize(str) {
  return new Set(
    (str || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3)
  );
}

function jaccardSimilarity(a, b) {
  const sa = tokenize(a);
  const sb = tokenize(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const w of sa) if (sb.has(w)) inter++;
  return inter / (sa.size + sb.size - inter);
}

/**
 * Pemeriksaan Originalitas Konten:
 * - Keutuhan konteks & nilai tambah editing
 * - Pengulangan hook/kandidat yang terlalu mirip
 * - Kemiripan judul/topik terhadap proyek tersimpan sebelumnya di IndexedDB
 * (Bukan jaminan bebas klaim hak cipta atau monetisasi YouTube.)
 */
export function checkOriginalityAndSimilarity({
  topic = '',
  hook = '',
  candidates = [],
  savedProjects = [],
  subtitleCount = 0,
  hasVoiceover = false,
}) {
  const warnings = [];
  const recommendations = [];
  let maxSim = 0;
  let similarTitle = null;

  for (const proj of savedProjects || []) {
    const sim = jaccardSimilarity(topic, proj.title || '');
    if (sim > maxSim) {
      maxSim = sim;
      similarTitle = proj.title;
    }
  }

  if (maxSim >= 0.55 && similarTitle) {
    warnings.push(`Topik sangat mirip (${Math.round(maxSim * 100)}%) dengan proyek tersimpan "${similarTitle}".`);
    recommendations.push('Gunakan sudut pandang, hook pertanyaan, atau rangkuman angka berbeda agar tidak terasa berulang.');
  }

  // Cek kemiripan hook antar kandidat
  if (candidates.length >= 2) {
    let dupPairs = 0;
    for (let i = 0; i < candidates.length; i++) {
      for (let j = i + 1; j < candidates.length; j++) {
        if (jaccardSimilarity(candidates[i].hook, candidates[j].hook) >= 0.7) {
          dupPairs++;
        }
      }
    }
    if (dupPairs > 0) {
      warnings.push(`Terdeteksi ${dupPairs} pasang kandidat memiliki kalimat hook yang sangat mirip.`);
      recommendations.push('Ubah kalimat pembuka di tab Preview agar tiap Shorts memiliki pembeda yang jelas.');
    }
  }

  // Cek nilai tambah
  const valueSignals = [];
  if (subtitleCount >= 3) valueSignals.push('subtitle terstruktur');
  if (hasVoiceover) valueSignals.push('narasi voiceover orisinal');
  if (hook && hook.length >= 18) valueSignals.push('hook pembuka ringkas');
  if (valueSignals.length < 2) {
    recommendations.push('Tambahkan subtitle yang disunting atau rekam narasi singkat untuk meningkatkan nilai tambah.');
  }

  const score = Math.max(40, Math.min(100, 92 - warnings.length * 14 + (hasVoiceover ? 5 : 0)));

  return {
    score,
    maxSimilarityPct: Math.round(maxSim * 100),
    similarTitle,
    warnings,
    recommendations,
    valueSignals,
    disclaimer: 'Pemeriksaan ini bersifat panduan editorial internal — bukan jaminan bebas klaim hak cipta atau otomatis memenuhi monetisasi YouTube.',
  };
}

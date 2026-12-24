/**
 * Katalog Template Editing Visual & Mesin Rekomendasi 2-Pilihan.
 * Setiap analisis WAJIB menghasilkan:
 * - Rekomendasi #1: paling sesuai dengan karakter visual/audio video (dan referensi jika ada)
 * - Rekomendasi #2: alternatif kreatif dengan identitas visual BERBEDA
 */

export const EDITING_TEMPLATES = [
  {
    id: 'dokumenter-bersih',
    name: 'Dokumenter Bersih',
    family: 'editorial',
    description: 'Grading sinematik hangat-netral, lower-third tipografi tegas, subtitle putih bersih dengan aksen amber halus.',
    bestFor: ['Dokumenter informatif', 'Sejarah yang terverifikasi', 'Cerita inspiratif'],
    bgGradient: ['#1a1916', '#0e0e0d'],
    accent: '#D99B26',
    textColor: '#F6F4EF',
    subtitleBg: 'rgba(14, 14, 13, 0.78)',
    subtitleActive: '#F5C451',
    filterCss: 'contrast(1.06) saturate(0.92) sepia(0.08)',
    cropMode: 'contain-blur', // Menjaga frame horizontal dokumenter tetap utuh
    progressStyle: 'thin-bottom',
    captionPosition: 'lower',
    introBadge: 'DOKUMENTER',
    motionZoom: 1.03,
    targetPace: 'Tenang',
  },
  {
    id: 'sains-dinamis',
    name: 'Sains Dinamis',
    family: 'modern',
    description: 'Kontras tajam bernuansa sejuk-bersih, judul hook berblok presisi, subtitle bersorot cepat mudah dibaca di layar HP.',
    bestFor: ['Sains dan teknologi', 'Edukasi', 'Fakta menarik'],
    bgGradient: ['#101820', '#0a0f14'],
    accent: '#38BDF8',
    textColor: '#F3F7FA',
    subtitleBg: 'rgba(10, 15, 20, 0.82)',
    subtitleActive: '#56CCF2',
    filterCss: 'contrast(1.1) saturate(1.08) brightness(1.02)',
    cropMode: 'cover-smart',
    progressStyle: 'top-bar',
    captionPosition: 'mid-lower',
    introBadge: 'SAINS & TECH',
    motionZoom: 1.06,
    targetPace: 'Cepat',
  },
  {
    id: 'arsip-sejarah',
    name: 'Arsip Sejarah',
    family: 'vintage',
    description: 'Nuansa kertas tua hangat, bingkai editorial halus, tempo tenang dengan fokus kuat pada konteks dan fakta terverifikasi.',
    bestFor: ['Sejarah yang terverifikasi', 'Dokumenter informatif', 'Pengetahuan umum'],
    bgGradient: ['#231c16', '#14100d'],
    accent: '#C98A55',
    textColor: '#F5ECDF',
    subtitleBg: 'rgba(26, 20, 15, 0.84)',
    subtitleActive: '#E9B98A',
    filterCss: 'sepia(0.26) contrast(1.05) brightness(0.97)',
    cropMode: 'contain-matte',
    progressStyle: 'thin-bottom',
    captionPosition: 'lower',
    introBadge: 'ARSIP TERVERIFIKASI',
    motionZoom: 1.02,
    targetPace: 'Tenang',
  },
  {
    id: 'editorial-minimalis',
    name: 'Editorial Minimalis',
    family: 'minimal',
    description: 'Ruang lega, tipografi majalah presisi, warna sangat jujur tanpa efek berlebih untuk menjaga kredibilitas informasi.',
    bestFor: ['Pengetahuan umum', 'Edukasi', 'Sains dan teknologi'],
    bgGradient: ['#181a1f', '#101215'],
    accent: '#F4F2ED',
    textColor: '#F4F2ED',
    subtitleBg: 'rgba(16, 18, 21, 0.72)',
    subtitleActive: '#E85D3F',
    filterCss: 'contrast(1.04) saturate(0.96)',
    cropMode: 'contain-blur',
    progressStyle: 'thin-bottom',
    captionPosition: 'lower',
    introBadge: 'CATATAN EDUKASI',
    motionZoom: 1.01,
    targetPace: 'Sedang',
  },
  {
    id: 'fakta-cepat',
    name: 'Fakta Cepat',
    family: 'kinetic',
    description: 'Ritme energik dengan aksen vermilion tegas, subtitle besar kontras tinggi di area aman jempol, cocok untuk retensi tinggi.',
    bestFor: ['Fakta menarik', 'Edukasi', 'Pengetahuan umum'],
    bgGradient: ['#1e1413', '#100c0b'],
    accent: '#E85D3F',
    textColor: '#FFFFFF',
    subtitleBg: 'rgba(16, 12, 11, 0.84)',
    subtitleActive: '#FF8466',
    filterCss: 'contrast(1.12) saturate(1.12)',
    cropMode: 'cover-smart',
    progressStyle: 'top-bar',
    captionPosition: 'mid-lower',
    introBadge: 'FAKTA SINGKAT',
    motionZoom: 1.08,
    targetPace: 'Cepat',
  },
  {
    id: 'kisah-hangat',
    name: 'Kisah Hangat',
    family: 'story',
    description: 'Warna natural lembut, aksen hijau zamrud tenang, fokus pada emosi dan alur cerita inspiratif yang manusiawi.',
    bestFor: ['Cerita inspiratif', 'Dokumenter informatif', 'Edukasi'],
    bgGradient: ['#131c18', '#0c120f'],
    accent: '#2FA873',
    textColor: '#F2F6F3',
    subtitleBg: 'rgba(12, 18, 15, 0.76)',
    subtitleActive: '#6EE0AC',
    filterCss: 'contrast(1.03) saturate(1.04) brightness(1.03)',
    cropMode: 'contain-blur',
    progressStyle: 'thin-bottom',
    captionPosition: 'lower',
    introBadge: 'KISAH NYATA',
    motionZoom: 1.04,
    targetPace: 'Sedang',
  },
];

export function getTemplateById(id) {
  return EDITING_TEMPLATES.find((t) => t.id === id) || EDITING_TEMPLATES[0];
}

function avgRefProfile(references) {
  if (!references || references.length === 0) return null;
  const n = references.length;
  const cpm = references.reduce((a, r) => a + (r.cutsPerMinute || 6), 0) / n;
  const warmth = references.reduce((a, r) => a + (r.avgWarmth || 0), 0) / n;
  const sat = references.reduce((a, r) => a + (r.avgSaturation || 0.3), 0) / n;
  const contrast = references.reduce((a, r) => a + (r.avgContrast || 0.4), 0) / n;
  const brightness = references.reduce((a, r) => a + (r.avgBrightness || 0.5), 0) / n;
  return {
    count: n,
    avgBrightness: brightness,
    avgContrast: contrast,
    avgSaturation: sat,
    avgWarmth: warmth,
    cutsPerMinute: cpm,
    paceLabel: cpm >= 18 ? 'Cepat' : cpm >= 7 ? 'Sedang' : 'Tenang',
    colorMood: warmth > 0.04 ? 'Hangat' : warmth < -0.025 ? 'Sejuk' : 'Netral',
    dominantColor: references[0]?.dominantColor || '#E85D3F',
    framingHint: references[0]?.aspectLabel ? `${references[0].aspectLabel} · fokus ${references[0].focusZone || 'Tengah'}` : 'Adaptif 9:16',
    transitionHint: references[0]?.transitionHint || (cpm >= 15 ? 'Cut cepat' : 'Fade halus'),
    subtitleStyleHint: references[0]?.subtitleStyleHint || 'Kotak gelap bersih',
    effectHint: references[0]?.effectHint || 'Minimal & rapi',
  };
}

/**
 * Menghasilkan tepat 2 rekomendasi gaya editing berbeda identitas visual:
 * - A: Mendekati Referensi (atau paling sesuai kategori bila belum ada referensi)
 * - B: Alternatif Kreatif (keluarga visual berbeda)
 */
export function recommendTemplates({ visual = null, audio = null, category = 'Edukasi', references = [] }) {
  const refAvg = avgRefProfile(references);
  const hasVisual = Boolean(visual && typeof visual.cutsPerMinute === 'number');
  const cpm = refAvg
    ? (hasVisual ? visual.cutsPerMinute * 0.4 + refAvg.cutsPerMinute * 0.6 : refAvg.cutsPerMinute)
    : (hasVisual ? visual.cutsPerMinute : 8);
  const warmth = refAvg
    ? (hasVisual ? visual.avgWarmth * 0.4 + refAvg.avgWarmth * 0.6 : refAvg.avgWarmth)
    : (hasVisual ? visual.avgWarmth : 0);
  const sat = refAvg
    ? (hasVisual ? visual.avgSaturation * 0.4 + refAvg.avgSaturation * 0.6 : refAvg.avgSaturation)
    : (hasVisual ? visual.avgSaturation : 0.28);
  const cadence = audio?.cadenceScore ?? 0.4;

  const scored = EDITING_TEMPLATES.map((tpl) => {
    let score = 50;
    const reasons = [];

    if (tpl.bestFor.includes(category)) {
      score += 22;
      reasons.push(`Selaras dengan kategori "${category}"`);
    }

    if (refAvg || hasVisual) {
      if (cpm >= 15 && tpl.targetPace === 'Cepat') {
        score += 18;
        reasons.push(`Ritme cepat (${cpm.toFixed(1)} potong/mnt)`);
      } else if (cpm >= 6 && cpm < 15 && tpl.targetPace === 'Sedang') {
        score += 16;
        reasons.push(`Tempo sedang (${cpm.toFixed(1)} potong/mnt)`);
      } else if (cpm < 6 && tpl.targetPace === 'Tenang') {
        score += 18;
        reasons.push(`Tempo tenang (${cpm.toFixed(1)} potong/mnt)`);
      }

      if (warmth > 0.04 && (tpl.id === 'arsip-sejarah' || tpl.id === 'dokumenter-bersih' || tpl.id === 'fakta-cepat')) {
        score += 9;
        reasons.push('Palet warna hangat');
      } else if (warmth < -0.02 && (tpl.id === 'sains-dinamis' || tpl.id === 'editorial-minimalis')) {
        score += 9;
        reasons.push('Palet warna sejuk & bersih');
      }

      if (sat > 0.35 && tpl.id === 'fakta-cepat') {
        score += 6;
        reasons.push('Saturasi tinggi / kontras kuat');
      } else if (sat < 0.22 && (tpl.id === 'editorial-minimalis' || tpl.id === 'arsip-sejarah')) {
        score += 6;
        reasons.push('Saturasi rendah / editorial natural');
      }
    }

    if (cadence > 0.55 && tpl.targetPace !== 'Tenang') {
      score += 4;
    }

    if (refAvg) {
      reasons.push(`Disesuaikan dengan ${refAvg.count} video referensi`);
    }

    return {
      template: tpl,
      score: Math.min(99, Math.round(score)),
      reason: reasons.slice(0, 3).join(' · ') || 'Pilihan serbaguna untuk konten edukasi 9:16',
    };
  });

  scored.sort((a, b) => b.score - a.score);

  const primary = scored[0];
  const alternative =
    scored.find((s) => s.template.id !== primary.template.id && s.template.family !== primary.template.family) ||
    scored[1];

  return {
    primary: {
      ...primary,
      code: 'A',
      label: refAvg ? 'Gaya A — Mendekati Referensi' : 'Gaya A — Paling Sesuai Konten',
      appliedRefAccent: refAvg ? refAvg.dominantColor : null,
    },
    alternative: {
      ...alternative,
      code: 'B',
      label: 'Gaya B — Alternatif Kreatif',
      reason: `Kontras identitas visual dari "${primary.template.name}": ${alternative.reason}`,
      appliedRefAccent: null,
    },
    referenceSummary: refAvg,
  };
}

/**
 * Renderer Kanvas 9:16 Tunggal (WYSIWYG).
 * Dipakai identik untuk Live Preview DAN Ekspor MP4 akhir agar hasil
 * 100% sesuai dengan yang dilihat dan disetujui pengguna.
 */

function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth) {
  if (!text) return [];
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Menggambar satu frame komposit 9:16 pada canvas target.
 */
export function renderShortFrame({
  ctx,
  width,
  height,
  videoEl,
  template,
  outputTime,
  totalDuration,
  segment,
  activeCue,
  hookText,
  title,
  category,
  referenceAccent = null,
  showSafeGuides = false,
}) {
  const scale = width / 720; // Skala desain berbasis 720x1280
  const accent = referenceAccent || template?.accent || '#E85D3F';

  // 1. Latar belakang gradien sesuai template
  const bg = template?.bgGradient || ['#141518', '#0c0d10'];
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, bg[0]);
  grad.addColorStop(1, bg[1]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // 2. Render frame video sumber dengan filter & mode crop pintar
  const vw = videoEl?.videoWidth || 0;
  const vh = videoEl?.videoHeight || 0;

  if (vw > 0 && vh > 0 && videoEl.readyState >= 2) {
    const srcRatio = vw / vh;
    const dstRatio = width / height;
    const progressInSeg = segment && segment.duration > 0
      ? Math.max(0, Math.min(1, (outputTime % segment.duration) / segment.duration))
      : 0;
    const zoom = 1 + ((template?.motionZoom || 1.03) - 1) * progressInSeg;

    ctx.save();
    if (template?.filterCss) {
      ctx.filter = template.filterCss;
    }

    if (template?.cropMode === 'cover-smart' || srcRatio <= 0.9) {
      // Crop cover mengikuti horizontal focus centroid agar subjek tetap di tengah
      let drawW = width;
      let drawH = height;
      if (srcRatio > dstRatio) {
        drawH = height * zoom;
        drawW = drawH * srcRatio;
      } else {
        drawW = width * zoom;
        drawH = drawW / srcRatio;
      }
      const focusX = segment?.focusX ?? 0.5;
      const maxShiftX = Math.max(0, drawW - width);
      const dx = -maxShiftX * Math.max(0, Math.min(1, focusX));
      const dy = (height - drawH) * 0.5;
      ctx.drawImage(videoEl, dx, dy, drawW, drawH);
    } else if (template?.cropMode === 'contain-matte') {
      // Frame bersih bergaya dokumenter arsip di atas latar matte
      const pad = 28 * scale;
      const maxW = width - pad * 2;
      const maxH = height * 0.56;
      let dw = maxW;
      let dh = dw / srcRatio;
      if (dh > maxH) {
        dh = maxH;
        dw = dh * srcRatio;
      }
      const dx = (width - dw) / 2;
      const dy = height * 0.22 + (maxH - dh) / 2;

      ctx.filter = 'none';
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      roundRect(ctx, dx - 6 * scale, dy - 6 * scale, dw + 12 * scale, dh + 12 * scale, 10 * scale);
      ctx.fill();
      ctx.strokeStyle = 'rgba(244,242,237,0.18)';
      ctx.lineWidth = 2 * scale;
      ctx.stroke();

      if (template?.filterCss) ctx.filter = template.filterCss;
      ctx.drawImage(videoEl, dx, dy, dw, dh);
    } else {
      // contain-blur: latar buram penuh + video utama jernih proporsional
      const blurW = height * srcRatio;
      ctx.save();
      ctx.globalAlpha = 0.34;
      ctx.filter = `blur(${22 * scale}px) brightness(0.7)`;
      const bdx = (width - blurW) / 2;
      ctx.drawImage(videoEl, bdx, 0, blurW, height);
      ctx.restore();

      const fitW = width * (zoom > 1.01 ? Math.min(1.03, zoom) : 1);
      const fitH = fitW / srcRatio;
      const dy = height * 0.44 - fitH / 2;
      ctx.drawImage(videoEl, (width - fitW) / 2, dy, fitW, fitH);
    }
    ctx.restore();
  } else {
    // Placeholder instruksi jika frame video belum siap
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.font = `${Math.round(24 * scale)}px "Space Grotesk", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('Memuat frame video...', width / 2, height / 2);
  }

  // 3. Vignette gelap halus atas & bawah agar teks selalu terbaca jelas
  const topFade = ctx.createLinearGradient(0, 0, 0, height * 0.24);
  topFade.addColorStop(0, 'rgba(8, 9, 12, 0.78)');
  topFade.addColorStop(1, 'rgba(8, 9, 12, 0)');
  ctx.fillStyle = topFade;
  ctx.fillRect(0, 0, width, height * 0.24);

  const botFade = ctx.createLinearGradient(0, height * 0.62, 0, height);
  botFade.addColorStop(0, 'rgba(8, 9, 12, 0)');
  botFade.addColorStop(1, 'rgba(8, 9, 12, 0.88)');
  ctx.fillStyle = botFade;
  ctx.fillRect(0, height * 0.62, width, height * 0.38);

  // 4. Header kategori & judul singkat di zona aman atas
  const topY = 64 * scale;
  ctx.textAlign = 'left';
  ctx.font = `700 ${Math.round(18 * scale)}px "JetBrains Mono", monospace`;
  const badgeLabel = (template?.introBadge || category || 'EDUKASI').toUpperCase();
  const badgeW = ctx.measureText(badgeLabel).width + 26 * scale;
  const badgeH = 34 * scale;

  ctx.fillStyle = accent;
  roundRect(ctx, 40 * scale, topY, badgeW, badgeH, 6 * scale);
  ctx.fill();

  ctx.fillStyle = '#0f1013';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeLabel, 53 * scale, topY + badgeH / 2 + 1 * scale);

  if (title) {
    ctx.fillStyle = template?.textColor || '#F4F2ED';
    ctx.font = `700 ${Math.round(28 * scale)}px "Space Grotesk", sans-serif`;
    ctx.textBaseline = 'top';
    const titleLines = wrapText(ctx, title, width - 80 * scale).slice(0, 2);
    titleLines.forEach((line, i) => {
      ctx.fillText(line, 40 * scale, topY + badgeH + 14 * scale + i * 34 * scale);
    });
  }

  // 5. Hook Intro Card pada 0–4.5 detik pertama
  if (outputTime < 4.5 && hookText) {
    const fadeIn = Math.min(1, outputTime / 0.35);
    const fadeOut = outputTime > 3.9 ? Math.max(0, (4.5 - outputTime) / 0.6) : 1;
    const alpha = Math.min(fadeIn, fadeOut);
    ctx.save();
    ctx.globalAlpha = alpha;
    let hookFont = 29 * scale;
    ctx.font = `700 ${Math.round(hookFont)}px "Space Grotesk", sans-serif`;
    let lines = wrapText(ctx, hookText, width - 128 * scale);
    if (lines.length > 3) {
      hookFont = 24 * scale;
      ctx.font = `700 ${Math.round(hookFont)}px "Space Grotesk", sans-serif`;
      lines = wrapText(ctx, hookText, width - 128 * scale).slice(0, 4);
    }
    const lineH = hookFont * 1.32;
    const boxH = lines.length * lineH + 36 * scale;
    const boxW = width - 80 * scale;
    const boxX = 40 * scale;
    const boxY = height * 0.65 - boxH / 2;

    ctx.fillStyle = 'rgba(12, 13, 17, 0.90)';
    roundRect(ctx, boxX, boxY, boxW, boxH, 14 * scale);
    ctx.fill();
    ctx.fillStyle = accent;
    roundRect(ctx, boxX, boxY, 8 * scale, boxH, 4 * scale);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    lines.forEach((line, i) => {
      ctx.fillText(line, boxX + 26 * scale, boxY + 18 * scale + i * lineH);
    });
    ctx.restore();
  }

  // 6. Subtitle dinamis dengan highlight kata aktif (setelah hook card atau saat cue aktif)
  if (activeCue && activeCue.text && outputTime >= 0) {
    const cueDur = Math.max(0.4, activeCue.end - activeCue.start);
    const cueProg = Math.max(0, Math.min(1, (outputTime - activeCue.start) / cueDur));
    const words = activeCue.text.split(/\s+/).filter(Boolean);
    const activeWordIdx = Math.min(words.length - 1, Math.floor(cueProg * words.length));

    const fontSize = Math.round(31 * scale);
    ctx.font = `700 ${fontSize}px "Inter", sans-serif`;
    const maxSubW = width - 112 * scale;
    const lines = wrapText(ctx, activeCue.text, maxSubW).slice(0, 3);
    const lineH = fontSize * 1.32;
    const totalH = lines.length * lineH + 26 * scale;
    const boxY = template?.captionPosition === 'mid-lower' ? height * 0.72 : height * 0.76;

    // Jika hook card sedang tampil di 0..4.5s, geser subtitle sedikit ke bawah agar tidak tumpang tindih
    const safeBoxY = outputTime < 4.5 && hookText ? Math.min(height - totalH - 108 * scale, height * 0.80) : Math.min(height - totalH - 108 * scale, boxY);

    let maxLineW = 0;
    for (const l of lines) maxLineW = Math.max(maxLineW, ctx.measureText(l).width);
    const boxW = Math.min(width - 68 * scale, maxLineW + 44 * scale);
    const boxX = (width - boxW) / 2;

    ctx.fillStyle = template?.subtitleBg || 'rgba(12, 13, 17, 0.82)';
    roundRect(ctx, boxX, safeBoxY, boxW, totalH, 12 * scale);
    ctx.fill();

    ctx.textBaseline = 'top';
    let globalWordCursor = 0;
    lines.forEach((line, lineIdx) => {
      const lw = ctx.measureText(line).width;
      let cursorX = (width - lw) / 2;
      const ly = safeBoxY + 13 * scale + lineIdx * lineH;
      const lineWords = line.split(' ');
      lineWords.forEach((w, wi) => {
        const isCurrent = globalWordCursor === activeWordIdx;
        ctx.fillStyle = isCurrent
          ? template?.subtitleActive || accent
          : template?.textColor || '#FFFFFF';
        ctx.textAlign = 'left';
        ctx.fillText(w, cursorX, ly);
        cursorX += ctx.measureText(w + (wi < lineWords.length - 1 ? ' ' : '')).width;
        globalWordCursor++;
      });
    });
  }

  // 7. Progress bar tipis sesuai template
  const overallProg = totalDuration > 0 ? Math.max(0, Math.min(1, outputTime / totalDuration)) : 0;
  if (template?.progressStyle === 'top-bar') {
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(0, 0, width, 6 * scale);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, width * overallProg, 6 * scale);
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(40 * scale, height - 42 * scale, width - 80 * scale, 5 * scale);
    ctx.fillStyle = accent;
    ctx.fillRect(40 * scale, height - 42 * scale, (width - 80 * scale) * overallProg, 5 * scale);
  }

  // Watermark/label ringan non-intrusif
  ctx.fillStyle = 'rgba(244,242,237,0.42)';
  ctx.font = `500 ${Math.round(14 * scale)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText('CLIPFORGE AI', width - 40 * scale, height - 52 * scale);

  // Opsional: panduan zona aman YouTube Shorts (hanya di Preview, tidak pernah di ekspor!)
  if (showSafeGuides) {
    ctx.save();
    ctx.strokeStyle = 'rgba(232, 93, 63, 0.35)';
    ctx.setLineDash([6 * scale, 6 * scale]);
    ctx.lineWidth = 1.5 * scale;
    ctx.strokeRect(24 * scale, 56 * scale, width - 110 * scale, height - 156 * scale);
    ctx.restore();
  }
}

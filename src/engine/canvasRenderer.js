/**
 * Renderer Kanvas 9:16 Tunggal (WYSIWYG) — Dioptimalkan untuk Android RAM 6 GB.
 *
 * Optimasi utama (tanpa mengorbankan tampilan):
 * 1. Downscaled Bokeh Blur: latar blur dirender ke canvas mini 48x85 (250x lebih
 *    sedikit piksel daripada 720x1280) lalu diperbesar halus — menggantikan CSS
 *    filter `blur(22px)` yang sangat lambat di GPU/CPU Android.
 * 2. Offscreen Layer Caching:
 *    - `bgCanvas`: gradien latar statis (1x di awal).
 *    - `staticCanvas`: vignette, badge kategori, judul, watermark (1x di awal).
 *    - `hookCanvas`: kartu hook (1x di awal, cukup atur globalAlpha).
 *    - `subCanvas`: hanya digambar ulang saat cue aktif atau kata aktif berubah.
 * 3. Tanpa `ctx.filter` berat per frame pada mode render cepat (menggantikan filter
 *    CSS dengan overlay warna tipis ter-cache).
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

function makeCanvas(w, h, alpha = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { alpha });
  return { canvas: c, ctx };
}

/**
 * Ekstrak tint ringan dari string filter template agar tidak memakai ctx.filter lambat.
 */
function getTemplateTint(template) {
  const f = template?.filterCss || '';
  if (/sepia\(0\.2/.test(f)) return 'rgba(182, 128, 68, 0.12)';
  if (/sepia\(0\.0/.test(f)) return 'rgba(200, 155, 90, 0.05)';
  if (/saturate\(1\.1/.test(f)) return 'rgba(232, 93, 63, 0.04)';
  return null;
}

/**
 * Membuat cache layer statis + buffer blur mini sekali saja per sesi render.
 * Sangat menghemat CPU/GPU & baterai di POCO X6 (RAM 6 GB).
 */
export function createFrameLayerCache({
  width,
  height,
  template,
  title,
  category,
  hookText,
  referenceAccent = null,
}) {
  const scale = width / 720;
  const accent = referenceAccent || template?.accent || '#E85D3F';

  // 1. Latar gradien statis (opaque)
  const bg = makeCanvas(width, height, false);
  const bgColors = template?.bgGradient || ['#141518', '#0c0d10'];
  const bgGrad = bg.ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, bgColors[0]);
  bgGrad.addColorStop(1, bgColors[1]);
  bg.ctx.fillStyle = bgGrad;
  bg.ctx.fillRect(0, 0, width, height);

  // 2. Buffer blur mini (48x85) — 250x lebih cepat daripada CSS blur(22px)
  const blurBuf = makeCanvas(48, 85, false);
  blurBuf.ctx.imageSmoothingEnabled = true;

  // 3. Static HUD overlay (vignette + optional tint + badge + judul + watermark)
  const hud = makeCanvas(width, height, true);
  const hctx = hud.ctx;

  const tint = getTemplateTint(template);
  if (tint) {
    hctx.fillStyle = tint;
    hctx.fillRect(0, 0, width, height);
  }

  const topFade = hctx.createLinearGradient(0, 0, 0, height * 0.24);
  topFade.addColorStop(0, 'rgba(8, 9, 12, 0.78)');
  topFade.addColorStop(1, 'rgba(8, 9, 12, 0)');
  hctx.fillStyle = topFade;
  hctx.fillRect(0, 0, width, height * 0.24);

  const botFade = hctx.createLinearGradient(0, height * 0.62, 0, height);
  botFade.addColorStop(0, 'rgba(8, 9, 12, 0)');
  botFade.addColorStop(1, 'rgba(8, 9, 12, 0.88)');
  hctx.fillStyle = botFade;
  hctx.fillRect(0, height * 0.62, width, height * 0.38);

  const topY = 64 * scale;
  hctx.textAlign = 'left';
  hctx.font = `700 ${Math.round(18 * scale)}px "JetBrains Mono", monospace`;
  const badgeLabel = (template?.introBadge || category || 'EDUKASI').toUpperCase();
  const badgeW = hctx.measureText(badgeLabel).width + 26 * scale;
  const badgeH = 34 * scale;

  hctx.fillStyle = accent;
  roundRect(hctx, 40 * scale, topY, badgeW, badgeH, 6 * scale);
  hctx.fill();

  hctx.fillStyle = '#0f1013';
  hctx.textBaseline = 'middle';
  hctx.fillText(badgeLabel, 53 * scale, topY + badgeH / 2 + 1 * scale);

  if (title) {
    hctx.fillStyle = template?.textColor || '#F4F2ED';
    hctx.font = `700 ${Math.round(28 * scale)}px "Space Grotesk", sans-serif`;
    hctx.textBaseline = 'top';
    const titleLines = wrapText(hctx, title, width - 80 * scale).slice(0, 2);
    titleLines.forEach((line, i) => {
      hctx.fillText(line, 40 * scale, topY + badgeH + 14 * scale + i * 34 * scale);
    });
  }

  hctx.fillStyle = 'rgba(244,242,237,0.42)';
  hctx.font = `500 ${Math.round(14 * scale)}px "JetBrains Mono", monospace`;
  hctx.textAlign = 'right';
  hctx.textBaseline = 'bottom';
  hctx.fillText('CLIPFORGE AI', width - 40 * scale, height - 52 * scale);

  // 4. Pre-render kartu Hook (dipakai hanya di 0–4.5 dtk)
  let hookLayer = null;
  if (hookText) {
    hookLayer = makeCanvas(width, Math.ceil(height * 0.28), true);
    const kctx = hookLayer.ctx;
    let hookFont = 29 * scale;
    kctx.font = `700 ${Math.round(hookFont)}px "Space Grotesk", sans-serif`;
    let lines = wrapText(kctx, hookText, width - 128 * scale);
    if (lines.length > 3) {
      hookFont = 24 * scale;
      kctx.font = `700 ${Math.round(hookFont)}px "Space Grotesk", sans-serif`;
      lines = wrapText(kctx, hookText, width - 128 * scale).slice(0, 4);
    }
    const lineH = hookFont * 1.32;
    const boxH = lines.length * lineH + 36 * scale;
    const boxW = width - 80 * scale;
    const boxX = 40 * scale;
    const boxY = Math.max(4, (hookLayer.canvas.height - boxH) / 2);

    kctx.fillStyle = 'rgba(12, 13, 17, 0.90)';
    roundRect(kctx, boxX, boxY, boxW, boxH, 14 * scale);
    kctx.fill();
    kctx.fillStyle = accent;
    roundRect(kctx, boxX, boxY, 8 * scale, boxH, 4 * scale);
    kctx.fill();

    kctx.fillStyle = '#FFFFFF';
    kctx.textAlign = 'left';
    kctx.textBaseline = 'top';
    lines.forEach((line, i) => {
      kctx.fillText(line, boxX + 26 * scale, boxY + 18 * scale + i * lineH);
    });
  }

  // 5. Subtitle layer cache (diperbarui hanya saat cue atau activeWordIdx berubah)
  const subBuf = makeCanvas(width, Math.ceil(height * 0.24), true);
  let lastSubKey = '';

  const updateSubtitleCache = (cue, activeWordIdx, isHookVisible) => {
    const key = cue ? `${cue.id}|${cue.text}|${activeWordIdx}|${isHookVisible ? 1 : 0}` : 'NONE';
    if (key === lastSubKey) return { hasSub: Boolean(cue && cue.text) };
    lastSubKey = key;

    const sctx = subBuf.ctx;
    sctx.clearRect(0, 0, subBuf.canvas.width, subBuf.canvas.height);
    if (!cue || !cue.text) return { hasSub: false };

    const fontSize = Math.round(31 * scale);
    sctx.font = `700 ${fontSize}px "Inter", sans-serif`;
    const maxSubW = width - 112 * scale;
    const lines = wrapText(sctx, cue.text, maxSubW).slice(0, 3);
    const lineH = fontSize * 1.32;
    const totalH = lines.length * lineH + 26 * scale;

    let maxLineW = 0;
    for (const l of lines) maxLineW = Math.max(maxLineW, sctx.measureText(l).width);
    const boxW = Math.min(width - 68 * scale, maxLineW + 44 * scale);
    const boxX = (width - boxW) / 2;
    const boxY = Math.max(4, subBuf.canvas.height - totalH - 8 * scale);

    sctx.fillStyle = template?.subtitleBg || 'rgba(12, 13, 17, 0.82)';
    roundRect(sctx, boxX, boxY, boxW, totalH, 12 * scale);
    sctx.fill();

    sctx.textBaseline = 'top';
    let globalWordCursor = 0;
    lines.forEach((line, lineIdx) => {
      const lw = sctx.measureText(line).width;
      let cursorX = (width - lw) / 2;
      const ly = boxY + 13 * scale + lineIdx * lineH;
      const lineWords = line.split(' ');
      lineWords.forEach((w, wi) => {
        const isCurrent = globalWordCursor === activeWordIdx;
        sctx.fillStyle = isCurrent
          ? template?.subtitleActive || accent
          : template?.textColor || '#FFFFFF';
        sctx.textAlign = 'left';
        sctx.fillText(w, cursorX, ly);
        cursorX += sctx.measureText(w + (wi < lineWords.length - 1 ? ' ' : '')).width;
        globalWordCursor++;
      });
    });

    return { hasSub: true };
  };

  return {
    width,
    height,
    scale,
    accent,
    bgCanvas: bg.canvas,
    hudCanvas: hud.canvas,
    blurBuf,
    hookCanvas: hookLayer?.canvas || null,
    subCanvas: subBuf.canvas,
    updateSubtitleCache,
    dispose() {
      bg.canvas.width = 0;
      bg.canvas.height = 0;
      blurBuf.canvas.width = 0;
      blurBuf.canvas.height = 0;
      hud.canvas.width = 0;
      hud.canvas.height = 0;
      if (hookLayer) {
        hookLayer.canvas.width = 0;
        hookLayer.canvas.height = 0;
      }
      subBuf.canvas.width = 0;
      subBuf.canvas.height = 0;
    },
  };
}

/**
 * Menggambar satu frame super cepat menggunakan cache layer.
 * Dipakai untuk ekspor MP4 30 FPS di POCO X6 RAM 6 GB.
 */
export function renderShortFrameFast({
  ctx,
  cache,
  videoEl,
  template,
  outputTime,
  totalDuration,
  segment,
  activeCue,
  hookText,
}) {
  const { width, height, scale, accent } = cache;

  // 1. Latar gradien statis (1 blit)
  ctx.drawImage(cache.bgCanvas, 0, 0);

  // 2. Video sumber tanpa CSS blur / CSS filter berat
  const vw = videoEl?.videoWidth || 0;
  const vh = videoEl?.videoHeight || 0;
  if (vw > 0 && vh > 0 && videoEl.readyState >= 2) {
    const srcRatio = vw / vh;
    const dstRatio = width / height;
    const segDur = segment?.duration || 1;
    const progressInSeg = Math.max(0, Math.min(1, (outputTime % segDur) / segDur));
    const zoom = 1 + ((template?.motionZoom || 1.03) - 1) * progressInSeg;

    if (template?.cropMode === 'cover-smart' || srcRatio <= 0.9) {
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
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      ctx.fillRect(dx - 6 * scale, dy - 6 * scale, dw + 12 * scale, dh + 12 * scale);
      ctx.drawImage(videoEl, dx, dy, dw, dh);
    } else {
      // Downscaled bokeh blur trick (250x lebih cepat dari CSS blur(22px)!)
      const bctx = cache.blurBuf.ctx;
      const bw = cache.blurBuf.canvas.width;
      const bh = cache.blurBuf.canvas.height;
      const miniW = bh * srcRatio;
      bctx.drawImage(videoEl, (bw - miniW) / 2, 0, miniW, bh);

      ctx.save();
      ctx.globalAlpha = 0.36;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(cache.blurBuf.canvas, 0, 0, width, height);
      ctx.restore();

      const fitW = width * (zoom > 1.01 ? Math.min(1.03, zoom) : 1);
      const fitH = fitW / srcRatio;
      const dy = height * 0.44 - fitH / 2;
      ctx.drawImage(videoEl, (width - fitW) / 2, dy, fitW, fitH);
    }
  }

  // 3. HUD statis (vignette + badge + judul + watermark = 1 blit!)
  ctx.drawImage(cache.hudCanvas, 0, 0);

  // 4. Kartu Hook ter-cache (0–4.5 dtk)
  const showHook = Boolean(outputTime < 4.5 && hookText && cache.hookCanvas);
  if (showHook) {
    const fadeIn = Math.min(1, outputTime / 0.35);
    const fadeOut = outputTime > 3.9 ? Math.max(0, (4.5 - outputTime) / 0.6) : 1;
    const alpha = Math.min(fadeIn, fadeOut);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(cache.hookCanvas, 0, Math.round(height * 0.65 - cache.hookCanvas.height / 2));
    ctx.restore();
  }

  // 5. Subtitle ter-cache (hanya render ulang saat kata/cue berubah!)
  if (activeCue && activeCue.text) {
    const cueDur = Math.max(0.4, activeCue.end - activeCue.start);
    const cueProg = Math.max(0, Math.min(1, (outputTime - activeCue.start) / cueDur));
    const wordCount = activeCue.text.split(/\s+/).filter(Boolean).length;
    const activeWordIdx = Math.min(Math.max(0, wordCount - 1), Math.floor(cueProg * wordCount));
    const { hasSub } = cache.updateSubtitleCache(activeCue, activeWordIdx, showHook);
    if (hasSub) {
      const subBottomY = showHook
        ? height - 96 * scale
        : template?.captionPosition === 'mid-lower'
          ? height * 0.85
          : height * 0.89;
      ctx.drawImage(cache.subCanvas, 0, Math.round(subBottomY - cache.subCanvas.height));
    }
  }

  // 6. Progress bar (1 fillRect)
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
}

/**
 * Wrapper WYSIWYG untuk Live Preview (juga ikut cepat dengan downscaled blur!).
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
  const scale = width / 720;
  const accent = referenceAccent || template?.accent || '#E85D3F';

  // Reuse mini blur buffer di fungsi statis
  if (!renderShortFrame._blur) {
    renderShortFrame._blur = makeCanvas(48, 85, false);
  }

  const bg = template?.bgGradient || ['#141518', '#0c0d10'];
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, bg[0]);
  grad.addColorStop(1, bg[1]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const vw = videoEl?.videoWidth || 0;
  const vh = videoEl?.videoHeight || 0;

  if (vw > 0 && vh > 0 && videoEl.readyState >= 2) {
    const srcRatio = vw / vh;
    const dstRatio = width / height;
    const progressInSeg = segment && segment.duration > 0
      ? Math.max(0, Math.min(1, (outputTime % segment.duration) / segment.duration))
      : 0;
    const zoom = 1 + ((template?.motionZoom || 1.03) - 1) * progressInSeg;

    if (template?.cropMode === 'cover-smart' || srcRatio <= 0.9) {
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

      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      roundRect(ctx, dx - 6 * scale, dy - 6 * scale, dw + 12 * scale, dh + 12 * scale, 10 * scale);
      ctx.fill();
      ctx.strokeStyle = 'rgba(244,242,237,0.18)';
      ctx.lineWidth = 2 * scale;
      ctx.stroke();
      ctx.drawImage(videoEl, dx, dy, dw, dh);
    } else {
      const b = renderShortFrame._blur;
      const miniW = b.canvas.height * srcRatio;
      b.ctx.drawImage(videoEl, (b.canvas.width - miniW) / 2, 0, miniW, b.canvas.height);
      ctx.save();
      ctx.globalAlpha = 0.36;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(b.canvas, 0, 0, width, height);
      ctx.restore();

      const fitW = width * (zoom > 1.01 ? Math.min(1.03, zoom) : 1);
      const fitH = fitW / srcRatio;
      const dy = height * 0.44 - fitH / 2;
      ctx.drawImage(videoEl, (width - fitW) / 2, dy, fitW, fitH);
    }

    const tint = getTemplateTint(template);
    if (tint) {
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, width, height);
    }
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.font = `${Math.round(24 * scale)}px "Space Grotesk", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('Memuat frame video...', width / 2, height / 2);
  }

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
    const safeBoxY = outputTime < 4.5 && hookText
      ? Math.min(height - totalH - 108 * scale, height * 0.80)
      : Math.min(height - totalH - 108 * scale, boxY);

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

  ctx.fillStyle = 'rgba(244,242,237,0.42)';
  ctx.font = `500 ${Math.round(14 * scale)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText('CLIPFORGE AI', width - 40 * scale, height - 52 * scale);

  if (showSafeGuides) {
    ctx.save();
    ctx.strokeStyle = 'rgba(232, 93, 63, 0.35)';
    ctx.setLineDash([6 * scale, 6 * scale]);
    ctx.lineWidth = 1.5 * scale;
    ctx.strokeRect(24 * scale, 56 * scale, width - 110 * scale, height - 156 * scale);
    ctx.restore();
  }
}

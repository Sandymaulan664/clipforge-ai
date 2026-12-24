/**
 * Renderer Kanvas 9:16 Tunggal (WYSIWYG) — Dioptimalkan untuk Android RAM 6 GB.
 * Mendukung Smart Reframe 9:16 (cropX/cropY/zoom/mode), Smart Subtitle
 * (font, ukuran, posisi, gaya, sorot kata penting), dan transisi Cut/Fade.
 * Tetap menggunakan downscaled bokeh blur 48x85 + offscreen layer cache!
 */

import { isImportantSubtitleWord } from './smartReframe';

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

function getTemplateTint(template) {
  const f = template?.filterCss || '';
  if (/sepia\(0\.2/.test(f)) return 'rgba(182, 128, 68, 0.12)';
  if (/sepia\(0\.0/.test(f)) return 'rgba(200, 155, 90, 0.05)';
  if (/saturate\(1\.1/.test(f)) return 'rgba(232, 93, 63, 0.04)';
  return null;
}

function resolveFontFamily(key) {
  if (key === 'display') return '"Space Grotesk", sans-serif';
  if (key === 'mono') return '"JetBrains Mono", monospace';
  return '"Inter", sans-serif';
}

function resolveFontSize(sizeKey, scale) {
  const base = sizeKey === 'sm' ? 25 : sizeKey === 'lg' ? 37 : 31;
  return Math.round(base * scale);
}

function drawSubtitleBox({ ctx, width, subCanvasH, cue, activeWordIdx, template, accent, scale, subtitleSettings }) {
  const fontFam = resolveFontFamily(subtitleSettings?.fontFamily);
  const fontSize = resolveFontSize(subtitleSettings?.fontSize, scale);
  const styleMode = subtitleSettings?.style || 'box';
  const emphasize = subtitleSettings?.emphasizeKeywords !== false;

  ctx.font = `700 ${fontSize}px ${fontFam}`;
  const maxSubW = width - 104 * scale;
  const lines = wrapText(ctx, cue.text, maxSubW).slice(0, 3);
  const lineH = fontSize * 1.32;
  const totalH = lines.length * lineH + 26 * scale;

  let maxLineW = 0;
  for (const l of lines) maxLineW = Math.max(maxLineW, ctx.measureText(l).width);
  const boxW = Math.min(width - 64 * scale, maxLineW + 44 * scale);
  const boxX = (width - boxW) / 2;
  const boxY = Math.max(4, subCanvasH - totalH - 8 * scale);

  if (styleMode === 'box') {
    ctx.fillStyle = template?.subtitleBg || 'rgba(12, 13, 17, 0.84)';
    roundRect(ctx, boxX, boxY, boxW, totalH, 12 * scale);
    ctx.fill();
  } else if (styleMode === 'accent') {
    ctx.fillStyle = 'rgba(12, 13, 17, 0.88)';
    roundRect(ctx, boxX, boxY, boxW, totalH, 12 * scale);
    ctx.fill();
    ctx.fillStyle = accent;
    roundRect(ctx, boxX, boxY + totalH - 5 * scale, boxW, 5 * scale, 2 * scale);
    ctx.fill();
  }

  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  let globalWordCursor = 0;

  lines.forEach((line, lineIdx) => {
    const lw = ctx.measureText(line).width;
    let cursorX = (width - lw) / 2;
    const ly = boxY + 13 * scale + lineIdx * lineH;
    const lineWords = line.split(' ');
    lineWords.forEach((w, wi) => {
      const isCurrent = globalWordCursor === activeWordIdx;
      const isKeyword = emphasize && isImportantSubtitleWord(w);

      if (styleMode === 'outline') {
        ctx.lineWidth = Math.max(2, 5 * scale);
        ctx.strokeStyle = 'rgba(8, 9, 12, 0.94)';
        ctx.lineJoin = 'round';
        ctx.strokeText(w, cursorX, ly);
      }

      if (isCurrent) {
        ctx.fillStyle = template?.subtitleActive || accent;
      } else if (isKeyword) {
        ctx.fillStyle = '#FFE08A';
      } else {
        ctx.fillStyle = template?.textColor || '#FFFFFF';
      }
      ctx.fillText(w, cursorX, ly);
      cursorX += ctx.measureText(w + (wi < lineWords.length - 1 ? ' ' : '')).width;
      globalWordCursor++;
    });
  });
}

function resolveCropMode(template, reframeSettings, srcRatio) {
  const manualMode = reframeSettings?.mode || 'template';
  if (manualMode === 'cover') return 'cover-smart';
  if (manualMode === 'fit-blur') return 'contain-blur';
  if (srcRatio <= 0.9) return 'cover-smart';
  return template?.cropMode || 'contain-blur';
}

function drawVideoLayer({ ctx, width, height, scale, videoEl, template, segment, outputTime, reframeSettings, blurBuf }) {
  const vw = videoEl?.videoWidth || 0;
  const vh = videoEl?.videoHeight || 0;
  if (vw <= 0 || vh <= 0 || videoEl.readyState < 2) return false;

  const srcRatio = vw / vh;
  const dstRatio = width / height;
  const segDur = segment?.duration || 1;
  const progressInSeg = Math.max(0, Math.min(1, (outputTime % segDur) / segDur));
  const autoZoom = 1 + ((template?.motionZoom || 1.03) - 1) * progressInSeg;
  const userZoom = Math.max(1.0, Math.min(1.6, reframeSettings?.zoom ?? 1.0));
  const zoom = autoZoom * userZoom;

  const cropMode = resolveCropMode(template, reframeSettings, srcRatio);
  const focusX = reframeSettings?.manualActive ? (reframeSettings.cropX ?? 0.5) : (segment?.focusX ?? 0.5);
  const focusY = reframeSettings?.manualActive ? (reframeSettings.cropY ?? 0.5) : 0.5;

  if (cropMode === 'cover-smart') {
    let drawW = width;
    let drawH = height;
    if (srcRatio > dstRatio) {
      drawH = height * zoom;
      drawW = drawH * srcRatio;
    } else {
      drawW = width * zoom;
      drawH = drawW / srcRatio;
    }
    const maxShiftX = Math.max(0, drawW - width);
    const maxShiftY = Math.max(0, drawH - height);
    const dx = -maxShiftX * Math.max(0, Math.min(1, focusX));
    const dy = -maxShiftY * Math.max(0, Math.min(1, focusY));
    ctx.drawImage(videoEl, dx, dy, drawW, drawH);
  } else if (cropMode === 'contain-matte') {
    const pad = 28 * scale;
    const maxW = width - pad * 2;
    const maxH = height * 0.56;
    let dw = maxW * Math.min(1.2, userZoom);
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
    // Downscaled bokeh blur (48x85) — 250x lebih cepat dari CSS blur(22px)!
    const bw = blurBuf.canvas.width;
    const bh = blurBuf.canvas.height;
    const miniW = bh * srcRatio;
    blurBuf.ctx.drawImage(videoEl, (bw - miniW) / 2, 0, miniW, bh);

    ctx.save();
    ctx.globalAlpha = 0.36;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(blurBuf.canvas, 0, 0, width, height);
    ctx.restore();

    const fitW = width * Math.min(1.35, userZoom);
    const fitH = fitW / srcRatio;
    const shiftX = (0.5 - focusX) * width * 0.35;
    const shiftY = (0.5 - focusY) * height * 0.16;
    const dy = height * 0.44 - fitH / 2 + shiftY;
    ctx.drawImage(videoEl, (width - fitW) / 2 + shiftX, dy, fitW, fitH);
  }

  return true;
}

function getSubtitleBottomY(height, scale, template, subtitleSettings, showHook) {
  const pos = subtitleSettings?.position || 'bottom';
  if (pos === 'top') return height * 0.30;
  if (pos === 'center') return showHook ? height * 0.48 : height * 0.56;
  return showHook
    ? height - 96 * scale
    : template?.captionPosition === 'mid-lower'
      ? height * 0.85
      : height * 0.89;
}

/**
 * Cache layer offscreen untuk render cepat 30 FPS di POCO X6 RAM 6 GB.
 */
export function createFrameLayerCache({
  width,
  height,
  template,
  title,
  category,
  hookText,
  referenceAccent = null,
  subtitleSettings = null,
}) {
  const scale = width / 720;
  const accent = referenceAccent || template?.accent || '#E85D3F';

  const bg = makeCanvas(width, height, false);
  const bgColors = template?.bgGradient || ['#141518', '#0c0d10'];
  const bgGrad = bg.ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, bgColors[0]);
  bgGrad.addColorStop(1, bgColors[1]);
  bg.ctx.fillStyle = bgGrad;
  bg.ctx.fillRect(0, 0, width, height);

  const blurBuf = makeCanvas(48, 85, false);
  blurBuf.ctx.imageSmoothingEnabled = true;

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

  const subBuf = makeCanvas(width, Math.ceil(height * 0.26), true);
  let lastSubKey = '';

  const updateSubtitleCache = (cue, activeWordIdx) => {
    const key = cue
      ? `${cue.id}|${cue.text}|${activeWordIdx}|${subtitleSettings?.style}|${subtitleSettings?.fontSize}|${subtitleSettings?.fontFamily}|${subtitleSettings?.emphasizeKeywords}`
      : 'NONE';
    if (key === lastSubKey) return { hasSub: Boolean(cue && cue.text) };
    lastSubKey = key;

    const sctx = subBuf.ctx;
    sctx.clearRect(0, 0, subBuf.canvas.width, subBuf.canvas.height);
    if (!cue || !cue.text) return { hasSub: false };

    drawSubtitleBox({
      ctx: sctx,
      width,
      subCanvasH: subBuf.canvas.height,
      cue,
      activeWordIdx,
      template,
      accent,
      scale,
      subtitleSettings,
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
    subtitleSettings,
    updateSubtitleCache,
    dispose() {
      bg.canvas.width = 0; bg.canvas.height = 0;
      blurBuf.canvas.width = 0; blurBuf.canvas.height = 0;
      hud.canvas.width = 0; hud.canvas.height = 0;
      if (hookLayer) { hookLayer.canvas.width = 0; hookLayer.canvas.height = 0; }
      subBuf.canvas.width = 0; subBuf.canvas.height = 0;
    },
  };
}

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
  reframeSettings = null,
  transition = 'cut',
  localSegTime = null,
}) {
  const { width, height, scale, accent } = cache;

  ctx.drawImage(cache.bgCanvas, 0, 0);

  drawVideoLayer({
    ctx,
    width,
    height,
    scale,
    videoEl,
    template,
    segment,
    outputTime,
    reframeSettings,
    blurBuf: cache.blurBuf,
  });

  // Transisi fade halus antar segmen bila diaktifkan
  if (transition === 'fade' && segment && localSegTime !== null) {
    const fadeDur = 0.25;
    let fadeAlpha = 0;
    if (localSegTime < fadeDur) fadeAlpha = Math.max(fadeAlpha, 1 - localSegTime / fadeDur);
    if (segment.duration - localSegTime < fadeDur) {
      fadeAlpha = Math.max(fadeAlpha, 1 - (segment.duration - localSegTime) / fadeDur);
    }
    if (fadeAlpha > 0.01) {
      ctx.fillStyle = `rgba(10, 11, 14, ${(fadeAlpha * 0.72).toFixed(2)})`;
      ctx.fillRect(0, 0, width, height);
    }
  }

  ctx.drawImage(cache.hudCanvas, 0, 0);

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

  if (activeCue && activeCue.text) {
    const cueDur = Math.max(0.4, activeCue.end - activeCue.start);
    const cueProg = Math.max(0, Math.min(1, (outputTime - activeCue.start) / cueDur));
    const wordCount = activeCue.text.split(/\s+/).filter(Boolean).length;
    const activeWordIdx = Math.min(Math.max(0, wordCount - 1), Math.floor(cueProg * wordCount));
    const { hasSub } = cache.updateSubtitleCache(activeCue, activeWordIdx);
    if (hasSub) {
      const subBottomY = getSubtitleBottomY(height, scale, template, cache.subtitleSettings, showHook);
      ctx.drawImage(cache.subCanvas, 0, Math.round(subBottomY - cache.subCanvas.height));
    }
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
}

/**
 * Wrapper WYSIWYG untuk Live Preview (menggunakan fungsi yang identik dengan ekspor!).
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
  reframeSettings = null,
  subtitleSettings = null,
  transition = 'cut',
  localSegTime = null,
}) {
  const scale = width / 720;
  const accent = referenceAccent || template?.accent || '#E85D3F';

  if (!renderShortFrame._blur) {
    renderShortFrame._blur = makeCanvas(48, 85, false);
  }
  if (!renderShortFrame._sub) {
    renderShortFrame._sub = makeCanvas(width, Math.ceil(height * 0.26), true);
  } else if (renderShortFrame._sub.canvas.width !== width) {
    renderShortFrame._sub.canvas.width = width;
    renderShortFrame._sub.canvas.height = Math.ceil(height * 0.26);
  }

  const bg = template?.bgGradient || ['#141518', '#0c0d10'];
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, bg[0]);
  grad.addColorStop(1, bg[1]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const drewVideo = drawVideoLayer({
    ctx,
    width,
    height,
    scale,
    videoEl,
    template,
    segment,
    outputTime,
    reframeSettings,
    blurBuf: renderShortFrame._blur,
  });

  if (drewVideo) {
    const tint = getTemplateTint(template);
    if (tint) {
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, width, height);
    }
    if (transition === 'fade' && segment && localSegTime !== null) {
      const fadeDur = 0.25;
      let fadeAlpha = 0;
      if (localSegTime < fadeDur) fadeAlpha = Math.max(fadeAlpha, 1 - localSegTime / fadeDur);
      if (segment.duration - localSegTime < fadeDur) {
        fadeAlpha = Math.max(fadeAlpha, 1 - (segment.duration - localSegTime) / fadeDur);
      }
      if (fadeAlpha > 0.01) {
        ctx.fillStyle = `rgba(10, 11, 14, ${(fadeAlpha * 0.72).toFixed(2)})`;
        ctx.fillRect(0, 0, width, height);
      }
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

  const showHook = Boolean(outputTime < 4.5 && hookText);
  if (showHook) {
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
    const wordCount = activeCue.text.split(/\s+/).filter(Boolean).length;
    const activeWordIdx = Math.min(Math.max(0, wordCount - 1), Math.floor(cueProg * wordCount));

    const sb = renderShortFrame._sub;
    sb.ctx.clearRect(0, 0, sb.canvas.width, sb.canvas.height);
    drawSubtitleBox({
      ctx: sb.ctx,
      width,
      subCanvasH: sb.canvas.height,
      cue: activeCue,
      activeWordIdx,
      template,
      accent,
      scale,
      subtitleSettings,
    });
    const subBottomY = getSubtitleBottomY(height, scale, template, subtitleSettings, showHook);
    ctx.drawImage(sb.canvas, 0, Math.round(subBottomY - sb.canvas.height));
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

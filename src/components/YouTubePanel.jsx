import { useEffect, useRef, useState } from 'react';
import {
  PlayCircle,
  Loader2,
  AlertTriangle,
  Play,
  Sparkles,
  Upload,
  Clock,
  CheckCircle2,
  Info,
  Trash2,
} from 'lucide-react';
import {
  analyzeYouTubeContent,
  describeYouTubeError,
  fetchYouTubeOEmbed,
  loadYouTubeIframeApi,
  parseYouTubeId,
} from '../engine/youtubeHelper';
import { formatTime } from '../engine/deviceCheck';

export default function YouTubePanel({
  transcriptRaw,
  targetDuration,
  ytContext,
  onChangeYtContext,
  onRequestLocalFile,
}) {
  const [urlInput, setUrlInput] = useState(ytContext?.rawUrl || '');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [embedError, setEmbedError] = useState(null);
  const [playerReady, setPlayerReady] = useState(false);
  const [descriptionInput, setDescriptionInput] = useState(ytContext?.description || '');
  const [startSec, setStartSec] = useState(ytContext?.startSec ?? 0);
  const [endSec, setEndSec] = useState(ytContext?.endSec ?? targetDuration);
  const [ytAnalysis, setYtAnalysis] = useState(ytContext?.analysis || null);
  const [playingRange, setPlayingRange] = useState(false);

  const playerHostRef = useRef(null);
  const playerRef = useRef(null);
  const rangeStopTimerRef = useRef(null);

  const videoId = ytContext?.videoId || null;
  const durationSec = ytContext?.durationSec || 0;

  // Bersihkan timer & player saat unmount atau videoId berubah
  useEffect(() => {
    return () => {
      if (rangeStopTimerRef.current) clearInterval(rangeStopTimerRef.current);
      if (playerRef.current && typeof playerRef.current.destroy === 'function') {
        try { playerRef.current.destroy(); } catch { /* ignore */ }
        playerRef.current = null;
      }
    };
  }, []);

  // Inisialisasi YouTube IFrame Player API resmi ketika videoId aktif
  useEffect(() => {
    if (!videoId || !playerHostRef.current) return;
    let cancelled = false;
    setPlayerReady(false);
    setEmbedError(null);

    if (playerRef.current && typeof playerRef.current.destroy === 'function') {
      try { playerRef.current.destroy(); } catch { /* ignore */ }
      playerRef.current = null;
    }

    // Pastikan elemen target segar
    playerHostRef.current.innerHTML = '';
    const mountDiv = document.createElement('div');
    playerHostRef.current.appendChild(mountDiv);

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled) return;
        const player = new YT.Player(mountDiv, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              setPlayerReady(true);
              let dur = 0;
              try { dur = Math.floor(ev.target.getDuration() || 0); } catch { dur = 0; }
              if (dur > 0) {
                const defaultEnd = Math.min(dur, Math.max(60, targetDuration));
                setEndSec((prev) => (prev > 0 && prev <= dur ? prev : defaultEnd));
                onChangeYtContext((prev) => (prev ? { ...prev, durationSec: dur, endSec: defaultEnd } : prev));
              }
            },
            onError: (ev) => {
              if (cancelled) return;
              setEmbedError(describeYouTubeError(ev.data));
              setPlayerReady(false);
            },
          },
        });
        playerRef.current = player;
      })
      .catch((err) => {
        if (cancelled) return;
        setEmbedError(err?.message || 'Pemutar YouTube tidak dapat dimuat.');
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  const handleLoadVideo = async () => {
    setErrorMsg(null);
    setEmbedError(null);
    setYtAnalysis(null);

    const parsedId = parseYouTubeId(urlInput);
    if (!parsedId) {
      setErrorMsg('URL YouTube tidak valid. Contoh yang didukung: https://www.youtube.com/watch?v=... atau https://youtu.be/...');
      return;
    }

    setLoading(true);
    try {
      const oembed = await fetchYouTubeOEmbed(parsedId);
      const nextCtx = {
        videoId: parsedId,
        rawUrl: urlInput.trim(),
        title: oembed.title || '',
        author: oembed.author || '',
        thumbnailUrl: oembed.thumbnailUrl,
        oembedError: oembed.ok ? null : oembed.error,
        description: '',
        durationSec: 0,
        startSec: 0,
        endSec: targetDuration,
        analysis: null,
      };
      setDescriptionInput('');
      setStartSec(0);
      setEndSec(targetDuration);
      onChangeYtContext(nextCtx);
    } finally {
      setLoading(false);
    }
  };

  const handleClear = () => {
    if (rangeStopTimerRef.current) clearInterval(rangeStopTimerRef.current);
    if (playerRef.current && typeof playerRef.current.destroy === 'function') {
      try { playerRef.current.destroy(); } catch { /* ignore */ }
      playerRef.current = null;
    }
    setUrlInput('');
    setDescriptionInput('');
    setErrorMsg(null);
    setEmbedError(null);
    setPlayerReady(false);
    setYtAnalysis(null);
    setPlayingRange(false);
    onChangeYtContext(null);
  };

  const grabCurrentTime = (which) => {
    const p = playerRef.current;
    if (!p || typeof p.getCurrentTime !== 'function') return;
    const t = Math.max(0, Math.floor(p.getCurrentTime() || 0));
    if (which === 'start') {
      setStartSec(t);
      if (t >= endSec) setEndSec(durationSec > 0 ? Math.min(durationSec, t + 60) : t + 60);
    } else {
      const clampedEnd = durationSec > 0 ? Math.min(durationSec, t) : t;
      setEndSec(Math.max(startSec + 1, clampedEnd));
    }
  };

  const handlePlayRange = () => {
    const p = playerRef.current;
    if (!p || typeof p.seekTo !== 'function') return;
    if (playingRange) {
      if (rangeStopTimerRef.current) clearInterval(rangeStopTimerRef.current);
      try { p.pauseVideo(); } catch { /* ignore */ }
      setPlayingRange(false);
      return;
    }
    try {
      p.seekTo(startSec, true);
      p.playVideo();
      setPlayingRange(true);
      if (rangeStopTimerRef.current) clearInterval(rangeStopTimerRef.current);
      rangeStopTimerRef.current = setInterval(() => {
        try {
          const cur = p.getCurrentTime();
          if (cur >= endSec) {
            p.pauseVideo();
            clearInterval(rangeStopTimerRef.current);
            setPlayingRange(false);
          }
        } catch {
          clearInterval(rangeStopTimerRef.current);
          setPlayingRange(false);
        }
      }, 400);
    } catch {
      setPlayingRange(false);
    }
  };

  const handleAnalyze = () => {
    if (!videoId) return;
    let curDur = durationSec;
    if (curDur <= 0 && playerRef.current?.getDuration) {
      try { curDur = Math.floor(playerRef.current.getDuration() || 0); } catch { curDur = 0; }
    }
    const result = analyzeYouTubeContent({
      videoId,
      title: ytContext?.title || '',
      author: ytContext?.author || '',
      description: descriptionInput,
      durationSec: curDur,
      startSec,
      endSec,
      transcriptRaw,
      targetDuration,
    });
    setYtAnalysis(result);
    onChangeYtContext((prev) => (prev ? {
      ...prev,
      durationSec: curDur,
      description: descriptionInput,
      startSec,
      endSec,
      analysis: result,
    } : prev));
  };

  const applyMoment = (m) => {
    setStartSec(m.start);
    setEndSec(m.end);
    if (playerRef.current?.seekTo) {
      try {
        playerRef.current.seekTo(m.start, true);
      } catch { /* ignore */ }
    }
  };

  const selectedRangeLen = Math.max(0, (Number(endSec) || 0) - (Number(startSec) || 0));

  return (
    <section className="panel" aria-labelledby="panel-yt-title">
      <div className="panel-header">
        <h2 id="panel-yt-title" className="panel-title">
          <PlayCircle size={17} color="var(--accent)" /> YouTube Link
        </h2>
        {videoId ? (
          <button id="btn-clear-youtube" type="button" className="btn btn-ghost btn-sm" onClick={handleClear}>
            <Trash2 size={14} /> Hapus
          </button>
        ) : (
          <span className="panel-kicker">Embed Resmi</span>
        )}
      </div>

      <p className="xs sec">
        Tempel tautan YouTube untuk meninjau video lewat <strong>YouTube Embedded Player resmi</strong>, memilih timestamp, dan menganalisis konsep Shorts. Aplikasi <strong>tidak mengunduh</strong> atau mengekstrak video YouTube.
      </p>

      <div style={{ display: 'flex', gap: 8 }}>
        <input
          id="input-youtube-url"
          className="input"
          type="url"
          placeholder="https://www.youtube.com/watch?v=..."
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleLoadVideo(); }}
          style={{ flex: 1, minWidth: 0 }}
        />
        <button
          id="btn-load-youtube"
          type="button"
          className="btn btn-primary btn-sm"
          style={{ whiteSpace: 'nowrap', flexShrink: 0, minHeight: 40 }}
          disabled={loading || !urlInput.trim()}
          onClick={handleLoadVideo}
        >
          {loading ? <Loader2 size={15} className="spin" /> : 'Muat Video'}
        </button>
      </div>

      {errorMsg && (
        <div id="yt-error-notice" className="notice err">
          <AlertTriangle size={16} />
          <div>{errorMsg}</div>
        </div>
      )}

      {videoId && (
        <>
          {/* Official YouTube Embedded Player (16:9 responsive) */}
          <div
            style={{
              width: '100%',
              aspectRatio: '16 / 9',
              borderRadius: 10,
              overflow: 'hidden',
              background: '#000',
              border: '1px solid var(--border-strong)',
              position: 'relative',
            }}
          >
            <div ref={playerHostRef} style={{ width: '100%', height: '100%' }} />
          </div>

          {embedError && (
            <div id="yt-embed-error" className="notice warn">
              <AlertTriangle size={16} />
              <div>
                <strong>Video tidak dapat di-embed:</strong> {embedError} Anda tetap bisa menganalisis judul/transkrip secara manual atau menggunakan file video lokal.
              </div>
            </div>
          )}

          {/* Metadata yang tersedia secara sah */}
          <div className="meta-strip">
            <div className="meta-cell">
              <span className="meta-label">Channel</span>
              <span className="meta-val" style={{ fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {ytContext?.author || 'Tidak tersedia'}
              </span>
            </div>
            <div className="meta-cell">
              <span className="meta-label">Durasi</span>
              <span className="meta-val">
                {durationSec > 0 ? formatTime(durationSec) : (playerReady ? 'Live/Tdk Ada' : 'Memuat...')}
              </span>
            </div>
            <div className="meta-cell">
              <span className="meta-label">ID Video</span>
              <span className="meta-val" style={{ fontSize: 11 }}>{videoId}</span>
            </div>
          </div>

          {ytContext?.title ? (
            <div className="small" style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
              {ytContext.title}
            </div>
          ) : (
            <div className="xs muted">
              {ytContext?.oembedError || 'Judul resmi tidak tersedia dari YouTube oEmbed.'}
            </div>
          )}

          <div className="field">
            <label className="field-label" htmlFor="input-yt-desc">
              <span>Deskripsi / Ringkasan (Opsional)</span>
              <span className="xs muted mono">oEmbed tanpa deskripsi</span>
            </label>
            <textarea
              id="input-yt-desc"
              className="textarea"
              style={{ minHeight: 58 }}
              placeholder="YouTube oEmbed resmi tidak menyertakan deskripsi penuh tanpa API key. Tempel ringkasan/deskripsi di sini jika ingin dianalisis."
              value={descriptionInput}
              onChange={(e) => setDescriptionInput(e.target.value)}
            />
          </div>

          {/* Pemilihan Timestamp Awal & Akhir */}
          <div className="field">
            <div className="field-label">
              <span>Pilih Timestamp Shorts</span>
              <span className="mono" style={{ color: selectedRangeLen >= 60 && selectedRangeLen <= 180 ? 'var(--ok)' : 'var(--warn)' }}>
                {formatTime(startSec)} → {formatTime(endSec)} ({Math.round(selectedRangeLen)} dtk)
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label className="xs muted mono" htmlFor="yt-start-sec">Awal (detik)</label>
                <input
                  id="yt-start-sec"
                  className="input mono"
                  type="number"
                  min={0}
                  max={durationSec > 0 ? Math.max(0, durationSec - 1) : 36000}
                  value={startSec}
                  onChange={(e) => setStartSec(Math.max(0, Number(e.target.value) || 0))}
                  style={{ padding: '8px 10px' }}
                />
                <button type="button" className="btn btn-sm" disabled={!playerReady} onClick={() => grabCurrentTime('start')}>
                  <Clock size={12} /> Ambil Awal
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label className="xs muted mono" htmlFor="yt-end-sec">Akhir (detik)</label>
                <input
                  id="yt-end-sec"
                  className="input mono"
                  type="number"
                  min={1}
                  max={durationSec > 0 ? durationSec : 36000}
                  value={endSec}
                  onChange={(e) => setEndSec(Math.max(startSec + 1, Number(e.target.value) || 60))}
                  style={{ padding: '8px 10px' }}
                />
                <button type="button" className="btn btn-sm" disabled={!playerReady} onClick={() => grabCurrentTime('end')}>
                  <Clock size={12} /> Ambil Akhir
                </button>
              </div>
            </div>
            <div className="btn-row" style={{ marginTop: 6 }}>
              <button
                id="btn-yt-play-range"
                type="button"
                className="btn btn-sm"
                disabled={!playerReady}
                onClick={handlePlayRange}
              >
                <Play size={13} fill={playingRange ? 'currentColor' : 'none'} />
                {playingRange ? 'Hentikan Rentang' : 'Putar Rentang'}
              </button>
              <button
                id="btn-analyze-youtube"
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleAnalyze}
              >
                <Sparkles size={13} /> Analisis Konsep
              </button>
            </div>
          </div>

          <div className="notice">
            <Info size={15} />
            <div>
              <strong>Batas Transparan:</strong> Video YouTube di atas <strong>bukan file sumber rendering</strong>. Untuk transkrip akurat, tempel/impor `.SRT`/`.VTT` pada panel <strong>Transkrip / Subtitle</strong> di bawah sebelum menekan <strong>Analisis Konsep</strong>.
            </div>
          </div>

          {/* Hasil Analisis YouTube */}
          {ytAnalysis && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="divider" />
              <div className="row-between">
                <span className="small" style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                  Hasil Analisis Shorts
                </span>
                <span className={`status-chip ${ytAnalysis.integrityScore >= 80 ? 'ok' : 'warn'}`}>
                  Skor {ytAnalysis.integrityScore}/100
                </span>
              </div>

              <div className="audit-item pass">
                <CheckCircle2 size={15} />
                <div>
                  <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                    Kategori Terdeteksi: {ytAnalysis.detected.category}
                  </div>
                  <div className="xs sec">{ytAnalysis.detected.detectionNote}</div>
                </div>
              </div>

              {ytAnalysis.durationWarning && (
                <div className="notice warn">
                  <AlertTriangle size={15} />
                  <div>{ytAnalysis.durationWarning} Target ideal Shorts adalah 60–180 detik.</div>
                </div>
              )}

              {ytAnalysis.moments.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="xs sec" style={{ fontWeight: 600 }}>
                    {ytAnalysis.momentSource === 'transcript-timed'
                      ? 'Rekomendasi Momen dari Transkrip Bertimestamp:'
                      : 'Saran Jendela Waktu Struktural (belum ada transkrip bertimestamp):'}
                  </div>
                  {ytAnalysis.moments.map((m) => (
                    <div key={m.id} className="segment-row">
                      <div className="row-between">
                        <span className="mono xs" style={{ color: 'var(--accent)', fontWeight: 600 }}>
                          {formatTime(m.start)} – {formatTime(m.end)} ({m.duration} dtk){m.score ? ` · Skor ${m.score}` : ''}
                        </span>
                        <button type="button" className="btn btn-sm" style={{ minHeight: 28, padding: '4px 8px', fontSize: 11 }} onClick={() => applyMoment(m)}>
                          Pakai Rentang
                        </button>
                      </div>
                      <div className="xs sec">{m.label ? `${m.label}: ` : ''}{m.reason}</div>
                      {m.excerpt && <div className="xs muted">&ldquo;{m.excerpt}&rdquo;</div>}
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div className="xs sec" style={{ fontWeight: 600 }}>Rekomendasi Judul Shorts:</div>
                {ytAnalysis.titleSuggestions.map((t, i) => (
                  <div key={i} className="audit-item">
                    <span className="mono xs muted">{i + 1}.</span>
                    <span className="small" style={{ color: 'var(--text-primary)' }}>{t}</span>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div className="xs sec" style={{ fontWeight: 600 }}>Rekomendasi Hook Pembuka (Non-Clickbait):</div>
                {ytAnalysis.hooks.map((h) => (
                  <div key={h.id} className="audit-item">
                    <div>
                      <div className="mono xs" style={{ color: 'var(--accent)' }}>{h.style}</div>
                      <div className="small" style={{ color: 'var(--text-primary)' }}>{h.text}</div>
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div className="xs sec" style={{ fontWeight: 600 }}>Konsep Subtitle:</div>
                {ytAnalysis.subtitleConcept.length > 0 ? (
                  ytAnalysis.subtitleConcept.map((c, i) => (
                    <div key={i} className="xs sec mono">
                      [{formatTime(c.start)}] {c.text}
                    </div>
                  ))
                ) : (
                  <div className="xs muted">
                    Belum ada transkrip yang ditempel, sehingga aplikasi tidak mengarang isi subtitle. Impor `.SRT`/`.VTT` di panel Transkrip untuk menyusun konsep subtitle otomatis.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tombol wajib: gunakan file video lokal sebagai sumber edit & render */}
          <button
            id="btn-yt-use-local"
            type="button"
            className="btn btn-full"
            onClick={onRequestLocalFile}
          >
            <Upload size={15} /> Gunakan File Video Lokal untuk Edit &amp; Render
          </button>
        </>
      )}
    </section>
  );
}

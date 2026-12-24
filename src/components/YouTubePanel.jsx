import { useEffect, useRef, useState } from 'react';
import {
  PlayCircle,
  Loader2,
  AlertTriangle,
  Play,
  Clock,
  Info,
  Trash2,
} from 'lucide-react';
import {
  describeYouTubeError,
  fetchYouTubeOEmbed,
  loadYouTubeIframeApi,
  parseYouTubeId,
} from '../engine/youtubeHelper';
import { formatTime } from '../engine/deviceCheck';

export default function YouTubePanel({
  targetDuration,
  ytContext,
  onChangeYtContext,
}) {
  const [urlInput, setUrlInput] = useState(ytContext?.rawUrl || '');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [embedError, setEmbedError] = useState(null);
  const [playerReady, setPlayerReady] = useState(false);
  const [playingRange, setPlayingRange] = useState(false);

  const playerHostRef = useRef(null);
  const playerRef = useRef(null);
  const rangeStopTimerRef = useRef(null);

  const videoId = ytContext?.videoId || null;
  const durationSec = ytContext?.durationSec || 0;
  const startSec = ytContext?.startSec ?? 0;
  const endSec = ytContext?.endSec ?? targetDuration;
  const descriptionInput = ytContext?.description || '';

  useEffect(() => {
    return () => {
      if (rangeStopTimerRef.current) clearInterval(rangeStopTimerRef.current);
      if (playerRef.current && typeof playerRef.current.destroy === 'function') {
        try { playerRef.current.destroy(); } catch { /* ignore */ }
        playerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!videoId || !playerHostRef.current) return;
    let cancelled = false;
    setPlayerReady(false);
    setEmbedError(null);

    if (playerRef.current && typeof playerRef.current.destroy === 'function') {
      try { playerRef.current.destroy(); } catch { /* ignore */ }
      playerRef.current = null;
    }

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
                onChangeYtContext((prev) =>
                  prev
                    ? {
                        ...prev,
                        durationSec: dur,
                        endSec: prev.endSec > 0 && prev.endSec <= dur ? prev.endSec : defaultEnd,
                      }
                    : prev
                );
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

    const parsedId = parseYouTubeId(urlInput);
    if (!parsedId) {
      setErrorMsg('URL YouTube tidak valid. Contoh: https://www.youtube.com/watch?v=... atau https://youtu.be/...');
      return;
    }

    setLoading(true);
    try {
      const oembed = await fetchYouTubeOEmbed(parsedId);
      onChangeYtContext({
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
      });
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
    setErrorMsg(null);
    setEmbedError(null);
    setPlayerReady(false);
    setPlayingRange(false);
    onChangeYtContext(null);
  };

  const updateRange = (patch) => {
    onChangeYtContext((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const grabCurrentTime = (which) => {
    const p = playerRef.current;
    if (!p || typeof p.getCurrentTime !== 'function') return;
    const t = Math.max(0, Math.floor(p.getCurrentTime() || 0));
    if (which === 'start') {
      const nextEnd = t >= endSec ? (durationSec > 0 ? Math.min(durationSec, t + 60) : t + 60) : endSec;
      updateRange({ startSec: t, endSec: nextEnd });
    } else {
      const clampedEnd = durationSec > 0 ? Math.min(durationSec, t) : t;
      updateRange({ endSec: Math.max(startSec + 1, clampedEnd) });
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

  const selectedRangeLen = Math.max(0, (Number(endSec) || 0) - (Number(startSec) || 0));

  return (
    <section className="panel" aria-labelledby="panel-yt-title">
      <div className="panel-header">
        <h2 id="panel-yt-title" className="panel-title">
          <PlayCircle size={17} color="var(--accent)" /> Video Sumber (YouTube)
        </h2>
        {videoId ? (
          <button id="btn-clear-youtube" type="button" className="btn btn-ghost btn-sm" onClick={handleClear}>
            <Trash2 size={14} /> Ganti
          </button>
        ) : (
          <span className="panel-kicker">Embed Resmi</span>
        )}
      </div>

      <p className="xs sec">
        Masukkan URL video YouTube sebagai satu-satunya sumber utama. Aplikasi memutar video lewat <strong>YouTube Embedded Player resmi</strong> tanpa fitur unduh atau ekstraksi video.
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
                <strong>Video tidak dapat di-embed:</strong> {embedError} Analisis metadata/transkrip manual tetap dapat dilakukan jika tersedia.
              </div>
            </div>
          )}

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
              placeholder="YouTube oEmbed resmi tidak menyertakan deskripsi panjang tanpa API key. Tempel ringkasan/deskripsi di sini jika tersedia."
              value={descriptionInput}
              onChange={(e) => updateRange({ description: e.target.value })}
            />
          </div>

          <div className="field">
            <div className="field-label">
              <span>Rentang Timestamp Manual (Opsional)</span>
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
                  onChange={(e) => updateRange({ startSec: Math.max(0, Number(e.target.value) || 0) })}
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
                  onChange={(e) => updateRange({ endSec: Math.max(startSec + 1, Number(e.target.value) || 60) })}
                  style={{ padding: '8px 10px' }}
                />
                <button type="button" className="btn btn-sm" disabled={!playerReady} onClick={() => grabCurrentTime('end')}>
                  <Clock size={12} /> Ambil Akhir
                </button>
              </div>
            </div>
            <button
              id="btn-yt-play-range"
              type="button"
              className="btn btn-sm"
              disabled={!playerReady}
              onClick={handlePlayRange}
              style={{ marginTop: 4 }}
            >
              <Play size={13} fill={playingRange ? 'currentColor' : 'none'} />
              {playingRange ? 'Hentikan Rentang' : 'Putar Rentang di YouTube Player'}
            </button>
          </div>

          <div className="notice">
            <Info size={15} />
            <div>
              <strong>Perhatian:</strong> YouTube Embedded Player <strong>tidak menyediakan file video</strong> untuk rendering MP4 lokal. Analisis, pencarian kandidat momen, subtitle, dan paket rencana edit tetap berjalan penuh tanpa mengunduh video.
            </div>
          </div>
        </>
      )}
    </section>
  );
}

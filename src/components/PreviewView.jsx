import { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  CheckCircle2,
  Mic,
  Square,
  Volume2,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
  ArrowRight,
  Film,
  Subtitles,
  Undo2,
  Redo2,
  Info,
} from 'lucide-react';
import { formatTime, formatTimePrecise } from '../engine/deviceCheck';
import { EDITING_TEMPLATES, getTemplateById } from '../engine/templates';
import { loadYouTubeIframeApi } from '../engine/youtubeHelper';
import { isImportantSubtitleWord } from '../engine/smartReframe';

export default function PreviewView({
  ytContext,
  analysis,
  segments,
  onUpdateSegments,
  subtitleCues,
  onUpdateSubtitleCues,
  selectedTemplateId,
  onSelectTemplate,
  hookText,
  onChangeHookText,
  title,
  category,
  narrationScript,
  onChangeNarration,
  voiceoverUrl,
  onSetVoiceover,
  reframeSettings,
  onChangeReframe,
  subtitleSettings,
  onChangeSubtitleSettings,
  transition,
  onChangeTransition,
  previewSpeed,
  onChangePreviewSpeed,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  isApproved,
  onToggleApprove,
  onGoExport,
  onGoStudio,
}) {
  const playerHostRef = useRef(null);
  const playerRef = useRef(null);
  const rangeTimerRef = useRef(null);
  const recorderRef = useRef(null);
  const [playerReady, setPlayerReady] = useState(false);
  const [playingRange, setPlayingRange] = useState(false);
  const [subTab, setSubTab] = useState('timeline');
  const [recordingVo, setRecordingVo] = useState(false);
  const [voError, setVoError] = useState(null);
  const [speakingTts, setSpeakingTts] = useState(false);

  const videoId = ytContext?.videoId || null;
  const maxSrcDur = ytContext?.durationSec || 36000;
  const includedSegments = segments.filter((s) => s.included);
  const totalDuration = includedSegments.reduce((a, s) => a + s.duration, 0);
  const firstActive = includedSegments[0] || { start: 0, end: 60 };
  const template = getTemplateById(selectedTemplateId);

  useEffect(() => {
    if (!videoId || !playerHostRef.current) return;
    let cancelled = false;
    setPlayerReady(false);

    if (playerRef.current?.destroy) {
      try { playerRef.current.destroy(); } catch { /* ignore */ }
      playerRef.current = null;
    }

    playerHostRef.current.innerHTML = '';
    const el = document.createElement('div');
    playerHostRef.current.appendChild(el);

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled) return;
        const p = new YT.Player(el, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            start: Math.floor(firstActive.start || 0),
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              if (!cancelled) setPlayerReady(true);
            },
          },
        });
        playerRef.current = p;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (rangeTimerRef.current) clearInterval(rangeTimerRef.current);
      if (playerRef.current?.destroy) {
        try { playerRef.current.destroy(); } catch { /* ignore */ }
        playerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  useEffect(() => {
    return () => {
      window.speechSynthesis?.cancel();
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        recorderRef.current.stop();
      }
    };
  }, []);

  if (!analysis || !videoId) {
    return (
      <div className="panel empty-state">
        <Film size={32} color="var(--text-muted)" />
        <h2>Preview Belum Siap</h2>
        <p className="small">Muat URL YouTube dan jalankan Analisis Otomatis di tab Studio terlebih dahulu.</p>
        <button className="btn btn-primary" onClick={onGoStudio}>Buka Studio</button>
      </div>
    );
  }

  const handleTogglePlayRange = () => {
    const p = playerRef.current;
    if (!p || !playerReady) return;
    if (playingRange) {
      if (rangeTimerRef.current) clearInterval(rangeTimerRef.current);
      try { p.pauseVideo(); } catch { /* ignore */ }
      setPlayingRange(false);
      return;
    }
    const targetEnd = firstActive.end;
    try {
      p.setPlaybackRate?.(previewSpeed || 1);
      p.seekTo(firstActive.start, true);
      p.playVideo();
      setPlayingRange(true);
      if (rangeTimerRef.current) clearInterval(rangeTimerRef.current);
      rangeTimerRef.current = setInterval(() => {
        try {
          if (p.getCurrentTime() >= targetEnd) {
            p.pauseVideo();
            clearInterval(rangeTimerRef.current);
            setPlayingRange(false);
          }
        } catch {
          clearInterval(rangeTimerRef.current);
          setPlayingRange(false);
        }
      }, 400);
    } catch {
      setPlayingRange(false);
    }
  };

  const jumpToSec = (sec) => {
    if (playerRef.current?.seekTo && playerReady) {
      try { playerRef.current.seekTo(sec, true); } catch { /* ignore */ }
    }
  };

  const toggleSeg = (id) => {
    onUpdateSegments(segments.map((s) => (s.id === id ? { ...s, included: !s.included } : s)));
  };

  const trimSeg = (id, field, rawVal) => {
    const val = Math.max(0, Math.min(maxSrcDur, Number(rawVal) || 0));
    onUpdateSegments(
      segments.map((s) => {
        if (s.id !== id) return s;
        const nextStart = field === 'start' ? Math.min(val, s.end - 1) : s.start;
        const nextEnd = field === 'end' ? Math.max(val, s.start + 1) : s.end;
        return {
          ...s,
          start: Number(Math.max(0, nextStart).toFixed(1)),
          end: Number(Math.min(maxSrcDur, nextEnd).toFixed(1)),
          duration: Number(Math.max(1, nextEnd - nextStart).toFixed(1)),
        };
      })
    );
  };

  const moveSeg = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= segments.length) return;
    const copy = [...segments];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    onUpdateSegments(copy);
  };

  const updateCue = (id, patch) => {
    onUpdateSubtitleCues(subtitleCues.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const addCue = () => {
    const start = firstActive.start;
    const end = Math.min(firstActive.end, start + 5);
    onUpdateSubtitleCues([
      ...subtitleCues,
      { id: `cue-${Date.now()}`, start: Number(start.toFixed(1)), end: Number(Math.max(start + 1, end).toFixed(1)), text: 'Tulis teks subtitle di sini', source: 'Manual' },
    ].sort((a, b) => a.start - b.start));
  };

  const removeCue = (id) => {
    onUpdateSubtitleCues(subtitleCues.filter((c) => c.id !== id));
  };

  const toggleVoiceoverRecord = async () => {
    if (recordingVo && recorderRef.current) {
      recorderRef.current.stop();
      setRecordingVo(false);
      return;
    }
    setVoError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder !== 'function') {
      setVoError('Rekaman mikrofon tidak didukung di browser ini.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        onSetVoiceover(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
      };
      recorderRef.current = rec;
      rec.start();
      setRecordingVo(true);
    } catch (err) {
      setVoError(`Izin mikrofon gagal: ${err.message}`);
    }
  };

  const toggleTtsPreview = () => {
    if (!window.speechSynthesis) {
      setVoError('TTS browser (speechSynthesis) tidak tersedia di perangkat ini.');
      return;
    }
    if (speakingTts) {
      window.speechSynthesis.cancel();
      setSpeakingTts(false);
      return;
    }
    const utter = new SpeechSynthesisUtterance(narrationScript || hookText);
    utter.lang = 'id-ID';
    utter.rate = 1.0;
    utter.onend = () => setSpeakingTts(false);
    utter.onerror = () => setSpeakingTts(false);
    setSpeakingTts(true);
    window.speechSynthesis.speak(utter);
  };

  const recIds = [
    analysis.templateRecs?.primary?.template?.id,
    analysis.templateRecs?.alternative?.template?.id,
  ].filter(Boolean);

  const sampleCue = subtitleCues[0]?.text || hookText || 'Contoh tampilan subtitle Shorts 9:16';
  const fontCss =
    subtitleSettings.fontFamily === 'display'
      ? 'var(--font-display)'
      : subtitleSettings.fontFamily === 'mono'
        ? 'var(--font-mono)'
        : 'var(--font-body)';
  const fontPx = subtitleSettings.fontSize === 'sm' ? 12 : subtitleSettings.fontSize === 'lg' ? 16 : 14;

  return (
    <>
      <div className="view-header">
        <h1>Preview &amp; Editor Rencana</h1>
        <p>Tinjau rentang kandidat di YouTube Embedded Player resmi, serta sesuaikan gaya visual 9:16, subtitle, dan trim.</p>
      </div>

      {/* Official YouTube Embedded Player */}
      <section className="panel">
        <div
          style={{
            width: '100%',
            aspectRatio: '16 / 9',
            borderRadius: 10,
            overflow: 'hidden',
            background: '#000',
            border: '1px solid var(--border-strong)',
          }}
        >
          <div ref={playerHostRef} style={{ width: '100%', height: '100%' }} />
        </div>

        <div className="row-between">
          <button
            id="btn-preview-play"
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!playerReady}
            onClick={handleTogglePlayRange}
          >
            {playingRange ? <Pause size={14} /> : <Play size={14} fill="currentColor" />}
            {playingRange ? 'Jeda' : `Putar ${formatTime(firstActive.start)}–${formatTime(firstActive.end)}`}
          </button>

          <div style={{ display: 'flex', gap: 5 }}>
            <button id="btn-undo" type="button" className="btn btn-sm" style={{ minHeight: 34, padding: '4px 8px' }} disabled={!canUndo} onClick={onUndo} aria-label="Undo">
              <Undo2 size={14} />
            </button>
            <button id="btn-redo" type="button" className="btn btn-sm" style={{ minHeight: 34, padding: '4px 8px' }} disabled={!canRedo} onClick={onRedo} aria-label="Redo">
              <Redo2 size={14} />
            </button>
          </div>
        </div>

        <div className="notice">
          <Info size={15} />
          <div>
            YouTube Embedded Player hanya untuk menonton &amp; memeriksa timestamp. Kartu di bawah memperlihatkan <strong>mockup rencana visual 9:16</strong> (bukan frame video hasil ekstraksi).
          </div>
        </div>

        {/* 9:16 Visual Style Blueprint Preview */}
        <div
          style={{
            width: '100%',
            maxWidth: 210,
            aspectRatio: '9 / 16',
            margin: '0 auto',
            borderRadius: 12,
            border: '1px solid var(--border-strong)',
            background: `linear-gradient(180deg, ${template.bgGradient[0]}, ${template.bgGradient[1]})`,
            padding: 12,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          <div>
            <span
              className="mono"
              style={{
                display: 'inline-block',
                fontSize: 8.5,
                fontWeight: 700,
                background: template.accent,
                color: '#101114',
                padding: '2px 6px',
                borderRadius: 4,
              }}
            >
              {template.introBadge || category}
            </span>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 11.5, fontWeight: 700, color: template.textColor, marginTop: 6, lineHeight: 1.25 }}>
              {title}
            </div>
          </div>

          <div
            style={{
              textAlign: 'center',
              fontSize: 9.5,
              color: 'rgba(255,255,255,0.55)',
              fontFamily: 'var(--font-mono)',
              border: '1px dashed rgba(255,255,255,0.2)',
              padding: '18px 8px',
              borderRadius: 8,
            }}
          >
            AREA VIDEO 9:16<br />
            {reframeSettings.mode === 'fit-blur' ? 'Fit Blur' : reframeSettings.mode === 'cover' ? 'Cover 9:16' : template.cropMode}<br />
            Zoom {reframeSettings.zoom.toFixed(1)}× · X {Math.round(reframeSettings.cropX * 100)}%
          </div>

          <div
            style={{
              fontFamily: fontCss,
              fontSize: fontPx,
              fontWeight: 700,
              textAlign: 'center',
              lineHeight: 1.25,
              padding: subtitleSettings.style === 'outline' ? '2px 4px' : '6px 8px',
              borderRadius: 7,
              background: subtitleSettings.style === 'outline' ? 'transparent' : (template.subtitleBg || 'rgba(12,13,17,0.85)'),
              borderBottom: subtitleSettings.style === 'accent' ? `3px solid ${template.accent}` : 'none',
              textShadow: subtitleSettings.style === 'outline' ? '0 1px 4px #000, 0 0 2px #000' : 'none',
              marginBottom: subtitleSettings.position === 'top' ? 140 : subtitleSettings.position === 'center' ? 70 : 6,
            }}
          >
            {sampleCue.split(/\s+/).slice(0, 8).map((w, i) => (
              <span
                key={i}
                style={{
                  color: subtitleSettings.emphasizeKeywords && isImportantSubtitleWord(w)
                    ? '#FFE08A'
                    : i === 0
                      ? template.subtitleActive
                      : template.textColor,
                }}
              >
                {w}{' '}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Template Quick Switcher */}
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Gaya Visual Aktif</h2>
          <span className="panel-kicker">Gaya A / B</span>
        </div>
        <div className="chip-grid">
          {EDITING_TEMPLATES.map((tpl) => {
            const isRec = recIds.includes(tpl.id);
            return (
              <button
                key={tpl.id}
                type="button"
                className={`chip ${selectedTemplateId === tpl.id ? 'active' : ''}`}
                onClick={() => onSelectTemplate(tpl.id)}
              >
                {isRec ? '★ ' : ''}{tpl.name}
              </button>
            );
          })}
        </div>
      </section>

      {/* Editor Tabs */}
      <section className="panel">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }} role="tablist">
          <button type="button" className={`btn btn-sm ${subTab === 'timeline' ? 'btn-primary' : ''}`} style={{ padding: '7px 6px', fontSize: 11.5, whiteSpace: 'nowrap' }} onClick={() => setSubTab('timeline')}>
            <Film size={13} /> Klip ({includedSegments.length})
          </button>
          <button type="button" className={`btn btn-sm ${subTab === 'subtitle' ? 'btn-primary' : ''}`} style={{ padding: '7px 6px', fontSize: 11.5, whiteSpace: 'nowrap' }} onClick={() => setSubTab('subtitle')}>
            <Subtitles size={13} /> Teks ({subtitleCues.length})
          </button>
          <button type="button" className={`btn btn-sm ${subTab === 'narration' ? 'btn-primary' : ''}`} style={{ padding: '7px 6px', fontSize: 11.5, whiteSpace: 'nowrap' }} onClick={() => setSubTab('narration')}>
            <Mic size={13} /> Narasi
          </button>
        </div>

        {subTab === 'timeline' && (
          <div className="timeline-list">
            <div className="segment-row" style={{ gap: 8 }}>
              <span className="xs sec" style={{ fontWeight: 600 }}>Rencana Framing 9:16 (Smart Reframe)</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
                {[
                  { id: 'template', label: 'Template' },
                  { id: 'cover', label: 'Cover 9:16' },
                  { id: 'fit-blur', label: 'Fit Blur' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`chip ${reframeSettings.mode === m.id ? 'active' : ''}`}
                    style={{ textAlign: 'center', fontSize: 11, padding: '5px 4px' }}
                    onClick={() => onChangeReframe({ ...reframeSettings, mode: m.id })}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label className="xs muted mono" style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  Posisi X ({Math.round(reframeSettings.cropX * 100)}%)
                  <input type="range" min={0} max={1} step={0.02} value={reframeSettings.cropX} onChange={(e) => onChangeReframe({ ...reframeSettings, manualActive: true, cropX: Number(e.target.value) })} style={{ accentColor: 'var(--accent)' }} />
                </label>
                <label className="xs muted mono" style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  Zoom ({reframeSettings.zoom.toFixed(2)}×)
                  <input type="range" min={1} max={1.5} step={0.05} value={reframeSettings.zoom} onChange={(e) => onChangeReframe({ ...reframeSettings, manualActive: true, zoom: Number(e.target.value) })} style={{ accentColor: 'var(--accent)' }} />
                </label>
              </div>
              <div className="xs muted">
                Deteksi wajah otomatis tidak dapat membaca frame dari YouTube Embedded Player (dibatasi lintas-origin browser). Gunakan pengaturan manual di atas sebagai panduan framing.
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div className="field">
                <span className="xs muted mono">Transisi Klip</span>
                <select className="select" style={{ padding: '7px 8px', fontSize: 12 }} value={transition} onChange={(e) => onChangeTransition(e.target.value)}>
                  <option value="cut">Cut Langsung</option>
                  <option value="fade">Fade Halus</option>
                </select>
              </div>
              <div className="field">
                <span className="xs muted mono">Kecepatan Putar</span>
                <select className="select" style={{ padding: '7px 8px', fontSize: 12 }} value={previewSpeed} onChange={(e) => onChangePreviewSpeed(Number(e.target.value))}>
                  <option value={0.75}>0.75× Lambat</option>
                  <option value={1}>1× Normal</option>
                  <option value={1.25}>1.25× Cepat</option>
                  <option value={1.5}>1.5× Ringkas</option>
                </select>
              </div>
            </div>

            {segments.map((seg, idx) => (
              <div key={seg.id} className={`segment-row ${seg.included ? '' : 'excluded'}`}>
                <div className="segment-top">
                  <label className="segment-title" style={{ cursor: 'pointer' }}>
                    <input type="checkbox" checked={seg.included} onChange={() => toggleSeg(seg.id)} style={{ accentColor: 'var(--accent)', width: 15, height: 15 }} />
                    <span>{seg.role || seg.label}</span>
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <button type="button" className="btn btn-ghost btn-sm" style={{ padding: 4 }} onClick={() => jumpToSec(seg.start)} title="Lompat ke timestamp"><Play size={12} /></button>
                    <button type="button" className="btn btn-ghost btn-sm" style={{ padding: 4 }} onClick={() => moveSeg(idx, -1)} disabled={idx === 0} aria-label="Geser naik"><ArrowUp size={13} /></button>
                    <button type="button" className="btn btn-ghost btn-sm" style={{ padding: 4 }} onClick={() => moveSeg(idx, 1)} disabled={idx === segments.length - 1} aria-label="Geser turun"><ArrowDown size={13} /></button>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 6, alignItems: 'center' }}>
                  <label className="xs muted mono" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    Mulai
                    <input className="input mono" type="number" step="0.5" min={0} max={maxSrcDur} value={seg.start} onChange={(e) => trimSeg(seg.id, 'start', e.target.value)} style={{ padding: '4px 6px', fontSize: 11 }} />
                  </label>
                  <label className="xs muted mono" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    Akhir
                    <input className="input mono" type="number" step="0.5" min={1} max={maxSrcDur} value={seg.end} onChange={(e) => trimSeg(seg.id, 'end', e.target.value)} style={{ padding: '4px 6px', fontSize: 11 }} />
                  </label>
                  <span className="xs mono sec">{seg.duration.toFixed(1)}s</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {subTab === 'subtitle' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="segment-row" style={{ gap: 8 }}>
              <span className="xs sec" style={{ fontWeight: 600 }}>Gaya Smart Subtitle</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }}>
                <label className="xs muted mono" style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  Font
                  <select className="select" style={{ padding: '6px 8px', fontSize: 12 }} value={subtitleSettings.fontFamily} onChange={(e) => onChangeSubtitleSettings({ ...subtitleSettings, fontFamily: e.target.value })}>
                    <option value="body">Inter (Bersih)</option>
                    <option value="display">Space Grotesk</option>
                    <option value="mono">JetBrains Mono</option>
                  </select>
                </label>
                <label className="xs muted mono" style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  Ukuran
                  <select className="select" style={{ padding: '6px 8px', fontSize: 12 }} value={subtitleSettings.fontSize} onChange={(e) => onChangeSubtitleSettings({ ...subtitleSettings, fontSize: e.target.value })}>
                    <option value="sm">Kecil</option>
                    <option value="md">Sedang</option>
                    <option value="lg">Besar</option>
                  </select>
                </label>
                <label className="xs muted mono" style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  Posisi
                  <select className="select" style={{ padding: '6px 8px', fontSize: 12 }} value={subtitleSettings.position} onChange={(e) => onChangeSubtitleSettings({ ...subtitleSettings, position: e.target.value })}>
                    <option value="bottom">Bawah</option>
                    <option value="center">Tengah</option>
                    <option value="top">Atas</option>
                  </select>
                </label>
                <label className="xs muted mono" style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  Gaya Kotak
                  <select className="select" style={{ padding: '6px 8px', fontSize: 12 }} value={subtitleSettings.style} onChange={(e) => onChangeSubtitleSettings({ ...subtitleSettings, style: e.target.value })}>
                    <option value="box">Kotak Gelap</option>
                    <option value="accent">Garis Aksen</option>
                    <option value="outline">Outline Tegas</option>
                  </select>
                </label>
              </div>
              <label className="xs sec" style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input type="checkbox" checked={subtitleSettings.emphasizeKeywords} onChange={(e) => onChangeSubtitleSettings({ ...subtitleSettings, emphasizeKeywords: e.target.checked })} style={{ accentColor: 'var(--accent)', width: 15, height: 15 }} />
                Sorot otomatis kata kunci &amp; angka penting
              </label>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="edit-hook-text">Teks Kartu Hook</label>
              <input id="edit-hook-text" className="input" value={hookText} onChange={(e) => onChangeHookText(e.target.value)} />
            </div>

            <div className="row-between">
              <span className="xs sec">{subtitleCues.length} baris subtitle</span>
              <button type="button" className="btn btn-sm" onClick={addCue}>
                <Plus size={13} /> Tambah Baris
              </button>
            </div>

            <div className="cue-list">
              {subtitleCues.map((cue) => (
                <div key={cue.id} className="cue-row">
                  <div className="cue-row-head">
                    <button type="button" className="btn-ghost" style={{ padding: 0, fontFamily: 'var(--font-mono)', fontSize: 10.5, cursor: 'pointer', color: 'var(--accent)', border: 'none', background: 'none' }} onClick={() => jumpToSec(cue.start)}>
                      {formatTimePrecise(cue.start)} → {formatTimePrecise(cue.end)} · {cue.source}
                    </button>
                    <button type="button" className="btn-ghost" style={{ padding: 2, border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }} onClick={() => removeCue(cue.id)} aria-label="Hapus subtitle">
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <input className="input" style={{ padding: '7px 9px', fontSize: 12.5 }} value={cue.text} onChange={(e) => updateCue(cue.id, { text: e.target.value })} />
                </div>
              ))}
            </div>
          </div>
        )}

        {subTab === 'narration' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="field">
              <label className="field-label" htmlFor="edit-narration">Naskah Narasi (Editable)</label>
              <textarea id="edit-narration" className="textarea" style={{ minHeight: 110 }} value={narrationScript} onChange={(e) => onChangeNarration(e.target.value)} />
            </div>
            <div className="btn-row">
              <button id="btn-record-vo" type="button" className={`btn btn-sm ${recordingVo ? 'btn-primary' : ''}`} onClick={toggleVoiceoverRecord}>
                {recordingVo ? <Square size={13} fill="currentColor" /> : <Mic size={13} />}
                {recordingVo ? 'Stop Rekam' : 'Rekam Voiceover'}
              </button>
              <button id="btn-tts-preview" type="button" className="btn btn-sm" onClick={toggleTtsPreview}>
                <Volume2 size={13} /> {speakingTts ? 'Stop TTS' : 'Uji Baca (TTS)'}
              </button>
            </div>
            {voError && (
              <div className="notice warn">
                <AlertTriangle size={15} />
                <div>{voError}</div>
              </div>
            )}
            {voiceoverUrl && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="row-between">
                  <span className="xs" style={{ color: 'var(--ok)', fontWeight: 600 }}>Voiceover terekam (siap diunduh bersama paket)</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => onSetVoiceover(null)}>
                    <Trash2 size={12} /> Hapus
                  </button>
                </div>
                <audio controls src={voiceoverUrl} style={{ width: '100%', height: 34 }} />
              </div>
            )}
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Persetujuan Rencana Edit</h2>
          {isApproved && <span className="status-chip ok"><CheckCircle2 size={12} /> Disetujui</span>}
        </div>
        <div className="checklist">
          <label className="check-item">
            <input id="chk-approve" type="checkbox" checked={isApproved} onChange={(e) => onToggleApprove(e.target.checked)} />
            <span>Saya telah meninjau timestamp ({totalDuration.toFixed(1)} dtk), subtitle, dan rekomendasi gaya A/B.</span>
          </label>
        </div>
        <button id="btn-go-export" className="btn btn-ok btn-full" disabled={!isApproved || totalDuration <= 0.5} onClick={onGoExport}>
          Lanjut ke Ekspor &amp; Paket Edit <ArrowRight size={16} />
        </button>
      </section>
    </>
  );
}

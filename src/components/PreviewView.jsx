import { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  CheckCircle2,
  Eye,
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
} from 'lucide-react';
import { renderShortFrame } from '../engine/canvasRenderer';
import { mapOutputTimeToSource } from '../engine/contentEngine';
import { formatTimePrecise } from '../engine/deviceCheck';
import { EDITING_TEMPLATES, getTemplateById } from '../engine/templates';

export default function PreviewView({
  sourceUrl,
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
  voiceoverBlob,
  voiceoverUrl,
  onSetVoiceover,
  sourceVolume,
  onChangeSourceVolume,
  voiceoverVolume,
  onChangeVoiceoverVolume,
  isApproved,
  onToggleApprove,
  copyrightConfirmed,
  onToggleCopyright,
  onGoExport,
  onGoStudio,
}) {
  const canvasRef = useRef(null);
  const videoRef = useRef(null);
  const voAudioRef = useRef(null);
  const rafRef = useRef(null);
  const recorderRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [showGuides, setShowGuides] = useState(true);
  const [subTab, setSubTab] = useState('timeline'); // timeline | subtitle | narration
  const [recordingVo, setRecordingVo] = useState(false);
  const [voError, setVoError] = useState(null);
  const [speakingTts, setSpeakingTts] = useState(false);

  const includedSegments = segments.filter((s) => s.included);
  const totalDuration = includedSegments.reduce((a, s) => a + s.duration, 0);
  const template = getTemplateById(selectedTemplateId);
  const refAccent = analysis?.templateRecs?.primary?.template?.id === selectedTemplateId
    ? analysis?.templateRecs?.primary?.appliedRefAccent
    : null;

  // Draw one frame at currentTime
  const drawAt = (outTime) => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const mapped = mapOutputTimeToSource(outTime, segments);
    const activeCue = subtitleCues.find((c) => outTime >= c.start && outTime < c.end) || null;
    renderShortFrame({
      ctx,
      width: canvas.width,
      height: canvas.height,
      videoEl: video,
      template,
      outputTime: outTime,
      totalDuration,
      segment: mapped.segment,
      activeCue,
      hookText,
      title,
      category,
      referenceAccent: refAccent,
      showSafeGuides: showGuides,
    });
  };

  useEffect(() => {
    if (!sourceUrl || !videoRef.current) return;
    const video = videoRef.current;
    const onSeeked = () => drawAt(currentTime);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('loadeddata', onSeeked);
    return () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('loadeddata', onSeeked);
    };
  });

  useEffect(() => {
    if (!playing) {
      const mapped = mapOutputTimeToSource(currentTime, segments);
      const video = videoRef.current;
      if (video && video.readyState >= 1 && Math.abs(video.currentTime - mapped.sourceTime) > 0.25) {
        video.currentTime = mapped.sourceTime;
      }
      drawAt(currentTime);
      return;
    }

    const video = videoRef.current;
    if (!video) return;
    let lastWall = performance.now();
    let localOut = currentTime;

    const mapped0 = mapOutputTimeToSource(localOut, segments);
    video.currentTime = mapped0.sourceTime;
    video.volume = Math.max(0, Math.min(1, voiceoverBlob ? sourceVolume * 0.3 : sourceVolume));
    video.play().catch(() => {});

    const voEl = voAudioRef.current;
    if (voEl && voiceoverUrl) {
      voEl.currentTime = localOut;
      voEl.volume = Math.max(0, Math.min(1, voiceoverVolume));
      voEl.play().catch(() => {});
    }

    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastWall) / 1000);
      lastWall = now;
      localOut += dt;

      if (localOut >= totalDuration) {
        video.pause();
        if (voEl) voEl.pause();
        setPlaying(false);
        setCurrentTime(0);
        drawAt(0);
        return;
      }

      const mapped = mapOutputTimeToSource(localOut, segments);
      if (Math.abs(video.currentTime - mapped.sourceTime) > 0.38) {
        video.currentTime = mapped.sourceTime;
      }
      setCurrentTime(localOut);
      drawAt(localOut);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafRef.current);
      video.pause();
      if (voEl) voEl.pause();
    };
  }, [playing, selectedTemplateId, showGuides, totalDuration]);

  useEffect(() => {
    return () => {
      window.speechSynthesis?.cancel();
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        recorderRef.current.stop();
      }
    };
  }, []);

  if (!analysis || !sourceUrl) {
    return (
      <div className="panel empty-state">
        <Film size={32} color="var(--text-muted)" />
        <h2>Preview Belum Siap</h2>
        <p className="small">Jalankan Mode Otomatis di tab Studio terlebih dahulu untuk membentuk timeline 9:16.</p>
        <button className="btn btn-primary" onClick={onGoStudio}>Buka Studio</button>
      </div>
    );
  }

  const handleScrub = (val) => {
    setPlaying(false);
    setCurrentTime(val);
    const mapped = mapOutputTimeToSource(val, segments);
    if (videoRef.current) {
      videoRef.current.currentTime = mapped.sourceTime;
    }
    drawAt(val);
  };

  const toggleSeg = (id) => {
    onUpdateSegments(segments.map((s) => (s.id === id ? { ...s, included: !s.included } : s)));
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
    const start = Math.max(0, Math.min(totalDuration - 1, currentTime));
    const end = Math.min(totalDuration, start + 4);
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
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        onSetVoiceover(blob);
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

  return (
    <>
      <div className="view-header">
        <h1>Preview & Timeline</h1>
        <p>Tampilan kanvas 9:16 ini identik dengan hasil render MP4. Periksa alur, subtitle, dan setujui sebelum ekspor.</p>
      </div>

      {/* Hidden source media driven by renderer */}
      <video ref={videoRef} src={sourceUrl} playsInline preload="auto" style={{ display: 'none' }} />
      {voiceoverUrl && <audio ref={voAudioRef} src={voiceoverUrl} preload="auto" style={{ display: 'none' }} />}

      {/* 9:16 Live Canvas Preview */}
      <section className="panel preview-stage">
        <div className="canvas-frame">
          <canvas ref={canvasRef} width={540} height={960} />
        </div>

        <div className="preview-transport">
          <div className="transport-row">
            <button
              id="btn-preview-play"
              className="btn btn-primary btn-sm"
              style={{ minWidth: 96 }}
              onClick={() => setPlaying((p) => !p)}
              disabled={totalDuration <= 0.5}
            >
              {playing ? <Pause size={15} /> : <Play size={15} fill="currentColor" />}
              {playing ? 'Jeda' : 'Putar'}
            </button>
            <input
              id="scrub-preview"
              type="range"
              min={0}
              max={Math.max(1, totalDuration)}
              step={0.1}
              value={Math.min(currentTime, totalDuration)}
              onChange={(e) => handleScrub(Number(e.target.value))}
              style={{ flex: 1, accentColor: 'var(--accent)' }}
              aria-label="Geser posisi preview"
            />
            <span className="timecode">{formatTimePrecise(currentTime)}</span>
          </div>

          <div className="row-between">
            <span className="xs mono muted">Total: {totalDuration.toFixed(1)}s · 9:16 · {template.name}</span>
            <button
              type="button"
              className={`chip ${showGuides ? 'active' : ''}`}
              style={{ padding: '4px 8px', fontSize: 11, whiteSpace: 'nowrap', flexShrink: 0 }}
              onClick={() => setShowGuides((g) => !g)}
            >
              <Eye size={11} style={{ verticalAlign: -1, marginRight: 4 }} /> Zona Aman
            </button>
          </div>
        </div>
      </section>

      {/* Template Quick Switcher */}
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Gaya Visual Aktif</h2>
          <span className="panel-kicker">WYSIWYG</span>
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

      {/* Editor Tabs: Timeline / Subtitle / Narasi */}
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
            {totalDuration < 60 && (
              <div className="notice warn">
                <AlertTriangle size={15} />
                <div>Durasi terpilih saat ini <strong>{totalDuration.toFixed(1)} dtk</strong> (&lt; 60 dtk). Aktifkan segmen tambahan atau gunakan video sumber lebih panjang.</div>
              </div>
            )}
            {segments.map((seg, idx) => (
              <div key={seg.id} className={`segment-row ${seg.included ? '' : 'excluded'}`}>
                <div className="segment-top">
                  <label className="segment-title" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={seg.included}
                      onChange={() => toggleSeg(seg.id)}
                      style={{ accentColor: 'var(--accent)', width: 15, height: 15 }}
                    />
                    <span>{seg.label}</span>
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span className="status-chip">{seg.score}</span>
                    <button type="button" className="btn btn-ghost btn-sm" style={{ padding: 4 }} onClick={() => moveSeg(idx, -1)} disabled={idx === 0} aria-label="Geser naik"><ArrowUp size={13} /></button>
                    <button type="button" className="btn btn-ghost btn-sm" style={{ padding: 4 }} onClick={() => moveSeg(idx, 1)} disabled={idx === segments.length - 1} aria-label="Geser turun"><ArrowDown size={13} /></button>
                  </div>
                </div>
                <div className="row-between">
                  <span className="segment-meta">{formatTimePrecise(seg.start)} – {formatTimePrecise(seg.end)} ({seg.duration.toFixed(1)}s)</span>
                  <span className="xs muted">{seg.reason}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {subTab === 'subtitle' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="field">
              <label className="field-label" htmlFor="edit-hook-text">Teks Kartu Hook (0–4.5 dtk)</label>
              <input
                id="edit-hook-text"
                className="input"
                value={hookText}
                onChange={(e) => onChangeHookText(e.target.value)}
              />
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
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ padding: 0, fontFamily: 'var(--font-mono)', fontSize: 10.5, cursor: 'pointer', color: 'var(--accent)', border: 'none', background: 'none' }}
                      onClick={() => handleScrub(cue.start)}
                    >
                      {formatTimePrecise(cue.start)} → {formatTimePrecise(cue.end)} · {cue.source}
                    </button>
                    <button type="button" className="btn-ghost" style={{ padding: 2, border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }} onClick={() => removeCue(cue.id)} aria-label="Hapus subtitle">
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <input
                    className="input"
                    style={{ padding: '7px 9px', fontSize: 12.5 }}
                    value={cue.text}
                    onChange={(e) => updateCue(cue.id, { text: e.target.value })}
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {subTab === 'narration' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="field">
              <label className="field-label" htmlFor="edit-narration">Naskah Narasi (Editable)</label>
              <textarea
                id="edit-narration"
                className="textarea"
                style={{ minHeight: 110 }}
                value={narrationScript}
                onChange={(e) => onChangeNarration(e.target.value)}
              />
            </div>

            <div className="btn-row">
              <button
                id="btn-record-vo"
                type="button"
                className={`btn btn-sm ${recordingVo ? 'btn-primary' : ''}`}
                onClick={toggleVoiceoverRecord}
              >
                {recordingVo ? <Square size={13} fill="currentColor" /> : <Mic size={13} />}
                {recordingVo ? 'Stop Rekam' : 'Rekam Voiceover'}
              </button>
              <button
                id="btn-tts-preview"
                type="button"
                className="btn btn-sm"
                onClick={toggleTtsPreview}
              >
                <Volume2 size={13} /> {speakingTts ? 'Stop TTS' : 'Uji Baca (TTS)'}
              </button>
            </div>

            <div className="xs muted">
              Catatan jujur: Uji baca TTS browser hanya untuk preview suara; agar suara narasi masuk ke file MP4 akhir, gunakan <strong>Rekam Voiceover</strong> lewat mikrofon.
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
                  <span className="xs ok" style={{ color: 'var(--ok)', fontWeight: 600 }}>Voiceover terekam (siap dicampur ke MP4)</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => onSetVoiceover(null)}>
                    <Trash2 size={12} /> Hapus
                  </button>
                </div>
                <audio controls src={voiceoverUrl} style={{ width: '100%', height: 34 }} />
              </div>
            )}

            <div className="field">
              <div className="field-label">
                <span>Volume Audio Sumber</span>
                <span className="mono">{Math.round(sourceVolume * 100)}%</span>
              </div>
              <input type="range" min={0} max={1} step={0.05} value={sourceVolume} onChange={(e) => onChangeSourceVolume(Number(e.target.value))} style={{ accentColor: 'var(--accent)' }} />
            </div>

            {voiceoverUrl && (
              <div className="field">
                <div className="field-label">
                  <span>Volume Voiceover</span>
                  <span className="mono">{Math.round(voiceoverVolume * 100)}%</span>
                </div>
                <input type="range" min={0.2} max={1.5} step={0.05} value={voiceoverVolume} onChange={(e) => onChangeVoiceoverVolume(Number(e.target.value))} style={{ accentColor: 'var(--accent)' }} />
              </div>
            )}
          </div>
        )}
      </section>

      {/* Persetujuan Pengguna Sebelum Ekspor */}
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Persetujuan Sebelum Ekspor</h2>
          {isApproved && <span className="status-chip ok"><CheckCircle2 size={12} /> Disetujui</span>}
        </div>
        <div className="checklist">
          <label className="check-item">
            <input
              id="chk-copyright"
              type="checkbox"
              checked={copyrightConfirmed}
              onChange={(e) => onToggleCopyright(e.target.checked)}
            />
            <span>Saya memiliki izin/hak pakai atas video sumber ini dan konten sudah memiliki nilai tambah orisinal.</span>
          </label>
          <label className="check-item">
            <input
              id="chk-approve"
              type="checkbox"
              checked={isApproved}
              onChange={(e) => onToggleApprove(e.target.checked)}
            />
            <span>Saya telah meninjau preview 9:16, subtitle, dan durasi ({totalDuration.toFixed(1)} dtk) dan menyetujui untuk dirender ke MP4.</span>
          </label>
        </div>

        <button
          id="btn-go-export"
          className="btn btn-ok btn-full"
          disabled={!isApproved || !copyrightConfirmed || totalDuration <= 0.5}
          onClick={onGoExport}
        >
          Lanjut ke Rendering MP4 <ArrowRight size={16} />
        </button>
      </section>
    </>
  );
}

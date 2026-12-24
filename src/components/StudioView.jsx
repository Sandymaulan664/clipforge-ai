import { useRef, useState } from 'react';
import {
  Upload,
  Video,
  Plus,
  X,
  Play,
  Mic,
  MicOff,
  FileText,
  FlaskConical,
  AlertTriangle,
  Loader2,
  Trash2,
} from 'lucide-react';
import { CONTENT_CATEGORIES } from '../engine/contentEngine';
import { formatBytes, formatTime } from '../engine/deviceCheck';
import { generateSyntheticSampleVideo } from '../engine/sampleGenerator';

export default function StudioView({
  sourceFile,
  sourceUrl,
  sourceMeta,
  sourceError,
  onSelectSourceFile,
  onClearSource,
  preferences,
  onChangePreferences,
  transcriptRaw,
  onChangeTranscript,
  references,
  onAddReference,
  onRemoveReference,
  refBusy,
  isAnalyzing,
  onRunAutoPipeline,
  capabilities,
}) {
  const fileInputRef = useRef(null);
  const refInputRef = useRef(null);
  const transcriptFileRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [dictateError, setDictateError] = useState(null);
  const recognitionRef = useRef(null);
  const [generatingSample, setGeneratingSample] = useState(false);
  const [sampleProgress, setSampleProgress] = useState({ pct: 0, text: '' });

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer?.files?.[0];
    if (f) onSelectSourceFile(f);
  };

  const handleTranscriptFile = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const text = await f.text();
    onChangeTranscript(text);
    e.target.value = '';
  };

  const toggleDictation = () => {
    if (dictating && recognitionRef.current) {
      recognitionRef.current.stop();
      setDictating(false);
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setDictateError('Dikte suara browser tidak tersedia di perangkat ini. Anda bisa menempel teks atau mengimpor file .SRT/.VTT.');
      return;
    }
    setDictateError(null);
    const rec = new SR();
    rec.lang = preferences.language === 'en' ? 'en-US' : 'id-ID';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      let appended = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        if (ev.results[i].isFinal) {
          appended += ev.results[i][0].transcript + ' ';
        }
      }
      if (appended) {
        onChangeTranscript((prev) => (prev ? prev.trim() + ' ' : '') + appended.trim());
      }
    };
    rec.onerror = (ev) => {
      setDictateError(`Dikte berhenti: ${ev.error || 'izin mikrofon ditolak'}.`);
      setDictating(false);
    };
    rec.onend = () => setDictating(false);
    recognitionRef.current = rec;
    try {
      rec.start();
      setDictating(true);
    } catch (err) {
      setDictateError(err.message);
      setDictating(false);
    }
  };

  const handleCreateSample = async (dur) => {
    setGeneratingSample(true);
    setSampleProgress({ pct: 0, text: `Menyiapkan video uji ${dur} dtk...` });
    try {
      const res = await generateSyntheticSampleVideo({
        durationSec: dur,
        onProgress: (p, text) => setSampleProgress({ pct: Math.round(p * 100), text }),
      });
      await onSelectSourceFile(res.file);
      onChangeTranscript(res.transcript);
      onChangePreferences({
        ...preferences,
        topic: res.topic,
        category: 'Sains dan teknologi',
        originalAngle: 'Menghubungkan konsep hamburan Rayleigh dengan pengalaman sehari-hari saat melihat langit siang dan senja.',
      });
    } catch (err) {
      setDictateError(`Gagal membuat video uji: ${err.message}`);
    } finally {
      setGeneratingSample(false);
    }
  };

  return (
    <>
      <div className="view-header">
        <h1>Mode Otomatis</h1>
        <p>Masukkan video & preferensi konten. Seluruh analisis, konsep, subtitle, timeline, hingga MP4 diproses langsung di HP tanpa API berbayar.</p>
      </div>

      {/* Tahap 1: Import Video Sumber */}
      <section className="panel" aria-labelledby="panel-import-title">
        <div className="panel-header">
          <h2 id="panel-import-title" className="panel-title">
            <Video size={16} /> Video Sumber
          </h2>
          {sourceFile && (
            <button id="btn-clear-source" className="btn btn-ghost btn-sm" onClick={onClearSource}>
              <Trash2 size={14} /> Ganti
            </button>
          )}
        </div>

        <input
          ref={fileInputRef}
          id="input-source-video"
          type="file"
          accept="video/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onSelectSourceFile(f);
            e.target.value = '';
          }}
        />

        {!sourceFile ? (
          <>
            <div
              id="dropzone-video"
              className={`dropzone ${dragging ? 'dragging' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click(); }}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
            >
              <div className="dropzone-icon">
                <Upload size={22} />
              </div>
              <div className="dropzone-title">Pilih Video dari Galeri HP</div>
              <div className="dropzone-hint">MP4, WebM, MOV · Target durasi 60–180 detik (9:16)</div>
            </div>

            {generatingSample ? (
              <div className="notice">
                <Loader2 size={16} className="spin" />
                <div style={{ flex: 1 }}>
                  <div style={{ marginBottom: 6, color: 'var(--text-primary)' }}>{sampleProgress.text}</div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${sampleProgress.pct}%` }} />
                  </div>
                </div>
              </div>
            ) : (
              <div className="btn-row">
                <button
                  id="btn-sample-65s"
                  className="btn btn-sm"
                  style={{ whiteSpace: 'nowrap' }}
                  onClick={() => handleCreateSample(65)}
                  title="Buat video uji sintetis 65 detik langsung di browser"
                >
                  <FlaskConical size={14} /> Uji 65 dtk
                </button>
                <button
                  id="btn-sample-20s"
                  className="btn btn-sm"
                  style={{ whiteSpace: 'nowrap' }}
                  onClick={() => handleCreateSample(20)}
                  title="Uji peringatan guard durasi minimum < 60 detik"
                >
                  <AlertTriangle size={14} /> Guard &lt; 60 dtk
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="source-preview-wrap">
            {sourceUrl && (
              <video
                id="source-video-preview"
                className="source-video"
                src={sourceUrl}
                controls
                playsInline
                preload="metadata"
              />
            )}
            <div className="meta-strip">
              <div className="meta-cell">
                <span className="meta-label">Durasi</span>
                <span className="meta-val" style={{ color: sourceMeta?.duration < 60 ? 'var(--warn)' : 'var(--ok)' }}>
                  {sourceMeta ? formatTime(sourceMeta.duration) : '--:--'}
                </span>
              </div>
              <div className="meta-cell">
                <span className="meta-label">Resolusi</span>
                <span className="meta-val">
                  {sourceMeta ? `${sourceMeta.width}×${sourceMeta.height}` : '--'}
                </span>
              </div>
              <div className="meta-cell">
                <span className="meta-label">Ukuran</span>
                <span className="meta-val">{formatBytes(sourceFile.size)}</span>
              </div>
            </div>
            <div className="xs mono muted" style={{ wordBreak: 'break-all' }}>{sourceFile.name}</div>
            {sourceMeta && sourceMeta.duration < 60 && (
              <div className="notice warn">
                <AlertTriangle size={16} />
                <div>
                  Video berdurasi <strong>{sourceMeta.duration.toFixed(1)} detik</strong> (kurang dari 60 dtk). Anda tetap dapat menganalisis, tetapi sistem akan menampilkan peringatan & rekomendasi tanpa mengulang adegan.
                </div>
              </div>
            )}
          </div>
        )}

        {sourceError && (
          <div className="notice err">
            <AlertTriangle size={16} />
            <div>{sourceError}</div>
          </div>
        )}
      </section>

      {/* Preferensi Konten */}
      <section className="panel" aria-labelledby="panel-pref-title">
        <div className="panel-header">
          <h2 id="panel-pref-title" className="panel-title">Preferensi Konten</h2>
          <span className="panel-kicker">Nilai Tambah</span>
        </div>

        <div className="field">
          <span className="field-label">Kategori Prioritas</span>
          <div className="chip-grid" role="group" aria-label="Pilih kategori konten">
            {CONTENT_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`chip ${preferences.category === cat ? 'active' : ''}`}
                onClick={() => onChangePreferences({ ...preferences, category: cat })}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label className="field-label" htmlFor="input-topic">Topik Utama Video</label>
          <input
            id="input-topic"
            className="input"
            type="text"
            placeholder="Contoh: Cara kerja satelit GPS mengorbit bumi"
            value={preferences.topic}
            onChange={(e) => onChangePreferences({ ...preferences, topic: e.target.value })}
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="input-angle">Sudut Penyampaian Orisinal (Opsional)</label>
          <textarea
            id="input-angle"
            className="textarea"
            style={{ minHeight: 62 }}
            placeholder="Apa nilai tambah atau sudut pandang berbeda yang ingin disampaikan?"
            value={preferences.originalAngle}
            onChange={(e) => onChangePreferences({ ...preferences, originalAngle: e.target.value })}
          />
        </div>

        <div className="field">
          <div className="field-label">
            <label htmlFor="input-target-duration">Target Durasi Output (9:16)</label>
            <span className="mono" style={{ color: 'var(--text-primary)' }}>{preferences.targetDuration} detik</span>
          </div>
          <div className="range-wrap">
            <span className="xs mono muted">60s</span>
            <input
              id="input-target-duration"
              type="range"
              min={60}
              max={180}
              step={5}
              value={preferences.targetDuration}
              onChange={(e) => onChangePreferences({ ...preferences, targetDuration: Number(e.target.value) })}
            />
            <span className="xs mono muted">180s</span>
          </div>
        </div>
      </section>

      {/* Transkrip / Subtitle Sumber (Jujur: tanpa klaim cloud Whisper) */}
      <section className="panel" aria-labelledby="panel-transcript-title">
        <div className="panel-header">
          <h2 id="panel-transcript-title" className="panel-title">
            <FileText size={16} /> Transkrip / Subtitle
          </h2>
          <span className="panel-kicker">Opsional</span>
        </div>
        <p className="xs sec">
          Agar akurat tanpa API berbayar, Anda dapat mengimpor file <strong>.SRT/.VTT</strong>, menempel teks, atau mendikte lewat mikrofon browser. Jika dikosongkan, sistem tidak akan mengarang ucapan.
        </p>

        <input
          ref={transcriptFileRef}
          type="file"
          accept=".srt,.vtt,.txt,text/plain"
          hidden
          onChange={handleTranscriptFile}
        />

        <div className="btn-row">
          <button
            id="btn-import-srt"
            type="button"
            className="btn btn-sm"
            onClick={() => transcriptFileRef.current?.click()}
          >
            <Upload size={14} /> Impor SRT/VTT
          </button>
          <button
            id="btn-dictate-transcript"
            type="button"
            className={`btn btn-sm ${dictating ? 'btn-primary' : ''}`}
            onClick={toggleDictation}
          >
            {dictating ? <MicOff size={14} /> : <Mic size={14} />}
            {dictating ? 'Hentikan Dikte' : 'Dikte Lokal'}
          </button>
        </div>

        {dictateError && (
          <div className="notice warn">
            <AlertTriangle size={15} />
            <div>{dictateError}</div>
          </div>
        )}

        <textarea
          id="input-transcript"
          className="textarea"
          placeholder="Tempel isi transkrip atau format .SRT/.VTT di sini..."
          value={transcriptRaw}
          onChange={(e) => onChangeTranscript(e.target.value)}
        />
      </section>

      {/* Slot Video Referensi (Maksimal 5 Slot) */}
      <section className="panel" aria-labelledby="panel-ref-title">
        <div className="panel-header">
          <h2 id="panel-ref-title" className="panel-title">Video Referensi Gaya</h2>
          <span className="panel-kicker">{references.length}/5 Slot</span>
        </div>
        <p className="xs sec">
          Unggah hingga 5 video contoh untuk dianalisis warna, kontras, & ritme potongannya. Hanya profil metrik + thumbnail yang disimpan agar hemat penyimpanan HP.
        </p>

        <input
          ref={refInputRef}
          id="input-ref-video"
          type="file"
          accept="video/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onAddReference(f);
            e.target.value = '';
          }}
        />

        <div className="ref-slots">
          {[0, 1, 2, 3, 4].map((slotIdx) => {
            const item = references[slotIdx];
            if (item) {
              return (
                <div key={item.id} className="ref-slot filled" title={`${item.name} · ${item.paceLabel} (${item.cutsPerMinute.toFixed(1)} potong/mnt)`}>
                  {item.thumbnailDataUrl && <img src={item.thumbnailDataUrl} alt={item.name} />}
                  <button
                    type="button"
                    className="ref-slot-remove"
                    onClick={() => onRemoveReference(item.id)}
                    aria-label={`Hapus referensi ${slotIdx + 1}`}
                  >
                    <X size={12} />
                  </button>
                  <div className="ref-slot-badge">{item.paceLabel}</div>
                </div>
              );
            }
            return (
              <button
                key={`empty-${slotIdx}`}
                type="button"
                className="ref-slot"
                disabled={refBusy || slotIdx > references.length}
                onClick={() => refInputRef.current?.click()}
                aria-label={`Tambah video referensi slot ${slotIdx + 1}`}
              >
                {refBusy && slotIdx === references.length ? (
                  <Loader2 size={16} className="spin" />
                ) : (
                  <Plus size={16} />
                )}
                <span>Ref {slotIdx + 1}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Primary Action */}
      <button
        id="btn-run-auto"
        className="btn btn-primary btn-full"
        disabled={!sourceFile || isAnalyzing}
        onClick={onRunAutoPipeline}
        style={{ padding: '14px 18px', fontSize: 15 }}
      >
        {isAnalyzing ? <Loader2 size={18} className="spin" /> : <Play size={18} fill="currentColor" />}
        {isAnalyzing ? 'Menganalisis Video...' : 'Jalankan Mode Otomatis (10 Tahap)'}
      </button>

      {capabilities && !capabilities.canExportMp4WebCodecs && (
        <div className="notice warn">
          <AlertTriangle size={16} />
          <div>
            Browser ini tidak mendukung WebCodecs H.264. Ekspor akan menggunakan <strong>MediaRecorder</strong> fallback. Di Chrome Android 16 (POCO X6), WebCodecs MP4 tersedia penuh.
          </div>
        </div>
      )}
    </>
  );
}

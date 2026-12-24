import { useRef, useState } from 'react';
import {
  Upload,
  Plus,
  X,
  Play,
  Mic,
  MicOff,
  FileText,
  AlertTriangle,
  Loader2,
  Palette,
} from 'lucide-react';
import YouTubePanel from './YouTubePanel';

export default function StudioView({
  ytContext,
  onChangeYtContext,
  targetDuration,
  onChangeTargetDuration,
  transcriptRaw,
  onChangeTranscript,
  references,
  refError,
  onAddReference,
  onRemoveReference,
  refBusy,
  isAnalyzing,
  onRunAutoPipeline,
}) {
  const refInputRef = useRef(null);
  const transcriptFileRef = useRef(null);
  const [dictating, setDictating] = useState(false);
  const [dictateError, setDictateError] = useState(null);
  const recognitionRef = useRef(null);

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
    rec.lang = 'id-ID';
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

  return (
    <>
      <div className="view-header">
        <h1>Studio Analisis</h1>
        <p>Sumber utama menggunakan tautan YouTube resmi. Video referensi dari galeri HP hanya dipakai untuk menganalisis gaya editing.</p>
      </div>

      {/* 1. Sumber Video Utama: HANYA URL YouTube (resmi, tanpa pengunduhan) */}
      <YouTubePanel
        targetDuration={targetDuration}
        ytContext={ytContext}
        onChangeYtContext={onChangeYtContext}
      />

      {/* 2. Transkrip / Subtitle (Sah & Opsional) */}
      <section className="panel" aria-labelledby="panel-transcript-title">
        <div className="panel-header">
          <h2 id="panel-transcript-title" className="panel-title">
            <FileText size={16} /> Transkrip / Subtitle
          </h2>
          <span className="panel-kicker">Opsional</span>
        </div>
        <p className="xs sec">
          Impor file <strong>.SRT/.VTT</strong>, tempel transkrip resmi video YouTube, atau dikte lokal lewat mikrofon. Jika dikosongkan, sistem tidak akan mengarang isi transkrip.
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

      {/* 3. Video Referensi Template (Maks 5 Slot — HANYA ANALISIS GAYA!) */}
      <section className="panel" aria-labelledby="panel-ref-title">
        <div className="panel-header">
          <h2 id="panel-ref-title" className="panel-title">
            <Palette size={16} /> Video Referensi Template
          </h2>
          <span className="panel-kicker">{references.length}/5 Slot</span>
        </div>
        <p className="xs sec">
          Unggah hingga <strong>5 video referensi dari galeri HP</strong> khusus untuk menganalisis ritme potongan, subtitle, transisi, warna, framing, efek visual, dan animasi. <strong>Tidak digunakan sebagai video sumber untuk dipotong.</strong>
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
                <div
                  key={item.id}
                  className="ref-slot filled"
                  title={`${item.name} · ${item.paceLabel} (${item.cutsPerMinute.toFixed(1)} potong/mnt) · ${item.colorMood || ''}`}
                >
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

        {refError && (
          <div className="notice err">
            <AlertTriangle size={15} />
            <div>{refError}</div>
          </div>
        )}

        {references.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {references.map((r, i) => (
              <div key={r.id} className="segment-row" style={{ gap: 3, padding: '8px 10px' }}>
                <div className="row-between">
                  <span className="xs" style={{ fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    Ref {i + 1}: {r.name}
                  </span>
                  <span className="mono xs" style={{ color: 'var(--accent)', flexShrink: 0 }}>
                    {r.cutsPerMinute.toFixed(1)} cut/mnt
                  </span>
                </div>
                <div className="xs muted">
                  Warna: <strong>{r.colorMood || '-'}</strong> · Framing: <strong>{r.aspectLabel || '-'}</strong> (fokus {r.focusZone || 'Tengah'})
                </div>
                <div className="xs muted">
                  Transisi: {r.transitionHint || '-'} · Subtitle: {r.subtitleStyleHint || '-'} · Efek: {r.effectHint || '-'}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. Target Durasi Sederhana (60–180 dtk) */}
      <div className="panel" style={{ padding: '12px 14px', gap: 8 }}>
        <div className="field-label">
          <label htmlFor="input-target-duration">Target Durasi Shorts (9:16)</label>
          <span className="mono" style={{ color: 'var(--text-primary)' }}>{targetDuration} detik</span>
        </div>
        <div className="range-wrap">
          <span className="xs mono muted">60s</span>
          <input
            id="input-target-duration"
            type="range"
            min={60}
            max={180}
            step={5}
            value={targetDuration}
            onChange={(e) => onChangeTargetDuration(Number(e.target.value))}
          />
          <span className="xs mono muted">180s</span>
        </div>
      </div>

      {/* Primary Action */}
      <button
        id="btn-run-auto"
        className="btn btn-primary btn-full"
        disabled={!ytContext?.videoId || isAnalyzing}
        onClick={onRunAutoPipeline}
        style={{ padding: '14px 18px', fontSize: 15 }}
      >
        {isAnalyzing ? <Loader2 size={18} className="spin" /> : <Play size={18} fill="currentColor" />}
        {isAnalyzing ? 'Menganalisis Video & Referensi...' : 'Jalankan Analisis Otomatis (10 Tahap)'}
      </button>
    </>
  );
}

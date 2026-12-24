import { useEffect, useRef, useState } from 'react';
import {
  Download,
  Share2,
  Cpu,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Square,
  Trash2,
  Smartphone,
  ShieldCheck,
  HardDrive,
} from 'lucide-react';
import { formatBytes, formatTime } from '../engine/deviceCheck';
import { renderAndExportVideo } from '../engine/mp4Exporter';
import { getTemplateById } from '../engine/templates';

const POCO_X6_TESTS = [
  { id: 't1', label: 'Impor video 60–180 dtk dari galeri POCO X6 & metadata terbaca benar.' },
  { id: 't2', label: 'Uji video < 60 dtk memicu peringatan guard tanpa mengulang adegan.' },
  { id: 't3', label: 'Dua rekomendasi template berbeda tampil & bisa diganti di Preview.' },
  { id: 't4', label: 'Unggah 1–5 video referensi & profil gaya tersimpan di IndexedDB.' },
  { id: 't5', label: 'Preview 9:16 mulus, subtitle & voiceover sinkron tanpa lag.' },
  { id: 't6', label: 'Render 720p 30 FPS selesai, file MP4 valid tersimpan & terbuka di Galeri.' },
  { id: 't7', label: 'Uji tombol Batal render melepaskan RAM & perangkat tetap responsif.' },
  { id: 't8', label: 'Pasang PWA ke layar utama HyperOS & aplikasi tetap terbuka saat offline.' },
];

export default function ExportView({
  capabilities,
  sourceFile,
  analysis,
  segments,
  subtitleCues,
  selectedTemplateId,
  hookText,
  title,
  category,
  voiceoverBlob,
  sourceVolume,
  voiceoverVolume,
  reframeSettings,
  subtitleSettings,
  transition,
  isApproved,
  copyrightConfirmed,
  savedProjects,
  onDeleteProject,
  onClearAllData,
  testChecklist,
  onToggleTestCheck,
  onExportComplete,
  onGoPreview,
}) {
  const [resolution, setResolution] = useState('720p');
  const [speedMode, setSpeedMode] = useState('fast-1x');
  const [rendering, setRendering] = useState(false);
  const [progress, setProgress] = useState(null);
  const [renderError, setRenderError] = useState(null);
  const [output, setOutput] = useState(null);
  const [outputUrl, setOutputUrl] = useState(null);
  const [shareMsg, setShareMsg] = useState(null);
  const abortRef = useRef(null);

  useEffect(() => {
    return () => {
      if (outputUrl) URL.revokeObjectURL(outputUrl);
    };
  }, [outputUrl]);

  const includedSegments = segments.filter((s) => s.included);
  const totalDuration = includedSegments.reduce((a, s) => a + s.duration, 0);
  const template = getTemplateById(selectedTemplateId);
  const refAccent = analysis?.templateRecs?.primary?.template?.id === selectedTemplateId
    ? analysis?.templateRecs?.primary?.appliedRefAccent
    : null;

  const estMb = Math.round(((resolution === '1080p' ? 5.0 : 2.5) * Math.max(1, totalDuration)) / 8);

  const canRender = Boolean(sourceFile && analysis && isApproved && copyrightConfirmed && totalDuration > 0.5);

  const handleStartRender = async () => {
    if (!canRender) return;
    setRendering(true);
    setRenderError(null);
    setShareMsg(null);
    if (outputUrl) {
      URL.revokeObjectURL(outputUrl);
      setOutputUrl(null);
    }
    setOutput(null);
    setProgress({ phase: 'Memulai encoder cepat...', percent: 1 });

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await renderAndExportVideo({
        sourceFile,
        segments,
        subtitleCues,
        template,
        hookText,
        title,
        category,
        referenceAccent: refAccent,
        voiceoverBlob,
        sourceVolume,
        voiceoverVolume,
        reframeSettings,
        subtitleSettings,
        transition,
        resolution,
        speedMode,
        signal: controller.signal,
        onProgress: (p) => setProgress(p),
      });
      const url = URL.createObjectURL(result.blob);
      setOutput(result);
      setOutputUrl(url);
      setProgress({ phase: 'Selesai!', percent: 100, frame: result.fps * Math.round(result.duration) });
      onExportComplete?.(result);
    } catch (err) {
      setRenderError(err?.message || 'Rendering gagal. Coba ulangi dengan resolusi 720p.');
    } finally {
      setRendering(false);
      abortRef.current = null;
    }
  };

  const handleCancelRender = () => {
    abortRef.current?.abort();
  };

  const handleDownload = () => {
    if (!outputUrl || !output) return;
    const a = document.createElement('a');
    a.href = outputUrl;
    a.download = output.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleShare = async () => {
    if (!output) return;
    try {
      const file = new File([output.blob], output.fileName, { type: output.mimeType });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: title || 'CLIPFORGE AI Short',
        });
        setShareMsg('File berhasil dikirim ke menu Bagikan/Simpan Android.');
      } else {
        handleDownload();
        setShareMsg('Web Share tidak didukung di browser ini — file langsung diunduh.');
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setShareMsg(`Gagal membagikan: ${err.message}`);
      }
    }
  };

  return (
    <>
      <div className="view-header">
        <h1>Ekspor MP4 & Pengujian</h1>
        <p>Render cepat sequential (1× seek per segmen) + H.264 Baseline Ultrafast ramah POCO X6 (RAM 6–8 GB).</p>
      </div>

      {/* Capability Diagnostics */}
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title"><Cpu size={16} /> Kemampuan Perangkat</h2>
          <span className={`status-chip ${capabilities?.canExportMp4WebCodecs ? 'ok' : 'warn'}`}>
            {capabilities?.canExportMp4WebCodecs ? 'WebCodecs H.264' : 'Fallback Recorder'}
          </span>
        </div>
        <div className="meta-strip">
          <div className="meta-cell">
            <span className="meta-label">720p 30fps</span>
            <span className="meta-val" style={{ color: capabilities?.h264_720 ? 'var(--ok)' : 'var(--warn)' }}>
              {capabilities?.h264_720 ? 'Siap' : 'Fallback'}
            </span>
          </div>
          <div className="meta-cell">
            <span className="meta-label">1080p 30fps</span>
            <span className="meta-val" style={{ color: capabilities?.canRecommend1080 ? 'var(--ok)' : 'var(--text-muted)' }}>
              {capabilities?.canRecommend1080 ? 'Siap' : 'Terbatas'}
            </span>
          </div>
          <div className="meta-cell">
            <span className="meta-label">Audio AAC</span>
            <span className="meta-val" style={{ color: capabilities?.aacAudio ? 'var(--ok)' : 'var(--warn)' }}>
              {capabilities?.aacAudio ? 'Ya' : 'Tidak Ada'}
            </span>
          </div>
        </div>
        {capabilities?.storageQuotaMb && (
          <div className="xs mono muted" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <HardDrive size={12} /> Penyimpanan browser terpakai: {capabilities.storageUsedMb ?? 0} MB / {capabilities.storageQuotaMb} MB
          </div>
        )}
      </section>

      {/* Quality Check Pra-Ekspor (Adaptasi NalarKa) */}
      {(() => {
        const denseSub = subtitleCues.some((c) => {
          const d = Math.max(0.5, c.end - c.start);
          return (c.text || '').length / d > 24;
        });
        const faceChecked = reframeSettings?.faceStatus?.detected;
        const checks = [
          { ok: true, label: 'Rasio video vertikal 9:16' },
          { ok: true, label: `Resolusi target ${resolution === '1080p' ? '1080×1920' : '720×1280'} @ 30 FPS` },
          {
            ok: totalDuration >= 60 && totalDuration <= 180,
            label: totalDuration >= 60 && totalDuration <= 180
              ? `Durasi valid (${Math.round(totalDuration)} dtk)`
              : `Durasi di luar standar 60–180 dtk (${Math.round(totalDuration)} dtk)`,
          },
          {
            ok: Boolean(capabilities?.aacAudio || speedMode === 'mediarecorder'),
            label: capabilities?.aacAudio
              ? 'Sinkronisasi audio AAC siap'
              : 'Audio AAC tidak tersedia di browser uji ini',
          },
          {
            ok: subtitleCues.length > 0 && !denseSub,
            label: subtitleCues.length === 0
              ? 'Subtitle belum tersedia'
              : denseSub
                ? 'Sebagian baris subtitle cukup padat (>24 kar/dtk)'
                : `Keterbacaan subtitle baik (${subtitleCues.length} baris)`,
          },
          {
            ok: Boolean(faceChecked || reframeSettings?.manualActive || reframeSettings?.mode === 'fit-blur'),
            label: faceChecked
              ? 'Posisi wajah terdeteksi & disesuaikan'
              : reframeSettings?.manualActive
                ? 'Posisi crop manual sudah diatur'
                : reframeSettings?.mode === 'fit-blur'
                  ? 'Mode Fit Blur menjaga seluruh frame aman'
                  : 'Cek posisi wajah/objek di Preview sebelum ekspor',
          },
          {
            ok: Boolean(capabilities?.canExportMp4WebCodecs || capabilities?.hasMediaRecorder),
            label: capabilities?.canExportMp4WebCodecs
              ? 'Encoder WebCodecs H.264 siap'
              : 'Fallback MediaRecorder siap',
          },
        ];
        const passCount = checks.filter((c) => c.ok).length;
        return (
          <section className="panel" id="panel-quality-check">
            <div className="panel-header">
              <h2 className="panel-title"><ShieldCheck size={16} /> Quality Check</h2>
              <span className={`status-chip ${passCount >= 6 ? 'ok' : 'warn'}`}>{passCount}/{checks.length} Lolos</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {checks.map((ck, i) => (
                <div key={i} className={`audit-item ${ck.ok ? 'pass' : 'warn'}`} style={{ padding: '6px 9px' }}>
                  {ck.ok ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
                  <span className="xs">{ck.label}</span>
                </div>
              ))}
            </div>
          </section>
        );
      })()}

      {/* Render Config */}
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Pengaturan Render</h2>
          <span className="panel-kicker">9:16 · 30 FPS</span>
        </div>

        <div className="btn-row">
          <button
            id="btn-res-720"
            type="button"
            className={`btn btn-sm ${resolution === '720p' ? 'btn-primary' : ''}`}
            style={{ whiteSpace: 'nowrap' }}
            onClick={() => setResolution('720p')}
            disabled={rendering}
          >
            720p (Aman)
          </button>
          <button
            id="btn-res-1080"
            type="button"
            className={`btn btn-sm ${resolution === '1080p' ? 'btn-primary' : ''}`}
            style={{ whiteSpace: 'nowrap' }}
            onClick={() => setResolution('1080p')}
            disabled={rendering}
          >
            1080p (Full HD)
          </button>
        </div>

        <div className="field">
          <span className="field-label">Mode Kecepatan (Anti-Lambat)</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
            <button
              id="btn-speed-1x"
              type="button"
              className={`btn btn-sm ${speedMode === 'fast-1x' ? 'btn-primary' : ''}`}
              style={{ padding: '7px 4px', fontSize: 11.5, whiteSpace: 'nowrap' }}
              onClick={() => setSpeedMode('fast-1x')}
              disabled={rendering}
            >
              Cepat 1×
            </button>
            <button
              id="btn-speed-2x"
              type="button"
              className={`btn btn-sm ${speedMode === 'turbo-2x' ? 'btn-primary' : ''}`}
              style={{ padding: '7px 4px', fontSize: 11.5, whiteSpace: 'nowrap' }}
              onClick={() => setSpeedMode('turbo-2x')}
              disabled={rendering}
            >
              Turbo 2×
            </button>
            <button
              id="btn-speed-rec"
              type="button"
              className={`btn btn-sm ${speedMode === 'mediarecorder' ? 'btn-primary' : ''}`}
              style={{ padding: '7px 4px', fontSize: 11.5, whiteSpace: 'nowrap' }}
              onClick={() => setSpeedMode('mediarecorder')}
              disabled={rendering}
            >
              Recorder
            </button>
          </div>
          <span className="xs muted">
            {speedMode === 'fast-1x' && 'Direkomendasikan untuk RAM 6 GB: decode berurutan 1× tanpa seek berulang, stabil & A/V sinkron.'}
            {speedMode === 'turbo-2x' && 'Mempercepat pemutaran hingga 2×; otomatis turun ke 1× jika antrean encoder/RAM penuh.'}
            {speedMode === 'mediarecorder' && 'Jalur hardware MediaRecorder langsung (1× durasi video), cocok jika WebCodecs melambat.'}
          </span>
        </div>

        {resolution === '1080p' && !capabilities?.canRecommend1080 && (
          <div className="notice warn">
            <AlertTriangle size={15} />
            <div>Perangkat/browser melaporkan keterbatasan untuk 1080p. Jika render gagal atau lambat, kembali ke <strong>720p</strong>.</div>
          </div>
        )}

        <div className="meta-strip">
          <div className="meta-cell">
            <span className="meta-label">Durasi</span>
            <span className="meta-val">{formatTime(totalDuration)}</span>
          </div>
          <div className="meta-cell">
            <span className="meta-label">Estimasi</span>
            <span className="meta-val">~{estMb} MB</span>
          </div>
          <div className="meta-cell">
            <span className="meta-label">Audio</span>
            <span className="meta-val" style={{ fontSize: 11.5 }}>
              {capabilities?.aacAudio
                ? (voiceoverBlob ? 'Asli+VO' : 'AAC')
                : 'Tanpa AAC'}
            </span>
          </div>
        </div>

        {!capabilities?.aacAudio && capabilities?.canExportMp4WebCodecs && (
          <div className="xs muted">
            Catatan jujur: Browser ini belum mendukung encoding AAC lewat WebCodecs sehingga MP4 dirender tanpa trek audio. Di Android Chrome 16 (POCO X6), audio AAC tersedia penuh.
          </div>
        )}

        {!canRender && (
          <div className="notice warn">
            <AlertTriangle size={16} />
            <div style={{ flex: 1 }}>
              Setujui preview & konfirmasi hak pakai di tab <strong>Preview</strong> terlebih dahulu sebelum merender.
              <div style={{ marginTop: 6 }}>
                <button className="btn btn-sm" onClick={onGoPreview}>Kembali ke Preview</button>
              </div>
            </div>
          </div>
        )}

        {rendering ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="row-between">
              <span className="small" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Loader2 size={14} className="spin" color="var(--accent)" />
                {progress?.phase || 'Merender...'}
              </span>
              <span className="mono small" style={{ color: 'var(--accent)', fontWeight: 600 }}>{progress?.percent ?? 0}%</span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progress?.percent ?? 0}%` }} />
            </div>
            <div className="row-between xs mono muted">
              <span>{progress?.fpsActual ? `${progress.fpsActual} fps` : ''}{progress?.heapUsedMb ? ` · RAM ${progress.heapUsedMb} MB` : ''}</span>
              <span>{progress?.etaSec != null ? `Sisa ~${progress.etaSec} dtk` : ''}</span>
            </div>
            <button id="btn-cancel-render" className="btn btn-sm" onClick={handleCancelRender}>
              <Square size={13} fill="currentColor" /> Batalkan Render
            </button>
          </div>
        ) : (
          <button
            id="btn-start-render"
            className="btn btn-primary btn-full"
            disabled={!canRender}
            onClick={handleStartRender}
            style={{ padding: '13px 16px' }}
          >
            <Download size={17} /> Render & Buat File {resolution === '1080p' ? '1080p' : '720p'} MP4
          </button>
        )}

        {renderError && (
          <div className="notice err">
            <AlertTriangle size={16} />
            <div>
              <div><strong>Rendering Gagal:</strong> {renderError}</div>
              <div className="btn-row" style={{ marginTop: 8 }}>
                <button className="btn btn-sm" onClick={handleStartRender}>
                  Coba Lagi
                </button>
                {resolution === '1080p' && (
                  <button className="btn btn-sm" onClick={() => setResolution('720p')}>
                    Beralih ke 720p Aman
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Hasil Render Terverifikasi */}
      {output && outputUrl && (
        <section className="panel" style={{ borderColor: 'rgba(47, 168, 115, 0.45)' }}>
          <div className="panel-header">
            <h2 className="panel-title" style={{ color: '#a4e4c7' }}>
              <ShieldCheck size={17} /> File Siap Disimpan
            </h2>
            <span className="status-chip ok">{output.container}</span>
          </div>

          {output.fallbackNotice && (
            <div className="notice warn">
              <AlertTriangle size={15} />
              <div>{output.fallbackNotice}</div>
            </div>
          )}

          <div style={{ width: '100%', maxWidth: 248, aspectRatio: '9 / 16', margin: '0 auto', borderRadius: 12, overflow: 'hidden', border: '1px solid var(--border-strong)', background: '#000' }}>
            <video
              id="rendered-video-output"
              src={outputUrl}
              controls
              playsInline
              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
            />
          </div>

          <div className="meta-strip">
            <div className="meta-cell">
              <span className="meta-label">Ukuran</span>
              <span className="meta-val">{formatBytes(output.size)}</span>
            </div>
            <div className="meta-cell">
              <span className="meta-label">Dimensi</span>
              <span className="meta-val">{output.width}×{output.height}</span>
            </div>
            <div className="meta-cell">
              <span className="meta-label">Header</span>
              <span className="meta-val" style={{ color: output.headerVerified ? 'var(--ok)' : 'var(--warn)' }}>
                {output.headerVerified ? `Valid` : 'Cek'}
              </span>
            </div>
          </div>

          <div className="xs mono muted">
            Engine: {output.engine} · Codec: {output.codec} · Box: {output.headerBox} · Waktu: {output.elapsedSec} dtk{output.avgFps ? ` (${output.avgFps} fps)` : ''}{output.seeksPerformed != null ? ` · Seek: ${output.seeksPerformed}×` : ''}
          </div>

          <div className="btn-row">
            <button id="btn-download-output" className="btn btn-ok" onClick={handleDownload}>
              <Download size={16} /> Simpan ke HP
            </button>
            <button id="btn-share-output" className="btn" onClick={handleShare}>
              <Share2 size={16} /> Bagikan
            </button>
          </div>

          {shareMsg && <div className="xs sec">{shareMsg}</div>}
        </section>
      )}

      {/* Riwayat Proyek Lokal */}
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Riwayat Proyek Lokal</h2>
          {savedProjects.length > 0 && (
            <button className="btn btn-ghost btn-sm" onClick={onClearAllData}>
              <Trash2 size={13} /> Bersihkan
            </button>
          )}
        </div>
        {savedProjects.length === 0 ? (
          <p className="xs muted">Belum ada riwayat proyek tersimpan di IndexedDB perangkat.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {savedProjects.slice(0, 6).map((p) => (
              <div key={p.id} className="segment-row">
                <div className="row-between">
                  <span className="small" style={{ fontWeight: 600 }}>{p.title || 'Proyek Tanpa Judul'}</span>
                  <button className="btn-ghost" style={{ padding: 2, border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }} onClick={() => onDeleteProject(p.id)} aria-label="Hapus proyek">
                    <Trash2 size={13} />
                  </button>
                </div>
                <div className="xs mono muted">
                  {p.category} · {p.duration ? `${p.duration}s` : '--'} · {p.resolution || 'draf'} · {new Date(p.updatedAt).toLocaleDateString('id-ID')}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Tahap 5: Checklist Uji Nyata POCO X6 Android 16 */}
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title"><Smartphone size={16} /> Checklist Uji POCO X6</h2>
          <span className="panel-kicker">
            {POCO_X6_TESTS.filter((t) => testChecklist[t.id]).length}/{POCO_X6_TESTS.length}
          </span>
        </div>
        <p className="xs sec">
          Centang setiap pengujian langsung pada perangkat POCO X6 (RAM 8 GB, Android 16 / HyperOS) untuk memastikan semua alur bekerja nyata.
        </p>
        <div className="checklist">
          {POCO_X6_TESTS.map((t) => (
            <label key={t.id} className="check-item">
              <input
                type="checkbox"
                checked={Boolean(testChecklist[t.id])}
                onChange={() => onToggleTestCheck(t.id)}
              />
              <span style={{ color: testChecklist[t.id] ? 'var(--ok)' : 'var(--text-secondary)' }}>
                {testChecklist[t.id] && <CheckCircle2 size={12} style={{ verticalAlign: -1, marginRight: 4 }} />}
                {t.label}
              </span>
            </label>
          ))}
        </div>
      </section>
    </>
  );
}

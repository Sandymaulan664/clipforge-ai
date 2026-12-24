import { useEffect, useRef, useState } from 'react';
import {
  Server,
  RefreshCw,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Download,
  XCircle,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import {
  cancelRenderJob,
  checkBackendHealth,
  createRenderJob,
  getDownloadUrl,
  getJobStatus,
  normalizeBackendUrl,
} from '../engine/backendClient';

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function BackendRenderPanel({
  backendUrl,
  onChangeBackendUrl,
  title,
  segments,
  subtitleCues,
  reframeSettings,
  transition,
}) {
  const [urlDraft, setUrlDraft] = useState(null);
  const effectiveUrl = urlDraft !== null ? urlDraft : (backendUrl || '');
  const [health, setHealth] = useState(null);
  const [healthState, setHealthState] = useState('idle'); // idle | checking | ok | error
  const [healthMsg, setHealthMsg] = useState('');

  const [sourceFile, setSourceFile] = useState(null);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [resolution, setResolution] = useState('720p');
  const [reframeMode, setReframeMode] = useState('fit-blur');

  const [job, setJob] = useState(null);
  const [jobToken, setJobToken] = useState(null);
  const [jobError, setJobError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const pollTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  const stopPolling = () => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const handleCheckHealth = async () => {
    const clean = normalizeBackendUrl(effectiveUrl);
    if (!clean) {
      setHealthState('error');
      setHealthMsg('Masukkan URL server backend terlebih dahulu (contoh: https://clipforge-backend.onrender.com).');
      return;
    }
    setHealthState('checking');
    setHealthMsg('Menghubungi server (jika sedang tidur, mungkin perlu ~30–60 dtk)...');
    setHealth(null);
    setUrlDraft(clean);
    onChangeBackendUrl(clean);

    try {
      const info = await checkBackendHealth(clean, 25000);
      setHealth(info);
      setHealthState('ok');
      setHealthMsg(
        info.ffmpeg_available
          ? `Siap! FFmpeg aktif · maks ${info.max_source_mb} MB · auto-hapus ${info.job_ttl_minutes} mnt.`
          : 'Server aktif, tetapi FFmpeg belum tersedia di lingkungan server ini.'
      );
    } catch (err) {
      setHealthState('error');
      setHealthMsg(err instanceof Error ? err.message : 'Gagal terhubung ke server backend.');
    }
  };

  const handleSelectFile = (e) => {
    const file = e.target.files?.[0] || null;
    setJobError('');
    if (!file) return;
    const maxMb = health?.max_source_mb || 60;
    if (file.size > maxMb * 1024 * 1024) {
      setJobError(`Ukuran file (${formatBytes(file.size)}) melebihi batas server (${maxMb} MB).`);
      return;
    }
    setSourceFile(file);
    setJob(null);
    setJobToken(null);
  };

  const startPolling = (baseUrl, jobId) => {
    stopPolling();
    pollTimerRef.current = setInterval(async () => {
      try {
        const st = await getJobStatus(baseUrl, jobId);
        setJob(st);
        if (['completed', 'failed', 'cancelled', 'expired'].includes(st.status)) {
          stopPolling();
        }
      } catch (err) {
        setJobError(err instanceof Error ? err.message : 'Gagal membaca status pekerjaan.');
        stopPolling();
      }
    }, 2500);
  };

  const handleStartRender = async () => {
    const clean = normalizeBackendUrl(effectiveUrl);
    setJobError('');
    if (!clean) {
      setJobError('Isi dan uji koneksi URL backend terlebih dahulu.');
      return;
    }
    if (!sourceFile) {
      setJobError('Pilih file video sumber milik Anda atau berizin terlebih dahulu.');
      return;
    }
    if (!rightsConfirmed) {
      setJobError('Centang konfirmasi kepemilikan/izin hak pakai sebelum mengirim render.');
      return;
    }

    const activeSegments = (segments || [])
      .filter((s) => s.included)
      .map((s) => ({ start: Number(s.start) || 0, end: Number(s.end) || 0 }))
      .filter((s) => s.end > s.start);

    const safeCues = (subtitleCues || [])
      .filter((c) => c.text && Number(c.end) > Number(c.start))
      .map((c) => ({
        start: Number(c.start) || 0,
        end: Number(c.end) || 0,
        text: String(c.text).trim(),
      }));

    const plan = {
      title: title || 'CLIPFORGE Short',
      resolution,
      reframe_mode: reframeMode,
      crop_x: typeof reframeSettings?.cropX === 'number' ? reframeSettings.cropX : 0.5,
      transition: transition === 'fade' ? 'fade' : 'cut',
      source_volume: 1.0,
      segments: activeSegments,
      subtitles: safeCues,
      rights_confirmed: true,
    };

    setSubmitting(true);
    try {
      const created = await createRenderJob(clean, sourceFile, plan);
      setJob(created);
      setJobToken(created.token || null);
      startPolling(clean, created.job_id);
    } catch (err) {
      setJobError(err instanceof Error ? err.message : 'Gagal mengirim pekerjaan render ke backend.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    const clean = normalizeBackendUrl(effectiveUrl);
    if (!job?.job_id || !clean) return;
    stopPolling();
    try {
      await cancelRenderJob(clean, job.job_id, jobToken);
      setJob((prev) => (prev ? { ...prev, status: 'cancelled', stage: 'Dibatalkan & file sementara dihapus.' } : null));
    } catch (err) {
      setJobError(err instanceof Error ? err.message : 'Gagal membatalkan pekerjaan.');
    }
  };

  const statusChip =
    healthState === 'checking'
      ? { cls: 'warn', text: 'Memeriksa...' }
      : healthState === 'ok' && health?.ffmpeg_available
        ? { cls: 'ok', text: 'Online + FFmpeg' }
        : healthState === 'ok'
          ? { cls: 'warn', text: 'Online (No FFmpeg)' }
          : healthState === 'error'
            ? { cls: 'err', text: 'Offline / Error' }
            : { cls: '', text: 'Belum Diatur' };

  const activeBase = normalizeBackendUrl(effectiveUrl);
  const downloadHref =
    job?.status === 'completed' && jobToken && activeBase
      ? getDownloadUrl(activeBase, job.job_id, jobToken)
      : null;

  const isBusy = submitting || (job && (job.status === 'queued' || job.status === 'processing'));

  return (
    <section className="panel" id="panel-backend-render">
      <div className="panel-header">
        <h2 className="panel-title"><Server size={16} /> Backend Python + FFmpeg</h2>
        <span id="backend-status-chip" className={`status-chip ${statusChip.cls}`}>{statusChip.text}</span>
      </div>

      <p className="xs muted" style={{ lineHeight: 1.45 }}>
        Opsional: hubungkan ke server <strong>FastAPI + FFmpeg</strong> gratis (Render Free / Railway Free) untuk rendering MP4 di server.
        Panduan deploy HP tersedia di <span className="mono">backend/README.md</span>.
      </p>

      <div className="field">
        <label className="field-label" htmlFor="input-backend-url">URL Server Backend (HTTPS)</label>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            id="input-backend-url"
            type="url"
            className="input mono"
            style={{ fontSize: 12, padding: '8px 10px' }}
            placeholder="https://clipforge-backend.onrender.com"
            value={effectiveUrl}
            onChange={(e) => setUrlDraft(e.target.value)}
          />
          <button
            id="btn-backend-health"
            type="button"
            className="btn btn-sm"
            style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            onClick={handleCheckHealth}
            disabled={healthState === 'checking'}
          >
            {healthState === 'checking' ? <Loader2 size={14} /> : <RefreshCw size={14} />} Cek
          </button>
        </div>
        {healthMsg && (
          <div className={`xs ${healthState === 'error' ? '' : 'muted'}`} style={{ color: healthState === 'error' ? 'var(--err)' : healthState === 'ok' && health?.ffmpeg_available ? 'var(--ok)' : undefined }}>
            {healthMsg}
          </div>
        )}
      </div>

      {health && (
        <div className="meta-strip">
          <div className="meta-cell">
            <span className="meta-label">Antrean</span>
            <span className="meta-val">{health.queue_length} job</span>
          </div>
          <div className="meta-cell">
            <span className="meta-label">Disk Bebas</span>
            <span className="meta-val">{health.disk_free_mb} MB</span>
          </div>
          <div className="meta-cell">
            <span className="meta-label">Auto-Hapus</span>
            <span className="meta-val">{health.job_ttl_minutes} mnt</span>
          </div>
        </div>
      )}

      <div className="divider" />

      <div className="notice warn" style={{ padding: '8px 10px' }}>
        <ShieldAlert size={16} />
        <div className="xs">
          <strong>Bukan pengunduh YouTube:</strong> URL YouTube Embed tidak dikirim ke server. Render MP4 hanya menerima <strong>file video sumber milik/berizin Anda</strong> (terpisah dari 5 video referensi gaya di tab Studio).
        </div>
      </div>

      <div className="field">
        <label className="field-label" htmlFor="input-backend-source">File Video Sumber Berizin (Opsional)</label>
        <label className="btn btn-sm btn-full" style={{ cursor: 'pointer', justifyContent: 'center' }}>
          <Upload size={14} />
          {sourceFile ? `${sourceFile.name} (${formatBytes(sourceFile.size)})` : `Pilih File Video (maks ${health?.max_source_mb || 60} MB)`}
          <input
            id="input-backend-source"
            type="file"
            accept="video/*"
            style={{ display: 'none' }}
            onChange={handleSelectFile}
            disabled={isBusy}
          />
        </label>
      </div>

      <div className="btn-row">
        <div className="field" style={{ flex: 1, minWidth: 110 }}>
          <label className="field-label" htmlFor="select-backend-res">Resolusi</label>
          <select
            id="select-backend-res"
            className="select"
            style={{ padding: '7px 9px', fontSize: 12 }}
            value={resolution}
            onChange={(e) => setResolution(e.target.value)}
            disabled={isBusy}
          >
            <option value="720p">720p (Hemat RAM)</option>
            <option value="1080p">1080p (Lebih Berat)</option>
          </select>
        </div>
        <div className="field" style={{ flex: 1, minWidth: 110 }}>
          <label className="field-label" htmlFor="select-backend-reframe">Reframe 9:16</label>
          <select
            id="select-backend-reframe"
            className="select"
            style={{ padding: '7px 9px', fontSize: 12 }}
            value={reframeMode}
            onChange={(e) => setReframeMode(e.target.value)}
            disabled={isBusy}
          >
            <option value="fit-blur">Fit Blur (Utuh)</option>
            <option value="cover">Cover (Crop)</option>
          </select>
        </div>
      </div>

      <label className="check-item" style={{ padding: '4px 0' }}>
        <input
          id="chk-backend-rights"
          type="checkbox"
          checked={rightsConfirmed}
          onChange={(e) => setRightsConfirmed(e.target.checked)}
          disabled={isBusy}
        />
        <span className="xs">
          Saya memiliki atau mendapat izin sah untuk mengolah file video sumber ini.
        </span>
      </label>

      {jobError && (
        <div className="notice err" style={{ padding: '8px 10px' }}>
          <AlertTriangle size={15} />
          <span className="xs">{jobError}</span>
        </div>
      )}

      {!isBusy ? (
        <button
          id="btn-backend-render"
          type="button"
          className="btn btn-primary btn-full"
          disabled={!sourceFile || !rightsConfirmed || !activeBase}
          onClick={handleStartRender}
        >
          <Server size={15} /> Kirim Render MP4 ke Backend
        </button>
      ) : (
        <button
          id="btn-backend-cancel"
          type="button"
          className="btn btn-full"
          onClick={handleCancel}
        >
          <XCircle size={15} /> Batalkan &amp; Hapus File Sementara
        </button>
      )}

      {job && (
        <div className="segment-row" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="row-between">
            <span className="xs mono" style={{ fontWeight: 600 }}>Job #{job.job_id}</span>
            <span className={`status-chip ${job.status === 'completed' ? 'ok' : job.status === 'failed' || job.status === 'cancelled' ? 'err' : 'warn'}`}>
              {job.status} · {job.percent}%
            </span>
          </div>
          <div style={{ width: '100%', height: 6, borderRadius: 99, background: 'var(--bg-elevated)', overflow: 'hidden' }}>
            <div
              style={{
                width: `${Math.max(2, Math.min(100, job.percent || 0))}%`,
                height: '100%',
                background: job.status === 'completed' ? 'var(--ok)' : job.status === 'failed' ? 'var(--err)' : 'var(--accent)',
                transition: 'width 0.25s ease',
              }}
            />
          </div>
          <span className="xs muted">{job.stage}{job.queue_position > 0 && job.status === 'queued' ? ` (Posisi antrean: ${job.queue_position})` : ''}</span>

          {job.error && <span className="xs" style={{ color: 'var(--err)' }}>{job.error}</span>}

          {job.status === 'completed' && downloadHref && (
            <>
              <div className="xs mono muted">
                <CheckCircle2 size={12} style={{ verticalAlign: -2, marginRight: 4, color: 'var(--ok)' }} />
                {job.width}×{job.height} · {job.duration_sec}s · {formatBytes(job.output_size_bytes)}
              </div>
              <a
                id="btn-backend-download"
                href={downloadHref}
                download={job.output_filename || 'clipforge-short.mp4'}
                className="btn btn-ok btn-full"
                style={{ textDecoration: 'none', justifyContent: 'center' }}
              >
                <Download size={15} /> Unduh Hasil MP4
              </a>
              <span className="xs muted">
                File sementara di server akan dibersihkan otomatis setelah TTL berakhir.
              </span>
            </>
          )}
        </div>
      )}
    </section>
  );
}

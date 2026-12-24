import {
  Download,
  FileJson,
  FileText,
  Subtitles,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Smartphone,
  ShieldCheck,
  Ban,
} from 'lucide-react';
import { formatTime } from '../engine/deviceCheck';
import { buildProductionBriefText, buildSrtFromCues } from '../engine/youtubeHelper';
import BackendRenderPanel from './BackendRenderPanel';

const POCO_X6_TESTS = [
  { id: 't1', label: 'Muat URL YouTube & putar di YouTube Embedded Player resmi.' },
  { id: 't2', label: 'Metadata judul, channel, dan durasi tampil sesuai video.' },
  { id: 't3', label: 'Unggah 1–5 video referensi gaya dari galeri (bukan video sumber).' },
  { id: 't4', label: 'Gaya A (mendekati referensi) & Gaya B (alternatif kreatif) muncul.' },
  { id: 't5', label: 'Kandidat klip 4 skor, Smart Subtitle, Undo/Redo, & trim berfungsi.' },
  { id: 't6', label: 'Ekspor file .SRT, .JSON, & ringkasan .TXT terunduh dengan benar.' },
  { id: 't7', label: 'PWA terpasang di layar utama HyperOS & terbuka tanpa error.' },
  { id: 't8', label: 'Opsional: uji koneksi & render MP4 melalui backend Python + FFmpeg.' },
];

function triggerDownload(content, fileName, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ExportView({
  ytContext,
  analysis,
  segments,
  subtitleCues,
  selectedTemplateId,
  hookText,
  title,
  category,
  narrationScript,
  reframeSettings,
  subtitleSettings,
  transition,
  originalityReport,
  savedProjects,
  onDeleteProject,
  onClearAllData,
  testChecklist,
  onToggleTestCheck,
  onGoStudio,
  backendUrl,
  onChangeBackendUrl,
}) {
  const includedSegments = segments.filter((s) => s.included);
  const totalDuration = includedSegments.reduce((a, s) => a + s.duration, 0);
  const slug = (title || 'clipforge-plan')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32) || 'plan';

  const handleDownloadSrt = () => {
    const srt = buildSrtFromCues(subtitleCues);
    triggerDownload(srt, `clipforge-${slug}.srt`, 'text/plain;charset=utf-8');
  };

  const handleDownloadJson = () => {
    const payload = {
      app: 'CLIPFORGE AI',
      sourceType: 'youtube-embed',
      youtube: {
        videoId: ytContext?.videoId || null,
        url: ytContext?.rawUrl || null,
        title: ytContext?.title || null,
        author: ytContext?.author || null,
        durationSec: ytContext?.durationSec || 0,
      },
      detected: analysis?.detected || null,
      selectedTemplateId,
      templateRecommendations: {
        A: analysis?.templateRecs?.primary ? {
          label: analysis.templateRecs.primary.label,
          name: analysis.templateRecs.primary.template.name,
          score: analysis.templateRecs.primary.score,
          reason: analysis.templateRecs.primary.reason,
        } : null,
        B: analysis?.templateRecs?.alternative ? {
          label: analysis.templateRecs.alternative.label,
          name: analysis.templateRecs.alternative.template.name,
          score: analysis.templateRecs.alternative.score,
          reason: analysis.templateRecs.alternative.reason,
        } : null,
      },
      referenceStyleSummary: analysis?.templateRecs?.referenceSummary || null,
      segments: includedSegments,
      hookText,
      narrationScript,
      subtitleCues,
      reframeSettings,
      subtitleSettings,
      transition,
      originalityReport,
      note: 'YouTube Embedded Player tidak menyediakan file video untuk rendering MP4.',
    };
    triggerDownload(JSON.stringify(payload, null, 2), `clipforge-${slug}-paket.json`, 'application/json;charset=utf-8');
  };

  const handleDownloadTxt = () => {
    const txt = buildProductionBriefText({
      ytContext,
      title,
      category,
      segments,
      hookText,
      narrationScript,
      templateRecs: analysis?.templateRecs,
      selectedTemplateId,
      originalityReport,
      subtitleCues,
    });
    triggerDownload(txt, `clipforge-${slug}-rencana.txt`, 'text/plain;charset=utf-8');
  };

  // Quality Check jujur (tanpa klaim MP4 tersedia dari YouTube Embed!)
  const denseSub = subtitleCues.some((c) => {
    const d = Math.max(0.5, c.end - c.start);
    return (c.text || '').length / d > 24;
  });

  const checks = [
    { ok: Boolean(ytContext?.videoId), label: ytContext?.videoId ? `Sumber YouTube valid (${ytContext.videoId})` : 'URL YouTube belum dimuat' },
    { ok: true, label: 'Target rasio rencana 9:16 vertikal' },
    {
      ok: totalDuration >= 60 && totalDuration <= 180,
      label: totalDuration >= 60 && totalDuration <= 180
        ? `Durasi kandidat valid (${Math.round(totalDuration)} dtk)`
        : `Durasi di luar 60–180 dtk (${Math.round(totalDuration)} dtk)`,
    },
    {
      ok: Boolean(analysis?.templateRecs?.referenceSummary),
      label: analysis?.templateRecs?.referenceSummary
        ? `Gaya dianalisis dari ${analysis.templateRecs.referenceSummary.count} video referensi`
        : 'Belum ada video referensi gaya (memakai default kategori)',
    },
    {
      ok: subtitleCues.length > 0 && !denseSub,
      label: subtitleCues.length === 0
        ? 'Subtitle belum tersedia (impor SRT/VTT jika perlu)'
        : denseSub
          ? 'Sebagian baris subtitle cukup padat (>24 kar/dtk)'
          : `Keterbacaan subtitle baik (${subtitleCues.length} baris)`,
    },
    {
      ok: false,
      label: 'File video sumber untuk rendering MP4 tidak tersedia dari YouTube Embed',
    },
  ];
  const passCount = checks.filter((c) => c.ok).length;

  return (
    <>
      <div className="view-header">
        <h1>Ekspor &amp; Paket Edit</h1>
        <p>Unduh rencana edit, timestamp, subtitle `.SRT`, dan rekomendasi gaya A/B secara sah.</p>
      </div>

      {/* Peringatan Jujur Mengenai Rendering MP4 */}
      <div id="notice-no-mp4-youtube" className="notice warn">
        <AlertTriangle size={18} />
        <div>
          <strong>Rendering MP4 Tidak Tersedia untuk YouTube Embed:</strong><br />
          YouTube Embedded Player <strong>tidak menyediakan file video</strong> untuk proses pemotongan atau rendering MP4 lokal. CLIPFORGE AI tidak melakukan pengunduhan atau ekstraksi video YouTube tanpa izin.
        </div>
      </div>

      {/* Quality Check */}
      <section className="panel" id="panel-quality-check">
        <div className="panel-header">
          <h2 className="panel-title"><ShieldCheck size={16} /> Quality Check</h2>
          <span className={`status-chip ${passCount >= 5 ? 'ok' : 'warn'}`}>{passCount}/{checks.length} Lolos</span>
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

      {/* Ekspor Paket Edit Sah (Berfungsi Nyata!) */}
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title"><Download size={16} /> Unduh Hasil Analisis</h2>
          <span className="panel-kicker">Aktif</span>
        </div>

        {!analysis ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p className="xs muted">Jalankan analisis di tab Studio terlebih dahulu untuk mengunduh paket edit.</p>
            <button className="btn btn-primary btn-sm" onClick={onGoStudio}>Buka Studio</button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="meta-strip">
              <div className="meta-cell">
                <span className="meta-label">Durasi</span>
                <span className="meta-val">{formatTime(totalDuration)}</span>
              </div>
              <div className="meta-cell">
                <span className="meta-label">Segmen</span>
                <span className="meta-val">{includedSegments.length} klip</span>
              </div>
              <div className="meta-cell">
                <span className="meta-label">Subtitle</span>
                <span className="meta-val">{subtitleCues.length}</span>
              </div>
            </div>

            <button id="btn-export-srt" type="button" className="btn btn-primary btn-full" disabled={subtitleCues.length === 0} onClick={handleDownloadSrt}>
              <Subtitles size={16} /> Unduh Subtitle (.SRT)
            </button>
            <div className="btn-row">
              <button id="btn-export-json" type="button" className="btn btn-sm" onClick={handleDownloadJson}>
                <FileJson size={15} /> Paket Edit (.JSON)
              </button>
              <button id="btn-export-txt" type="button" className="btn btn-sm" onClick={handleDownloadTxt}>
                <FileText size={15} /> Ringkasan (.TXT)
              </button>
            </div>

            <div className="divider" />

            <button
              id="btn-mp4-disabled"
              type="button"
              className="btn btn-full"
              disabled
              title="YouTube Embedded Player tidak menyediakan file video untuk rendering MP4."
            >
              <Ban size={15} /> Render MP4 Dinonaktifkan (Sumber YouTube Embed)
            </button>
            <div className="xs muted">
              Gunakan file <strong>.SRT</strong>, <strong>.JSON</strong>, atau <strong>.TXT</strong> di atas untuk melanjutkan editing pada video sumber yang sah milik Anda atau berizin.
            </div>
          </div>
        )}
      </section>

      {/* Backend Python + FFmpeg (Opsional) */}
      <BackendRenderPanel
        backendUrl={backendUrl}
        onChangeBackendUrl={onChangeBackendUrl}
        title={title}
        segments={segments}
        subtitleCues={subtitleCues}
        reframeSettings={reframeSettings}
        transition={transition}
      />

      {/* Riwayat Proyek Lokal */}
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Riwayat Analisis Lokal</h2>
          {savedProjects.length > 0 && (
            <button className="btn btn-ghost btn-sm" onClick={onClearAllData}>
              <Trash2 size={13} /> Bersihkan
            </button>
          )}
        </div>
        {savedProjects.length === 0 ? (
          <p className="xs muted">Belum ada riwayat analisis tersimpan di IndexedDB perangkat.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {savedProjects.slice(0, 6).map((p) => (
              <div key={p.id} className="segment-row">
                <div className="row-between">
                  <span className="small" style={{ fontWeight: 600 }}>{p.title || 'Analisis Tanpa Judul'}</span>
                  <button className="btn-ghost" style={{ padding: 2, border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }} onClick={() => onDeleteProject(p.id)} aria-label="Hapus proyek">
                    <Trash2 size={13} />
                  </button>
                </div>
                <div className="xs mono muted">
                  {p.category} · {p.duration ? `${p.duration}s` : '--'} · {p.resolution || 'rencana'} · {new Date(p.updatedAt).toLocaleDateString('id-ID')}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Checklist POCO X6 */}
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title"><Smartphone size={16} /> Checklist Uji POCO X6</h2>
          <span className="panel-kicker">
            {POCO_X6_TESTS.filter((t) => testChecklist[t.id]).length}/{POCO_X6_TESTS.length}
          </span>
        </div>
        <div className="checklist">
          {POCO_X6_TESTS.map((t) => (
            <label key={t.id} className="check-item">
              <input type="checkbox" checked={Boolean(testChecklist[t.id])} onChange={() => onToggleTestCheck(t.id)} />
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

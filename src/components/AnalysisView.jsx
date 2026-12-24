import { useEffect, useRef } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Clock,
  ShieldCheck,
  Sparkles,
  ArrowRight,
  Info,
  Layers,
  Fingerprint,
} from 'lucide-react';
import { formatTime } from '../engine/deviceCheck';

export default function AnalysisView({
  pipelineSteps,
  analysis,
  selectedCandidateId,
  onSelectCandidate,
  selectedTemplateId,
  onSelectTemplate,
  selectedHookId,
  onSelectHook,
  originalityReport,
  onGoPreview,
  onGoStudio,
}) {
  const waveRef = useRef(null);

  useEffect(() => {
    const canvas = waveRef.current;
    if (!canvas || !analysis?.audio?.available) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const { rms, peakRms, bucketSec } = analysis.audio;
    const dur = analysis.meta.duration || 1;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#13151a';
    ctx.fillRect(0, 0, w, h);

    for (const seg of analysis.segments || []) {
      if (!seg.included) continue;
      const sx = (seg.start / dur) * w;
      const sw = (seg.duration / dur) * w;
      ctx.fillStyle = 'rgba(232, 93, 63, 0.18)';
      ctx.fillRect(sx, 0, sw, h);
    }

    const norm = Math.max(0.05, peakRms || 0.1);
    const barW = Math.max(1.5, w / Math.max(1, rms.length));
    rms.forEach((v, i) => {
      const x = ((i * bucketSec) / dur) * w;
      const bh = Math.max(2, (v / norm) * (h - 10));
      ctx.fillStyle = v < 0.015 ? 'rgba(217, 155, 38, 0.55)' : '#f4f2ed';
      ctx.fillRect(x, (h - bh) / 2, Math.max(1, barW - 0.8), bh);
    });
  }, [analysis]);

  const hasSteps = pipelineSteps && pipelineSteps.some((s) => s.status !== 'pending');

  if (!hasSteps && !analysis) {
    return (
      <div className="panel empty-state">
        <Sparkles size={32} color="var(--text-muted)" />
        <h2>Belum Ada Hasil Analisis</h2>
        <p className="small">Impor video di tab Studio lalu ketuk <strong>Jalankan Mode Otomatis</strong> untuk memulai 10 tahap analisis.</p>
        <button className="btn btn-primary" onClick={onGoStudio}>
          Buka Studio
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="view-header">
        <h1>Analisis & Rekomendasi</h1>
        <p>Smart Content Analyzer, penilaian 4 dimensi, kandidat klip, originalitas, dan 2 rekomendasi template.</p>
      </div>

      <div className="notice">
        <Info size={16} />
        <div>
          <strong>Transparansi AI Lokal:</strong> Seluruh analisis berjalan di perangkat Anda (Rp0, tanpa cloud API berbayar). Skor kandidat adalah estimasi internal, bukan prediksi pasti performa YouTube.
        </div>
      </div>

      {/* 10-Stage Live Pipeline */}
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Pipeline Mode Otomatis</h2>
          <span className="panel-kicker">10 Tahap</span>
        </div>
        <div className="pipeline-list">
          {pipelineSteps.map((st, idx) => (
            <div key={st.id} className={`pipeline-step ${st.status}`}>
              <div className="step-num">
                {st.status === 'running' ? (
                  <Loader2 size={14} className="spin" color="var(--accent)" />
                ) : st.status === 'done' ? (
                  <CheckCircle2 size={14} color="var(--ok)" />
                ) : st.status === 'warn' ? (
                  <AlertTriangle size={14} color="var(--warn)" />
                ) : (
                  String(idx + 1).padStart(2, '0')
                )}
              </div>
              <span>{st.label}</span>
              <span className="step-note">{st.note || ''}</span>
            </div>
          ))}
        </div>
      </section>

      {analysis && (
        <>
          {/* Duration Minimum Guard */}
          {analysis.durationGuard?.status === 'warning' ? (
            <section className="panel" style={{ borderColor: 'rgba(217, 155, 38, 0.45)' }}>
              <div className="panel-header">
                <h2 className="panel-title" style={{ color: '#f4d898' }}>
                  <AlertTriangle size={17} /> Peringatan Durasi Minimum (60 dtk)
                </h2>
                <span className="status-chip warn">
                  {analysis.selectedDuration.toFixed(1)} dtk
                </span>
              </div>
              <p className="small" style={{ color: '#f4d898' }}>{analysis.durationGuard.message}</p>
              <div className="divider" />
              <div className="xs sec" style={{ fontWeight: 600 }}>Rekomendasi:</div>
              <ul style={{ paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                {analysis.durationGuard.recommendations.map((rec, i) => (
                  <li key={i}>{rec}</li>
                ))}
              </ul>
            </section>
          ) : (
            <div className="notice ok">
              <CheckCircle2 size={16} />
              <div>
                Durasi output memenuhi standar Shorts: <strong>{formatTime(analysis.selectedDuration)}</strong> ({analysis.selectedDuration} dtk, rasio 9:16, tanpa adegan berulang).
              </div>
            </div>
          )}

          {/* Multiple Clip Candidates + 4-Part Clip Scoring (Adaptasi NalarKa) */}
          {analysis.clipCandidates && analysis.clipCandidates.length > 0 && (
            <section className="panel" id="panel-candidates">
              <div className="panel-header">
                <h2 className="panel-title"><Layers size={16} /> Kandidat Klip Terbaik</h2>
                <span className="panel-kicker">{analysis.clipCandidates.length} Pilihan</span>
              </div>
              <p className="xs muted">
                Pilih kandidat sebelum masuk editor. Nilai merupakan estimasi internal (bukan jaminan viral).
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {analysis.clipCandidates.map((cand, idx) => {
                  const active = selectedCandidateId === cand.id;
                  return (
                    <button
                      key={cand.id}
                      id={`cand-card-${idx + 1}`}
                      type="button"
                      className={`template-card ${active ? 'selected' : ''}`}
                      style={{ flexDirection: 'column', gap: 8 }}
                      onClick={() => onSelectCandidate(cand.id)}
                    >
                      <div className="row-between" style={{ width: '100%' }}>
                        <span className="mono xs" style={{ color: active ? 'var(--accent)' : 'var(--text-secondary)', fontWeight: 600 }}>
                          #{idx + 1} · {formatTime(cand.start)} – {formatTime(cand.end)} ({cand.duration} dtk)
                        </span>
                        <span className={`status-chip ${cand.scores.total >= 80 ? 'ok' : ''}`}>
                          Total {cand.scores.total}
                        </span>
                      </div>
                      <div className="template-name" style={{ fontSize: 14 }}>{cand.title}</div>
                      <div className="xs sec"><strong>Hook:</strong> {cand.hook}</div>
                      <div className="xs muted">{cand.summary}</div>
                      <div className="xs sec">{cand.reason}</div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5, width: '100%' }}>
                        <div className="meta-cell" style={{ padding: '5px 6px' }}>
                          <span className="meta-label" style={{ fontSize: 9 }}>Hook</span>
                          <span className="meta-val" style={{ fontSize: 11.5 }}>{cand.scores.hook}</span>
                        </div>
                        <div className="meta-cell" style={{ padding: '5px 6px' }}>
                          <span className="meta-label" style={{ fontSize: 9 }}>Konten</span>
                          <span className="meta-val" style={{ fontSize: 11.5 }}>{cand.scores.contentValue}</span>
                        </div>
                        <div className="meta-cell" style={{ padding: '5px 6px' }}>
                          <span className="meta-label" style={{ fontSize: 9 }}>Konteks</span>
                          <span className="meta-val" style={{ fontSize: 11.5 }}>{cand.scores.context}</span>
                        </div>
                        <div className="meta-cell" style={{ padding: '5px 6px' }}>
                          <span className="meta-label" style={{ fontSize: 9 }}>Engage</span>
                          <span className="meta-val" style={{ fontSize: 11.5 }}>{cand.scores.engagement}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Audio Waveform & Metrik Visual */}
          <section className="panel">
            <div className="panel-header">
              <h2 className="panel-title"><Clock size={16} /> Peta Audio & Visual</h2>
              <span className="panel-kicker">{analysis.visual.cuts.length} Cut</span>
            </div>
            {analysis.audio.available ? (
              <div className="waveform-box">
                <canvas ref={waveRef} width={480} height={62} />
              </div>
            ) : (
              <div className="notice warn">
                <AlertTriangle size={15} />
                <div>{analysis.audio.reason}</div>
              </div>
            )}
            <div className="meta-strip">
              <div className="meta-cell">
                <span className="meta-label">Potong/Mnt</span>
                <span className="meta-val">{analysis.visual.cutsPerMinute.toFixed(1)}</span>
              </div>
              <div className="meta-cell">
                <span className="meta-label">Kecerahan</span>
                <span className="meta-val">{Math.round(analysis.visual.avgBrightness * 100)}%</span>
              </div>
              <div className="meta-cell">
                <span className="meta-label">Warna</span>
                <span className="meta-val" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: analysis.visual.dominantColor, display: 'inline-block' }} />
                  {analysis.visual.avgWarmth > 0.03 ? 'Hangat' : analysis.visual.avgWarmth < -0.02 ? 'Sejuk' : 'Netral'}
                </span>
              </div>
            </div>
          </section>

          {/* 2 Rekomendasi Template Wajib */}
          <section className="panel">
            <div className="panel-header">
              <h2 className="panel-title">Rekomendasi Template</h2>
              <span className="panel-kicker">2 Pilihan</span>
            </div>
            <p className="xs sec">
              Dipilih berdasarkan warna, kontras, ritme potongan, kategori otomatis{analysis.templateRecs.referenceSummary ? `, dan ${analysis.templateRecs.referenceSummary.count} video referensi Anda` : ''}.
            </p>
            <div className="template-grid">
              {[analysis.templateRecs.primary, analysis.templateRecs.alternative].map((rec, idx) => {
                const tpl = rec.template;
                const isSelected = selectedTemplateId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    id={`tpl-rec-${idx + 1}`}
                    type="button"
                    className={`template-card ${isSelected ? 'selected' : ''}`}
                    onClick={() => onSelectTemplate(tpl.id)}
                  >
                    <div
                      className="template-swatch"
                      style={{
                        background: `linear-gradient(180deg, ${tpl.bgGradient[0]}, ${tpl.bgGradient[1]})`,
                      }}
                    >
                      <div className="swatch-line" style={{ width: '65%', background: tpl.accent }} />
                      <div className="swatch-line" style={{ width: '90%', background: tpl.textColor, opacity: 0.7 }} />
                      <div className="swatch-line" style={{ width: '48%', background: tpl.subtitleActive, opacity: 0.9 }} />
                    </div>
                    <div className="template-info">
                      <span className={`template-rank ${idx === 1 ? 'alt' : ''}`}>
                        {rec.label} · {rec.score}%
                      </span>
                      <span className="template-name">{tpl.name}</span>
                      <span className="template-reason">{rec.reason}</span>
                      <span className="xs muted">{tpl.description}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Konsep & 3 Opsi Hook Non-Clickbait */}
          <section className="panel">
            <div className="panel-header">
              <h2 className="panel-title">Konsep & Hook Orisinal</h2>
              <span className="status-chip">{analysis.editorial.concept.category}</span>
            </div>
            {analysis.detected && (
              <div className="audit-item pass">
                <CheckCircle2 size={15} />
                <div>
                  <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                    Topik Otomatis: {analysis.detected.topic}
                  </div>
                  <div className="xs sec">
                    Keyakinan: <strong>{analysis.detected.confidence}</strong> · {analysis.detected.detectionNote}
                  </div>
                </div>
              </div>
            )}
            <div className="small sec">
              <strong style={{ color: 'var(--text-primary)' }}>Nilai Tambah:</strong> {analysis.editorial.concept.addedValue}
            </div>
            <div className="divider" />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {analysis.editorial.concept.acts.map((a) => (
                <div key={a.act} className="audit-item">
                  <div>
                    <div className="mono xs" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{a.act}</div>
                    <div className="xs sec">{a.goal}</div>
                  </div>
                </div>
              ))}
            </div>
            <div className="divider" />
            <div className="field-label">Pilih Hook Pembuka (Non-Clickbait)</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              {analysis.editorial.hooks.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  className={`template-card ${selectedHookId === h.id ? 'selected' : ''}`}
                  style={{ flexDirection: 'column', gap: 4, padding: '10px 12px' }}
                  onClick={() => onSelectHook(h.id)}
                >
                  <span className="mono xs" style={{ color: h.recommended ? 'var(--accent)' : 'var(--text-muted)' }}>
                    {h.style}{h.recommended ? ' · Disarankan' : ''}
                  </span>
                  <span className="small" style={{ color: 'var(--text-primary)' }}>{h.text}</span>
                </button>
              ))}
            </div>
          </section>

          {/* Originalitas Konten & Kemiripan Proyek Sebelumnya */}
          {originalityReport && (
            <section className="panel" id="panel-originality">
              <div className="panel-header">
                <h2 className="panel-title"><Fingerprint size={16} /> Originalitas Konten</h2>
                <span className={`status-chip ${originalityReport.warnings.length === 0 ? 'ok' : 'warn'}`}>
                  Skor {originalityReport.score}/100
                </span>
              </div>
              {originalityReport.valueSignals.length > 0 && (
                <div className="xs sec">
                  Sinyal nilai tambah: <strong>{originalityReport.valueSignals.join(', ')}</strong>.
                </div>
              )}
              {originalityReport.warnings.length > 0 ? (
                originalityReport.warnings.map((w, i) => (
                  <div key={i} className="audit-item warn">
                    <AlertTriangle size={15} />
                    <div>{w}</div>
                  </div>
                ))
              ) : (
                <div className="audit-item pass">
                  <CheckCircle2 size={15} />
                  <div>Tidak terdeteksi kemiripan tinggi dengan proyek sebelumnya (maks {originalityReport.maxSimilarityPct}%).</div>
                </div>
              )}
              {originalityReport.recommendations.map((r, i) => (
                <div key={i} className="xs sec">• {r}</div>
              ))}
              <div className="xs muted">{originalityReport.disclaimer}</div>
            </section>
          )}

          {/* Audit Integritas Konten */}
          <section className="panel">
            <div className="panel-header">
              <h2 className="panel-title"><ShieldCheck size={16} /> Audit Integritas Konten</h2>
              <span className={`status-chip ${analysis.editorial.integrityScore >= 80 ? 'ok' : 'warn'}`}>
                Skor {analysis.editorial.integrityScore}/100
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {analysis.editorial.auditItems.map((it, i) => (
                <div key={i} className={`audit-item ${it.level}`}>
                  {it.level === 'pass' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
                  <div>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{it.title}</div>
                    <div className="xs sec">{it.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <button id="btn-go-preview" className="btn btn-primary btn-full" onClick={onGoPreview}>
            Tinjau Preview & Edit Timeline <ArrowRight size={16} />
          </button>
        </>
      )}
    </>
  );
}

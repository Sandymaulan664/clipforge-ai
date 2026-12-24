import { useEffect, useState } from 'react';
import TopBar from './components/TopBar';
import BottomNav from './components/BottomNav';
import StudioView from './components/StudioView';
import AnalysisView from './components/AnalysisView';
import PreviewView from './components/PreviewView';
import ExportView from './components/ExportView';
import { probeDeviceCapabilities } from './engine/deviceCheck';
import { analyzeReferenceVideo } from './engine/videoAnalyzer';
import {
  buildEditorialPackage,
  buildOutputSubtitleCues,
  checkOriginalityAndSimilarity,
  parseTranscriptInput,
} from './engine/contentEngine';
import { analyzeYouTubeContent } from './engine/youtubeHelper';
import { recommendTemplates } from './engine/templates';
import {
  clearAllLocalData,
  deleteProjectRecord,
  deleteReferenceProfile,
  getPref,
  listProjects,
  listReferenceProfiles,
  savePref,
  saveProjectRecord,
  saveReferenceProfile,
} from './engine/storage';

const INITIAL_STEPS = [
  { id: 'source', label: 'Baca metadata YouTube resmi', status: 'pending', note: '' },
  { id: 'refs', label: 'Analisis video referensi gaya', status: 'pending', note: '' },
  { id: 'detect', label: 'Deteksi topik & kategori otomatis', status: 'pending', note: '' },
  { id: 'transcript', label: 'Parsing transkrip / subtitle sah', status: 'pending', note: '' },
  { id: 'moments', label: 'Pencarian kandidat momen terbaik', status: 'pending', note: '' },
  { id: 'scoring', label: 'Penilaian 4 dimensi kandidat', status: 'pending', note: '' },
  { id: 'concept', label: 'Penyusunan hook, judul & narasi', status: 'pending', note: '' },
  { id: 'template', label: 'Rekomendasi Gaya A & B', status: 'pending', note: '' },
  { id: 'originality', label: 'Audit originalitas & integritas', status: 'pending', note: '' },
  { id: 'ready', label: 'Siap preview rencana & ekspor', status: 'pending', note: '' },
];

const DEFAULT_REFRAME = {
  mode: 'template',
  manualActive: false,
  cropX: 0.5,
  cropY: 0.45,
  zoom: 1.0,
};

const DEFAULT_SUBTITLE_SETTINGS = {
  fontFamily: 'body',
  fontSize: 'md',
  position: 'bottom',
  style: 'box',
  emphasizeKeywords: true,
};

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_HISTORY = 25;

export default function App() {
  const [activeTab, setActiveTab] = useState('studio');
  const [capabilities, setCapabilities] = useState(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [installPrompt, setInstallPrompt] = useState(null);

  // Sumber video utama: HANYA URL YouTube resmi
  const [ytContext, setYtContext] = useState(null);
  const [targetDuration, setTargetDuration] = useState(75);
  const [transcriptRaw, setTranscriptRaw] = useState('');

  // Video referensi gaya (maks 5 slot dari galeri HP — BUKAN video sumber!)
  const [references, setReferences] = useState([]);
  const [refBusy, setRefBusy] = useState(false);
  const [refError, setRefError] = useState(null);

  // Pipeline & hasil analisis
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [pipelineSteps, setPipelineSteps] = useState(INITIAL_STEPS);
  const [analysis, setAnalysis] = useState(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState(null);
  const [originalityReport, setOriginalityReport] = useState(null);

  // Editable state rencana editing
  const [detectedTopic, setDetectedTopic] = useState('');
  const [detectedCategory, setDetectedCategory] = useState('Edukasi');
  const [segments, setSegments] = useState([]);
  const [subtitleCues, setSubtitleCues] = useState([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('dokumenter-bersih');
  const [selectedHookId, setSelectedHookId] = useState('hook-1');
  const [hookText, setHookText] = useState('');
  const [narrationScript, setNarrationScript] = useState('');
  const [reframeSettings, setReframeSettings] = useState(DEFAULT_REFRAME);
  const [subtitleSettings, setSubtitleSettings] = useState(DEFAULT_SUBTITLE_SETTINGS);
  const [transition, setTransition] = useState('cut');
  const [previewSpeed, setPreviewSpeed] = useState(1);

  // Real Undo / Redo History Stack
  const [past, setPast] = useState([]);
  const [future, setFuture] = useState([]);

  // Voiceover lokal opsional
  const [voiceoverUrl, setVoiceoverUrl] = useState(null);

  // Persetujuan & penyimpanan lokal
  const [isApproved, setIsApproved] = useState(false);
  const [savedProjects, setSavedProjects] = useState([]);
  const [testChecklist, setTestChecklist] = useState({});
  const [backendUrl, setBackendUrl] = useState('');

  const captureSnapshot = () => ({
    segments,
    subtitleCues,
    selectedTemplateId,
    hookText,
    reframeSettings,
    subtitleSettings,
    transition,
  });

  const pushHistory = () => {
    setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), captureSnapshot()]);
    setFuture([]);
    setIsApproved(false);
  };

  const applySnapshot = (snap) => {
    setSegments(snap.segments);
    setSubtitleCues(snap.subtitleCues);
    setSelectedTemplateId(snap.selectedTemplateId);
    setHookText(snap.hookText);
    setReframeSettings(snap.reframeSettings);
    setSubtitleSettings(snap.subtitleSettings);
    setTransition(snap.transition);
    setIsApproved(false);
  };

  const handleUndo = () => {
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    setPast((prev) => prev.slice(0, -1));
    setFuture((prev) => [captureSnapshot(), ...prev.slice(0, MAX_HISTORY - 1)]);
    applySnapshot(previous);
  };

  const handleRedo = () => {
    if (future.length === 0) return;
    const next = future[0];
    setFuture((prev) => prev.slice(1));
    setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), captureSnapshot()]);
    applySnapshot(next);
  };

  useEffect(() => {
    probeDeviceCapabilities().then(setCapabilities);
    listReferenceProfiles().then(setReferences);
    listProjects().then(setSavedProjects);
    getPref('poco_x6_checklist_v5', {}).then((saved) => {
      if (saved && typeof saved === 'object') setTestChecklist(saved);
    });
    getPref('clipforge_backend_url', '').then((saved) => {
      if (typeof saved === 'string' && saved.trim()) setBackendUrl(saved.trim());
    });

    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (voiceoverUrl) URL.revokeObjectURL(voiceoverUrl);
    };
  }, [voiceoverUrl]);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    try { await installPrompt.userChoice; } finally { setInstallPrompt(null); }
  };

  const handleChangeYtContext = (nextOrFn) => {
    setYtContext((prev) => {
      const next = typeof nextOrFn === 'function' ? nextOrFn(prev) : nextOrFn;
      if (!next || next.videoId !== prev?.videoId) {
        setAnalysis(null);
        setOriginalityReport(null);
        setSelectedCandidateId(null);
        setSegments([]);
        setSubtitleCues([]);
        setPast([]);
        setFuture([]);
        setIsApproved(false);
        setPipelineSteps(INITIAL_STEPS);
      }
      return next;
    });
  };

  const handleAddReference = async (file) => {
    if (references.length >= 5) return;
    setRefBusy(true);
    setRefError(null);
    try {
      const profile = await analyzeReferenceVideo(file, references.length);
      await saveReferenceProfile(profile);
      setReferences((prev) => [...prev, profile].slice(0, 5));
    } catch (err) {
      setRefError(`Gagal menganalisis video referensi: ${err.message}`);
    } finally {
      setRefBusy(false);
    }
  };

  const handleRemoveReference = async (id) => {
    await deleteReferenceProfile(id);
    setReferences((prev) => prev.filter((r) => r.id !== id));
  };

  const handleSetVoiceover = (blob) => {
    if (voiceoverUrl) URL.revokeObjectURL(voiceoverUrl);
    setVoiceoverUrl(blob ? URL.createObjectURL(blob) : null);
  };

  const updateStep = (id, status, note = '') => {
    setPipelineSteps((prev) => prev.map((s) => (s.id === id ? { ...s, status, note } : s)));
  };

  const handleRunAutoPipeline = async () => {
    if (!ytContext?.videoId) return;
    setIsAnalyzing(true);
    setIsApproved(false);
    setPast([]);
    setFuture([]);
    setActiveTab('analysis');
    setPipelineSteps(INITIAL_STEPS.map((s) => ({ ...s, status: 'pending', note: '' })));

    try {
      // 1. Metadata YouTube resmi
      updateStep('source', 'running', 'Membaca');
      await delay(70);
      updateStep('source', ytContext.title ? 'done' : 'warn', ytContext.videoId.slice(0, 6));

      // 2. Profil video referensi gaya
      updateStep('refs', 'running', 'Cek gaya');
      await delay(70);
      updateStep('refs', references.length > 0 ? 'done' : 'warn', `${references.length}/5 ref`);

      // 3. Jalankan analisis YouTube sah (deteksi topik, kategori, momen, hook, subtitle)
      updateStep('detect', 'running', 'Mendeteksi');
      const ytRes = analyzeYouTubeContent({
        videoId: ytContext.videoId,
        title: ytContext.title || '',
        author: ytContext.author || '',
        description: ytContext.description || '',
        durationSec: ytContext.durationSec || 0,
        startSec: ytContext.startSec || 0,
        endSec: ytContext.endSec || targetDuration,
        transcriptRaw,
        targetDuration,
      });
      setDetectedTopic(ytRes.detected.topic);
      setDetectedCategory(ytRes.detected.category);
      await delay(70);
      updateStep('detect', ytRes.detected.confidence === 'Rendah' ? 'warn' : 'done', ytRes.detected.confidence);

      // 4. Transkrip sah
      const parsedTranscript = parseTranscriptInput(transcriptRaw);
      updateStep(
        'transcript',
        parsedTranscript.mode === 'none' ? 'warn' : 'done',
        parsedTranscript.mode === 'timed' ? `${parsedTranscript.cues.length} SRT` : parsedTranscript.mode === 'plain' ? 'Teks' : 'Kosong'
      );

      // 5–6. Bentuk kandidat klip + skor 4 dimensi
      updateStep('moments', 'running', 'Mencari');
      await delay(80);
      const rawSegs = ytRes.moments.length > 0
        ? ytRes.moments.map((m, i) => ({
            id: `seg-${i + 1}`,
            index: i + 1,
            start: m.start,
            end: m.end,
            duration: Math.max(1, m.duration || (m.end - m.start)),
            score: m.score ?? 68,
            role: m.label || `Kandidat #${i + 1}`,
            reason: m.reason,
            included: i === 0,
          }))
        : [
            {
              id: 'seg-1',
              index: 1,
              start: ytRes.startSec,
              end: ytRes.endSec,
              duration: Math.max(1, ytRes.selectedDur || targetDuration),
              score: 65,
              role: 'Rentang Terpilih',
              reason: 'Berdasarkan timestamp pilihan pengguna.',
              included: true,
            },
          ];

      const clipCandidates = rawSegs.map((seg, i) => {
        const m = ytRes.moments[i];
        const baseScore = m?.score ?? (ytRes.hasTranscript ? 74 : 62);
        const dur = seg.duration;
        const hookScore = Math.max(40, Math.min(96, baseScore + (i === 0 ? 5 : 0)));
        const contentScore = Math.max(40, Math.min(96, ytRes.hasTranscript ? baseScore + 2 : 58));
        const contextScore = dur >= 60 && dur <= 180 ? 84 : 56;
        const engagementScore = Math.max(40, Math.min(95, baseScore - 2 + (dur <= 95 ? 5 : 0)));
        const total = Math.round(0.3 * hookScore + 0.3 * contentScore + 0.2 * contextScore + 0.2 * engagementScore);
        return {
          id: `cand-${i + 1}`,
          title: m?.label ? `${ytRes.detected.topic} — ${m.label}` : (ytRes.titleSuggestions[i] || ytRes.detected.topic),
          hook: ytRes.hooks[i % ytRes.hooks.length]?.text || ytRes.hooks[0].text,
          summary: m?.excerpt || m?.reason || `Rentang ${seg.start}–${seg.end} dtk dari video YouTube.`,
          reason: m?.reason || 'Estimasi dari struktur waktu & metadata tersedia.',
          start: seg.start,
          end: seg.end,
          duration: seg.duration,
          scores: { hook: hookScore, contentValue: contentScore, context: contextScore, engagement: engagementScore, total },
          segmentIds: [seg.id],
          category: ytRes.detected.category,
        };
      });
      clipCandidates.sort((a, b) => b.scores.total - a.scores.total);
      updateStep('moments', 'done', `${clipCandidates.length} kandidat`);
      updateStep('scoring', 'done', `Top ${clipCandidates[0]?.scores.total || 0}`);

      // 7. Konsep, hook, narasi & subtitle
      updateStep('concept', 'running', 'Menyusun');
      const editorial = buildEditorialPackage({
        topic: ytRes.detected.topic,
        category: ytRes.detected.category,
        originalAngle: ytRes.detected.originalAngle,
        transcriptText: [ytContext.description, transcriptRaw].filter(Boolean).join('\n'),
        parsedTranscript,
        segments: rawSegs,
        selectedDuration: clipCandidates[0]?.duration || ytRes.selectedDur || targetDuration,
        visual: null,
        audio: null,
      });
      const outCues = buildOutputSubtitleCues({
        parsedTranscript,
        segments: rawSegs.filter((s) => s.included),
        selectedDuration: clipCandidates[0]?.duration || ytRes.selectedDur || targetDuration,
        hookText: editorial.hooks[0].text,
        topic: ytRes.detected.topic,
      });
      await delay(70);
      updateStep('concept', 'done', `${editorial.hooks.length} hook`);

      // 8. Rekomendasi Gaya A (mendekati referensi) & Gaya B (alternatif kreatif)
      updateStep('template', 'running', 'Mencocokkan');
      const templateRecs = recommendTemplates({
        visual: null,
        audio: null,
        category: ytRes.detected.category,
        references,
      });
      await delay(70);
      updateStep('template', 'done', 'Gaya A & B');

      // 9. Audit originalitas & integritas
      updateStep('originality', 'running', 'Memeriksa');
      const originality = checkOriginalityAndSimilarity({
        topic: ytRes.detected.topic,
        hook: editorial.hooks[0].text,
        candidates: clipCandidates,
        savedProjects,
        subtitleCount: outCues.length,
        hasVoiceover: Boolean(voiceoverUrl),
      });
      setOriginalityReport(originality);
      updateStep('originality', originality.warnings.length > 0 ? 'warn' : 'done', `Skor ${originality.score}`);

      // 10. Siap preview rencana
      const primaryCand = clipCandidates[0] || null;
      const activeDur = primaryCand?.duration || ytRes.selectedDur || 0;
      const durationGuard =
        activeDur > 0 && (activeDur < 60 || activeDur > 180)
          ? {
              status: 'warning',
              message:
                activeDur < 60
                  ? `Durasi kandidat (${Math.round(activeDur)} dtk) kurang dari minimum 60 detik. Atur rentang timestamp manual jika diperlukan.`
                  : `Durasi kandidat (${Math.round(activeDur)} dtk) melebihi batas 180 detik.`,
            }
          : { status: 'ok', message: null };

      setSegments(rawSegs);
      setSubtitleCues(outCues);
      setSelectedCandidateId(primaryCand?.id || null);
      setSelectedTemplateId(templateRecs.primary.template.id);
      setSelectedHookId(editorial.selectedHookId);
      setHookText(editorial.hooks[0].text);
      setNarrationScript(editorial.narrationScript);
      setReframeSettings(DEFAULT_REFRAME);
      updateStep('ready', 'done', 'Tinjau');

      const resultPkg = {
        id: `yt-${Date.now()}`,
        sourceType: 'youtube-embed',
        detected: ytRes.detected,
        momentSource: ytRes.momentSource,
        segments: rawSegs,
        clipCandidates,
        selectedDuration: activeDur,
        durationGuard,
        editorial,
        templateRecs,
        parsedTranscript,
        createdAt: Date.now(),
      };
      setAnalysis(resultPkg);

      const saved = await saveProjectRecord({
        id: resultPkg.id,
        title: ytRes.detected.topic,
        category: ytRes.detected.category,
        duration: Math.round(activeDur),
        templateId: templateRecs.primary.template.id,
        resolution: 'rencana-yt',
      });
      setSavedProjects((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSelectCandidate = (candId) => {
    const cand = analysis?.clipCandidates?.find((c) => c.id === candId);
    if (!cand) return;
    pushHistory();
    setSelectedCandidateId(candId);
    const idSet = new Set(cand.segmentIds);
    const nextSegs = (analysis.segments || []).map((s) => ({
      ...s,
      included: idSet.has(s.id),
    }));
    setSegments(nextSegs);
    setHookText(cand.hook);
    const remapped = buildOutputSubtitleCues({
      parsedTranscript: analysis.parsedTranscript,
      segments: nextSegs,
      selectedDuration: cand.duration,
      hookText: cand.hook,
      topic: cand.title,
    });
    setSubtitleCues(remapped);
  };

  const handleSelectHook = (hookId) => {
    const found = analysis?.editorial?.hooks?.find((h) => h.id === hookId);
    if (found) {
      pushHistory();
      setSelectedHookId(hookId);
      setHookText(found.text);
    }
  };

  const handleUpdateSegments = (nextSegments) => {
    pushHistory();
    setSegments(nextSegments);
  };

  const handleDeleteProject = async (id) => {
    await deleteProjectRecord(id);
    setSavedProjects((prev) => prev.filter((p) => p.id !== id));
  };

  const handleClearAll = async () => {
    await clearAllLocalData();
    setSavedProjects([]);
    setReferences([]);
    setTestChecklist({});
  };

  const handleToggleTestCheck = async (id) => {
    const next = { ...testChecklist, [id]: !testChecklist[id] };
    setTestChecklist(next);
    await savePref('poco_x6_checklist_v5', next);
  };

  const handleChangeBackendUrl = async (nextUrl) => {
    setBackendUrl(nextUrl);
    await savePref('clipforge_backend_url', nextUrl);
  };

  return (
    <div className="app-shell">
      <TopBar
        capabilities={capabilities}
        online={online}
        installPrompt={installPrompt}
        onInstall={handleInstallPwa}
      />

      <main className="main-content">
        {activeTab === 'studio' && (
          <StudioView
            ytContext={ytContext}
            onChangeYtContext={handleChangeYtContext}
            targetDuration={targetDuration}
            onChangeTargetDuration={setTargetDuration}
            transcriptRaw={transcriptRaw}
            onChangeTranscript={setTranscriptRaw}
            references={references}
            refError={refError}
            onAddReference={handleAddReference}
            onRemoveReference={handleRemoveReference}
            refBusy={refBusy}
            isAnalyzing={isAnalyzing}
            onRunAutoPipeline={handleRunAutoPipeline}
          />
        )}

        {activeTab === 'analysis' && (
          <AnalysisView
            pipelineSteps={pipelineSteps}
            analysis={analysis}
            selectedCandidateId={selectedCandidateId}
            onSelectCandidate={handleSelectCandidate}
            selectedTemplateId={selectedTemplateId}
            onSelectTemplate={(id) => { pushHistory(); setSelectedTemplateId(id); }}
            selectedHookId={selectedHookId}
            onSelectHook={handleSelectHook}
            originalityReport={originalityReport}
            onGoPreview={() => setActiveTab('preview')}
            onGoStudio={() => setActiveTab('studio')}
          />
        )}

        {activeTab === 'preview' && (
          <PreviewView
            ytContext={ytContext}
            analysis={analysis}
            segments={segments}
            onUpdateSegments={handleUpdateSegments}
            subtitleCues={subtitleCues}
            onUpdateSubtitleCues={(next) => { pushHistory(); setSubtitleCues(next); }}
            selectedTemplateId={selectedTemplateId}
            onSelectTemplate={(id) => { pushHistory(); setSelectedTemplateId(id); }}
            hookText={hookText}
            onChangeHookText={(val) => { pushHistory(); setHookText(val); }}
            title={detectedTopic}
            category={detectedCategory}
            narrationScript={narrationScript}
            onChangeNarration={setNarrationScript}
            voiceoverUrl={voiceoverUrl}
            onSetVoiceover={handleSetVoiceover}
            reframeSettings={reframeSettings}
            onChangeReframe={(next) => { pushHistory(); setReframeSettings(next); }}
            subtitleSettings={subtitleSettings}
            onChangeSubtitleSettings={(next) => { pushHistory(); setSubtitleSettings(next); }}
            transition={transition}
            onChangeTransition={(next) => { pushHistory(); setTransition(next); }}
            previewSpeed={previewSpeed}
            onChangePreviewSpeed={setPreviewSpeed}
            canUndo={past.length > 0}
            canRedo={future.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            isApproved={isApproved}
            onToggleApprove={setIsApproved}
            onGoExport={() => setActiveTab('export')}
            onGoStudio={() => setActiveTab('studio')}
          />
        )}

        {activeTab === 'export' && (
          <ExportView
            ytContext={ytContext}
            analysis={analysis}
            segments={segments}
            subtitleCues={subtitleCues}
            selectedTemplateId={selectedTemplateId}
            hookText={hookText}
            title={detectedTopic}
            category={detectedCategory}
            narrationScript={narrationScript}
            reframeSettings={reframeSettings}
            subtitleSettings={subtitleSettings}
            transition={transition}
            originalityReport={originalityReport}
            savedProjects={savedProjects}
            onDeleteProject={handleDeleteProject}
            onClearAllData={handleClearAll}
            testChecklist={testChecklist}
            onToggleTestCheck={handleToggleTestCheck}
            onGoStudio={() => setActiveTab('studio')}
            backendUrl={backendUrl}
            onChangeBackendUrl={handleChangeBackendUrl}
          />
        )}
      </main>

      <BottomNav
        activeTab={activeTab}
        onChange={setActiveTab}
        hasAnalysis={Boolean(analysis)}
        hasWarning={analysis?.durationGuard?.status === 'warning'}
        isApproved={isApproved}
      />
    </div>
  );
}

import { useEffect, useState } from 'react';
import TopBar from './components/TopBar';
import BottomNav from './components/BottomNav';
import StudioView from './components/StudioView';
import AnalysisView from './components/AnalysisView';
import PreviewView from './components/PreviewView';
import ExportView from './components/ExportView';
import { probeDeviceCapabilities } from './engine/deviceCheck';
import {
  analyzeAudioTrack,
  analyzeReferenceVideo,
  analyzeVisualFrames,
  readVideoMetadata,
} from './engine/videoAnalyzer';
import {
  autoDetectContentProfile,
  buildEditorialPackage,
  buildOutputSubtitleCues,
  detectBestMoments,
  parseTranscriptInput,
} from './engine/contentEngine';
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
  { id: 'analyze', label: 'Analisis video & audio', status: 'pending', note: '' },
  { id: 'detect', label: 'Deteksi topik & kategori otomatis', status: 'pending', note: '' },
  { id: 'moments', label: 'Identifikasi momen terbaik', status: 'pending', note: '' },
  { id: 'select', label: 'Pemilihan bagian video (60–180s)', status: 'pending', note: '' },
  { id: 'concept', label: 'Pembuatan konsep & hook', status: 'pending', note: '' },
  { id: 'narration', label: 'Penyusunan naskah narasi', status: 'pending', note: '' },
  { id: 'subtitle', label: 'Pembuatan & sinkronisasi subtitle', status: 'pending', note: '' },
  { id: 'template', label: 'Rekomendasi 2 gaya editing', status: 'pending', note: '' },
  { id: 'timeline', label: 'Penyusunan timeline 9:16', status: 'pending', note: '' },
  { id: 'ready', label: 'Siap preview & rendering MP4', status: 'pending', note: '' },
];

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

export default function App() {
  const [activeTab, setActiveTab] = useState('studio');
  const [capabilities, setCapabilities] = useState(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [installPrompt, setInstallPrompt] = useState(null);

  // Source video state
  const [sourceFile, setSourceFile] = useState(null);
  const [sourceUrl, setSourceUrl] = useState(null);
  const [sourceMeta, setSourceMeta] = useState(null);
  const [sourceError, setSourceError] = useState(null);

  // Pengaturan sederhana + konteks YouTube Link opsional
  const [targetDuration, setTargetDuration] = useState(75);
  const [transcriptRaw, setTranscriptRaw] = useState('');
  const [ytContext, setYtContext] = useState(null);

  // Reference video slots (max 5)
  const [references, setReferences] = useState([]);
  const [refBusy, setRefBusy] = useState(false);

  // Pipeline & analysis results
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [pipelineSteps, setPipelineSteps] = useState(INITIAL_STEPS);
  const [analysis, setAnalysis] = useState(null);

  // Editable auto-edit state (hasil deteksi otomatis, bukan form manual!)
  const [detectedTopic, setDetectedTopic] = useState('');
  const [detectedCategory, setDetectedCategory] = useState('Edukasi');
  const [segments, setSegments] = useState([]);
  const [subtitleCues, setSubtitleCues] = useState([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('dokumenter-bersih');
  const [selectedHookId, setSelectedHookId] = useState('hook-1');
  const [hookText, setHookText] = useState('');
  const [narrationScript, setNarrationScript] = useState('');

  // Voiceover
  const [voiceoverBlob, setVoiceoverBlob] = useState(null);
  const [voiceoverUrl, setVoiceoverUrl] = useState(null);
  const [sourceVolume, setSourceVolume] = useState(1.0);
  const [voiceoverVolume, setVoiceoverVolume] = useState(1.0);

  // Approval gate
  const [isApproved, setIsApproved] = useState(false);
  const [copyrightConfirmed, setCopyrightConfirmed] = useState(false);

  // Saved projects & test checklist
  const [savedProjects, setSavedProjects] = useState([]);
  const [testChecklist, setTestChecklist] = useState({});

  useEffect(() => {
    probeDeviceCapabilities().then(setCapabilities);
    listReferenceProfiles().then(setReferences);
    listProjects().then(setSavedProjects);
    getPref('poco_x6_checklist', {}).then((saved) => {
      if (saved && typeof saved === 'object') setTestChecklist(saved);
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
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
      if (voiceoverUrl) URL.revokeObjectURL(voiceoverUrl);
    };
  }, [sourceUrl, voiceoverUrl]);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    try {
      await installPrompt.userChoice;
    } finally {
      setInstallPrompt(null);
    }
  };

  const handleSelectSourceFile = async (file) => {
    setSourceError(null);
    try {
      const meta = await readVideoMetadata(file);
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
      setSourceFile(file);
      setSourceUrl(URL.createObjectURL(file));
      setSourceMeta(meta);
      setAnalysis(null);
      setPipelineSteps(INITIAL_STEPS);
      setIsApproved(false);
      setCopyrightConfirmed(false);
    } catch (err) {
      setSourceError(err.message || 'Video tidak dapat dibaca.');
    }
  };

  const handleClearSource = () => {
    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    setSourceFile(null);
    setSourceUrl(null);
    setSourceMeta(null);
    setSourceError(null);
    setAnalysis(null);
    setDetectedTopic('');
    setDetectedCategory('Edukasi');
    setSegments([]);
    setSubtitleCues([]);
    setPipelineSteps(INITIAL_STEPS);
    setIsApproved(false);
    setCopyrightConfirmed(false);
  };

  const handleAddReference = async (file) => {
    if (references.length >= 5) return;
    setRefBusy(true);
    try {
      const profile = await analyzeReferenceVideo(file, references.length);
      await saveReferenceProfile(profile);
      setReferences((prev) => [...prev, profile].slice(0, 5));
    } catch (err) {
      setSourceError(`Gagal menganalisis video referensi: ${err.message}`);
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
    setVoiceoverBlob(blob);
    setVoiceoverUrl(blob ? URL.createObjectURL(blob) : null);
  };

  const updateStep = (id, status, note = '') => {
    setPipelineSteps((prev) =>
      prev.map((s) => (s.id === id ? { ...s, status, note } : s))
    );
  };

  /**
   * Menjalankan 10 tahap FULL AUTOMATIC secara nyata dengan deteksi topik & kategori otomatis.
   */
  const handleRunAutoPipeline = async () => {
    if (!sourceFile || !sourceMeta) return;
    setIsAnalyzing(true);
    setIsApproved(false);
    setActiveTab('analysis');
    setPipelineSteps(INITIAL_STEPS.map((s) => ({ ...s, status: 'pending', note: '' })));

    try {
      // 1. Analisis Video & Audio nyata
      updateStep('analyze', 'running', 'Memindai...');
      const [audio, visual] = await Promise.all([
        analyzeAudioTrack(sourceFile, sourceMeta.duration, () => {}),
        analyzeVisualFrames(sourceFile, sourceMeta.duration, {
          maxSamples: sourceMeta.duration > 180 ? 80 : 64,
          onProgress: (p) => updateStep('analyze', 'running', `${Math.round(p * 100)}%`),
        }),
      ]);
      updateStep('analyze', audio.available ? 'done' : 'warn', `${visual.frames.length} fr`);

      // 2. Deteksi Topik & Kategori Otomatis (menggantikan form Preferensi Konten!)
      updateStep('detect', 'running', 'Mendeteksi');
      const parsedTranscript = parseTranscriptInput(transcriptRaw);
      const detected = autoDetectContentProfile({
        fileName: sourceFile.name,
        transcriptText: transcriptRaw,
        parsedTranscript,
        visual,
        audio,
        youtubeTitle: ytContext?.title || '',
        youtubeDescription: ytContext?.description || '',
        duration: sourceMeta.duration,
      });
      setDetectedTopic(detected.topic);
      setDetectedCategory(detected.category);
      await delay(90);
      updateStep(
        'detect',
        detected.confidence === 'Rendah' ? 'warn' : 'done',
        detected.confidence
      );

      // 3. Identifikasi Momen Terbaik
      updateStep('moments', 'running', 'Skoring...');
      await delay(100);
      const moments = detectBestMoments({
        visual,
        audio,
        duration: sourceMeta.duration,
        targetDuration,
      });
      updateStep('moments', 'done', `Skor ${moments.topScore}`);

      // 4. Pemilihan Bagian Video (Guard 60-180s)
      updateStep('select', 'running', 'Cek durasi');
      await delay(90);
      const guardWarn = moments.durationGuard.status === 'warning';
      updateStep(
        'select',
        guardWarn ? 'warn' : 'done',
        `${moments.selectedDuration.toFixed(0)}s`
      );

      // 5-7. Konsep, Hook, Narasi, Subtitle
      updateStep('concept', 'running', 'Menyusun');
      await delay(90);
      const editorial = buildEditorialPackage({
        topic: detected.topic,
        category: detected.category,
        originalAngle: detected.originalAngle,
        transcriptText: transcriptRaw,
        parsedTranscript,
        segments: moments.segments,
        selectedDuration: moments.selectedDuration,
        visual,
        audio,
      });
      updateStep('concept', 'done', `${editorial.hooks.length} hook`);

      updateStep('narration', 'running', '');
      await delay(70);
      updateStep('narration', 'done', 'Draft siap');

      updateStep('subtitle', 'running', '');
      await delay(70);
      updateStep(
        'subtitle',
        parsedTranscript.mode === 'none' ? 'warn' : 'done',
        `${editorial.subtitleCues.length} cue`
      );

      // 8. Rekomendasi 2 Template (menggunakan kategori otomatis + referensi jika ada)
      updateStep('template', 'running', 'Mencocokkan');
      await delay(90);
      const templateRecs = recommendTemplates({
        visual,
        audio,
        category: detected.category,
        references,
      });
      updateStep('template', 'done', '2 gaya');

      // 9. Penyusunan Timeline
      updateStep('timeline', 'running', 'Menyusun');
      await delay(90);
      setSegments(moments.segments);
      setSubtitleCues(editorial.subtitleCues);
      setSelectedTemplateId(templateRecs.primary.template.id);
      setSelectedHookId(editorial.selectedHookId);
      setHookText(editorial.hooks[0].text);
      setNarrationScript(editorial.narrationScript);
      updateStep('timeline', 'done', `${moments.segments.filter((s) => s.included).length} klip`);

      // 10. Siap Preview & Render MP4
      updateStep('ready', 'done', 'Tinjau');

      const resultPkg = {
        id: `proj-${Date.now()}`,
        meta: sourceMeta,
        audio,
        visual,
        detected,
        segments: moments.segments,
        selectedDuration: moments.selectedDuration,
        durationGuard: moments.durationGuard,
        editorial,
        templateRecs,
        parsedTranscript,
        createdAt: Date.now(),
      };
      setAnalysis(resultPkg);

      const saved = await saveProjectRecord({
        id: resultPkg.id,
        title: detected.topic || sourceFile.name,
        category: detected.category,
        duration: Math.round(moments.selectedDuration),
        templateId: templateRecs.primary.template.id,
        resolution: 'draf',
      });
      setSavedProjects((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
    } catch (err) {
      updateStep('analyze', 'warn', 'Gagal');
      setSourceError(`Analisis gagal: ${err.message}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSelectHook = (hookId) => {
    setSelectedHookId(hookId);
    const found = analysis?.editorial?.hooks?.find((h) => h.id === hookId);
    if (found) setHookText(found.text);
  };

  const handleUpdateSegments = (nextSegments) => {
    setSegments(nextSegments);
    setIsApproved(false);
    if (analysis) {
      const nextDur = nextSegments.filter((s) => s.included).reduce((a, s) => a + s.duration, 0);
      if (analysis.parsedTranscript?.mode === 'timed') {
        const remapped = buildOutputSubtitleCues({
          parsedTranscript: analysis.parsedTranscript,
          segments: nextSegments,
          selectedDuration: nextDur,
          hookText,
          topic: detectedTopic,
        });
        setSubtitleCues(remapped);
      }
    }
  };

  const handleExportComplete = async (result) => {
    if (!analysis) return;
    const saved = await saveProjectRecord({
      id: analysis.id,
      title: detectedTopic || sourceFile?.name || 'Short',
      category: detectedCategory,
      duration: Math.round(result.duration),
      templateId: selectedTemplateId,
      resolution: `${result.width}x${result.height} ${result.container}`,
    });
    setSavedProjects((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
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
    await savePref('poco_x6_checklist', next);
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
            sourceFile={sourceFile}
            sourceUrl={sourceUrl}
            sourceMeta={sourceMeta}
            sourceError={sourceError}
            onSelectSourceFile={handleSelectSourceFile}
            onClearSource={handleClearSource}
            targetDuration={targetDuration}
            onChangeTargetDuration={setTargetDuration}
            transcriptRaw={transcriptRaw}
            onChangeTranscript={setTranscriptRaw}
            ytContext={ytContext}
            onChangeYtContext={setYtContext}
            references={references}
            onAddReference={handleAddReference}
            onRemoveReference={handleRemoveReference}
            refBusy={refBusy}
            isAnalyzing={isAnalyzing}
            onRunAutoPipeline={handleRunAutoPipeline}
            capabilities={capabilities}
          />
        )}

        {activeTab === 'analysis' && (
          <AnalysisView
            pipelineSteps={pipelineSteps}
            analysis={analysis}
            selectedTemplateId={selectedTemplateId}
            onSelectTemplate={(id) => { setSelectedTemplateId(id); setIsApproved(false); }}
            selectedHookId={selectedHookId}
            onSelectHook={handleSelectHook}
            onGoPreview={() => setActiveTab('preview')}
            onGoStudio={() => setActiveTab('studio')}
          />
        )}

        {activeTab === 'preview' && (
          <PreviewView
            sourceUrl={sourceUrl}
            analysis={analysis}
            segments={segments}
            onUpdateSegments={handleUpdateSegments}
            subtitleCues={subtitleCues}
            onUpdateSubtitleCues={(next) => { setSubtitleCues(next); setIsApproved(false); }}
            selectedTemplateId={selectedTemplateId}
            onSelectTemplate={(id) => { setSelectedTemplateId(id); setIsApproved(false); }}
            hookText={hookText}
            onChangeHookText={(val) => { setHookText(val); setIsApproved(false); }}
            title={detectedTopic}
            category={detectedCategory}
            narrationScript={narrationScript}
            onChangeNarration={setNarrationScript}
            voiceoverBlob={voiceoverBlob}
            voiceoverUrl={voiceoverUrl}
            onSetVoiceover={handleSetVoiceover}
            sourceVolume={sourceVolume}
            onChangeSourceVolume={setSourceVolume}
            voiceoverVolume={voiceoverVolume}
            onChangeVoiceoverVolume={setVoiceoverVolume}
            isApproved={isApproved}
            onToggleApprove={setIsApproved}
            copyrightConfirmed={copyrightConfirmed}
            onToggleCopyright={setCopyrightConfirmed}
            onGoExport={() => setActiveTab('export')}
            onGoStudio={() => setActiveTab('studio')}
          />
        )}

        {activeTab === 'export' && (
          <ExportView
            capabilities={capabilities}
            sourceFile={sourceFile}
            analysis={analysis}
            segments={segments}
            subtitleCues={subtitleCues}
            selectedTemplateId={selectedTemplateId}
            hookText={hookText}
            title={detectedTopic}
            category={detectedCategory}
            voiceoverBlob={voiceoverBlob}
            sourceVolume={sourceVolume}
            voiceoverVolume={voiceoverVolume}
            isApproved={isApproved}
            copyrightConfirmed={copyrightConfirmed}
            savedProjects={savedProjects}
            onDeleteProject={handleDeleteProject}
            onClearAllData={handleClearAll}
            testChecklist={testChecklist}
            onToggleTestCheck={handleToggleTestCheck}
            onExportComplete={handleExportComplete}
            onGoPreview={() => setActiveTab('preview')}
          />
        )}
      </main>

      <BottomNav
        activeTab={activeTab}
        onChange={setActiveTab}
        hasAnalysis={Boolean(analysis)}
        hasWarning={analysis?.durationGuard?.status === 'warning'}
        isApproved={isApproved && copyrightConfirmed}
      />
    </div>
  );
}

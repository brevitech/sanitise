import { useEffect, useState } from 'react';
import { Info, Lock, Shield } from 'lucide-react';
import { clearCachedModelAssets, getCachedModelStatus } from './ai/modelCache';
import { nullifyClient, probeWebGpuAvailability } from './ai/nullifyClient';
import { ExportScreen } from './components/ExportScreen';
import { InfoDialog } from './components/InfoDialog';
import { LandingTransition } from './components/LandingTransition';
import { ReferralGateScreen } from './components/ReferralGateScreen';
import { ReviewScreen } from './components/ReviewScreen';
import { UploadScreen } from './components/UploadScreen';
import { extractDocxDocument } from './documents/docxProcessor';
import { extractPdfDocument } from './documents/pdfProcessor';
import { buildCleanTextPdf } from './documents/pdfRedactor';
import { DEFAULT_POLICY_MARKDOWN } from './policy/defaultPolicy';
import { createManualDetection, evaluateSpansAgainstPolicy } from './policy/policyEngine';
import { parseMarkdownPolicy } from './policy/policyParser';
import type {
  EvaluatedDetection,
  ExecutionBackend,
  ExtractedDocument,
  SanitisationDecision,
  SanitisationPolicy,
  WorkerProgressMessage,
} from './types/sanitise';

type ScreenStep = 'upload' | 'review' | 'export';
type AccessGateState = 'locked' | 'animating' | 'unlocked';

const REFERRAL_SESSION_KEY = 'brevitech_sanitise_referral_verified';

const SAMPLE_TEXT = `CONFIDENTIAL INCIDENT BRIEF — BREVITECH INTERNAL

Prepared by: Alice Henderson (alice.henderson@brevitech-example.org)
Contact Phone: +44 20 7946 0192
Home Address: 42 Kensington Park Road, London W11 3BU

Subject Employee: Marcus Vance (National Insurance: QQ 12 34 56 C)
Payroll IBAN: GB29 NWBK 6016 1331 9268 19
Server IP: 192.168.14.88
Temporary API Token: sk-brevdemo1234567890abcdefghijklmnop

Review Reference: Meeting scheduled at Northbridge Clinic on 14 November 2026
regarding standard network throughput telemetry and public TLS documentation.`;

export function App() {
  const [gateState, setGateState] = useState<AccessGateState>(() => {
    try {
      return typeof sessionStorage !== 'undefined' &&
        sessionStorage.getItem(REFERRAL_SESSION_KEY) === '1'
        ? 'unlocked'
        : 'locked';
    } catch {
      return 'locked';
    }
  });
  const [step, setStep] = useState<ScreenStep>('upload');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [policyMarkdown, setPolicyMarkdown] = useState<string>(DEFAULT_POLICY_MARKDOWN);
  const [policyFileName, setPolicyFileName] = useState<string>('institutional-default.md');

  const [backend, setBackend] = useState<ExecutionBackend>('wasm');
  const [webGpuAvailable, setWebGpuAvailable] = useState(false);
  const [ocrEnabled, setOcrEnabled] = useState(true);
  const [modelCacheStatus, setModelCacheStatus] = useState<{
    cached: boolean;
    totalBytes: number;
    cachedAt?: string;
  }>({ cached: false, totalBytes: 0 });

  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState<WorkerProgressMessage | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [extractedDoc, setExtractedDoc] = useState<ExtractedDocument | null>(null);
  const [activePolicy, setActivePolicy] = useState<SanitisationPolicy | null>(null);
  const [detections, setDetections] = useState<EvaluatedDetection[]>([]);
  const [backendUsed, setBackendUsed] = useState<ExecutionBackend>('wasm');
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [humanConfirmed, setHumanConfirmed] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);

  let parsedPolicy: SanitisationPolicy | null = null;
  let policyError: string | null = null;
  try {
    parsedPolicy = parseMarkdownPolicy(policyMarkdown);
  } catch (e) {
    policyError = e instanceof Error ? e.message : String(e);
  }

  const refreshCacheStatus = async () => {
    const status = await getCachedModelStatus();
    setModelCacheStatus(status);
  };

  useEffect(() => {
    void probeWebGpuAvailability().then(setWebGpuAvailable);
    void refreshCacheStatus();
  }, []);

  const handleLoadSampleDocument = async () => {
    setErrorMessage(null);
    const bytes = await buildCleanTextPdf(SAMPLE_TEXT);
    const sampleFile = new File([bytes.buffer as ArrayBuffer], 'sample_incident_brief.pdf', {
      type: 'application/pdf',
    });
    setSelectedFile(sampleFile);
  };

  const handleStartSanitisation = async () => {
    if (!selectedFile || !parsedPolicy) return;
    setProcessing(true);
    setErrorMessage(null);
    setFallbackNotice(null);
    setHumanConfirmed(false);

    try {
      const lower = selectedFile.name.toLowerCase();
      const bytes = await selectedFile.arrayBuffer();

      setProgress({
        type: 'progress',
        stage: 'initializing',
        message: `Extracting text from ${selectedFile.name}...`,
      });

      const doc = lower.endsWith('.docx')
        ? await extractDocxDocument(selectedFile.name, bytes)
        : await extractPdfDocument(selectedFile.name, bytes, {
            enableOcrFallback: ocrEnabled,
            onProgress: (message, percent) =>
              setProgress({ type: 'progress', stage: 'initializing', message, percent }),
          });

      if (!doc.fullText.trim()) {
        throw new Error(
          'No extractable text was found in this document. Enable OCR fallback if this is a scanned image PDF.',
        );
      }

      const detectRes = await nullifyClient.detect(doc.fullText, backend, (p) => {
        setProgress(p);
      });

      await refreshCacheStatus();

      const evaluated = evaluateSpansAgainstPolicy(detectRes.spans, parsedPolicy);
      setExtractedDoc(doc);
      setActivePolicy(parsedPolicy);
      setDetections(evaluated);
      setBackendUsed(detectRes.backend);
      setFallbackNotice(detectRes.fallbackReason ?? null);
      setStep('review');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setProcessing(false);
    }
  };

  const handleUpdateDecision = (id: string, action: SanitisationDecision) => {
    setDetections((prev) =>
      prev.map((d) =>
        d.id === id
          ? { ...d, finalAction: action, userOverridden: action !== d.proposedAction }
          : d,
      ),
    );
  };

  const handleBulkUpdateAction = (from: SanitisationDecision, to: SanitisationDecision) => {
    setDetections((prev) =>
      prev.map((d) =>
        d.finalAction === from
          ? { ...d, finalAction: to, userOverridden: to !== d.proposedAction }
          : d,
      ),
    );
  };

  const handleAddManualRedaction = (
    start: number,
    end: number,
    action: SanitisationDecision = 'REDACT',
  ) => {
    if (!extractedDoc) return;
    const manual = createManualDetection(extractedDoc.fullText, start, end, action);
    setDetections((prev) =>
      [...prev, manual].sort((a, b) => a.start - b.start || a.end - b.end),
    );
  };

  const handleRemoveManualRedaction = (id: string) => {
    setDetections((prev) => prev.filter((d) => !(d.id === id && d.source === 'manual')));
  };

  const handleClearModelCache = async () => {
    await clearCachedModelAssets();
    await refreshCacheStatus();
  };

  const handleReferralVerified = () => {
    try {
      sessionStorage.setItem(REFERRAL_SESSION_KEY, '1');
    } catch {
      // Continue cleanly even if storage is disabled
    }
    setGateState('animating');
  };

  const handleLockSession = () => {
    try {
      sessionStorage.removeItem(REFERRAL_SESSION_KEY);
    } catch {
      // Ignore storage failures
    }
    setGateState('locked');
  };

  if (gateState === 'locked') {
    return <ReferralGateScreen onVerified={handleReferralVerified} />;
  }

  if (gateState === 'animating') {
    return <LandingTransition onComplete={() => setGateState('unlocked')} />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-slate-900">
                Brevitech Sanitise
              </div>
              <div className="text-[11px] text-slate-500">
                AI Classification Redactor · Nullify 68M
              </div>
            </div>
          </div>

          <nav aria-label="Sanitisation workflow steps" className="hidden md:flex items-center gap-2 text-xs font-medium">
            {(
              [
                { id: 'upload', label: '1. Upload' },
                { id: 'review', label: '2. Review' },
                { id: 'export', label: '3. Export' },
              ] as const
            ).map((item, idx) => (
              <div key={item.id} className="flex items-center gap-2">
                {idx > 0 && <span className="text-slate-300">/</span>}
                <span
                  aria-current={step === item.id ? 'step' : undefined}
                  className={`rounded-lg px-2.5 py-1 ${
                    step === item.id
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 bg-slate-100'
                  }`}
                >
                  {item.label}
                </span>
              </div>
            ))}
          </nav>

          <div className="flex items-center gap-2.5">
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-medium text-emerald-800">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              100% Browser-Only
            </span>
            <button
              type="button"
              onClick={() => setInfoOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Info className="h-3.5 w-3.5" />
              Safety &amp; Notice
            </button>
            <button
              type="button"
              onClick={handleLockSession}
              title="Lock session and return to referral gate"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            >
              <Lock className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Lock</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
        {step === 'upload' && (
          <UploadScreen
            selectedFile={selectedFile}
            onSelectFile={setSelectedFile}
            policyMarkdown={policyMarkdown}
            policyFileName={policyFileName}
            onChangePolicy={(md, name) => {
              setPolicyMarkdown(md);
              setPolicyFileName(name);
            }}
            parsedPolicy={parsedPolicy}
            policyError={policyError}
            backend={backend}
            onChangeBackend={setBackend}
            webGpuAvailable={webGpuAvailable}
            ocrEnabled={ocrEnabled}
            onChangeOcrEnabled={setOcrEnabled}
            modelCacheStatus={modelCacheStatus}
            onClearModelCache={() => void handleClearModelCache()}
            processing={processing}
            progress={progress}
            errorMessage={errorMessage}
            onStartSanitisation={() => void handleStartSanitisation()}
            onLoadSampleDocument={() => void handleLoadSampleDocument()}
          />
        )}

        {step === 'review' && extractedDoc && activePolicy && (
          <ReviewScreen
            doc={extractedDoc}
            policy={activePolicy}
            detections={detections}
            backendUsed={backendUsed}
            fallbackNotice={fallbackNotice}
            humanReviewConfirmed={humanConfirmed}
            onToggleHumanConfirmed={setHumanConfirmed}
            onUpdateDecision={handleUpdateDecision}
            onBulkUpdateAction={handleBulkUpdateAction}
            onAddManualRedaction={handleAddManualRedaction}
            onRemoveManualRedaction={handleRemoveManualRedaction}
            onBackToUpload={() => setStep('upload')}
            onProceedToExport={() => setStep('export')}
          />
        )}

        {step === 'export' && extractedDoc && activePolicy && (
          <ExportScreen
            doc={extractedDoc}
            policy={activePolicy}
            detections={detections}
            backendUsed={backendUsed}
            onBackToReview={() => setStep('review')}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-500">
        Brevitech AI Based Classification Redactor · Powered locally by Nullify 68M (Apache 2.0) via
        ONNX Runtime Web · Zero backend or external upload
      </footer>

      <InfoDialog open={infoOpen} onClose={() => setInfoOpen(false)} />
    </div>
  );
}

export default App;

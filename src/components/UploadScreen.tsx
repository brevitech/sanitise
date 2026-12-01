import { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  FileCheck2,
  FileText,
  HardDrive,
  Play,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { DEFAULT_POLICY_MARKDOWN } from '../policy/defaultPolicy';
import { parseMarkdownPolicy } from '../policy/policyParser';
import type { ExecutionBackend, SanitisationPolicy, WorkerProgressMessage } from '../types/sanitise';

interface UploadScreenProps {
  selectedFile: File | null;
  onSelectFile: (file: File) => void;
  policyMarkdown: string;
  policyFileName: string;
  onChangePolicy: (markdown: string, fileName: string) => void;
  parsedPolicy: SanitisationPolicy | null;
  policyError: string | null;
  backend: ExecutionBackend;
  onChangeBackend: (backend: ExecutionBackend) => void;
  webGpuAvailable: boolean;
  ocrEnabled: boolean;
  onChangeOcrEnabled: (enabled: boolean) => void;
  modelCacheStatus: { cached: boolean; totalBytes: number; cachedAt?: string };
  onClearModelCache: () => void;
  processing: boolean;
  progress: WorkerProgressMessage | null;
  errorMessage: string | null;
  onStartSanitisation: () => void;
  onLoadSampleDocument: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UploadScreen({
  selectedFile,
  onSelectFile,
  policyMarkdown,
  policyFileName,
  onChangePolicy,
  parsedPolicy,
  policyError,
  backend,
  onChangeBackend,
  webGpuAvailable,
  ocrEnabled,
  onChangeOcrEnabled,
  modelCacheStatus,
  onClearModelCache,
  processing,
  progress,
  errorMessage,
  onStartSanitisation,
  onLoadSampleDocument,
}: UploadScreenProps) {
  const [showPolicyEditor, setShowPolicyEditor] = useState(false);
  const [draggingDoc, setDraggingDoc] = useState(false);

  const canStart =
    Boolean(selectedFile) && Boolean(parsedPolicy) && !policyError && !processing;

  const handleDocFile = (file: File | undefined) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.pdf') && !lower.endsWith('.docx')) {
      return;
    }
    onSelectFile(file);
  };

  const handlePolicyUpload = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    onChangePolicy(text, file.name);
  };

  const redactCount = parsedPolicy?.rules.filter((r) => r.decision === 'REDACT').length ?? 0;
  const reviewCount = parsedPolicy?.rules.filter((r) => r.decision === 'REVIEW').length ?? 0;
  const retainCount = parsedPolicy?.rules.filter((r) => r.decision === 'RETAIN').length ?? 0;

  // Validate parser synchronously for instant feedback if user edits policy
  const safeParse = (() => {
    try {
      return { ok: true as const, policy: parseMarkdownPolicy(policyMarkdown) };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  })();

  return (
    <div className="space-y-6">
      {/* Compact Hero Banner */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Document Classification &amp; Permanent Redaction
            </h1>
            <p className="max-w-2xl text-sm text-slate-600">
              Upload a PDF or DOCX document and an independent Markdown sanitisation policy. Nullify
              68M detects sensitive entities inside your browser—nothing leaves your device.
            </p>
          </div>
          <button
            type="button"
            onClick={onLoadSampleDocument}
            disabled={processing}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4 text-amber-600" />
            Try Sample Document
          </button>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Card 1: Document Input */}
        <section className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <FileText className="h-5 w-5 text-slate-700" />
              1. Source Document
            </h2>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
              PDF · DOCX
            </span>
          </div>

          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDraggingDoc(true);
            }}
            onDragLeave={() => setDraggingDoc(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDraggingDoc(false);
              handleDocFile(e.dataTransfer.files[0]);
            }}
            className={`flex flex-1 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
              draggingDoc
                ? 'border-slate-900 bg-slate-100'
                : selectedFile
                  ? 'border-emerald-300 bg-emerald-50/40'
                  : 'border-slate-300 bg-slate-50/60 hover:border-slate-400 hover:bg-slate-50'
            }`}
          >
            <input
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="sr-only"
              onChange={(e) => handleDocFile(e.target.files?.[0])}
            />
            {selectedFile ? (
              <div className="space-y-2">
                <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
                <div className="text-sm font-semibold text-slate-900">{selectedFile.name}</div>
                <div className="text-xs text-slate-600">
                  {formatBytes(selectedFile.size)} · Click or drop to replace
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <Upload className="mx-auto h-10 w-10 text-slate-400" />
                <div className="text-sm font-medium text-slate-900">
                  Drop a PDF or DOCX here, or click to browse
                </div>
                <div className="text-xs text-slate-500">
                  Processed locally in memory · Never uploaded to any server
                </div>
              </div>
            )}
          </label>

          <div className="mt-4 flex items-center justify-between gap-4 rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-700">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={ocrEnabled}
                onChange={(e) => onChangeOcrEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-slate-900"
              />
              <span>Enable browser OCR (Tesseract.js) for scanned image-only PDF pages</span>
            </label>
          </div>
        </section>

        {/* Card 2: Independent Markdown Policy */}
        <section className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <FileCheck2 className="h-5 w-5 text-slate-700" />
              2. Approved Sanitisation Policy
            </h2>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
              Markdown (.md)
            </span>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  {safeParse.ok ? safeParse.policy.policyName : 'Invalid Policy'}
                </div>
                <div className="text-xs text-slate-600">
                  Source: <code>{policyFileName}</code>
                  {safeParse.ok ? ` · v${safeParse.policy.version}` : ''}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <label className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100">
                  Upload .md
                  <input
                    type="file"
                    accept=".md,.markdown,.txt,text/markdown"
                    className="sr-only"
                    onChange={(e) => void handlePolicyUpload(e.target.files?.[0])}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setShowPolicyEditor((v) => !v)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100"
                >
                  {showPolicyEditor ? 'Hide Editor' : 'Inspect / Edit'}
                </button>
              </div>
            </div>

            {safeParse.ok ? (
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="rounded-md bg-rose-100 px-2.5 py-1 font-medium text-rose-800">
                  REDACT rules: {redactCount}
                </span>
                <span className="rounded-md bg-amber-100 px-2.5 py-1 font-medium text-amber-800">
                  REVIEW rules: {reviewCount}
                </span>
                <span className="rounded-md bg-emerald-100 px-2.5 py-1 font-medium text-emerald-800">
                  RETAIN rules: {retainCount}
                </span>
              </div>
            ) : (
              <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
                {safeParse.error}
              </div>
            )}

            {showPolicyEditor && (
              <div className="space-y-2 pt-1">
                <textarea
                  aria-label="Markdown policy contents"
                  value={policyMarkdown}
                  onChange={(e) => onChangePolicy(e.target.value, 'custom-policy.md')}
                  rows={10}
                  className="w-full rounded-lg border border-slate-300 bg-white p-3 font-mono text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => onChangePolicy(DEFAULT_POLICY_MARKDOWN, 'institutional-default.md')}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 underline"
                >
                  Reset to default Institutional Document Sanitisation policy
                </button>
              </div>
            )}
          </div>

          <p className="mt-4 text-xs text-slate-600 leading-relaxed">
            The policy engine evaluates spans separately from Nullify 68M. Changing policy sections
            changes whether detected names, dates, locations, or IDs default to{' '}
            <strong>REDACT</strong>, <strong>REVIEW</strong>, or <strong>RETAIN</strong>.
          </p>
        </section>
      </div>

      {/* Runtime & Action Bar */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-slate-200 p-4 space-y-2">
            <div className="flex items-center justify-between text-sm font-medium text-slate-900">
              <span className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-slate-600" />
                ONNX Runtime Web Backend
              </span>
              <span className="text-xs text-slate-500">WASM CPU Default</span>
            </div>
            <div className="flex flex-wrap gap-3 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="ort-backend"
                  checked={backend === 'wasm'}
                  onChange={() => onChangeBackend('wasm')}
                  className="accent-slate-900"
                />
                <span>WASM CPU (Default · Universal)</span>
              </label>
              <label
                className={`flex items-center gap-2 ${
                  webGpuAvailable ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'
                }`}
              >
                <input
                  type="radio"
                  name="ort-backend"
                  checked={backend === 'webgpu'}
                  disabled={!webGpuAvailable}
                  onChange={() => onChangeBackend('webgpu')}
                  className="accent-slate-900"
                />
                <span>
                  WebGPU Acceleration {webGpuAvailable ? '(Supported)' : '(Unavailable)'}
                </span>
              </label>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 p-4 space-y-2">
            <div className="flex items-center justify-between text-sm font-medium text-slate-900">
              <span className="flex items-center gap-2">
                <HardDrive className="h-4 w-4 text-slate-600" />
                Nullify 68M Local Model Cache
              </span>
              {modelCacheStatus.cached && (
                <button
                  type="button"
                  onClick={onClearModelCache}
                  disabled={processing}
                  className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-rose-700 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear Cache
                </button>
              )}
            </div>
            <p className="text-xs text-slate-600">
              {modelCacheStatus.cached
                ? `Cached locally (${formatBytes(modelCacheStatus.totalBytes)}, SHA256 verified) — works offline.`
                : 'On first run, downloads pinned Nullify 68M ONNX (~274 MB) from Hugging Face, verifies SHA256, and caches in IndexedDB.'}
            </p>
          </div>
        </div>

        {/* Progress Bar */}
        {processing && progress && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2" aria-live="polite">
            <div className="flex items-center justify-between text-xs font-medium text-slate-800">
              <span>{progress.message}</span>
              {progress.percent !== undefined && <span>{progress.percent}%</span>}
            </div>
            <progress
              className="bt-progress"
              aria-label="Sanitisation progress"
              max={100}
              value={progress.percent}
            />
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900"
          >
            <ShieldAlert className="h-5 w-5 shrink-0 text-rose-600 mt-0.5" />
            <div>{errorMessage}</div>
          </div>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-slate-200 pt-4">
          <p className="text-xs text-slate-600">
            Human review is mandatory before export. AI detection may miss sensitive items or flag
            benign references.
          </p>
          <button
            type="button"
            disabled={!canStart}
            onClick={onStartSanitisation}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white shadow-xs hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            <Play className="h-4 w-4" />
            {processing ? 'Processing in Browser...' : 'Start Sanitisation'}
          </button>
        </div>
      </section>
    </div>
  );
}

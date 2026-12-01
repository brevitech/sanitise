import { useState } from 'react';
import {
  AlertOctagon,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileCheck,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { buildAuditReport, SAFETY_LIMITATIONS } from '../documents/auditReport';
import { generateSanitisedPdf, type RedactedPdfOutput } from '../documents/pdfRedactor';
import type {
  AuditReport,
  EvaluatedDetection,
  ExecutionBackend,
  ExtractedDocument,
  PdfExportMode,
  SanitisationPolicy,
} from '../types/sanitise';

interface ExportScreenProps {
  doc: ExtractedDocument;
  policy: SanitisationPolicy;
  detections: EvaluatedDetection[];
  backendUsed: ExecutionBackend;
  onBackToReview: () => void;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportScreen({
  doc,
  policy,
  detections,
  backendUsed,
  onBackToReview,
}: ExportScreenProps) {
  const defaultMode: PdfExportMode =
    doc.kind === 'pdf' ? 'flattened-verified' : 'sanitised-text-pdf';
  const [exportMode, setExportMode] = useState<PdfExportMode>(defaultMode);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [output, setOutput] = useState<RedactedPdfOutput | null>(null);
  const [auditReport, setAuditReport] = useState<AuditReport | null>(null);

  const redactCount = detections.filter((d) => d.finalAction === 'REDACT').length;
  const reviewCount = detections.filter((d) => d.finalAction === 'REVIEW').length;
  const retainCount = detections.filter((d) => d.finalAction === 'RETAIN').length;

  const baseName = doc.fileName.replace(/\.(pdf|docx)$/i, '');

  const handleGenerateAndVerify = async () => {
    setGenerating(true);
    setError(null);
    try {
      const pdfResult = await generateSanitisedPdf(doc, detections, exportMode);
      const report = await buildAuditReport({
        doc,
        policy,
        detections,
        verification: pdfResult.verification,
        backend: backendUsed,
      });
      setOutput(pdfResult);
      setAuditReport(report);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setOutput(null);
      setAuditReport(null);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              Generate &amp; Verify Sanitised PDF
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              Permanent client-side redaction removes sensitive strings from the PDF text layer and
              metadata, then re-extracts text via PDF.js to verify zero leaks.
            </p>
          </div>
          <button
            type="button"
            onClick={onBackToReview}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Review
          </button>
        </div>

        {/* Summary Strip */}
        <div className="grid gap-3 sm:grid-cols-3 text-xs">
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3">
            <div className="font-semibold text-rose-900">Items to Permanently Redact</div>
            <div className="text-2xl font-bold text-rose-950 mt-0.5">{redactCount}</div>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
            <div className="font-semibold text-amber-900">Left Unredacted (REVIEW)</div>
            <div className="text-2xl font-bold text-amber-950 mt-0.5">{reviewCount}</div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
            <div className="font-semibold text-emerald-900">Retained (RETAIN)</div>
            <div className="text-2xl font-bold text-emerald-950 mt-0.5">{retainCount}</div>
          </div>
        </div>

        {/* Export Mode Selector */}
        <fieldset className="space-y-2.5">
          <legend className="text-sm font-semibold text-slate-900 mb-1">
            Safe PDF Generation Method
          </legend>

          {doc.kind === 'pdf' && (
            <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-4 cursor-pointer hover:bg-slate-50">
              <input
                type="radio"
                name="export-mode"
                checked={exportMode === 'flattened-verified'}
                onChange={() => setExportMode('flattened-verified')}
                className="mt-1 accent-slate-900"
              />
              <div className="text-xs space-y-1">
                <div className="font-semibold text-slate-900">
                  Flattened Visual-Safe PDF (Recommended for PDFs)
                </div>
                <p className="text-slate-600">
                  Preserves visual page layout at high DPI while painting opaque black blocks
                  directly into flattened page bitmaps, eliminating the underlying PDF text layer,
                  form fields, annotations, and metadata so redacted text cannot be copied or
                  recovered.
                </p>
              </div>
            </label>
          )}

          <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-4 cursor-pointer hover:bg-slate-50">
            <input
              type="radio"
              name="export-mode"
              checked={exportMode === 'sanitised-text-pdf'}
              onChange={() => setExportMode('sanitised-text-pdf')}
              className="mt-1 accent-slate-900"
            />
            <div className="text-xs space-y-1">
              <div className="font-semibold text-slate-900">
                Clean Sanitised Text PDF (Alternative Safe Export · Default for DOCX)
              </div>
              <p className="text-slate-600">
                Rebuilds a fresh clean PDF solely from post-redaction text with{' '}
                <code>[REDACTED:&lt;LABEL&gt;]</code> markers. Use whenever exact layout-preserving
                glyph boxing is uncertain or for DOCX sources. Original sensitive strings are never
                written to the PDF.
              </p>
            </div>
          </label>
        </fieldset>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerateAndVerify()}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:bg-slate-400"
          >
            <FileCheck className="h-4 w-4" />
            {generating ? 'Generating & Verifying PDF...' : 'Generate & Verify Sanitised PDF'}
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
          >
            <ShieldAlert className="h-5 w-5 shrink-0 text-rose-600 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Verification Result & Download Panel */}
      {output && auditReport && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5">
          {output.verification.passed ? (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-5 space-y-2">
              <div className="flex items-center gap-2 text-base font-bold text-emerald-950">
                <ShieldCheck className="h-5 w-5 text-emerald-600" />
                Verification Passed — Output PDF Checked via PDF.js
              </div>
              <ul className="space-y-1 text-xs text-emerald-900">
                {output.verification.notes.map((n) => (
                  <li key={n} className="flex items-start gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5 text-emerald-700" />
                    <span>{n}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div
              role="alert"
              className="rounded-xl border border-rose-300 bg-rose-50 p-5 space-y-2.5"
            >
              <div className="flex items-center gap-2 text-base font-bold text-rose-950">
                <AlertOctagon className="h-5 w-5 text-rose-600" />
                Verification Failed — Residual Sensitive Strings Detected!
              </div>
              <p className="text-xs text-rose-900">
                PDF download is blocked because re-extraction detected redacted terms in the output
                PDF text layer or metadata. Switch to{' '}
                <strong>Clean Sanitised Text PDF</strong> or inspect the flagged spans below:
              </p>
              <ul className="list-disc pl-5 text-xs font-mono text-rose-900">
                {output.verification.leakedTerms.map((leak) => (
                  <li key={leak.detectionId}>
                    [{leak.label}] "{leak.text}" ({leak.occurrences} occurrence(s))
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!output.verification.passed}
              onClick={() =>
                downloadBlob(
                  new Blob([output.pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
                  `${baseName}_sanitised.pdf`,
                )
              }
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <Download className="h-4 w-4" />
              Download Sanitised PDF
            </button>

            <button
              type="button"
              onClick={() =>
                downloadBlob(
                  new Blob([JSON.stringify(auditReport, null, 2)], {
                    type: 'application/json',
                  }),
                  `${baseName}_audit_report.json`,
                )
              }
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Download className="h-4 w-4" />
              Download Audit Report (JSON)
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 space-y-1">
            <div className="font-semibold text-slate-800">Reminder on Limitations</div>
            {SAFETY_LIMITATIONS.slice(0, 3).map((l) => (
              <p key={l}>• {l}</p>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

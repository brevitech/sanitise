import { sha256Hex } from '../ai/modelCache';
import { NULLIFY_MODEL_INFO } from '../ai/modelRegistry';
import type {
  AuditReport,
  EvaluatedDetection,
  ExecutionBackend,
  ExtractedDocument,
  SanitisationPolicy,
  VerificationResult,
} from '../types/sanitise';

export const SAFETY_LIMITATIONS: string[] = [
  'Nullify 68M is primarily trained and evaluated for English text.',
  'AI detection can miss sensitive information in unusual formats, abbreviations, or domain jargon.',
  'AI detection can also identify non-sensitive information incorrectly (false positives).',
  'OCR (Tesseract.js) on scanned or noisy PDFs can introduce character errors that affect detection or verification.',
  'Complex PDF layouts, embedded vector drawings, and DOCX images/formatting require careful manual review.',
  'Successful PDF generation and verification confirm that flagged REDACT strings were removed, not that every sensitive item in the document was detected.',
  'Mandatory human review is required before sharing or publishing any exported document.',
];

function maskPreview(text: string, redact: boolean): string {
  if (!redact) return text.length > 60 ? `${text.slice(0, 57)}...` : text;
  if (text.length <= 2) return '***';
  return `${text[0]}***${text[text.length - 1]} (${text.length} chars REDACTED)`;
}

export async function buildAuditReport(params: {
  doc: ExtractedDocument;
  policy: SanitisationPolicy;
  detections: readonly EvaluatedDetection[];
  verification: VerificationResult;
  backend: ExecutionBackend | 'fallback-only';
}): Promise<AuditReport> {
  const { doc, policy, detections, verification, backend } = params;
  const encoder = new TextEncoder();
  const policyHash = await sha256Hex(encoder.encode(policy.rawMarkdown).buffer);

  return {
    toolName: 'Brevitech Sanitise (AI Based Classification Redactor)',
    toolVersion: '1.0.0',
    modelName: NULLIFY_MODEL_INFO.modelName,
    modelRevision: NULLIFY_MODEL_INFO.mirrorCommit,
    modelOnnxSha256: NULLIFY_MODEL_INFO.onnxSha256,
    executionBackend: backend,
    generatedAtIso: new Date().toISOString(),
    document: {
      fileName: doc.fileName,
      kind: doc.kind,
      fileSizeBytes: doc.fileSizeBytes,
      pageCount: doc.pageCount,
      usedOcrPages: doc.usedOcrPages,
    },
    policy: {
      policyName: policy.policyName,
      version: policy.version,
      sha256: policyHash,
    },
    summary: {
      totalDetections: detections.length,
      redactedCount: detections.filter((d) => d.finalAction === 'REDACT').length,
      reviewRemainingCount: detections.filter((d) => d.finalAction === 'REVIEW').length,
      retainedCount: detections.filter((d) => d.finalAction === 'RETAIN').length,
      manualAdditionsCount: detections.filter((d) => d.source === 'manual').length,
      overriddenCount: detections.filter((d) => d.userOverridden).length,
    },
    verification,
    detections: detections.map((d) => ({
      id: d.id,
      label: d.label,
      category: d.policyClassification,
      source: d.source,
      confidence: d.confidence,
      start: d.start,
      end: d.end,
      proposedAction: d.proposedAction,
      finalAction: d.finalAction,
      userOverridden: d.userOverridden,
      preview: maskPreview(d.text, d.finalAction === 'REDACT'),
    })),
    limitations: SAFETY_LIMITATIONS,
  };
}

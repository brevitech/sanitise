export type SanitisationDecision = 'REDACT' | 'REVIEW' | 'RETAIN';

export type DetectionSource = 'nullify-68m' | 'regex' | 'manual';

export type ExecutionBackend = 'wasm' | 'webgpu';

export type DocumentKind = 'pdf' | 'docx';

export type PdfExportMode = 'flattened-verified' | 'sanitised-text-pdf';

export interface ModelAssetSpec {
  id: string;
  label: string;
  url: string;
  fallbackUrl: string;
  expectedSha256?: string;
  expectedBytes?: number;
}

export interface PolicyRule {
  id: string;
  rawText: string;
  decision: SanitisationDecision;
  mappedCategories: string[];
  keywords: string[];
}

export interface SanitisationPolicy {
  policyName: string;
  version: string;
  description?: string;
  rawMarkdown: string;
  rules: PolicyRule[];
  categoryDefaults: Record<string, SanitisationDecision>;
}

export interface RawSpan {
  start: number;
  end: number;
  label: string;
  text: string;
  score: number | null;
  source: DetectionSource;
  parts?: RawSpan[];
  patternName?: string;
}

export interface EvaluatedDetection {
  id: string;
  text: string;
  start: number;
  end: number;
  label: string;
  confidence: number | null;
  source: DetectionSource;
  policyClassification: string;
  proposedAction: SanitisationDecision;
  finalAction: SanitisationDecision;
  userOverridden: boolean;
  matchedRuleText?: string;
  parts?: RawSpan[];
}

export interface TextRectBox {
  pageIndex: number;
  /** PDF page coordinates in points (origin bottom-left) */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Document fullText character range covered by this visual line/item */
  charStart: number;
  charEnd: number;
  text: string;
}

export interface ExtractedPage {
  pageIndex: number;
  widthPt: number;
  heightPt: number;
  text: string;
  charStart: number;
  charEnd: number;
  usedOcr: boolean;
  ocrConfidence?: number;
  textBoxes: TextRectBox[];
}

export interface ExtractedDocument {
  fileName: string;
  fileSizeBytes: number;
  kind: DocumentKind;
  fullText: string;
  pageCount: number;
  pages: ExtractedPage[];
  extractionWarnings: string[];
  usedOcrPages: number[];
  originalBytes: ArrayBuffer;
  hasComplexLayout: boolean;
}

export interface VerificationResult {
  passed: boolean;
  checkedAtIso: string;
  extractedTextLength: number;
  leakedTerms: Array<{
    detectionId: string;
    label: string;
    text: string;
    occurrences: number;
  }>;
  metadataStripped: boolean;
  exportMode: PdfExportMode;
  notes: string[];
}

export interface AuditReport {
  toolName: string;
  toolVersion: string;
  modelName: string;
  modelRevision: string;
  modelOnnxSha256: string;
  executionBackend: ExecutionBackend | 'fallback-only';
  generatedAtIso: string;
  document: {
    fileName: string;
    kind: DocumentKind;
    fileSizeBytes: number;
    pageCount: number;
    usedOcrPages: number[];
  };
  policy: {
    policyName: string;
    version: string;
    sha256: string;
  };
  summary: {
    totalDetections: number;
    redactedCount: number;
    reviewRemainingCount: number;
    retainedCount: number;
    manualAdditionsCount: number;
    overriddenCount: number;
  };
  verification: VerificationResult;
  detections: Array<{
    id: string;
    label: string;
    category: string;
    source: DetectionSource;
    confidence: number | null;
    start: number;
    end: number;
    proposedAction: SanitisationDecision;
    finalAction: SanitisationDecision;
    userOverridden: boolean;
    /** Only store length/redacted token preview when redacted, never raw PII in clean shareable audit logs? Or user chooses: keep masked preview */
    preview: string;
  }>;
  limitations: string[];
}

export interface WorkerProgressMessage {
  type: 'progress';
  stage: 'downloading' | 'verifying' | 'caching' | 'initializing' | 'inferring';
  message: string;
  loadedBytes?: number;
  totalBytes?: number;
  percent?: number;
}

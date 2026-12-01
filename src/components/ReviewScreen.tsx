import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Plus,
  RotateCcw,
  Search,
} from 'lucide-react';
import type {
  EvaluatedDetection,
  ExecutionBackend,
  ExtractedDocument,
  SanitisationDecision,
  SanitisationPolicy,
} from '../types/sanitise';

interface ReviewScreenProps {
  doc: ExtractedDocument;
  policy: SanitisationPolicy;
  detections: EvaluatedDetection[];
  backendUsed: ExecutionBackend;
  fallbackNotice: string | null;
  humanReviewConfirmed: boolean;
  onToggleHumanConfirmed: (confirmed: boolean) => void;
  onUpdateDecision: (id: string, action: SanitisationDecision) => void;
  onBulkUpdateAction: (from: SanitisationDecision, to: SanitisationDecision) => void;
  onAddManualRedaction: (start: number, end: number, action?: SanitisationDecision) => void;
  onRemoveManualRedaction: (id: string) => void;
  onBackToUpload: () => void;
  onProceedToExport: () => void;
}

const ACTION_STYLES: Record<
  SanitisationDecision,
  { chip: string; mark: string; border: string }
> = {
  REDACT: {
    chip: 'bg-rose-100 text-rose-900 border-rose-300',
    mark: 'bg-rose-200/80 text-rose-950 border-b-2 border-rose-600',
    border: 'border-l-4 border-l-rose-600',
  },
  REVIEW: {
    chip: 'bg-amber-100 text-amber-900 border-amber-300',
    mark: 'bg-amber-200/80 text-amber-950 border-b-2 border-amber-600',
    border: 'border-l-4 border-l-amber-500',
  },
  RETAIN: {
    chip: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    mark: 'bg-emerald-100 text-emerald-950 border-b-2 border-emerald-500',
    border: 'border-l-4 border-l-emerald-500',
  },
};

export function ReviewScreen({
  doc,
  policy,
  detections,
  backendUsed,
  fallbackNotice,
  humanReviewConfirmed,
  onToggleHumanConfirmed,
  onUpdateDecision,
  onBulkUpdateAction,
  onAddManualRedaction,
  onRemoveManualRedaction,
  onBackToUpload,
  onProceedToExport,
}: ReviewScreenProps) {
  const [filter, setFilter] = useState<'ALL' | SanitisationDecision>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(detections[0]?.id ?? null);
  const [selectionRange, setSelectionRange] = useState<{
    start: number;
    end: number;
    text: string;
  } | null>(null);
  const [manualTerm, setManualTerm] = useState('');
  const [manualNotice, setManualNotice] = useState<string | null>(null);

  const textContainerRef = useRef<HTMLDivElement>(null);

  const counts = useMemo(
    () => ({
      ALL: detections.length,
      REDACT: detections.filter((d) => d.finalAction === 'REDACT').length,
      REVIEW: detections.filter((d) => d.finalAction === 'REVIEW').length,
      RETAIN: detections.filter((d) => d.finalAction === 'RETAIN').length,
    }),
    [detections],
  );

  const filteredDetections = useMemo(
    () =>
      filter === 'ALL'
        ? detections
        : detections.filter((d) => d.finalAction === filter),
    [detections, filter],
  );

  // Build non-overlapping segments covering doc.fullText for highlighted rendering
  const textSegments = useMemo(() => {
    const sorted = detections
      .slice()
      .sort((a, b) => a.start - b.start || a.end - b.end);

    const segments: Array<
      | { kind: 'plain'; start: number; end: number; text: string }
      | { kind: 'span'; detection: EvaluatedDetection }
    > = [];

    let cursor = 0;
    for (const det of sorted) {
      if (det.start > cursor) {
        segments.push({
          kind: 'plain',
          start: cursor,
          end: det.start,
          text: doc.fullText.slice(cursor, det.start),
        });
      }
      if (det.start >= cursor && det.end > det.start) {
        segments.push({ kind: 'span', detection: det });
        cursor = det.end;
      }
    }
    if (cursor < doc.fullText.length) {
      segments.push({
        kind: 'plain',
        start: cursor,
        end: doc.fullText.length,
        text: doc.fullText.slice(cursor),
      });
    }
    return segments;
  }, [doc.fullText, detections]);

  const handleTextMouseUp = () => {
    const sel = window.getSelection();
    const container = textContainerRef.current;
    if (!sel || !container || sel.isCollapsed || sel.rangeCount === 0) {
      setSelectionRange(null);
      return;
    }
    const range = sel.getRangeAt(0);
    if (!container.contains(range.commonAncestorContainer)) {
      setSelectionRange(null);
      return;
    }

    // Walk text nodes with data-offset or cumulative length inside container
    const preRange = range.cloneRange();
    preRange.selectNodeContents(container);
    preRange.setEnd(range.startContainer, range.startOffset);
    const startOffset = preRange.toString().length;
    const selectedText = range.toString();
    const endOffset = startOffset + selectedText.length;

    if (
      selectedText.trim().length > 0 &&
      doc.fullText.slice(startOffset, endOffset) === selectedText
    ) {
      setSelectionRange({ start: startOffset, end: endOffset, text: selectedText });
    } else {
      setSelectionRange(null);
    }
  };

  const handleAddTermOccurrences = () => {
    const query = manualTerm.trim();
    if (!query) return;
    let idx = doc.fullText.toLowerCase().indexOf(query.toLowerCase());
    let added = 0;
    while (idx !== -1) {
      const end = idx + query.length;
      const overlaps = detections.some((d) => !(end <= d.start || idx >= d.end));
      if (!overlaps) {
        onAddManualRedaction(idx, end, 'REDACT');
        added++;
      }
      idx = doc.fullText.toLowerCase().indexOf(query.toLowerCase(), end);
    }
    setManualNotice(
      added > 0
        ? `Added ${added} manual REDACT span(s) matching "${query}".`
        : `No uncovered occurrences of "${query}" found.`,
    );
    if (added > 0) setManualTerm('');
  };

  return (
    <div className="space-y-5">
      {/* Top Status & Warnings */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              Review Detected Information
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              Document: <strong>{doc.fileName}</strong> · Policy:{' '}
              <strong>
                {policy.policyName} (v{policy.version})
              </strong>{' '}
              · Inference backend: <code>{backendUsed.toUpperCase()}</code>
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs font-medium">
            <span className="rounded-lg bg-rose-100 px-3 py-1.5 text-rose-900">
              REDACT: {counts.REDACT}
            </span>
            <span className="rounded-lg bg-amber-100 px-3 py-1.5 text-amber-900">
              REVIEW: {counts.REVIEW}
            </span>
            <span className="rounded-lg bg-emerald-100 px-3 py-1.5 text-emerald-900">
              RETAIN: {counts.RETAIN}
            </span>
          </div>
        </div>

        {(fallbackNotice || doc.extractionWarnings.length > 0) && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-1">
            <div className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-amber-700" />
              Extraction &amp; Runtime Notices
            </div>
            {fallbackNotice && <p>• {fallbackNotice}</p>}
            {doc.extractionWarnings.map((w) => (
              <p key={w}>• {w}</p>
            ))}
          </div>
        )}
      </section>

      {/* Main Split Workspace */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Highlighted Document Text */}
        <section className="lg:col-span-7 flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Extracted Document Text
              </h2>
              <p className="text-xs text-slate-500">
                Highlight any text with your cursor to add a manual redaction.
              </p>
            </div>
            {selectionRange && (
              <button
                type="button"
                onClick={() => {
                  onAddManualRedaction(selectionRange.start, selectionRange.end, 'REDACT');
                  setSelectionRange(null);
                  window.getSelection()?.removeAllRanges();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Redact Selection
              </button>
            )}
          </div>

          <div
            ref={textContainerRef}
            onMouseUp={handleTextMouseUp}
            className="max-h-[34rem] overflow-y-auto p-5 font-mono text-[13px] leading-6 whitespace-pre-wrap text-slate-800"
          >
            {textSegments.map((seg) => {
              if (seg.kind === 'plain') {
                return <span key={`p-${seg.start}`}>{seg.text}</span>;
              }
              const det = seg.detection;
              const isSelected = det.id === selectedId;
              return (
                <button
                  key={det.id}
                  type="button"
                  onClick={() => setSelectedId(det.id)}
                  title={`${det.label} (${det.finalAction})`}
                  className={`inline rounded px-0.5 text-left font-mono transition ${
                    ACTION_STYLES[det.finalAction].mark
                  } ${isSelected ? 'ring-2 ring-slate-900 ring-offset-1' : ''}`}
                >
                  {det.text}
                </button>
              );
            })}
          </div>
        </section>

        {/* Right: Detection Triage & Manual Addition */}
        <section className="lg:col-span-5 flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Detected Spans ({filteredDetections.length})
              </h2>
              {counts.REVIEW > 0 && (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => onBulkUpdateAction('REVIEW', 'REDACT')}
                    className="rounded border border-rose-300 bg-white px-2 py-1 text-[11px] font-medium text-rose-800 hover:bg-rose-50"
                  >
                    Redact All Review
                  </button>
                  <button
                    type="button"
                    onClick={() => onBulkUpdateAction('REVIEW', 'RETAIN')}
                    className="rounded border border-emerald-300 bg-white px-2 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-50"
                  >
                    Retain All Review
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter detections">
              {(['ALL', 'REDACT', 'REVIEW', 'RETAIN'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab}
                  onClick={() => setFilter(tab)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    filter === tab
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {tab} ({counts[tab]})
                </button>
              ))}
            </div>

            {/* Quick Manual Term Redaction */}
            <div className="flex gap-1.5">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={manualTerm}
                  onChange={(e) => setManualTerm(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddTermOccurrences();
                  }}
                  placeholder="Find & manually redact term..."
                  aria-label="Find and manually redact exact term"
                  className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={handleAddTermOccurrences}
                className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-900"
              >
                Add
              </button>
            </div>
            {manualNotice && <p className="text-[11px] text-slate-600">{manualNotice}</p>}
          </div>

          <div className="max-h-[28rem] overflow-y-auto divide-y divide-slate-100 p-3 space-y-2">
            {filteredDetections.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                No detections in this filter view.
              </p>
            ) : (
              filteredDetections.map((det) => {
                const isSelected = det.id === selectedId;
                return (
                  <article
                    key={det.id}
                    onClick={() => setSelectedId(det.id)}
                    className={`rounded-xl border border-slate-200 bg-white p-3 transition ${
                      ACTION_STYLES[det.finalAction].border
                    } ${isSelected ? 'ring-2 ring-slate-900/20 bg-slate-50/70' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-semibold text-slate-900 break-all">
                          {det.text}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-800">
                            {det.label}
                          </span>
                          <span>{det.policyClassification}</span>
                          <span>
                            · offsets {det.start}–{det.end}
                          </span>
                          {det.confidence !== null && (
                            <span>· {Math.round(det.confidence * 100)}%</span>
                          )}
                          <span>· {det.source}</span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500">
                          Policy proposed: <strong>{det.proposedAction}</strong>
                          {det.matchedRuleText ? ` (${det.matchedRuleText})` : ''}
                          {det.userOverridden && ' · Modified by reviewer'}
                        </div>
                      </div>

                      {det.source === 'manual' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveManualRedaction(det.id);
                          }}
                          title="Remove manual addition"
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="mt-2.5 flex items-center gap-1.5">
                      {(['REDACT', 'REVIEW', 'RETAIN'] as const).map((action) => {
                        const active = det.finalAction === action;
                        return (
                          <button
                            key={action}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateDecision(det.id, action);
                            }}
                            className={`flex-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                              active
                                ? ACTION_STYLES[action].chip
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {action}
                          </button>
                        );
                      })}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Confirmation Footer */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <label className="flex items-start gap-2.5 text-sm text-slate-800 cursor-pointer max-w-2xl">
          <input
            type="checkbox"
            checked={humanReviewConfirmed}
            onChange={(e) => onToggleHumanConfirmed(e.target.checked)}
            className="mt-1 h-4 w-4 rounded border-slate-300 accent-slate-900"
          />
          <span>
            <strong>Mandatory Human Confirmation:</strong> I have inspected the extracted text and
            decisions ({counts.REDACT} redacted, {counts.REVIEW} unresolved review items,{' '}
            {counts.RETAIN} retained) and understand AI detection is not 100% complete.
          </span>
        </label>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onBackToUpload}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
          <button
            type="button"
            disabled={!humanReviewConfirmed}
            onClick={onProceedToExport}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            <Check className="h-4 w-4" />
            Confirm &amp; Export
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>
    </div>
  );
}

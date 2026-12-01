import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { SAFETY_LIMITATIONS } from '../documents/auditReport';
import { NULLIFY_MODEL_INFO } from '../ai/modelRegistry';

interface InfoDialogProps {
  open: boolean;
  onClose: () => void;
}

export function InfoDialog({ open, onClose }: InfoDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="safety-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="bt-dialog m-auto max-w-2xl w-[calc(100%-2rem)] rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
        <h2 id="safety-dialog-title" className="text-lg font-semibold text-slate-900">
          Model Attribution, Privacy &amp; Safety Limitations
        </h2>
        <button
          type="button"
          onClick={onClose}
          autoFocus
          aria-label="Close modal"
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="max-h-[75vh] overflow-y-auto px-6 py-5 space-y-5 text-sm leading-relaxed text-slate-700">
        <section>
          <h3 className="font-semibold text-slate-900 mb-1.5">Browser-Only Guarantee</h3>
          <p>
            Documents, extracted text, Markdown policies, detections, and sanitised PDFs stay
            strictly inside browser memory and local cache. External network requests are used only
            to download pinned Nullify 68M model files (verified via SHA256 before use) and optional
            Tesseract OCR language data if you enable OCR for scanned PDFs.
          </p>
        </section>

        <section>
          <h3 className="font-semibold text-slate-900 mb-1.5">
            Mandatory Human Review &amp; Known Limitations
          </h3>
          <ul className="list-disc pl-5 space-y-1.5">
            {SAFETY_LIMITATIONS.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <section className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1.5 text-xs text-slate-600">
          <div className="font-semibold text-slate-900">
            Nullify 68M Attribution ({NULLIFY_MODEL_INFO.license})
          </div>
          <p>
            Copyright 2026 Null Velocity (derived from <code>jhu-clsp/ettin-encoder-68m</code>, MIT
            License). Licensed under the Apache License, Version 2.0.
          </p>
          <p>
            Mirrored revision: <code>{NULLIFY_MODEL_INFO.mirrorRepo}</code> (
            <code>{NULLIFY_MODEL_INFO.mirrorCommit.slice(0, 12)}</code>), upstream:{' '}
            <code>{NULLIFY_MODEL_INFO.upstreamRepo}</code>.
          </p>
          <p className="break-all">
            Pinned ONNX SHA256: <code>{NULLIFY_MODEL_INFO.onnxSha256}</code>
          </p>
        </section>
      </div>

      <div className="flex justify-end border-t border-slate-200 px-6 py-3.5 bg-slate-50 rounded-b-2xl">
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
        >
          Done
        </button>
      </div>
    </dialog>
  );
}

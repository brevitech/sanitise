import { describe, expect, it } from 'vitest';
import { detectStructuredPatterns, mergeModelAndRegexSpans } from '../ai/regexDetectors';
import { DEFAULT_POLICY_MARKDOWN } from '../policy/defaultPolicy';
import { evaluateSpansAgainstPolicy } from '../policy/policyEngine';
import { parseMarkdownPolicy } from '../policy/policyParser';
import { extractPdfDocument } from './pdfProcessor';
import { buildCleanTextPdf, generateSanitisedPdf, verifyRedactedPdf } from './pdfRedactor';

describe('Permanent PDF Redaction & Verification Round-Trip', () => {
  it('removes redacted terms completely and passes PDF.js verification', async () => {
    const sourceText = [
      'Brevitech Security Briefing',
      'Contact Alice Henderson at alice.henderson@brevitech-example.org or 192.168.14.88.',
      'Reference code stays visible: PUBLIC-TELEMETRY-01.',
    ].join('\n');

    const rawPdf = await buildCleanTextPdf(sourceText);
    const extracted = await extractPdfDocument('brief.pdf', rawPdf.buffer as ArrayBuffer, {
      enableOcrFallback: false,
    });

    expect(extracted.fullText).toContain('alice.henderson@brevitech-example.org');
    expect(extracted.fullText).toContain('192.168.14.88');

    const regexSpans = detectStructuredPatterns(extracted.fullText);
    const policy = parseMarkdownPolicy(DEFAULT_POLICY_MARKDOWN);
    const evaluated = evaluateSpansAgainstPolicy(
      mergeModelAndRegexSpans([], regexSpans),
      policy,
    );

    const out = await generateSanitisedPdf(extracted, evaluated, 'sanitised-text-pdf');
    expect(out.verification.passed).toBe(true);
    expect(out.verification.leakedTerms).toHaveLength(0);
    expect(out.sanitisedText).not.toContain('alice.henderson@brevitech-example.org');
    expect(out.sanitisedText).not.toContain('192.168.14.88');
    expect(out.sanitisedText).toContain('PUBLIC-TELEMETRY-01');
  });

  it('flags verification failure if any REDACT string survives inside an unsafe PDF', async () => {
    const unsafeText = 'Report prepared for Alice Henderson (alice@brevitech-example.org).';
    const unsafePdf = await buildCleanTextPdf(unsafeText);

    const verification = await verifyRedactedPdf(
      unsafePdf,
      [
        {
          id: 'det-1',
          text: 'alice@brevitech-example.org',
          start: 37,
          end: 64,
          label: 'EMAIL',
          confidence: 0.99,
          source: 'regex',
          policyClassification: 'Email address',
          proposedAction: 'REDACT',
          finalAction: 'REDACT',
          userOverridden: false,
        },
      ],
      'sanitised-text-pdf',
    );

    expect(verification.passed).toBe(false);
    expect(verification.leakedTerms).toHaveLength(1);
    expect(verification.leakedTerms[0].text).toBe('alice@brevitech-example.org');
  });
});

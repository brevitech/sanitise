import { describe, expect, it } from 'vitest';
import { DEFAULT_POLICY_MARKDOWN } from './defaultPolicy';
import { createManualDetection, evaluateSpansAgainstPolicy } from './policyEngine';
import { parseMarkdownPolicy } from './policyParser';
import type { RawSpan } from '../types/sanitise';

describe('Independent Markdown Policy Engine', () => {
  it('parses frontmatter and REDACT / REVIEW / RETAIN sections', () => {
    const policy = parseMarkdownPolicy(DEFAULT_POLICY_MARKDOWN);
    expect(policy.policyName).toBe('Institutional Document Sanitisation');
    expect(policy.version).toBe('1.0');
    expect(policy.categoryDefaults['PERSON']).toBe('REDACT');
    expect(policy.categoryDefaults['EMAIL']).toBe('REDACT');
    expect(policy.categoryDefaults['ORGANIZATION']).toBe('REVIEW');
    expect(policy.categoryDefaults['DATE']).toBe('REVIEW');
  });

  it('produces different sanitisation actions from the same AI spans under different policies', () => {
    const strictPolicy = parseMarkdownPolicy(`---
policy_name: Strict Redaction
version: 2.0
---
## REDACT
- Personal names
- Dates
- Organisation names
## RETAIN
- Public information
`);

    const defaultPolicy = parseMarkdownPolicy(DEFAULT_POLICY_MARKDOWN);

    const aiSpans: RawSpan[] = [
      { start: 0, end: 10, label: 'PERSON', text: 'Alice Moss', score: 0.98, source: 'nullify-68m' },
      { start: 15, end: 27, label: 'DATE', text: '14 Nov 2026', score: 0.91, source: 'nullify-68m' },
      { start: 32, end: 41, label: 'ORGANIZATION', text: 'Brevitech', score: 0.89, source: 'nullify-68m' },
    ];

    const evalDefault = evaluateSpansAgainstPolicy(aiSpans, defaultPolicy);
    expect(evalDefault.map((d) => d.finalAction)).toEqual(['REDACT', 'REVIEW', 'REVIEW']);

    const evalStrict = evaluateSpansAgainstPolicy(aiSpans, strictPolicy);
    expect(evalStrict.map((d) => d.finalAction)).toEqual(['REDACT', 'REDACT', 'REDACT']);
  });

  it('supports manual redaction creation with exact offsets', () => {
    const docText = 'Internal project codename: Project Apollo-9.';
    const start = docText.indexOf('Project Apollo-9');
    const end = start + 'Project Apollo-9'.length;
    const det = createManualDetection(docText, start, end, 'REDACT');
    expect(det.text).toBe('Project Apollo-9');
    expect(det.source).toBe('manual');
    expect(det.finalAction).toBe('REDACT');
  });

  it('rejects empty or rule-less policies cleanly', () => {
    expect(() => parseMarkdownPolicy('')).toThrow();
    expect(() => parseMarkdownPolicy('# Just a heading\nNo rules here.')).toThrow();
  });
});

import type { RawSpan } from '../types/sanitise';

interface PatternDef {
  name: string;
  label: string;
  regex: RegExp;
  confidence: number;
  validator?: (match: string) => boolean;
}

function passesLuhn(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

function isValidIpv4(raw: string): boolean {
  const parts = raw.split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    const num = Number(p);
    return /^\d{1,3}$/.test(p) && num >= 0 && num <= 255;
  });
}

const STRUCTURED_PATTERNS: PatternDef[] = [
  {
    name: 'Email address',
    label: 'EMAIL',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    confidence: 0.99,
  },
  {
    name: 'Payment card (Luhn verified)',
    label: 'BANK_ACCOUNT',
    regex: /\b(?:\d[ -]*?){13,19}\b/g,
    confidence: 0.96,
    validator: passesLuhn,
  },
  {
    name: 'IBAN identifier',
    label: 'BANK_ACCOUNT',
    regex: /\b[A-Z]{2}\d{2}[ ]?(?:[A-Z0-9]{4}[ ]?){2,7}[A-Z0-9]{1,4}\b/g,
    confidence: 0.95,
  },
  {
    name: 'IPv4 address',
    label: 'IP',
    regex: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g,
    confidence: 0.97,
    validator: isValidIpv4,
  },
  {
    name: 'US SSN pattern',
    label: 'ID',
    regex: /\b\d{3}-\d{2}-\d{4}\b/g,
    confidence: 0.96,
  },
  {
    name: 'UK National Insurance number',
    label: 'ID',
    regex: /\b[A-CEGHJ-PR-TW-Z]{2}\s?\d{2}\s?\d{2}\s?\d{2}\s?[A-D]\b/gi,
    confidence: 0.93,
  },
  {
    name: 'Credential / API token',
    label: 'SECRET',
    regex:
      /\b(?:hf_[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35})\b/g,
    confidence: 0.99,
  },
  {
    name: 'Credential key-value pair',
    label: 'SECRET',
    regex: /(?:password|passwd|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*["']?([^\s"']{6,})["']?/gi,
    confidence: 0.94,
  },
  {
    name: 'International phone number',
    label: 'PHONE',
    regex: /(?<!\w)(?:\+\d{1,3}[-.\s]?)?(?:\(\d{2,4}\)|\d{2,4})[-.\s]\d{3,4}[-.\s]\d{3,4}(?!\w)/g,
    confidence: 0.88,
  },
];

/**
 * Deterministic regex augmentation for structured PII formats (IBANs, Luhn cards, tokens, emails, IPs).
 * Only augments or fills gaps; never replaces Nullify 68M model inference.
 */
export function detectStructuredPatterns(text: string): RawSpan[] {
  const spans: RawSpan[] = [];
  for (const def of STRUCTURED_PATTERNS) {
    def.regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = def.regex.exec(text)) !== null) {
      const matchedText = match[1] && match[0].toLowerCase().includes('password')
        ? match[0]
        : match[0];
      const start = match.index;
      const end = start + matchedText.length;
      if (def.validator && !def.validator(matchedText)) continue;
      spans.push({
        start,
        end,
        label: def.label,
        text: matchedText,
        score: def.confidence,
        source: 'regex',
        patternName: def.name,
      });
    }
  }
  return spans;
}

/**
 * Merge AI model spans with structured regex spans.
 * Model spans take precedence on identical or overlapping intervals unless the regex provides a sharper structured match on an uncovered region.
 */
export function mergeModelAndRegexSpans(
  modelSpans: readonly RawSpan[],
  regexSpans: readonly RawSpan[],
): RawSpan[] {
  const combined: RawSpan[] = [...modelSpans];

  for (const rx of regexSpans) {
    const overlapsModel = modelSpans.some(
      (ms) => !(rx.end <= ms.start || rx.start >= ms.end),
    );
    if (!overlapsModel) {
      combined.push(rx);
    }
  }

  return combined.sort(
    (a, b) => a.start - b.start || a.end - b.end || a.label.localeCompare(b.label),
  );
}

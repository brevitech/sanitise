import type {
  EvaluatedDetection,
  RawSpan,
  SanitisationDecision,
  SanitisationPolicy,
} from '../types/sanitise';

const LABEL_DISPLAY: Record<string, string> = {
  PERSON: 'Personal name',
  NAME_GIVEN: 'Given name',
  NAME_FAMILY: 'Family name',
  EMAIL: 'Email address',
  PHONE: 'Phone number',
  ADDRESS: 'Residential / street address',
  BANK_ACCOUNT: 'Bank account / card identifier',
  ID: 'Personal identification number',
  SECRET: 'Password / credential',
  IP: 'IP address',
  ORGANIZATION: 'Organisation name',
  LOCATION: 'Location',
  DATE: 'Date',
  URL: 'URL',
  USERNAME: 'Username / handle',
  MANUAL: 'Manual user selection',
};

export function describeDetectionLabel(label: string): string {
  return LABEL_DISPLAY[label] ?? label;
}

/**
 * Policy Engine: completely independent from the AI model.
 * Evaluates each detected span strictly against the parsed Markdown policy.
 */
export function evaluateSpansAgainstPolicy(
  spans: readonly RawSpan[],
  policy: SanitisationPolicy,
): EvaluatedDetection[] {
  // Determine catch-all fallback rule (e.g. "Other potentially sensitive references" under REVIEW)
  const catchAllRule = policy.rules.find((r) => r.mappedCategories.length === 0);

  return spans.map((span, idx) => {
    const lowerText = span.text.toLowerCase();

    // 1. Check explicit quoted keyword rules first
    const keywordMatch = policy.rules.find((rule) =>
      rule.keywords.some((kw) => lowerText.includes(kw)),
    );

    // 2. Check category mapping from policy rules
    const categoryRule = policy.rules.find((rule) =>
      rule.mappedCategories.includes(span.label),
    );

    const mappedDecision: SanitisationDecision | undefined =
      keywordMatch?.decision ??
      policy.categoryDefaults[span.label] ??
      categoryRule?.decision ??
      catchAllRule?.decision;

    // Conservative fallback when a category isn't in the policy at all: REVIEW for human triage
    const proposedAction: SanitisationDecision = mappedDecision ?? 'REVIEW';
    const matchedRule = keywordMatch ?? categoryRule ?? catchAllRule;

    return {
      id: `det-${idx + 1}-${span.start}-${span.end}`,
      text: span.text,
      start: span.start,
      end: span.end,
      label: span.label,
      confidence: span.score,
      source: span.source,
      policyClassification: describeDetectionLabel(span.label),
      proposedAction,
      finalAction: proposedAction,
      userOverridden: false,
      matchedRuleText: matchedRule?.rawText,
      parts: span.parts,
    };
  });
}

/**
 * Helper to create a manual user redaction span on any selected text range.
 */
export function createManualDetection(
  fullText: string,
  start: number,
  end: number,
  action: SanitisationDecision = 'REDACT',
): EvaluatedDetection {
  const safeStart = Math.max(0, Math.min(start, fullText.length));
  const safeEnd = Math.max(safeStart, Math.min(end, fullText.length));
  const text = fullText.slice(safeStart, safeEnd);

  return {
    id: `manual-${Date.now()}-${safeStart}-${safeEnd}`,
    text,
    start: safeStart,
    end: safeEnd,
    label: 'MANUAL',
    confidence: 1.0,
    source: 'manual',
    policyClassification: 'Manual user selection',
    proposedAction: action,
    finalAction: action,
    userOverridden: false,
    matchedRuleText: 'Added during mandatory human review',
  };
}

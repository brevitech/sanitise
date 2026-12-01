import type { PolicyRule, SanitisationDecision, SanitisationPolicy } from '../types/sanitise';

interface CategoryMapping {
  patterns: RegExp[];
  categories: string[];
}

const RULE_CATEGORY_MAPPINGS: CategoryMapping[] = [
  {
    patterns: [/\bpersonal names?\b/i, /\bpeople\b/i, /\bperson\b/i, /\bfull names?\b/i, /\bgiven names?\b/i, /\bsurnames?\b/i],
    categories: ['PERSON', 'NAME_GIVEN', 'NAME_FAMILY'],
  },
  {
    patterns: [/\bemail/i, /\be-mail/i],
    categories: ['EMAIL'],
  },
  {
    patterns: [/\bphone/i, /\btelephone/i, /\bmobile/i, /\bfax\b/i],
    categories: ['PHONE'],
  },
  {
    patterns: [/\bresidential address/i, /\bstreet address/i, /\bpostal address/i, /\bhome address/i, /\baddresses?\b/i],
    categories: ['ADDRESS'],
  },
  {
    patterns: [/\bbank account/i, /\biban\b/i, /\bsort code\b/i, /\bcredit card\b/i, /\bpayment card/i, /\bfinancial/i],
    categories: ['BANK_ACCOUNT', 'ID'],
  },
  {
    patterns: [/\bpersonal identification/i, /\bnational id/i, /\bpassport/i, /\bssn\b/i, /\bsocial security/i, /\btax id/i, /\bidentification numbers?\b/i],
    categories: ['ID'],
  },
  {
    patterns: [/\bpasswords?\b/i, /\baccess credentials?\b/i, /\bcredentials?\b/i, /\bsecrets?\b/i, /\bapi keys?\b/i, /\btokens?\b/i],
    categories: ['SECRET'],
  },
  {
    patterns: [/\bip address/i, /\bipv[46]\b/i],
    categories: ['IP'],
  },
  {
    patterns: [/\borganis?ation/i, /\bcompan(?:y|ies)\b/i, /\bemployer/i, /\bcorporate\b/i],
    categories: ['ORGANIZATION'],
  },
  {
    patterns: [/\blocations?\b/i, /\bcities\b/i, /\bcountries\b/i, /\bplaces?\b/i],
    categories: ['LOCATION'],
  },
  {
    patterns: [/\bdates?\b/i, /\bbirth\s?date/i, /\bdob\b/i, /\btimestamps?\b/i],
    categories: ['DATE'],
  },
  {
    patterns: [/\burls?\b/i, /\bweb links?\b/i, /\bdomains?\b/i],
    categories: ['URL'],
  },
  {
    patterns: [/\busernames?\b/i, /\bhandles?\b/i, /\blogin ids?\b/i],
    categories: ['USERNAME'],
  },
];

function inferCategoriesForRuleText(ruleText: string): string[] {
  const matched = new Set<string>();
  for (const entry of RULE_CATEGORY_MAPPINGS) {
    if (entry.patterns.some((rx) => rx.test(ruleText))) {
      for (const cat of entry.categories) {
        matched.add(cat);
      }
    }
  }
  return [...matched];
}

function extractKeywords(ruleText: string): string[] {
  // Quoted terms or parenthetical terms act as explicit keyword matches
  const keywords: string[] = [];
  const quoted = ruleText.matchAll(/["'`]([^"'`]+)["'`]/g);
  for (const m of quoted) {
    const val = m[1].trim();
    if (val) keywords.push(val.toLowerCase());
  }
  return keywords;
}

function parseFrontmatter(markdown: string): {
  meta: Record<string, string>;
  body: string;
} {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(normalized.trimStart());
  if (!match) {
    return { meta: {}, body: normalized };
  }
  const meta: Record<string, string> = {};
  for (const line of match[1].split('\n')) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim().replace(/^["']|["']$/g, '');
    if (key) meta[key] = val;
  }
  return { meta, body: match[2] };
}

/**
 * Parses an independent Markdown sanitisation policy containing YAML frontmatter
 * and ## REDACT / ## REVIEW / ## RETAIN rule headings.
 */
export function parseMarkdownPolicy(markdown: string): SanitisationPolicy {
  if (!markdown.trim()) {
    throw new Error('Policy file is empty.');
  }

  const { meta, body } = parseFrontmatter(markdown);
  const lines = body.split('\n');

  let currentDecision: SanitisationDecision | null = null;
  const rules: PolicyRule[] = [];
  const categoryDefaults: Record<string, SanitisationDecision> = {};
  let ruleIndex = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const headingMatch = /^#{1,6}\s+(REDACT|REVIEW|RETAIN)\b/i.exec(line);
    if (headingMatch) {
      currentDecision = headingMatch[1].toUpperCase() as SanitisationDecision;
      continue;
    }

    // Stop applying a decision section if an unrelated heading starts
    if (/^#{1,6}\s+/.test(line)) {
      currentDecision = null;
      continue;
    }

    if (!currentDecision) continue;

    const bulletMatch = /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (!bulletMatch) continue;

    const ruleText = bulletMatch[1].trim();
    if (!ruleText) continue;

    const mappedCategories = inferCategoriesForRuleText(ruleText);
    const keywords = extractKeywords(ruleText);

    rules.push({
      id: `rule-${++ruleIndex}`,
      rawText: ruleText,
      decision: currentDecision,
      mappedCategories,
      keywords,
    });

    for (const cat of mappedCategories) {
      // Precedence if mentioned multiple times: REDACT > REVIEW > RETAIN unless explicit
      const prev = categoryDefaults[cat];
      if (!prev) {
        categoryDefaults[cat] = currentDecision;
      } else if (currentDecision === 'REDACT') {
        categoryDefaults[cat] = 'REDACT';
      } else if (currentDecision === 'REVIEW' && prev === 'RETAIN') {
        categoryDefaults[cat] = 'REVIEW';
      }
    }
  }

  if (rules.length === 0) {
    throw new Error(
      'No policy rules found. Ensure your Markdown policy has ## REDACT, ## REVIEW, or ## RETAIN sections with bullet points.',
    );
  }

  return {
    policyName: meta['policy_name'] || meta['name'] || 'Untitled Sanitisation Policy',
    version: meta['version'] || '1.0',
    description: meta['description'],
    rawMarkdown: markdown,
    rules,
    categoryDefaults,
  };
}

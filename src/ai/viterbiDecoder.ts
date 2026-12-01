import type { RawSpan } from '../types/sanitise';

export const NULLIFY_MAX_TOKENS = 1024;
export const NAME_LABELS = new Set(['NAME_GIVEN', 'NAME_FAMILY']);

export const NULLIFY_ID2LABEL: readonly string[] = [
  'O',
  'B-NAME_GIVEN',
  'I-NAME_GIVEN',
  'E-NAME_GIVEN',
  'S-NAME_GIVEN',
  'B-EMAIL',
  'I-EMAIL',
  'E-EMAIL',
  'S-EMAIL',
  'B-PHONE',
  'I-PHONE',
  'E-PHONE',
  'S-PHONE',
  'B-ADDRESS',
  'I-ADDRESS',
  'E-ADDRESS',
  'S-ADDRESS',
  'B-ID',
  'I-ID',
  'E-ID',
  'S-ID',
  'B-USERNAME',
  'I-USERNAME',
  'E-USERNAME',
  'S-USERNAME',
  'B-URL',
  'I-URL',
  'E-URL',
  'S-URL',
  'B-IP',
  'I-IP',
  'E-IP',
  'S-IP',
  'B-DATE',
  'I-DATE',
  'E-DATE',
  'S-DATE',
  'B-SECRET',
  'I-SECRET',
  'E-SECRET',
  'S-SECRET',
  'B-ORGANIZATION',
  'I-ORGANIZATION',
  'E-ORGANIZATION',
  'S-ORGANIZATION',
  'B-NAME_FAMILY',
  'I-NAME_FAMILY',
  'E-NAME_FAMILY',
  'S-NAME_FAMILY',
  'B-LOCATION',
  'I-LOCATION',
  'E-LOCATION',
  'S-LOCATION',
];

type BioesPrefix = 'O' | 'B' | 'I' | 'E' | 'S';

interface ParsedTag {
  prefix: BioesPrefix;
  kind: string | null;
}

export interface BioesScheme {
  parsed: ParsedTag[];
  k: number;
  full: boolean[];
  restricted: boolean[];
  firstOk: boolean[];
  endOk: boolean[];
}

export type CharOffset = readonly [number, number];

export interface TextWindow {
  charStart: number;
  charEnd: number;
  tokenStart: number;
  tokenEnd: number;
}

const schemeCache = new Map<string, BioesScheme>();

function parseSchema(tags: readonly string[]): ParsedTag[] {
  const unique = new Set(tags);
  if (unique.size !== tags.length || tags.filter((t) => t === 'O').length !== 1) {
    throw new Error('Need one O and unique BIOES tags');
  }
  const parsed: ParsedTag[] = [];
  const groups = new Map<string, Set<string>>();
  for (const tag of tags) {
    if (tag === 'O') {
      parsed.push({ prefix: 'O', kind: null });
      continue;
    }
    const dash = tag.indexOf('-');
    if (dash <= 0) {
      throw new Error(`Invalid BIOES tag: ${tag}`);
    }
    const prefix = tag.slice(0, dash);
    const kind = tag.slice(dash + 1);
    if (!kind || (prefix !== 'B' && prefix !== 'I' && prefix !== 'E' && prefix !== 'S')) {
      throw new Error(`Invalid BIOES tag: ${tag}`);
    }
    parsed.push({ prefix, kind });
    let set = groups.get(kind);
    if (!set) {
      set = new Set();
      groups.set(kind, set);
    }
    set.add(prefix);
  }
  if (groups.size === 0) {
    throw new Error('BIOES tag schema must have at least one category');
  }
  for (const [kind, prefixes] of groups.entries()) {
    if (
      prefixes.size !== 4 ||
      !prefixes.has('B') ||
      !prefixes.has('I') ||
      !prefixes.has('E') ||
      !prefixes.has('S')
    ) {
      throw new Error(`Category ${kind} must define B, I, E, and S tags`);
    }
  }
  return parsed;
}

function legalTransition(left: ParsedTag, right: ParsedTag): boolean {
  const a = left.prefix;
  const b = right.prefix;
  if (a === 'O' || a === 'E' || a === 'S') {
    return b === 'O' || b === 'B' || b === 'S';
  }
  return (b === 'I' || b === 'E') && left.kind === right.kind;
}

export function buildBioesScheme(tags: readonly string[]): BioesScheme {
  const key = tags.join('\u0001');
  const cached = schemeCache.get(key);
  if (cached) return cached;

  const parsed = parseSchema(tags);
  const k = parsed.length;
  const firstOk = parsed.map((p) => p.prefix === 'O' || p.prefix === 'B' || p.prefix === 'S');
  const endOk = parsed.map((p) => p.prefix === 'O' || p.prefix === 'E' || p.prefix === 'S');
  const full = new Array<boolean>(k * k).fill(false);
  const restricted = new Array<boolean>(k * k).fill(false);

  for (let j = 0; j < k; j++) {
    for (let i = 0; i < k; i++) {
      const ok = legalTransition(parsed[j], parsed[i]);
      full[j * k + i] = ok;
      if (ok) {
        const pj = parsed[j].prefix;
        const pi = parsed[i].prefix;
        restricted[j * k + i] =
          (pj === 'O' && pi === 'O') ||
          ((pj === 'B' || pj === 'I') &&
            (pi === 'I' || pi === 'E') &&
            parsed[j].kind === parsed[i].kind);
      }
    }
  }

  const scheme: BioesScheme = { parsed, k, full, restricted, firstOk, endOk };
  schemeCache.set(key, scheme);
  return scheme;
}

/**
 * Hard-legal BIOES Viterbi forward/backtrack decoder mirroring nullify.py `_viterbi`.
 * First maximal legal predecessor wins ties (ascending tag index).
 */
export function runViterbi(
  rows: readonly ArrayLike<number>[],
  scheme: BioesScheme,
  boundaryAllowed: readonly boolean[],
): number[] {
  const n = rows.length;
  const { k, full, restricted, firstOk, endOk } = scheme;
  if (n === 0) return [];

  let previous = new Float64Array(k);
  for (let i = 0; i < k; i++) {
    previous[i] = firstOk[i] ? rows[0][i] : Number.NEGATIVE_INFINITY;
  }

  const back: Int32Array[] = [];
  for (let t = 1; t < n; t++) {
    const allowedMat = boundaryAllowed[t - 1] ? full : restricted;
    const stepBack = new Int32Array(k);
    const nextPrev = new Float64Array(k);
    const curRow = rows[t];

    for (let i = 0; i < k; i++) {
      let bestVal = Number.NEGATIVE_INFINITY;
      let bestIdx = 0;
      for (let j = 0; j < k; j++) {
        if (!allowedMat[j * k + i]) continue;
        const cand = previous[j];
        if (cand > bestVal) {
          bestVal = cand;
          bestIdx = j;
        }
      }
      stepBack[i] = bestIdx;
      nextPrev[i] = bestVal + curRow[i];
    }

    back.push(stepBack);
    previous = nextPrev;
  }

  let bestEndVal = Number.NEGATIVE_INFINITY;
  let bestEndIdx = 0;
  for (let i = 0; i < k; i++) {
    if (!endOk[i]) continue;
    if (previous[i] > bestEndVal) {
      bestEndVal = previous[i];
      bestEndIdx = i;
    }
  }

  const path = new Array<number>(n);
  path[n - 1] = bestEndIdx;
  for (let t = n - 2; t >= 0; t--) {
    path[t] = back[t][path[t + 1]];
  }
  return path;
}

function softmaxProb(row: ArrayLike<number>, targetIndex: number): number {
  let peak = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < row.length; i++) {
    if (row[i] > peak) peak = row[i];
  }
  let denom = 0;
  for (let i = 0; i < row.length; i++) {
    denom += Math.exp(row[i] - peak);
  }
  return Math.exp(row[targetIndex] - peak) / denom;
}

export function snapSpanBoundaries(text: string, span: Omit<RawSpan, 'text'>): RawSpan | null {
  const raw = text.slice(span.start, span.end);
  const stripped = raw.trim();
  if (!stripped) return null;
  const leading = raw.length - raw.replace(/^\s+/, '').length;
  const trailing = raw.length - raw.replace(/\s+$/, '').length;
  const start = span.start + leading;
  const end = span.end - trailing;
  return {
    ...span,
    start,
    end,
    text: text.slice(start, end),
  };
}

/**
 * Decode token logits for a single window into character spans, matching nullify.py `_decode`.
 */
export function decodeWindowSpans(
  text: string,
  offsets: readonly CharOffset[],
  logits: readonly ArrayLike<number>[],
  tags: readonly string[],
  attentionMask: readonly number[],
  specialTokensMask: readonly number[],
): RawSpan[] {
  const n = offsets.length;
  const scheme = buildBioesScheme(tags);
  if (logits.length !== n) {
    throw new Error(`Offset/logit length mismatch (${n} vs ${logits.length})`);
  }

  const active: number[] = [];
  for (let i = 0; i < n; i++) {
    const [a, b] = offsets[i];
    if (!attentionMask[i] || specialTokensMask[i] || (a === 0 && b === 0)) {
      continue;
    }
    active.push(i);
  }

  if (active.length === 0) return [];

  const rows = active.map((idx) => logits[idx]);
  const boundaryAllowed: boolean[] = [];
  for (let idx = 1; idx < active.length; idx++) {
    boundaryAllowed.push(offsets[active[idx]][0] >= offsets[active[idx - 1]][1]);
  }

  const path = runViterbi(rows, scheme, boundaryAllowed);
  const result: RawSpan[] = [];
  let start: number | null = null;
  let kind: string | null = null;
  let values: number[] = [];

  for (let j = 0; j < path.length; j++) {
    const tagIdx = path[j];
    const tag = tags[tagIdx];
    const dash = tag.indexOf('-');
    const prefix = tag === 'O' ? 'O' : tag.slice(0, dash);
    const label = tag === 'O' ? null : tag.slice(dash + 1);

    if (prefix === 'B' || prefix === 'S') {
      start = offsets[active[j]][0];
      kind = label;
      values = [];
    }
    if (prefix !== 'O') {
      values.push(softmaxProb(rows[j], tagIdx));
    }
    if (prefix === 'E' || prefix === 'S') {
      if (start !== null && kind !== null && values.length > 0) {
        const meanScore = values.reduce((acc, v) => acc + v, 0) / values.length;
        const snapped = snapSpanBoundaries(text, {
          start,
          end: offsets[active[j]][1],
          label: kind,
          score: meanScore,
          source: 'nullify-68m',
        });
        if (snapped) {
          result.push(snapped);
        }
      }
      start = null;
      kind = null;
      values = [];
    }
  }

  return result;
}

/**
 * Merge overlapping, touching, or whitespace-separated NAME_GIVEN / NAME_FAMILY into PERSON,
 * matching nullify.py `_join_person`.
 */
export function joinPersonSpans(text: string, spans: readonly RawSpan[]): RawSpan[] {
  const names = spans
    .filter((s) => NAME_LABELS.has(s.label))
    .slice()
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const groups: Array<{ start: number; end: number; components: RawSpan[] }> = [];
  for (const span of names) {
    const last = groups[groups.length - 1];
    if (
      last &&
      (span.start <= last.end || /^\s+$/.test(text.slice(last.end, span.start)))
    ) {
      last.end = Math.max(last.end, span.end);
      last.components.push(span);
    } else {
      groups.push({ start: span.start, end: span.end, components: [span] });
    }
  }

  const output = spans.filter((s) => !NAME_LABELS.has(s.label));
  for (const group of groups) {
    const scores = group.components.map((c) => c.score);
    const minScore = scores.every((v): v is number => v !== null)
      ? Math.min(...scores)
      : null;
    output.push({
      start: group.start,
      end: group.end,
      label: 'PERSON',
      text: text.slice(group.start, group.end),
      score: minScore,
      source: 'nullify-68m',
      parts: group.components,
    });
  }

  return output.sort(
    (a, b) => a.start - b.start || a.end - b.end || a.label.localeCompare(b.label),
  );
}

function bisectRight(starts: readonly number[], value: number): number {
  let lo = 0;
  let hi = starts.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (starts[mid] <= value) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * Non-overlapping windows of at most `maxTokens` tokens, cutting at the last newline inside budget,
 * mirroring nullify.py `_cut_windows`. Handles trailing [SEP] offsets safely.
 */
export function cutTokenWindows(
  text: string,
  offsets: readonly CharOffset[],
  maxTokens = NULLIFY_MAX_TOKENS,
): TextWindow[] {
  const n = offsets.length;
  if (n === 0) {
    return [{ charStart: 0, charEnd: text.length, tokenStart: 0, tokenEnd: 0 }];
  }

  const starts = offsets.map((o) => o[0]);
  const windows: TextWindow[] = [];
  let i = 0;

  while (i < n) {
    let e = Math.min(i + maxTokens, n);
    // Avoid ending strictly before a trailing zero-offset special token like [SEP]
    if (e === n - 1 && offsets[e][0] === 0 && offsets[e][1] === 0 && e > i) {
      e = n;
    }
    if (e < n) {
      const limitChar = offsets[e][0];
      const searchSlice = text.slice(offsets[i][0], limitChar);
      const relNewline = searchSlice.lastIndexOf('\n');
      if (relNewline !== -1) {
        const newline = offsets[i][0] + relNewline;
        const cut = bisectRight(starts, newline);
        if (cut > i) {
          e = cut;
        }
      }
    }
    const charStart = offsets[i][0];
    const charEnd = e < n ? offsets[e][0] : text.length;
    windows.push({
      charStart,
      charEnd,
      tokenStart: i,
      tokenEnd: e,
    });
    i = e;
  }

  return windows;
}

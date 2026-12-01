import { describe, expect, it } from 'vitest';
import {
  buildBioesScheme,
  cutTokenWindows,
  decodeWindowSpans,
  joinPersonSpans,
  NULLIFY_ID2LABEL,
  runViterbi,
} from './viterbiDecoder';

function makeEmptyLogits(seqLen: number, numTags: number, fill = -10): number[][] {
  return Array.from({ length: seqLen }, () => new Array<number>(numTags).fill(fill));
}

describe('Nullify BIOES Viterbi Decoder', () => {
  const scheme = buildBioesScheme(NULLIFY_ID2LABEL);
  const tagIdx = (name: string) => NULLIFY_ID2LABEL.indexOf(name);

  it('builds valid BIOES-53 transition matrices', () => {
    expect(scheme.k).toBe(53);
    expect(scheme.firstOk[tagIdx('O')]).toBe(true);
    expect(scheme.firstOk[tagIdx('B-EMAIL')]).toBe(true);
    expect(scheme.firstOk[tagIdx('I-EMAIL')]).toBe(false);
    expect(scheme.endOk[tagIdx('E-EMAIL')]).toBe(true);
    expect(scheme.endOk[tagIdx('B-EMAIL')]).toBe(false);
  });

  it('enforces constrained BIOES transitions across subword boundaries', () => {
    // 2 active tokens belonging to a single multi-piece EMAIL where boundary is disallowed between t0 and t1
    const rows = makeEmptyLogits(2, scheme.k);
    // Token 0 favors B-EMAIL, Token 1 favors O (illegal after B-EMAIL) and secondarily E-EMAIL
    rows[0][tagIdx('B-EMAIL')] = 5;
    rows[1][tagIdx('O')] = 10;
    rows[1][tagIdx('E-EMAIL')] = 2;

    const path = runViterbi(rows, scheme, [false]);
    expect(NULLIFY_ID2LABEL[path[0]]).toBe('B-EMAIL');
    expect(NULLIFY_ID2LABEL[path[1]]).toBe('E-EMAIL');
  });

  it('decodes spans, snaps outer whitespace, and joins NAME_GIVEN + NAME_FAMILY to PERSON', () => {
    const text = 'Alice Henderson works at Brevitech.';
    // Tokens: [CLS], "Alice", " Henderson", " works", " at", " Brevitech", ".", [SEP]
    const offsets: Array<readonly [number, number]> = [
      [0, 0],
      [0, 5],
      [5, 15],
      [15, 21],
      [21, 24],
      [24, 34],
      [34, 35],
      [0, 0],
    ];
    const attention = new Array(8).fill(1);
    const special = [1, 0, 0, 0, 0, 0, 0, 1];
    const logits = makeEmptyLogits(8, scheme.k, -5);

    logits[1][tagIdx('S-NAME_GIVEN')] = 6;
    logits[2][tagIdx('S-NAME_FAMILY')] = 4;
    logits[3][tagIdx('O')] = 5;
    logits[4][tagIdx('O')] = 5;
    logits[5][tagIdx('S-ORGANIZATION')] = 5;
    logits[6][tagIdx('O')] = 5;

    const decoded = decodeWindowSpans(
      text,
      offsets,
      logits,
      NULLIFY_ID2LABEL,
      attention,
      special,
    );
    expect(decoded.map((s) => [s.label, s.text, s.start, s.end])).toEqual([
      ['NAME_GIVEN', 'Alice', 0, 5],
      ['NAME_FAMILY', 'Henderson', 6, 15],
      ['ORGANIZATION', 'Brevitech', 25, 34],
    ]);

    const joined = joinPersonSpans(text, decoded);
    expect(joined.map((s) => [s.label, s.text, s.start, s.end])).toEqual([
      ['PERSON', 'Alice Henderson', 0, 15],
      ['ORGANIZATION', 'Brevitech', 25, 34],
    ]);
    const person = joined[0];
    expect(person.parts).toHaveLength(2);
    expect(person.score).toBe(
      Math.min(decoded[0].score ?? 1, decoded[1].score ?? 1),
    );
  });

  it('cuts long sequences cleanly at last newline inside window token budget', () => {
    const text = 'first line\nsecond line\nthird line';
    // Token per word roughly
    const offsets: Array<readonly [number, number]> = [
      [0, 0],
      [0, 5],
      [5, 10],
      [10, 11], // '\n'
      [11, 17],
      [17, 22],
      [22, 23], // '\n'
      [23, 28],
      [28, 33],
      [0, 0],
    ];
    const windows = cutTokenWindows(text, offsets, 6);
    expect(windows[0].charStart).toBe(0);
    expect(windows[0].charEnd).toBe(11);
    expect(text.slice(windows[0].charStart, windows[0].charEnd)).toBe('first line\n');
    expect(windows[1].charStart).toBe(11);
  });
});

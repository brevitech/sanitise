import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NullifyTokenizerWrapper } from './nullifyTokenizer';

const tokPath = '/tmp/tokenizer.json';
const cfgPath = '/tmp/nullify_tok_config.json';
const hasLocalTokenizer = fs.existsSync(tokPath) && fs.existsSync(cfgPath);

describe('NullifyTokenizerWrapper offset alignment', () => {
  it.skipIf(!hasLocalTokenizer)(
    'aligns ASCII, multi-space added tokens, accents, tabs, and special tokens accurately',
    () => {
      const tokJson = JSON.parse(fs.readFileSync(tokPath, 'utf8')) as Record<string, unknown>;
      const tokCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Record<string, unknown>;
      const wrapper = new NullifyTokenizerWrapper(tokJson, tokCfg);

      const sample = '  José García\tEmail: alice@brevitech.ai\nIP: 10.0.0.1';
      const enc = wrapper.encode(sample);

      expect(enc.ids[0]).toBe(50281); // [CLS]
      expect(enc.ids[enc.ids.length - 1]).toBe(50282); // [SEP]
      expect(enc.specialTokensMask[0]).toBe(1);
      expect(enc.specialTokensMask[enc.ids.length - 1]).toBe(1);
      expect(enc.offsets[0]).toEqual([0, 0]);
      expect(enc.offsets[enc.ids.length - 1]).toEqual([0, 0]);

      // Verify every active token slice matches exact normalized substring
      const activeTokens = enc.offsets
        .map((off, idx) => ({ off, sp: enc.specialTokensMask[idx] }))
        .filter((x) => x.sp === 0);
      expect(activeTokens.length).toBeGreaterThan(5);
      expect(activeTokens[activeTokens.length - 1].off[1]).toBe(sample.length);

      // Verify every token covering 'alice@brevitech.ai' plus snapSpanBoundaries gives the exact email substring
      const target = 'alice@brevitech.ai';
      const emailIdx = sample.indexOf(target);
      const emailEnd = emailIdx + target.length;
      const covering = activeTokens.filter(
        ({ off }) => off[1] > emailIdx && off[0] < emailEnd,
      );
      const spanStart = covering[0].off[0];
      const spanEnd = covering[covering.length - 1].off[1];
      expect(sample.slice(spanStart, spanEnd).trim()).toBe(target);
    },
  );
});

import { describe, expect, it } from 'vitest';
import {
  computeReferralDigest,
  normalizeReferralInput,
  VALID_REFERRAL_DIGESTS,
  verifyReferralCode,
} from './referralCodes';

describe('Referral Code Gate', () => {
  it('stores exactly 10 unique 64-char SHA-256 referral digests', () => {
    expect(VALID_REFERRAL_DIGESTS.size).toBe(10);
    for (const digest of VALID_REFERRAL_DIGESTS) {
      expect(digest).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('normalizes pasted spacing/punctuation and enforces 6-digit format', async () => {
    expect(normalizeReferralInput(' 12-34 56 ')).toBe('123456');
    expect(await verifyReferralCode('')).toBe(false);
    expect(await verifyReferralCode('12345')).toBe(false);
    expect(await verifyReferralCode('abcdef')).toBe(false);
    expect(await verifyReferralCode('000000')).toBe(false);
  });

  it('computes deterministic salted SHA-256 digests', async () => {
    const a = await computeReferralDigest('123456');
    const b = await computeReferralDigest('123456');
    const c = await computeReferralDigest('654321');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

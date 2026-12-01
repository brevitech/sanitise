import { sha256Hex } from '../ai/modelCache';

const REFERRAL_SALT = 'brevitech-sanitise-referral-v1:';

/**
 * Salted SHA-256 digests for the 10 issued 6-digit access referral codes.
 * Plaintext codes are intentionally excluded from source and client bundles.
 */
export const VALID_REFERRAL_DIGESTS: ReadonlySet<string> = new Set([
  '94c9ab4f2eed4fb65598929a20bbbe795b5dbe0c09e5651fa3fded0f6cb1cbe4',
  '0badb8e63608b7791831b953d6b111f3bb6d00aedfed04ed075d1cd90f43571e',
  'ccb63365a8cedd297c700933b9c83214c8f20d79a139f54b405c288fda3e4c54',
  '87f583116a016ecc9e324a47e4b9d7736f48db0f52901664b25f37d4f4035c27',
  '498db2334e5a635dcfe44bae8a10188b74f22f476d62598614b17121c439e4e2',
  '2c796c550523d9526a1248a931684709576c5b56946957def043efa2b23213bf',
  '2eada9488fed5b5f4a39fa9cbf33be405d44ad7580b1b56c715586d1c42e133a',
  'f6590e70f1798fcff7b5a3de77aea463d984a209d33e460b3464044a83ec2deb',
  '0f591df8dd693350a77e2428160a9b651819d9fb9a15e99c7b604d602575fe6e',
  '821904ac43845571c7dea169d1b6ff2b3d698968299e9f04340e92c52d1eadd3',
]);

const utf8Encoder = new TextEncoder();

export function normalizeReferralInput(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

export async function computeReferralDigest(code: string): Promise<string> {
  const bytes = utf8Encoder.encode(`${REFERRAL_SALT}${code}`);
  return sha256Hex(bytes.buffer as ArrayBuffer);
}

/**
 * Validates whether a user-entered 6-digit referral code matches one of the 10 active hashes.
 */
export async function verifyReferralCode(rawInput: string): Promise<boolean> {
  const code = normalizeReferralInput(rawInput);
  if (!/^\d{6}$/.test(code)) {
    return false;
  }
  const digest = await computeReferralDigest(code);
  return VALID_REFERRAL_DIGESTS.has(digest);
}

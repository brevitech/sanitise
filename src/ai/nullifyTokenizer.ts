import { Tokenizer } from '@huggingface/tokenizers';
import type { CharOffset } from './viterbiDecoder';

export interface NullifyTokenizerEncoding {
  ids: number[];
  tokens: string[];
  attentionMask: number[];
  specialTokensMask: number[];
  offsets: CharOffset[];
  normalizedText: string;
}

interface AddedTokenEntry {
  id: number;
  content: string;
  special: boolean;
}

interface TokenizerJsonLike {
  added_tokens?: AddedTokenEntry[];
}

function buildUnicodeToByteMap(): Map<string, number> {
  const bs: number[] = [];
  for (let b = 33; b <= 126; b++) bs.push(b);
  for (let b = 161; b <= 172; b++) bs.push(b);
  for (let b = 174; b <= 255; b++) bs.push(b);

  const cs = [...bs];
  let n = 0;
  for (let b = 0; b < 256; b++) {
    if (!bs.includes(b)) {
      bs.push(b);
      cs.push(256 + n);
      n++;
    }
  }

  const inv = new Map<string, number>();
  for (let i = 0; i < bs.length; i++) {
    inv.set(String.fromCharCode(cs[i]), bs[i]);
  }
  return inv;
}

const UNICODE_TO_BYTE = buildUnicodeToByteMap();
const utf8Encoder = new TextEncoder();

/**
 * Compute byte length and raw bytes represented by a ByteLevel BPE token string,
 * accounting for literal `added_tokens` entries (e.g. spaces and template tokens).
 */
function tokenToByteLength(
  tokenId: number,
  tokenStr: string,
  addedNonSpecial: Map<number, number>,
): number {
  const addedByteLen = addedNonSpecial.get(tokenId);
  if (addedByteLen !== undefined) {
    return addedByteLen;
  }
  let count = 0;
  for (const ch of tokenStr) {
    if (UNICODE_TO_BYTE.has(ch)) {
      count += 1;
    } else {
      count += utf8Encoder.encode(ch).length;
    }
  }
  return count;
}

/**
 * Build an array mapping every UTF-8 byte index [0..byteLength] of `text`
 * to its corresponding UTF-16 code-unit index in `text`.
 */
function buildUtf8ByteToCharMap(text: string): {
  totalBytes: number;
  byteToChar: Int32Array;
} {
  const encoded = utf8Encoder.encode(text);
  const totalBytes = encoded.length;
  const byteToChar = new Int32Array(totalBytes + 1);

  let byteIdx = 0;
  let charIdx = 0;
  for (const cp of text) {
    const codePoint = cp.codePointAt(0)!;
    const charUnits = codePoint > 0xffff ? 2 : 1;
    const byteUnits =
      codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;

    for (let b = 0; b < byteUnits; b++) {
      byteToChar[byteIdx + b] = charIdx;
    }
    byteIdx += byteUnits;
    charIdx += charUnits;
  }
  byteToChar[totalBytes] = text.length;
  return { totalBytes, byteToChar };
}

/**
 * Map NFC-normalized string character positions back to original unnormalized string offsets
 * when NFD/NFC lengths differ. When already NFC-identical (the common case), identity map is O(1).
 */
function buildNfcToOriginalCharMap(original: string, normalized: string): Int32Array | null {
  if (original === normalized) return null;

  const map = new Int32Array(normalized.length + 1);
  let normPos = 0;
  let origPos = 0;
  const chars = [...original];

  let i = 0;
  while (i < chars.length) {
    let clusterEnd = i + 1;
    let clusterOrigLen = chars[i].length;
    // Group combining marks (Unicode Mn/Mc/Me) with their base character
    while (clusterEnd < chars.length && /\p{M}/u.test(chars[clusterEnd])) {
      clusterOrigLen += chars[clusterEnd].length;
      clusterEnd++;
    }
    const origCluster = chars.slice(i, clusterEnd).join('');
    const normCluster = origCluster.normalize('NFC');
    for (let k = 0; k < normCluster.length; k++) {
      if (normPos + k < map.length) {
        map[normPos + k] = origPos;
      }
    }
    normPos += normCluster.length;
    origPos += clusterOrigLen;
    i = clusterEnd;
  }
  map[normalized.length] = original.length;
  return map;
}

export class NullifyTokenizerWrapper {
  private readonly tokenizer: Tokenizer;
  private readonly specialTokenIds: Set<number>;
  private readonly addedNonSpecialByteLen: Map<number, number>;

  constructor(tokenizerJson: Record<string, unknown>, tokenizerConfig: Record<string, unknown>) {
    this.tokenizer = new Tokenizer(tokenizerJson, tokenizerConfig);
    this.specialTokenIds = new Set<number>([1, 50279, 50280, 50281, 50282, 50283, 50284]);
    this.addedNonSpecialByteLen = new Map<number, number>();

    const parsedJson = tokenizerJson as TokenizerJsonLike;
    for (const entry of parsedJson.added_tokens ?? []) {
      if (entry.special) {
        this.specialTokenIds.add(entry.id);
      } else {
        this.addedNonSpecialByteLen.set(entry.id, utf8Encoder.encode(entry.content).length);
      }
    }
  }

  encode(text: string): NullifyTokenizerEncoding {
    const normalizedText = text.normalize('NFC');
    const enc = this.tokenizer.encode(text, { add_special_tokens: true });
    const ids = enc.ids;
    const tokens = enc.tokens;
    const attentionMask = enc.attention_mask;
    const specialTokensMask = new Array<number>(ids.length);
    const offsets = new Array<CharOffset>(ids.length);

    const { totalBytes, byteToChar } = buildUtf8ByteToCharMap(normalizedText);
    const nfcToOrig = buildNfcToOriginalCharMap(text, normalizedText);

    let byteCursor = 0;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (this.specialTokenIds.has(id)) {
        specialTokensMask[i] = 1;
        offsets[i] = [0, 0];
        continue;
      }

      specialTokensMask[i] = 0;
      const byteLen = tokenToByteLength(id, tokens[i], this.addedNonSpecialByteLen);
      const startByte = Math.min(byteCursor, totalBytes);
      const endByte = Math.min(startByte + byteLen, totalBytes);
      byteCursor = endByte;

      let startChar = byteToChar[startByte];
      let endChar = byteToChar[endByte];

      // Handle multi-byte UTF-8 sequence split mid-character across BPE tokens:
      // byteToChar[endByte] would equal startChar if endByte lands mid-codepoint; expand endChar to end of that codepoint
      if (endByte > startByte && endChar === startChar && endByte < totalBytes) {
        const normChar = normalizedText.codePointAt(startChar);
        if (normChar !== undefined) {
          endChar = startChar + (normChar > 0xffff ? 2 : 1);
        }
      }

      if (nfcToOrig) {
        startChar = nfcToOrig[Math.min(startChar, nfcToOrig.length - 1)];
        endChar = nfcToOrig[Math.min(endChar, nfcToOrig.length - 1)];
      }

      offsets[i] = [startChar, endChar];
    }

    return {
      ids,
      tokens,
      attentionMask,
      specialTokensMask,
      offsets,
      normalizedText,
    };
  }
}

import type { ModelAssetSpec } from '../types/sanitise';

/**
 * Pinned Nullify 68M release (Apache 2.0) hosted on Hugging Face.
 * Primary mirror: https://huggingface.co/brevitech/nullify-68m @ 590bec9c38a70d7c581eeeb29381c334ce52c5f8
 * Upstream original: https://huggingface.co/rbsriram/nullify-68m @ 12448353ecdd9806e8b2d67a981d757bcb3f5611
 */
export const NULLIFY_MODEL_INFO = {
  modelName: 'Nullify 68M',
  license: 'Apache-2.0',
  upstreamRepo: 'rbsriram/nullify-68m',
  upstreamCommit: '12448353ecdd9806e8b2d67a981d757bcb3f5611',
  mirrorRepo: 'brevitech/nullify-68m',
  mirrorCommit: '590bec9c38a70d7c581eeeb29381c334ce52c5f8',
  onnxSha256: 'dc9be21937983956c55235af106ed56f0730ffe6218245c63d9c5325b78543f2',
} as const;

const MIRROR_REV = NULLIFY_MODEL_INFO.mirrorCommit;
const UPSTREAM_REV = NULLIFY_MODEL_INFO.upstreamCommit;

export const NULLIFY_ASSETS: Record<
  'config' | 'tokenizer' | 'tokenizerConfig' | 'onnxModel',
  ModelAssetSpec
> = {
  config: {
    id: `nullify-68m-${MIRROR_REV}-config.json`,
    label: 'Model configuration (config.json)',
    url: `https://huggingface.co/${NULLIFY_MODEL_INFO.mirrorRepo}/resolve/${MIRROR_REV}/config.json`,
    fallbackUrl: `https://huggingface.co/${NULLIFY_MODEL_INFO.upstreamRepo}/resolve/${UPSTREAM_REV}/config.json`,
    expectedSha256: '737e5dbad201ff41670b6a90bee2696aa96f80304cff1ee05a86151693ec9104',
    expectedBytes: 4420,
  },
  tokenizerConfig: {
    id: `nullify-68m-${MIRROR_REV}-tokenizer_config.json`,
    label: 'Tokenizer configuration (tokenizer_config.json)',
    url: `https://huggingface.co/${NULLIFY_MODEL_INFO.mirrorRepo}/resolve/${MIRROR_REV}/tokenizer_config.json`,
    fallbackUrl: `https://huggingface.co/${NULLIFY_MODEL_INFO.upstreamRepo}/resolve/${UPSTREAM_REV}/tokenizer_config.json`,
    expectedSha256: 'bfa688465d251caf0f6101b99d18ff946a654d5ac3ae7b7d3b281eb1c55dc279',
    expectedBytes: 487,
  },
  tokenizer: {
    id: `nullify-68m-${MIRROR_REV}-tokenizer.json`,
    label: 'BPE Vocabulary & Merges (tokenizer.json)',
    url: `https://huggingface.co/${NULLIFY_MODEL_INFO.mirrorRepo}/resolve/${MIRROR_REV}/tokenizer.json`,
    fallbackUrl: `https://huggingface.co/${NULLIFY_MODEL_INFO.upstreamRepo}/resolve/${UPSTREAM_REV}/tokenizer.json`,
    expectedSha256: '874b48dbc3ec9249ab7b5da746aeb46243b3083ddb9c304bfca91e5afe42c687',
    expectedBytes: 3583327,
  },
  onnxModel: {
    id: `nullify-68m-${MIRROR_REV}-model.onnx`,
    label: 'Nullify 68M ONNX Weights (onnx/model.onnx)',
    url: `https://huggingface.co/${NULLIFY_MODEL_INFO.mirrorRepo}/resolve/${MIRROR_REV}/onnx/model.onnx`,
    fallbackUrl: `https://huggingface.co/${NULLIFY_MODEL_INFO.upstreamRepo}/resolve/${UPSTREAM_REV}/onnx/model.onnx`,
    expectedSha256: NULLIFY_MODEL_INFO.onnxSha256,
    expectedBytes: 274268809,
  },
};

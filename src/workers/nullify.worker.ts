import * as ort from 'onnxruntime-web/webgpu';
import jsepWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm?url';
import jsepMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.jsep.mjs?url';
import { loadVerifiedAsset } from '../ai/modelCache';
import { NULLIFY_ASSETS, NULLIFY_MODEL_INFO } from '../ai/modelRegistry';
import { NullifyTokenizerWrapper } from '../ai/nullifyTokenizer';
import {
  detectStructuredPatterns,
  mergeModelAndRegexSpans,
} from '../ai/regexDetectors';
import {
  cutTokenWindows,
  decodeWindowSpans,
  joinPersonSpans,
  NULLIFY_ID2LABEL,
} from '../ai/viterbiDecoder';
import type { ExecutionBackend, RawSpan, WorkerProgressMessage } from '../types/sanitise';

type WorkerRequest =
  | { id: number; type: 'preload'; preferredBackend: ExecutionBackend }
  | { id: number; type: 'detect'; text: string; preferredBackend: ExecutionBackend };

interface RuntimeState {
  tokenizer: NullifyTokenizerWrapper;
  tags: readonly string[];
  session: ort.InferenceSession;
  backend: ExecutionBackend;
  onnxSha256: string;
}

// Configure single-threaded SIMD WASM paths for GitHub Pages (no COOP/COEP headers required)
ort.env.wasm.numThreads = 1;
ort.env.wasm.simd = true;
ort.env.wasm.wasmPaths = {
  wasm: jsepWasmUrl,
  mjs: jsepMjsUrl,
};

let cachedAssets: {
  configJson: Record<string, unknown>;
  tokenizerJson: Record<string, unknown>;
  tokenizerConfig: Record<string, unknown>;
  onnxBuffer: ArrayBuffer;
  onnxSha256: string;
  tags: readonly string[];
} | null = null;

let runtimeState: RuntimeState | null = null;
let sequentialQueue: Promise<void> = Promise.resolve();

function postProgress(
  id: number,
  stage: WorkerProgressMessage['stage'],
  message: string,
  loadedBytes?: number,
  totalBytes?: number,
): void {
  const percent =
    loadedBytes !== undefined && totalBytes && totalBytes > 0
      ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100))
      : undefined;
  self.postMessage({
    id,
    type: 'progress',
    stage,
    message,
    loadedBytes,
    totalBytes,
    percent,
  });
}

async function hasUsableWebGpu(): Promise<boolean> {
  try {
    const nav = navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (!nav.gpu) return false;
    const adapter = await nav.gpu.requestAdapter();
    return adapter !== null;
  } catch {
    return false;
  }
}

async function ensureVerifiedAssets(requestId: number) {
  if (cachedAssets) return cachedAssets;

  const decoder = new TextDecoder();

  postProgress(requestId, 'downloading', 'Checking local cache & fetching Nullify 68M config...');
  const [configRes, tokCfgRes, tokRes] = await Promise.all([
    loadVerifiedAsset(NULLIFY_ASSETS.config),
    loadVerifiedAsset(NULLIFY_ASSETS.tokenizerConfig),
    loadVerifiedAsset(NULLIFY_ASSETS.tokenizer, (p) => {
      if (!p.fromCache) {
        postProgress(
          requestId,
          'downloading',
          'Downloading Nullify 68M tokenizer...',
          p.loadedBytes,
          p.totalBytes,
        );
      }
    }),
  ]);

  const onnxRes = await loadVerifiedAsset(NULLIFY_ASSETS.onnxModel, (p) => {
    if (p.fromCache) {
      postProgress(
        requestId,
        'verifying',
        'Verifying cached Nullify 68M weights (SHA256)...',
        p.loadedBytes,
        p.totalBytes,
      );
    } else {
      postProgress(
        requestId,
        'downloading',
        'Downloading Nullify 68M ONNX model (~274 MB, cached locally after first run)...',
        p.loadedBytes,
        p.totalBytes,
      );
    }
  });

  if (onnxRes.sha256 !== NULLIFY_MODEL_INFO.onnxSha256) {
    throw new Error(
      `Nullify 68M SHA256 mismatch! Expected ${NULLIFY_MODEL_INFO.onnxSha256}, got ${onnxRes.sha256}`,
    );
  }

  postProgress(requestId, 'verifying', 'SHA256 verified. Parsing tokenizer & tag schema...');

  const configJson = JSON.parse(decoder.decode(configRes.buffer)) as Record<string, unknown>;
  const tokenizerConfig = JSON.parse(decoder.decode(tokCfgRes.buffer)) as Record<string, unknown>;
  const tokenizerJson = JSON.parse(decoder.decode(tokRes.buffer)) as Record<string, unknown>;

  const id2label = configJson['id2label'] as Record<string, string> | undefined;
  const tags = id2label
    ? Object.keys(id2label)
        .map(Number)
        .sort((a, b) => a - b)
        .map((k) => id2label[String(k)])
    : NULLIFY_ID2LABEL;

  cachedAssets = {
    configJson,
    tokenizerJson,
    tokenizerConfig,
    onnxBuffer: onnxRes.buffer,
    onnxSha256: onnxRes.sha256,
    tags,
  };
  return cachedAssets;
}

async function createSessionForBackend(
  onnxBuffer: ArrayBuffer,
  preferredBackend: ExecutionBackend,
): Promise<{ session: ort.InferenceSession; backend: ExecutionBackend; fallbackReason?: string }> {
  const bytes = new Uint8Array(onnxBuffer);
  if (preferredBackend === 'webgpu') {
    const gpuAvailable = await hasUsableWebGpu();
    if (gpuAvailable) {
      try {
        const session = await ort.InferenceSession.create(bytes, {
          executionProviders: ['webgpu'],
          graphOptimizationLevel: 'all',
        });
        return { session, backend: 'webgpu' };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        const wasmSession = await ort.InferenceSession.create(bytes, {
          executionProviders: ['wasm'],
          graphOptimizationLevel: 'all',
        });
        return {
          session: wasmSession,
          backend: 'wasm',
          fallbackReason: `WebGPU session unavailable (${reason}); using WASM CPU fallback.`,
        };
      }
    }
    const wasmSession = await ort.InferenceSession.create(bytes, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });
    return {
      session: wasmSession,
      backend: 'wasm',
      fallbackReason: 'WebGPU adapter not available on this browser; using WASM CPU.',
    };
  }

  const wasmSession = await ort.InferenceSession.create(bytes, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  return { session: wasmSession, backend: 'wasm' };
}

async function ensureRuntime(
  requestId: number,
  preferredBackend: ExecutionBackend,
): Promise<{ state: RuntimeState; fallbackReason?: string }> {
  const assets = await ensureVerifiedAssets(requestId);

  if (runtimeState && runtimeState.backend === preferredBackend) {
    return { state: runtimeState };
  }

  if (runtimeState) {
    try {
      await runtimeState.session.release();
    } catch {
      // Ignore cleanup issues on old session
    }
    runtimeState = null;
  }

  postProgress(
    requestId,
    'initializing',
    `Initializing ONNX Runtime Web (${preferredBackend.toUpperCase()})...`,
  );

  const tokenizer = new NullifyTokenizerWrapper(assets.tokenizerJson, assets.tokenizerConfig);
  const { session, backend, fallbackReason } = await createSessionForBackend(
    assets.onnxBuffer,
    preferredBackend,
  );

  runtimeState = {
    tokenizer,
    tags: assets.tags,
    session,
    backend,
    onnxSha256: assets.onnxSha256,
  };

  return { state: runtimeState, fallbackReason };
}

async function runInferenceOnWindows(
  requestId: number,
  state: RuntimeState,
  text: string,
): Promise<RawSpan[]> {
  const encoding = state.tokenizer.encode(text);
  const windows = cutTokenWindows(text, encoding.offsets);
  const numTags = state.tags.length;
  const rawSpans: RawSpan[] = [];

  for (let wIdx = 0; wIdx < windows.length; wIdx++) {
    const win = windows[wIdx];
    postProgress(
      requestId,
      'inferring',
      `Running Nullify 68M inference (window ${wIdx + 1} of ${windows.length})...`,
      wIdx,
      windows.length,
    );

    const wIds = encoding.ids.slice(win.tokenStart, win.tokenEnd);
    const wMask = encoding.attentionMask.slice(win.tokenStart, win.tokenEnd);
    const wSpecial = encoding.specialTokensMask.slice(win.tokenStart, win.tokenEnd);
    const wOffsets = encoding.offsets
      .slice(win.tokenStart, win.tokenEnd)
      .map(([a, b]) =>
        a === 0 && b === 0 ? ([0, 0] as const) : ([a - win.charStart, b - win.charStart] as const),
      );
    const wText = text.slice(win.charStart, win.charEnd);

    if (wIds.length === 0) continue;

    const inputIdsBig = BigInt64Array.from(wIds, (v) => BigInt(v));
    const attentionMaskBig = BigInt64Array.from(wMask, (v) => BigInt(v));
    const seqLen = wIds.length;

    const feeds = {
      input_ids: new ort.Tensor('int64', inputIdsBig, [1, seqLen]),
      attention_mask: new ort.Tensor('int64', attentionMaskBig, [1, seqLen]),
    };

    const outputs = await state.session.run(feeds);
    const logitsTensor = outputs.logits ?? Object.values(outputs)[0];
    const flatLogits = logitsTensor.data as Float32Array;

    const rows: Float32Array[] = new Array(seqLen);
    for (let t = 0; t < seqLen; t++) {
      rows[t] = flatLogits.subarray(t * numTags, (t + 1) * numTags);
    }

    const decoded = decodeWindowSpans(
      wText,
      wOffsets,
      rows,
      state.tags,
      wMask,
      wSpecial,
    );

    for (const span of decoded) {
      const start = span.start + win.charStart;
      const end = span.end + win.charStart;
      const sliced = text.slice(start, end);
      rawSpans.push({
        ...span,
        start,
        end,
        text: sliced,
      });
    }
  }

  rawSpans.sort((a, b) => a.start - b.start || a.end - b.end || a.label.localeCompare(b.label));
  return joinPersonSpans(text, rawSpans);
}

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  sequentialQueue = sequentialQueue.then(async () => {
    try {
      const { state, fallbackReason } = await ensureRuntime(req.id, req.preferredBackend);

      if (req.type === 'preload') {
        self.postMessage({
          id: req.id,
          type: 'ready',
          backend: state.backend,
          onnxSha256: state.onnxSha256,
          fallbackReason,
        });
        return;
      }

      let activeState = state;
      let runtimeFallback = fallbackReason;
      let modelSpans: RawSpan[];

      try {
        modelSpans = await runInferenceOnWindows(req.id, activeState, req.text);
      } catch (err) {
        if (activeState.backend === 'webgpu') {
          const reason = err instanceof Error ? err.message : String(err);
          const wasmResult = await ensureRuntime(req.id, 'wasm');
          activeState = wasmResult.state;
          runtimeFallback = `WebGPU execution failed (${reason}); recovered on WASM CPU.`;
          modelSpans = await runInferenceOnWindows(req.id, activeState, req.text);
        } else {
          throw err;
        }
      }

      const regexSpans = detectStructuredPatterns(req.text);
      const mergedSpans = mergeModelAndRegexSpans(modelSpans, regexSpans);

      self.postMessage({
        id: req.id,
        type: 'result',
        spans: mergedSpans,
        backend: activeState.backend,
        onnxSha256: activeState.onnxSha256,
        fallbackReason: runtimeFallback,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      self.postMessage({
        id: req.id,
        type: 'error',
        message,
      });
    }
  });
});
